import { createHmac, timingSafeEqual } from 'crypto';

type RazorpayRequestBody = Record<string, unknown>;

export type RazorpayOrder = {
  id: string;
  entity: 'order';
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: string;
};

export type RazorpayPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
};

type RazorpayConfig = {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
};

function getRazorpayConfig(): RazorpayConfig {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

  if (!keyId || !keySecret || !webhookSecret) {
    throw new Error(
      'Missing Razorpay server configuration. Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET.'
    );
  }

  return { keyId, keySecret, webhookSecret };
}

async function razorpayRequest<T>(
  path: string,
  method: 'GET' | 'POST',
  body: RazorpayRequestBody | undefined
): Promise<T> {
  const { keyId, keySecret } = getRazorpayConfig();
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const responseText = await response.text();

  let responseBody: unknown = {};
  try {
    responseBody = responseText ? JSON.parse(responseText) : {};
  } catch {
    responseBody = { raw: responseText };
  }

  if (!response.ok) {
    console.error('[razorpay] API request failed', {
      method,
      path,
      status: response.status,
      response: responseBody,
    });
    throw new Error(`Razorpay API request failed with status ${response.status}.`);
  }

  return responseBody as T;
}

export function getRazorpayPublicKey(): string {
  const publicKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  if (!publicKey) {
    throw new Error('Missing NEXT_PUBLIC_RAZORPAY_KEY_ID configuration.');
  }
  return publicKey;
}

export function createRazorpayOrder(amountPaise: number, receipt: string): Promise<RazorpayOrder> {
  return razorpayRequest<RazorpayOrder>('/orders', 'POST', {
    amount: amountPaise,
    currency: 'INR',
    receipt,
  });
}

export function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  return razorpayRequest<RazorpayPayment>(`/payments/${encodeURIComponent(paymentId)}`, 'GET', undefined);
}

function signaturesMatch(expected: string, received: string): boolean {
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(received, 'utf8');

  if (expectedBuffer.length !== receivedBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, receivedBuffer);
}

export function verifyCheckoutSignature(
  orderId: string,
  paymentId: string,
  receivedSignature: string
): boolean {
  const { keySecret } = getRazorpayConfig();
  const expectedSignature = createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  return signaturesMatch(expectedSignature, receivedSignature);
}

export function verifyWebhookSignature(rawBody: string, receivedSignature: string): boolean {
  const { webhookSecret } = getRazorpayConfig();
  const expectedSignature = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');

  return signaturesMatch(expectedSignature, receivedSignature);
}
