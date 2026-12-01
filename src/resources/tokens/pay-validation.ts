import { isPlainRecord, KashierConfigError } from '../../core/errors';
import type { ChargeCurrency } from '../../types/common';

const SECURITY_CODE_REGEX = /^\d{3,4}$/;
const POSITIVE_NUMERIC_STRING_REGEX = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

const VALID_CHARGE_CURRENCIES: ReadonlySet<string> = new Set<ChargeCurrency>([
  'EGP',
  'USD',
  'GBP',
  'EUR',
]);

function rejectCcvTokenRecursively(value: unknown, seen: WeakSet<object>): void {
  if (typeof value !== 'object' || value === null || seen.has(value)) {
    return;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      rejectCcvTokenRecursively(item, seen);
    }
    return;
  }
  if (!isPlainRecord(value)) {
    return;
  }
  for (const [key, entryValue] of Object.entries(value)) {
    if (key === 'ccvToken' && entryValue !== undefined) {
      throw new KashierConfigError(
        'Invalid pay-with-token params: "ccvToken" is not supported by Kashier v3; use "securityCode" for CIT (ECOMMERCE) charges.',
      );
    }
    rejectCcvTokenRecursively(entryValue, seen);
  }
}

function requireNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new KashierConfigError(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  return trimmed;
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function validateHttpUrl(value: unknown, fieldName: string): string {
  const trimmed = requireNonEmptyString(value, fieldName);
  if (
    /\s/.test(trimmed) ||
    hasControlChars(trimmed) ||
    !/^https?:\/\//i.test(trimmed) ||
    /^https?:\/\/[/\\]/i.test(trimmed)
  ) {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new KashierConfigError(
      `Invalid ${fieldName}: must be a raw, valid http:// or https:// URL.`,
    );
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.hostname.length === 0
  ) {
    throw new KashierConfigError(`Invalid ${fieldName}: URL protocol must be http: or https:.`);
  }
  return trimmed;
}

function validateInstallments(value: unknown): Record<string, string> {
  if (!isPlainRecord(value)) {
    throw new KashierConfigError(
      'Invalid installments: expected a plain object with either planId or plandId.',
    );
  }
  const hasPlanId = value.planId !== undefined;
  const hasPlandId = value.plandId !== undefined;
  if (hasPlanId && hasPlandId) {
    throw new KashierConfigError(
      'Invalid installments: specify either planId or plandId, never both.',
    );
  }
  if (!hasPlanId && !hasPlandId) {
    throw new KashierConfigError('Invalid installments: must specify either planId or plandId.');
  }
  if (hasPlanId) {
    return { planId: requireNonEmptyString(value.planId, 'installments.planId') };
  }
  return { plandId: requireNonEmptyString(value.plandId, 'installments.plandId') };
}

function validateConnectedAccount(value: unknown): { readonly merchantId: string } {
  if (typeof value === 'string') {
    return { merchantId: requireNonEmptyString(value, 'connectedAccount') };
  }
  if (isPlainRecord(value)) {
    return { merchantId: requireNonEmptyString(value.merchantId, 'connectedAccount.merchantId') };
  }
  throw new KashierConfigError(
    'Invalid connectedAccount: expected a non-empty string MID or { merchantId } object.',
  );
}

function validateReconciliation(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainRecord(value)) {
    throw new KashierConfigError('Invalid reconciliation: expected a plain object.');
  }
  const out: Record<string, unknown> = {};
  if (value.webhookUrl !== undefined) {
    out.webhookUrl = validateHttpUrl(value.webhookUrl, 'reconciliation.webhookUrl');
  }
  if (value.merchantRedirect !== undefined) {
    out.merchantRedirect = validateHttpUrl(
      value.merchantRedirect,
      'reconciliation.merchantRedirect',
    );
  }
  if (value.redirect !== undefined) {
    if (typeof value.redirect !== 'boolean') {
      throw new KashierConfigError('Invalid reconciliation.redirect: must be a boolean.');
    }
    out.redirect = value.redirect;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface SerializedPayWithTokenRequest {
  readonly body: Record<string, unknown>;
  readonly hash: {
    readonly kind: 'order';
    readonly orderReference: string;
    readonly amount: string;
    readonly currency: string;
    readonly customerReference: string;
  };
}

export function serializePayWithTokenRequest(
  params: unknown,
  merchantId: string,
): SerializedPayWithTokenRequest {
  if (!isPlainRecord(params)) {
    throw new KashierConfigError('Invalid pay-with-token params: expected a plain object.');
  }

  rejectCcvTokenRecursively(params, new WeakSet<object>());

  const cardToken = requireNonEmptyString(params.cardToken, 'cardToken');

  if (!isPlainRecord(params.order)) {
    throw new KashierConfigError('Invalid order: expected a plain object.');
  }
  const orderReference = requireNonEmptyString(params.order.reference, 'order.reference');

  if (typeof params.order.amount !== 'string') {
    throw new KashierConfigError(
      'Invalid order.amount: must be a strict positive numeric string (e.g. "20" or "20.00") for exact Kashier-Hash signing.',
    );
  }
  const orderAmount = params.order.amount.trim();
  if (
    orderAmount.length === 0 ||
    !POSITIVE_NUMERIC_STRING_REGEX.test(orderAmount) ||
    !Number.isFinite(Number(orderAmount)) ||
    Number(orderAmount) <= 0
  ) {
    throw new KashierConfigError(
      'Invalid order.amount: must be a strict positive numeric string (e.g. "20" or "20.00").',
    );
  }

  const rawCurrency = params.order.currency;
  if (typeof rawCurrency !== 'string' || !VALID_CHARGE_CURRENCIES.has(rawCurrency)) {
    throw new KashierConfigError(
      "Invalid order.currency: must be one of 'EGP', 'USD', 'GBP', or 'EUR'.",
    );
  }
  const orderCurrency = rawCurrency;

  let orderDescription: string | undefined;
  if (params.order.description !== undefined) {
    orderDescription = requireNonEmptyString(params.order.description, 'order.description');
  }

  if (!isPlainRecord(params.customer)) {
    throw new KashierConfigError('Invalid customer: expected a plain object.');
  }
  const customerReference = requireNonEmptyString(params.customer.reference, 'customer.reference');

  const interactionSource = params.interactionSource;
  let securityCode: string | undefined;
  let agreement: { readonly id: string } | undefined;
  let enable3DS: boolean;
  let installments: Record<string, string> | undefined;

  if (interactionSource === 'ECOMMERCE') {
    if (typeof params.securityCode !== 'string' || !SECURITY_CODE_REGEX.test(params.securityCode)) {
      throw new KashierConfigError(
        'Invalid securityCode: CIT (ECOMMERCE) charges require a 3- or 4-digit securityCode.',
      );
    }
    securityCode = params.securityCode;

    if (params.agreement !== undefined) {
      throw new KashierConfigError(
        'Invalid agreement: agreement is not allowed on CIT (ECOMMERCE) token charges.',
      );
    }

    if (params.enable3DS !== undefined && typeof params.enable3DS !== 'boolean') {
      throw new KashierConfigError('Invalid enable3DS: must be a boolean when provided.');
    }
    enable3DS = params.enable3DS ?? true;

    if (params.installments !== undefined) {
      installments = validateInstallments(params.installments);
    }
  } else if (interactionSource === 'MOTO') {
    if (params.securityCode !== undefined) {
      throw new KashierConfigError(
        'Invalid securityCode: securityCode is not allowed on MIT (MOTO) token charges.',
      );
    }
    if (params.agreement !== undefined) {
      throw new KashierConfigError(
        'Invalid agreement: agreement is not allowed on MIT (MOTO) token charges.',
      );
    }
    if (params.installments !== undefined) {
      throw new KashierConfigError(
        'Invalid installments: installments are not allowed on MIT (MOTO) token charges.',
      );
    }
    if (params.enable3DS !== undefined && params.enable3DS !== false) {
      throw new KashierConfigError(
        'Invalid enable3DS: MIT (MOTO) charges require enable3DS to be false or omitted.',
      );
    }
    enable3DS = false;
  } else if (interactionSource === 'CONTAUTH' || interactionSource === 'RECURRING') {
    if (!isPlainRecord(params.agreement)) {
      throw new KashierConfigError(
        `Invalid agreement: MIT (${interactionSource}) recurring charges require agreement: { id }.`,
      );
    }
    agreement = { id: requireNonEmptyString(params.agreement.id, 'agreement.id') };

    if (params.securityCode !== undefined) {
      throw new KashierConfigError(
        `Invalid securityCode: securityCode is not allowed on MIT (${interactionSource}) recurring charges.`,
      );
    }
    if (params.installments !== undefined) {
      throw new KashierConfigError(
        `Invalid installments: installments are not allowed on MIT (${interactionSource}) recurring charges.`,
      );
    }
    if (params.enable3DS !== undefined && params.enable3DS !== false) {
      throw new KashierConfigError(
        `Invalid enable3DS: MIT (${interactionSource}) recurring charges require enable3DS to be false or omitted.`,
      );
    }
    enable3DS = false;
  } else {
    throw new KashierConfigError(
      "Invalid interactionSource: must be 'ECOMMERCE', 'MOTO', 'CONTAUTH', or 'RECURRING'.",
    );
  }

  let origin: string | undefined;
  if (params.origin !== undefined) {
    origin = requireNonEmptyString(params.origin, 'origin');
  }

  let connectedAccount: { readonly merchantId: string } | undefined;
  if (params.connectedAccount !== undefined) {
    connectedAccount = validateConnectedAccount(params.connectedAccount);
  }

  let reconciliation: Record<string, unknown> | undefined;
  if (params.reconciliation !== undefined) {
    reconciliation = validateReconciliation(params.reconciliation);
  }

  let metaData: Record<string, unknown> | undefined;
  if (params.metaData !== undefined) {
    if (!isPlainRecord(params.metaData)) {
      throw new KashierConfigError('Invalid metaData: expected a plain object when provided.');
    }
    metaData = params.metaData;
  }

  const timestamp =
    params.timestamp !== undefined
      ? requireNonEmptyString(params.timestamp, 'timestamp')
      : new Date().toISOString();

  const cardBody: Record<string, unknown> = {
    cardToken,
    enable3DS,
  };
  if (securityCode !== undefined) {
    cardBody.securityCode = securityCode;
  }
  if (agreement !== undefined) {
    cardBody.agreement = agreement;
  }

  const orderBody: Record<string, unknown> = {
    reference: orderReference,
    amount: orderAmount,
    currency: orderCurrency,
  };
  if (orderDescription !== undefined) {
    orderBody.description = orderDescription;
  }

  const body: Record<string, unknown> = {
    apiOperation: 'PAY',
    merchantId,
    paymentMethod: {
      type: 'CARD',
      card: cardBody,
    },
    order: orderBody,
    customer: {
      reference: customerReference,
    },
    interactionSource,
    timestamp,
  };

  if (installments !== undefined) {
    body.installments = installments;
  }
  if (origin !== undefined) {
    body.origin = origin;
  }
  if (connectedAccount !== undefined) {
    body.connectedAccount = connectedAccount;
  }
  if (reconciliation !== undefined) {
    body.reconciliation = reconciliation;
  }
  if (metaData !== undefined) {
    body.metaData = metaData;
  }

  return {
    body,
    hash: {
      kind: 'order',
      orderReference,
      amount: orderAmount,
      currency: orderCurrency,
      customerReference,
    },
  };
}
