import { NextResponse } from 'next/server';
import { createShiprocketOrder, ShiprocketOrderInput } from '@/lib/shiprocket';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

type OrderRow = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: string;
  city: string;
  postal_code: string;
  state: string;
  total_amount: number;
  payment_status: string;
  payment_method: string;
  items: unknown;
  notes: string | null;
  created_at: string;
  shiprocket_order_id: string | null;
  shiprocket_shipment_id: string | null;
};

function getOrderReference(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const value = (body as Record<string, unknown>).id || (body as Record<string, unknown>).orderId;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function toShiprocketItems(items: unknown): ShiprocketOrderInput['items'] {
  if (!Array.isArray(items)) return [];

  return items.map((item, index) => {
    const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    return {
      id: String(record.id || record.productId || `item-${index + 1}`),
      name: String(record.name || 'Product'),
      price: Number(record.price) || 0,
      quantity: Math.max(1, Number(record.quantity) || 1),
    };
  });
}

function toShiprocketInput(order: OrderRow): ShiprocketOrderInput {
  return {
    orderNumber: order.order_number,
    createdAt: order.created_at,
    customerName: order.customer_name,
    customerEmail: order.customer_email,
    customerPhone: order.customer_phone,
    shippingAddress: order.shipping_address,
    city: order.city,
    postalCode: order.postal_code,
    state: order.state,
    totalAmount: Number(order.total_amount) || 0,
    paymentMethod: order.payment_method,
    notes: order.notes,
    items: toShiprocketItems(order.items),
  };
}

export async function POST(req: Request) {
  try {
    const orderReference = getOrderReference(await req.json());
    if (!orderReference) {
      return NextResponse.json({ success: false, error: 'Order ID is required.' }, { status: 400 });
    }

    const lookup = supabaseAdmin.from('orders').select('*');
    const { data: order, error: lookupError } = await (isUuid(orderReference)
      ? lookup.eq('id', orderReference).maybeSingle()
      : lookup.eq('order_number', orderReference).maybeSingle());

    if (lookupError) {
      return NextResponse.json({ success: false, error: lookupError.message }, { status: 500 });
    }
    if (!order) {
      return NextResponse.json({ success: false, error: 'Order was not found.' }, { status: 404 });
    }

    const currentOrder = order as OrderRow;
    if (currentOrder.shiprocket_order_id) {
      return NextResponse.json(
        { success: false, error: 'This order has already been sent to Shiprocket.', data: currentOrder },
        { status: 409 }
      );
    }

    if (currentOrder.payment_method !== 'cod' && currentOrder.payment_status !== 'paid') {
      return NextResponse.json(
        { success: false, error: 'Prepaid orders must be paid before sending them to Shiprocket.' },
        { status: 400 }
      );
    }

    const shiprocketOrder = await createShiprocketOrder(toShiprocketInput(currentOrder));
    const { data: updatedOrder, error: updateError } = await supabaseAdmin
      .from('orders')
      .update({
        shiprocket_order_id: shiprocketOrder.orderId,
        shiprocket_shipment_id: shiprocketOrder.shipmentId,
        shipping_partner: 'Shiprocket',
        updated_at: new Date().toISOString(),
      })
      .eq('id', currentOrder.id)
      .select('*')
      .single();

    if (updateError) {
      console.error('[shiprocket] local order update failed after remote creation', {
        orderId: currentOrder.id,
        error: updateError.message,
      });
      return NextResponse.json(
        {
          success: false,
          error: 'Shiprocket created the order, but the local order could not be updated. Check Shiprocket before retrying.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, data: updatedOrder });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to send order to Shiprocket.' },
      { status: 502 }
    );
  }
}
