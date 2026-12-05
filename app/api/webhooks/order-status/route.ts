import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type UnknownRecord = Record<string, unknown>;
type OrderStatus = 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

type OrderRow = {
  id: string;
  order_number: string;
  order_status: OrderStatus;
  shiprocket_order_id: string | null;
  shiprocket_shipment_id: string | null;
  shiprocket_awb_code: string | null;
};

const statusMap: Record<string, OrderStatus | null> = {
  CANCELLED: 'cancelled',
  CANCELED: 'cancelled',
  DELIVERED: 'delivered',
  'IN TRANSIT': 'shipped',
  'OUT FOR DELIVERY': 'shipped',
  'OUT FOR PICKUP': 'processing',
  PICKED: 'shipped',
  'PICKED UP': 'shipped',
  PROCESSING: 'processing',
  SHIPPED: 'shipped',
};

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : {};
}

function asText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function tokensMatch(receivedToken: string, expectedToken: string): boolean {
  const received = Buffer.from(receivedToken);
  const expected = Buffer.from(expectedToken);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function normalizeStatus(value: string): string {
  return value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
}

function mapStatus(payload: UnknownRecord): OrderStatus | null {
  const currentStatus = normalizeStatus(asText(payload.current_status));
  const shipmentStatus = normalizeStatus(asText(payload.shipment_status));
  return statusMap[currentStatus] || statusMap[shipmentStatus] || null;
}

function statusRank(status: OrderStatus): number {
  return {
    pending: 0,
    processing: 1,
    shipped: 2,
    delivered: 3,
    cancelled: 4,
  }[status];
}

function shouldApplyStatus(currentStatus: OrderStatus, nextStatus: OrderStatus): boolean {
  if (currentStatus === 'delivered') return nextStatus === 'delivered';
  if (currentStatus === 'cancelled') return nextStatus === 'cancelled';
  return statusRank(nextStatus) >= statusRank(currentStatus);
}

async function findOrder(payload: UnknownRecord): Promise<OrderRow | null> {
  const candidates: Array<{ column: keyof OrderRow; value: string }> = [];
  const merchantOrderId = asText(payload.order_id);
  const shiprocketOrderId = asText(payload.sr_order_id);
  const shipmentId = asText(payload.shipment_id);
  const awbCode = asText(payload.awb);

  if (merchantOrderId) candidates.push({ column: 'order_number', value: merchantOrderId });
  if (shiprocketOrderId) candidates.push({ column: 'shiprocket_order_id', value: shiprocketOrderId });
  if (shipmentId) candidates.push({ column: 'shiprocket_shipment_id', value: shipmentId });
  if (awbCode) candidates.push({ column: 'shiprocket_awb_code', value: awbCode });

  for (const candidate of candidates) {
    const { data, error } = await supabaseAdmin
      .from('orders')
      .select('id, order_number, order_status, shiprocket_order_id, shiprocket_shipment_id, shiprocket_awb_code')
      .eq(candidate.column, candidate.value)
      .maybeSingle();

    if (error) throw new Error(`Unable to find the Shiprocket order: ${error.message}`);
    if (data) return data as OrderRow;
  }

  return null;
}

export async function POST(req: Request) {
  const expectedToken = process.env.SHIPROCKET_WEBHOOK_SECRET?.trim();
  if (!expectedToken) {
    console.error('[webhooks/order-status] SHIPROCKET_WEBHOOK_SECRET is not configured');
    return NextResponse.json({ success: false, message: 'Webhook is not configured.' }, { status: 500 });
  }

  const receivedToken = req.headers.get('x-api-key')?.trim() || '';
  if (!receivedToken || !tokensMatch(receivedToken, expectedToken)) {
    return NextResponse.json({ success: false, message: 'Invalid webhook token.' }, { status: 401 });
  }

  try {
    const payload = asRecord(await req.json());
    const order = await findOrder(payload);

    if (!order) {
      return NextResponse.json({ success: true, received: true, ignored: true });
    }

    const nextStatus = mapStatus(payload);
    const awbCode = asText(payload.awb) || order.shiprocket_awb_code;
    const updates: Record<string, string> = {
      shipping_partner: 'Shiprocket',
      updated_at: new Date().toISOString(),
    };

    if (awbCode) {
      updates.shiprocket_awb_code = awbCode;
      updates.tracking_url = `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`;
    }

    if (nextStatus && shouldApplyStatus(order.order_status, nextStatus)) {
      updates.order_status = nextStatus;
    }

    const { data: updatedOrder, error: updateError } = await supabaseAdmin
      .from('orders')
      .update(updates)
      .eq('id', order.id)
      .select('id, order_number, order_status, shipping_partner, shiprocket_awb_code, tracking_url, updated_at')
      .single();

    if (updateError) {
      throw new Error(`Unable to update the order from Shiprocket: ${updateError.message}`);
    }

    return NextResponse.json({ success: true, received: true, data: updatedOrder });
  } catch (error: unknown) {
    console.error('[webhooks/order-status] failed', error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Webhook processing failed.' },
      { status: 500 }
    );
  }
}
