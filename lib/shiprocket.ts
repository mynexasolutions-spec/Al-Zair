type ShiprocketRequestBody = Record<string, unknown>;

type ShiprocketConfig = {
  email: string;
  password: string;
  pickupLocation: string;
  channelId: number | null;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  weightKg: number;
};

type ShiprocketTokenResponse = {
  token?: string;
};

export type ShiprocketOrderInput = {
  orderNumber: string;
  createdAt: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  shippingAddress: string;
  city: string;
  postalCode: string;
  state: string;
  totalAmount: number;
  paymentMethod: string;
  notes: string | null;
  items: Array<{
    id: string;
    name: string;
    price: number;
    quantity: number;
  }>;
};

export type ShiprocketCreatedOrder = {
  orderId: string;
  shipmentId: string;
};

export type ShiprocketAwb = {
  awbCode: string;
  courierName: string | null;
};

const SHIPROCKET_API_URL = 'https://apiv2.shiprocket.in/v1/external';
const TOKEN_CACHE_MS = 9 * 24 * 60 * 60 * 1000;

let tokenCache: { token: string; expiresAt: number } | null = null;

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing Shiprocket server configuration: ${name}.`);
  }
  return value;
}

function getPositiveNumber(name: string): number {
  const value = Number(getRequiredEnv(name));
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Shiprocket configuration ${name} must be a positive number.`);
  }
  return value;
}

function getShiprocketConfig(): ShiprocketConfig {
  const rawChannelId = process.env.SHIPROCKET_CHANNEL_ID?.trim() || '';
  const channelId = rawChannelId ? Number(rawChannelId) : null;

  if (channelId !== null && (!Number.isInteger(channelId) || channelId <= 0)) {
    throw new Error('Shiprocket configuration SHIPROCKET_CHANNEL_ID must be a positive integer.');
  }

  return {
    email: getRequiredEnv('SHIPROCKET_EMAIL'),
    password: getRequiredEnv('SHIPROCKET_PASSWORD'),
    pickupLocation: getRequiredEnv('SHIPROCKET_PICKUP_LOCATION'),
    channelId,
    lengthCm: getPositiveNumber('SHIPROCKET_DEFAULT_LENGTH_CM'),
    breadthCm: getPositiveNumber('SHIPROCKET_DEFAULT_BREADTH_CM'),
    heightCm: getPositiveNumber('SHIPROCKET_DEFAULT_HEIGHT_CM'),
    weightKg: getPositiveNumber('SHIPROCKET_DEFAULT_WEIGHT_KG'),
  };
}

async function readResponseBody(response: Response): Promise<unknown> {
  const responseText = await response.text();
  if (!responseText) return {};

  try {
    return JSON.parse(responseText) as unknown;
  } catch {
    return { raw: responseText };
  }
}

function getMessage(body: unknown): string {
  if (!body || typeof body !== 'object') return 'Unknown Shiprocket error.';

  const record = body as Record<string, unknown>;
  const message = record.message || record.msg || record.error;
  return typeof message === 'string' ? message : 'Unknown Shiprocket error.';
}

async function login(): Promise<string> {
  const { email, password } = getShiprocketConfig();
  const response = await fetch(`${SHIPROCKET_API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = (await readResponseBody(response)) as ShiprocketTokenResponse;

  if (!response.ok || !body.token) {
    throw new Error(`Shiprocket authentication failed (${response.status}): ${getMessage(body)}`);
  }

  tokenCache = { token: body.token, expiresAt: Date.now() + TOKEN_CACHE_MS };
  return body.token;
}

async function getToken(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now()) {
    return tokenCache.token;
  }

  return login();
}

async function shiprocketRequest<T>(
  path: string,
  method: 'GET' | 'POST',
  body: ShiprocketRequestBody | undefined,
  retryAfterUnauthorized = true
): Promise<T> {
  const token = await getToken();
  const response = await fetch(`${SHIPROCKET_API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const responseBody = await readResponseBody(response);

  if (response.status === 401 && retryAfterUnauthorized) {
    tokenCache = null;
    return shiprocketRequest<T>(path, method, body, false);
  }

  if (!response.ok) {
    console.error('[shiprocket] API request failed', {
      method,
      path,
      status: response.status,
      message: getMessage(responseBody),
    });
    throw new Error(`Shiprocket API request failed (${response.status}): ${getMessage(responseBody)}`);
  }

  return responseBody as T;
}

function splitCustomerName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || 'Customer',
    lastName: parts.slice(1).join(' '),
  };
}

function normalizeIndianPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const normalized = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;

  if (!/^\d{10}$/.test(normalized)) {
    throw new Error('Shiprocket requires a valid 10-digit Indian customer phone number.');
  }

  return normalized;
}

function getResponseValue(body: unknown, paths: string[][]): unknown {
  for (const path of paths) {
    let current: unknown = body;
    for (const key of path) {
      if (!current || typeof current !== 'object') {
        current = undefined;
        break;
      }
      current = (current as Record<string, unknown>)[key];
    }
    if (current !== undefined && current !== null && current !== '') return current;
  }
  return undefined;
}

function getStringResponseValue(body: unknown, paths: string[][]): string | null {
  const value = getResponseValue(body, paths);
  return value === undefined || value === null ? null : String(value);
}

function getNumberResponseValue(body: unknown, paths: string[][], label: string): string {
  const value = getStringResponseValue(body, paths);
  if (!value) {
    throw new Error(`Shiprocket did not return a ${label}.`);
  }
  return value;
}

export async function createShiprocketOrder(order: ShiprocketOrderInput): Promise<ShiprocketCreatedOrder> {
  const config = getShiprocketConfig();
  const { firstName, lastName } = splitCustomerName(order.customerName);
  const phone = normalizeIndianPhone(order.customerPhone);

  if (order.items.length === 0) {
    throw new Error('Shiprocket cannot create an order without order items.');
  }

  const itemSubtotal = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const shippingCharges = Math.max(0, order.totalAmount - itemSubtotal);
  const totalDiscount = Math.max(0, itemSubtotal + shippingCharges - order.totalAmount);

  const payload: ShiprocketRequestBody = {
    order_id: order.orderNumber,
    order_date: new Date(order.createdAt).toISOString().slice(0, 10),
    pickup_location: config.pickupLocation,
    billing_customer_name: firstName,
    billing_last_name: lastName,
    billing_address: order.shippingAddress,
    billing_address_2: '',
    billing_city: order.city,
    billing_pincode: order.postalCode,
    billing_state: order.state,
    billing_country: 'India',
    billing_email: order.customerEmail,
    billing_phone: phone,
    shipping_is_billing: true,
    order_items: order.items.map((item) => ({
      name: item.name,
      sku: item.id || order.orderNumber,
      units: item.quantity,
      selling_price: item.price,
      discount: 0,
      tax: 0,
      hsn: '',
    })),
    payment_method: order.paymentMethod.toLowerCase() === 'cod' ? 'COD' : 'Prepaid',
    sub_total: itemSubtotal,
    length: config.lengthCm,
    breadth: config.breadthCm,
    height: config.heightCm,
    weight: config.weightKg,
    shipping_charges: shippingCharges,
    giftwrap_charges: 0,
    transaction_charges: 0,
    total_discount: totalDiscount,
    comment: order.notes || '',
  };

  if (config.channelId !== null) {
    payload.channel_id = config.channelId;
  }

  const response = await shiprocketRequest<unknown>('/orders/create/adhoc', 'POST', payload);
  return {
    orderId: getNumberResponseValue(response, [['order_id'], ['response', 'order_id']], 'order id'),
    shipmentId: getNumberResponseValue(response, [['shipment_id'], ['response', 'shipment_id']], 'shipment id'),
  };
}

export async function assignShiprocketAwb(shipmentId: string): Promise<ShiprocketAwb> {
  const numericShipmentId = Number(shipmentId);
  if (!Number.isInteger(numericShipmentId) || numericShipmentId <= 0) {
    throw new Error('Shiprocket shipment id is invalid.');
  }

  const response = await shiprocketRequest<unknown>('/courier/assign/awb', 'POST', {
    shipment_id: numericShipmentId,
  });

  return {
    awbCode: getNumberResponseValue(
      response,
      [
        ['awb_code'],
        ['response', 'data', 'awb_code'],
        ['response', 'awb_code'],
        ['data', 'awb_code'],
      ],
      'AWB code'
    ),
    courierName: getStringResponseValue(response, [
      ['courier_name'],
      ['response', 'data', 'courier_name'],
      ['response', 'courier_name'],
      ['data', 'courier_name'],
    ]),
  };
}

export async function requestShiprocketPickup(shipmentId: string): Promise<void> {
  const numericShipmentId = Number(shipmentId);
  if (!Number.isInteger(numericShipmentId) || numericShipmentId <= 0) {
    throw new Error('Shiprocket shipment id is invalid.');
  }

  await shiprocketRequest<unknown>('/courier/generate/pickup', 'POST', {
    shipment_id: [numericShipmentId],
  });
}
