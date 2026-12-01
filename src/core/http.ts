import { buildRequestHeaders, resolveBaseUrl } from './auth';
import {
  KashierApiError,
  KashierConfigError,
  type KashierError,
  KashierNetworkError,
  KashierTimeoutError,
  normalizeApiError,
  parseRetryAfterMs,
  scrubString,
} from './errors';
import type {
  BinaryResponse,
  MerchantCredentials,
  RequestSpec,
  ResolvedClientConfig,
  TelemetryErrorEvent,
  TelemetryRequestEvent,
  TelemetryResponseEvent,
} from './types';

export const RETRY_BASE_DELAY_MS = 250;
export const RETRY_MAX_DELAY_MS = 5_000;
export const RETRY_AFTER_CAP_MS = 30_000;

export interface ComposedAbortSignal {
  readonly signal: AbortSignal;
  readonly isTimeout: () => boolean;
  readonly cleanup: () => void;
}

/**
 * Composes a per-attempt timeout with an optional caller `AbortSignal`.
 * Uses `AbortSignal.any` when available and falls back to an `AbortController`
 * listener helper for Node 20.0.0–20.2.x compatibility.
 */
export function composeAbortSignals(
  timeoutMs: number,
  callerSignal?: AbortSignal | undefined,
): ComposedAbortSignal {
  if (callerSignal?.aborted) {
    return {
      signal: callerSignal,
      isTimeout: () => false,
      cleanup: () => {},
    };
  }

  let timedOut = false;

  if (callerSignal === undefined) {
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timedOut = true;
      timeoutController.abort(new Error(`Request timed out after ${timeoutMs}ms.`));
    }, timeoutMs);

    return {
      signal: timeoutController.signal,
      isTimeout: () => timedOut,
      cleanup: () => {
        clearTimeout(timer);
      },
    };
  }

  if (typeof AbortSignal.any === 'function') {
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timedOut = true;
      timeoutController.abort(new Error(`Request timed out after ${timeoutMs}ms.`));
    }, timeoutMs);

    const signal = AbortSignal.any([timeoutController.signal, callerSignal]);
    return {
      signal,
      isTimeout: () => timedOut && !callerSignal.aborted,
      cleanup: () => {
        clearTimeout(timer);
      },
    };
  }

  const combinedController = new AbortController();
  const onCallerAbort = (): void => {
    clearTimeout(timer);
    combinedController.abort(callerSignal.reason);
  };

  const timer = setTimeout(() => {
    timedOut = true;
    callerSignal.removeEventListener('abort', onCallerAbort);
    combinedController.abort(new Error(`Request timed out after ${timeoutMs}ms.`));
  }, timeoutMs);

  callerSignal.addEventListener('abort', onCallerAbort, { once: true });

  return {
    signal: combinedController.signal,
    isTimeout: () => timedOut && !callerSignal.aborted,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal.removeEventListener('abort', onCallerAbort);
    },
  };
}

/**
 * Sleeps for `delayMs` milliseconds while listening to `callerSignal`.
 * Rejects immediately and clears the timer if `callerSignal` aborts.
 */
export function sleepWithAbort(
  delayMs: number,
  callerSignal?: AbortSignal | undefined,
): Promise<void> {
  if (callerSignal?.aborted) {
    return Promise.reject(callerSignal.reason ?? new Error('Request aborted.'));
  }
  if (delayMs <= 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const cleanup = (): void => {
      clearTimeout(timer);
      if (callerSignal !== undefined) {
        callerSignal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(callerSignal?.reason ?? new Error('Request aborted.'));
    };

    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    }, delayMs);

    if (callerSignal !== undefined) {
      callerSignal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function computeFullJitterBackoffMs(attempt: number): number {
  const ceiling = Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** attempt);
  return Math.random() * ceiling;
}

function stripQueryFromPath(path: string): string {
  const queryIndex = path.indexOf('?');
  return queryIndex === -1 ? path : path.slice(0, queryIndex);
}

function buildRequestUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | number | boolean | undefined> | undefined,
): string {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new KashierConfigError('Invalid request path: must start with a single "/".');
  }
  const base = new URL(baseUrl);
  const url = new URL(path, base);
  if (url.origin !== base.origin) {
    throw new KashierConfigError(
      'Invalid request path: resolved origin does not match Kashier host.',
    );
  }
  if (query !== undefined) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        url.searchParams.append(key, String(value));
      }
    }
  }
  return url.toString();
}

