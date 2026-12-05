import { NextResponse } from 'next/server';
import { assignShiprocketAwb, requestShiprocketPickup } from '@/lib/shiprocket';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

type OrderRow = {
  id: string;
  payment_status: string;
  payment_method: string;
  order_status: string;
  shiprocket_shipment_id: string | null;
  shiprocket_awb_code: string | null;
};

function getOrderReference(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const value = (body as Record<string, unknown>).id || (body as Record<string, unknown>).orderId;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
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
    if (!currentOrder.shiprocket_shipment_id) {
      return NextResponse.json(
        { success: false, error: 'Send the order to Shiprocket before booking a pickup.' },
        { status: 400 }
      );
    }
    if (currentOrder.payment_method !== 'cod' && currentOrder.payment_status !== 'paid') {
      return NextResponse.json(
        { success: false, error: 'Prepaid orders must be paid before booking a pickup.' },
        { status: 400 }
      );
    }
    if (currentOrder.order_status === 'shipped' && currentOrder.shiprocket_awb_code) {
      return NextResponse.json(
        { success: false, error: 'This order has already been booked for pickup.', data: currentOrder },
        { status: 409 }
      );
    }

    let awbCode = currentOrder.shiprocket_awb_code;
    if (!awbCode) {
      const awb = await assignShiprocketAwb(currentOrder.shiprocket_shipment_id);
      awbCode = awb.awbCode;

      const { error: awbUpdateError } = await supabaseAdmin
        .from('orders')
        .update({
          shiprocket_awb_code: awbCode,
          shipping_partner: 'Shiprocket',
          updated_at: new Date().toISOString(),
        })
        .eq('id', currentOrder.id);

      if (awbUpdateError) {
        throw new Error(`AWB was assigned by Shiprocket, but it could not be saved locally: ${awbUpdateError.message}`);
      }
    }

    await requestShiprocketPickup(currentOrder.shiprocket_shipment_id);

    const { data: updatedOrder, error: updateError } = await supabaseAdmin
      .from('orders')
      .update({
        shiprocket_awb_code: awbCode,
        shipping_partner: 'Shiprocket',
        tracking_url: `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`,
        order_status: 'shipped',
        updated_at: new Date().toISOString(),
      })
      .eq('id', currentOrder.id)
      .select('*')
      .single();

    if (updateError) {
      throw new Error(`Pickup was requested, but the local order could not be updated: ${updateError.message}`);
    }

    return NextResponse.json({ success: true, data: updatedOrder });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Failed to book Shiprocket pickup.' },
      { status: 502 }
    );
  }
}
