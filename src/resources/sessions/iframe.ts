import { isPlainRecord } from '../../core/errors';
import type { SessionRedirectMethod } from './types';

/**
 * Trusted origin for Kashier Hosted Checkout iframe `postMessage` events.
 *
 * Always verify `event.origin === KASHIER_CHECKOUT_ORIGIN` before accepting
 * any iframe message.
 *
 * @remarks
 * Security warning: Never treat client-side `paymentSuccess` `postMessage` events
 * as authoritative settlement. Always confirm payment status server-side via
 * webhook verification or `client.sessions.getStatus(sessionId)`.
 */
export const KASHIER_CHECKOUT_ORIGIN = 'https://payments.kashier.io';

/**
 * Payload parameters for the `urlRedirection` iframe `postMessage` event.
 */
export interface KashierIframeUrlRedirectionParams {
  readonly redirectUrl: string;
  readonly redirectMethod?: SessionRedirectMethod | (string & {}) | undefined;
}

/**
 * Payload parameters for the `merchantStoreRedirect` iframe `postMessage` event.
 */
export interface KashierIframeMerchantStoreRedirectParams {
  readonly redirectUrl?: string | undefined;
  readonly status?: 'SUCCESS' | 'SERVER_ERROR' | 'INVALID_REQUEST' | (string & {}) | undefined;
  readonly response?: Readonly<Record<string, unknown>> | undefined;
  readonly [key: string]: unknown;
}

/**
 * Discriminated union of raw Hosted Checkout iframe `postMessage` events.
 *
 * @remarks
 * Security warning: Never treat client-side `paymentSuccess` `postMessage` events
 * as authoritative settlement. Always confirm settlement server-side via webhook
 * or `client.sessions.getStatus(sessionId)`.
 */
export type KashierRawIframeMessage =
  | {
      readonly message: 'contentLoaded';
      readonly params?: null | undefined;
    }
  | {
      readonly message: 'paymentSuccess';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'urlRedirection';
      readonly params: KashierIframeUrlRedirectionParams;
    }
  | {
      readonly message: 'closeIframe';
      readonly params?: null | undefined;
    }
  | {
      readonly message: 'success';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'failure';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'merchantStoreRedirect';
      readonly params: KashierIframeMerchantStoreRedirectParams;
    };

/**
 * Discriminated union of checkout-script wrapper iframe `postMessage` events.
 *
 * @remarks
 * Security warning: Never treat client-side `paymentSuccess` `postMessage` events
 * as authoritative settlement. Always confirm settlement server-side via webhook
 * or `client.sessions.getStatus(sessionId)`.
 */
export type KashierScriptIframeMessage =
  | {
      readonly message: 'iframeLoaded';
      readonly params?: unknown;
    }
  | {
      readonly message: 'paymentSuccess';
      readonly params?: Readonly<Record<string, unknown>> | null | undefined;
    }
  | {
      readonly message: 'iframeHide';
      readonly params?: unknown;
    }
  | {
      readonly message: 'urlRedirection';
      readonly params: KashierIframeUrlRedirectionParams;
    };

/**
 * Combined discriminated union of all 9 Kashier Hosted Checkout iframe `postMessage` events.
 *
 * @remarks
 * Security warning: Always verify `event.origin === KASHIER_CHECKOUT_ORIGIN` before
 * narrowing with `isKashierIframeMessage(event.data)`. Never treat client-side
 * `paymentSuccess` `postMessage` events as authoritative settlement; confirm
 * server-side via webhook or `client.sessions.getStatus(sessionId)`.
 */
export type KashierIframeMessage = KashierRawIframeMessage | KashierScriptIframeMessage;

/**
 * Runtime type guard narrowing an untrusted `postMessage` payload to `KashierIframeMessage`.
 * Never throws and has zero DOM or Node.js dependencies.
 *
 * @remarks
 * Security warning: Always verify `event.origin === KASHIER_CHECKOUT_ORIGIN` before
 * acting on any message, and never treat client-side `paymentSuccess` `postMessage`
 * events as authoritative settlement. Confirm payment state server-side via webhook
 * or `client.sessions.getStatus(sessionId)`.
 */
export function isKashierIframeMessage(data: unknown): data is KashierIframeMessage {
  if (!isPlainRecord(data)) {
    return false;
  }

  const message = data.message;
  if (typeof message !== 'string') {
    return false;
  }

  switch (message) {
    case 'contentLoaded':
    case 'closeIframe':
      return data.params === undefined || data.params === null;
    case 'paymentSuccess':
    case 'success':
    case 'failure':
      return data.params === undefined || data.params === null || isPlainRecord(data.params);
    case 'urlRedirection':
      return isPlainRecord(data.params) && typeof data.params.redirectUrl === 'string';
    case 'merchantStoreRedirect':
      return isPlainRecord(data.params);
    case 'iframeLoaded':
    case 'iframeHide':
      return true;
    default:
      return false;
  }
}