function emitTelemetry<T>(hook: ((event: T) => void | Promise<void>) | undefined, event: T): void {
  if (hook === undefined) {
    return;
  }
  try {
    void Promise.resolve(hook(event)).catch(() => {});
  } catch {
    // Telemetry hook errors must never abort or mask request outcomes.
  }
}

const MAX_CAUSE_DEPTH = 5;

function scrubCause(cause: unknown, secrets: readonly string[], depth = 0): unknown {
  if (cause === undefined || cause === null) {
    return cause;
  }
  if (typeof cause === 'string') {
    return scrubString(cause, secrets);
  }
  if (cause instanceof Error) {
    const rawNested =
      depth < MAX_CAUSE_DEPTH && 'cause' in cause && cause.cause !== undefined
        ? scrubCause(cause.cause, secrets, depth + 1)
        : undefined;
    const errorOptions = rawNested !== undefined ? { cause: rawNested } : undefined;
    const scrubbedMessage = scrubString(cause.message, secrets);

    if (cause instanceof SyntaxError) {
      return new SyntaxError(scrubbedMessage, errorOptions);
    }
    if (cause instanceof TypeError) {
      return new TypeError(scrubbedMessage, errorOptions);
    }
    const scrubbed = new Error(scrubbedMessage, errorOptions);
    scrubbed.name = cause.name;
    return scrubbed;
  }
  try {
    return scrubString(String(cause), secrets);
  } catch {
    return '[Unserializable cause]';
  }
}

/**
 * Internal dual-host HTTP transport powering all Kashier SDK resource modules.
 */
export class HttpClient {
  readonly #credentials: Readonly<MerchantCredentials>;
  readonly #config: Readonly<ResolvedClientConfig>;
  readonly #secrets: readonly string[];

  constructor(credentials: Readonly<MerchantCredentials>, config: Readonly<ResolvedClientConfig>) {
    this.#credentials = credentials;
    this.#config = config;

    const secrets: string[] = [credentials.secretKey, credentials.paymentApiKey];
    if (credentials.transferApiKey !== undefined) {
      secrets.push(credentials.transferApiKey);
    }
    this.#secrets = Object.freeze(secrets);
  }

  /**
   * Executes a typed Kashier API request with dual-host routing, protected auth headers,
   * composed timeout/abort handling, safe `GET`-only retries, and redacted telemetry hooks.
   */
  async request<T>(spec: RequestSpec): Promise<T> {
    const options = spec.options;

    const timeoutMs = options?.timeoutMs ?? this.#config.timeoutMs;
    if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new KashierConfigError('Invalid timeoutMs: must be a finite positive number.');
    }

    if (options?.maxRetries !== undefined) {
      const overrideRetries = options.maxRetries;
      if (
        typeof overrideRetries !== 'number' ||
        !Number.isInteger(overrideRetries) ||
        overrideRetries < 0
      ) {
        throw new KashierConfigError('Invalid maxRetries: must be a non-negative integer.');
      }
    }

    const effectiveMaxRetries =
      spec.method === 'GET'
        ? (options?.maxRetries ?? this.#config.maxRetries)
        : (options?.maxRetries ?? 0);

    const cleanPath = stripQueryFromPath(spec.path);
    const endpoint = `${spec.method} ${cleanPath}`;
    const baseUrl = resolveBaseUrl(this.#credentials.mode, spec.host);
    const url = buildRequestUrl(baseUrl, spec.path, spec.query);

    const responseType = spec.responseType ?? 'json';
    const hasBody = spec.body !== undefined;
    const headers = await buildRequestHeaders({
      credentials: this.#credentials,
      auth: spec.auth,
      hash: spec.hash,
      callerHeaders: options?.headers,
      hasBody,
      responseType,
    });
    const kashierHash = headers.get('kashier-hash');
    const extraSecrets = spec.extraSecrets;
    let requestSecrets: readonly string[] = this.#secrets;
    if (
      (kashierHash !== null && kashierHash.length > 0) ||
      (extraSecrets !== undefined && extraSecrets.length > 0)
    ) {
      const merged: string[] = [...this.#secrets];
      if (kashierHash !== null && kashierHash.length > 0) {
        merged.push(kashierHash);
      }
      if (extraSecrets !== undefined) {
        for (const secret of extraSecrets) {
          if (typeof secret === 'string' && secret.length > 0) {
            merged.push(secret);
          }
        }
      }
      requestSecrets = merged;
    }
    const serializedBody = hasBody ? JSON.stringify(spec.body) : undefined;
    const callerSignal = options?.signal;
    const fetchFn = this.#config.fetch;

    for (let attempt = 0; attempt <= effectiveMaxRetries; attempt++) {
      const attemptStartMs = Date.now();
      const requestEvent: TelemetryRequestEvent = {
        method: spec.method,
        hostRole: spec.host,
        path: cleanPath,
        attempt,
      };
      emitTelemetry(this.#config.onRequest, requestEvent);

      if (callerSignal?.aborted) {
        const abortError = new KashierTimeoutError('Request was aborted by caller.', {
          isCallerAbort: true,
          endpoint,
          cause: scrubCause(callerSignal.reason, requestSecrets),
        });
        this.#emitError(spec, cleanPath, attempt, attemptStartMs, abortError);
        throw abortError;
      }

      const composed = composeAbortSignals(timeoutMs, callerSignal);

      let response: Response;
      let rawText = '';
      let rawBytes: Uint8Array | undefined;

      try {
        const init: RequestInit = {
          method: spec.method,
          headers,
          signal: composed.signal,
        };
        if (serializedBody !== undefined) {
          init.body = serializedBody;
        }

        response = await fetchFn(url, init);
        if (responseType === 'binary') {
          rawBytes =
            response.status === 204
              ? new Uint8Array(0)
              : new Uint8Array(await response.arrayBuffer());
        } else {
          rawText = response.status === 204 ? '' : await response.text();
        }
      } catch (err) {
        const isCallerAbort = callerSignal?.aborted ?? false;
        const isTimeout = composed.isTimeout();
        composed.cleanup();

        let classifiedError: KashierError;
        let retryable: boolean;

        if (isCallerAbort) {
          classifiedError = new KashierTimeoutError('Request was aborted by caller.', {
            isCallerAbort: true,
            endpoint,
            cause: scrubCause(err, requestSecrets),
          });
          retryable = false;
        } else if (isTimeout) {
          classifiedError = new KashierTimeoutError(`Request timed out after ${timeoutMs}ms.`, {
            isCallerAbort: false,
            timeoutMs,
            endpoint,
            cause: scrubCause(err, requestSecrets),
          });
          retryable = true;
        } else {
          const rawMessage = err instanceof Error ? err.message : String(err);
          const scrubbedMessage = scrubString(rawMessage, requestSecrets);
          classifiedError = new KashierNetworkError(`Network request failed: ${scrubbedMessage}`, {
            endpoint,
            cause: scrubCause(err, requestSecrets),
          });
          retryable = true;
        }

        this.#emitError(spec, cleanPath, attempt, attemptStartMs, classifiedError);

        if (retryable && attempt < effectiveMaxRetries && !callerSignal?.aborted) {
          const delayMs = computeFullJitterBackoffMs(attempt);
          await this.#waitForRetry(
            spec,
            cleanPath,
            attempt,
            attemptStartMs,
            delayMs,
            callerSignal,
            endpoint,
            requestSecrets,
          );
          continue;
        }

        throw classifiedError;
      }

      composed.cleanup();

      if (response.ok) {
        if (responseType === 'binary') {
          const binaryResult: BinaryResponse = {
            data: rawBytes ?? new Uint8Array(0),
            contentType: response.headers.get('content-type') ?? undefined,
            contentDisposition: response.headers.get('content-disposition') ?? undefined,
          };
          this.#emitResponse(spec, cleanPath, attempt, response.status, attemptStartMs);
          return binaryResult as T;
        }

        if (response.status === 204) {
          this.#emitResponse(spec, cleanPath, attempt, response.status, attemptStartMs);
          return undefined as T;
        }

        if (responseType === 'text') {
          this.#emitResponse(spec, cleanPath, attempt, response.status, attemptStartMs);
          return rawText as T;
        }

        if (rawText.trim().length === 0) {
          this.#emitResponse(spec, cleanPath, attempt, response.status, attemptStartMs);
          return undefined as T;
        }

        try {
          const parsed: unknown = JSON.parse(rawText);
          this.#emitResponse(spec, cleanPath, attempt, response.status, attemptStartMs);
          return parsed as T;
        } catch (parseErr) {
          const scrubbedRawBody = scrubString(rawText, requestSecrets);
          const jsonError = new KashierApiError('Failed to parse JSON response body.', {
            httpStatus: response.status,
            endpoint,
            rawBody: scrubbedRawBody,
            cause: scrubCause(parseErr, requestSecrets),
          });
          this.#emitError(spec, cleanPath, attempt, attemptStartMs, jsonError);
          throw jsonError;
        }
      }

      // Non-2xx response
      if (responseType === 'binary' && rawBytes !== undefined && rawBytes.byteLength > 0) {
        rawText = new TextDecoder('utf-8').decode(rawBytes);
      }

      let parsedErrorBody: unknown;
      if (rawText.trim().length === 0) {
        parsedErrorBody = undefined;
      } else {
        try {
          parsedErrorBody = JSON.parse(rawText);
        } catch {
          parsedErrorBody = rawText;
        }
      }

      const apiError = normalizeApiError({
        httpStatus: response.status,
        statusText: response.statusText,
        endpoint,
        rawBody: parsedErrorBody,
        headers: response.headers,
        secrets: requestSecrets,
      });

      this.#emitError(spec, cleanPath, attempt, attemptStartMs, apiError);

      const isRetryableStatus =
        response.status === 429 || (response.status >= 500 && response.status <= 599);

      if (isRetryableStatus && attempt < effectiveMaxRetries && !callerSignal?.aborted) {
        let delayMs: number;
        if (response.status === 429 || response.status === 503) {
          const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
          delayMs =
            retryAfterMs !== undefined
              ? Math.min(retryAfterMs, RETRY_AFTER_CAP_MS)
              : computeFullJitterBackoffMs(attempt);
        } else {
          delayMs = computeFullJitterBackoffMs(attempt);
        }

        await this.#waitForRetry(
          spec,
          cleanPath,
          attempt,
          attemptStartMs,
          delayMs,
          callerSignal,
          endpoint,
          requestSecrets,
        );
        continue;
      }

      throw apiError;
    }

    // Unreachable, satisfies exhaustive return type.
    throw new KashierNetworkError('Request failed after exhausting retry attempts.', { endpoint });
  }

  async #waitForRetry(
    spec: RequestSpec,
    cleanPath: string,
    attempt: number,
    attemptStartMs: number,
    delayMs: number,
    callerSignal: AbortSignal | undefined,
    endpoint: string,
    secrets: readonly string[],
  ): Promise<void> {
    try {
      await sleepWithAbort(delayMs, callerSignal);
    } catch (abortErr) {
      const abortError = new KashierTimeoutError('Request was aborted by caller.', {
        isCallerAbort: true,
        endpoint,
        cause: scrubCause(abortErr, secrets),
      });
      this.#emitError(spec, cleanPath, attempt, attemptStartMs, abortError);
      throw abortError;
    }
  }

  #emitResponse(
    spec: RequestSpec,
    cleanPath: string,
    attempt: number,
    httpStatus: number,
    attemptStartMs: number,
  ): void {
    const responseEvent: TelemetryResponseEvent = {
      method: spec.method,
      hostRole: spec.host,
      path: cleanPath,
      attempt,
      httpStatus,
      durationMs: Math.max(0, Date.now() - attemptStartMs),
    };
    emitTelemetry(this.#config.onResponse, responseEvent);
  }

  #emitError(
    spec: RequestSpec,
    cleanPath: string,
    attempt: number,
    attemptStartMs: number,
    error: KashierError,
  ): void {
    const errorEvent: TelemetryErrorEvent = {
      method: spec.method,
      hostRole: spec.host,
      path: cleanPath,
      attempt,
      durationMs: Math.max(0, Date.now() - attemptStartMs),
      errorClass: error.name,
      httpStatus: error instanceof KashierApiError ? error.httpStatus : undefined,
      error,
    };
    emitTelemetry(this.#config.onError, errorEvent);
  }
}
