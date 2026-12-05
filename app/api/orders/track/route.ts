import { NextResponse } from 'next/server';
import { hashGuestTrackingToken } from '@/lib/guest-order-tracking';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function cleanQueryValue(value: string | null): string {
  return value?.trim() || '';
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const orderNumber = cleanQueryValue(searchParams.get('order')).toUpperCase();
    const token = cleanQueryValue(searchParams.get('token'));

    if (!/^ALZ-[A-Z0-9-]{4,32}$/.test(orderNumber) || !/^[A-Za-z0-9_-]{40,128}$/.test(token)) {
      return NextResponse.json(
        { success: false, message: 'This order tracking link is invalid.' },
        { status: 400 }
      );
    }

    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .select(
        'id, order_number, customer_name, shipping_address, city, state, postal_code, total_amount, payment_status, order_status, payment_method, tracking_url, shipping_partner, shiprocket_awb_code, created_at, updated_at'
      )
      .eq('order_number', orderNumber)
      .eq('guest_tracking_token_hash', hashGuestTrackingToken(token))
      .maybeSingle();

    if (orderError) {
      throw new Error(`Unable to load order tracking details: ${orderError.message}`);
    }

    if (!order) {
      return NextResponse.json(
        { success: false, message: 'Order not found or this tracking link has expired.' },
        { status: 404 }
      );
    }

    const { data: items, error: itemsError } = await supabaseAdmin
      .from('order_items')
      .select('id, product_id, product_name, product_image, price, quantity, weight, total_price')
      .eq('order_id', order.id)
      .order('created_at', { ascending: true });

    if (itemsError) {
      throw new Error(`Unable to load order items: ${itemsError.message}`);
    }

    return NextResponse.json({
      success: true,
      data: {
        ...order,
        items: items || [],
      },
    });
  } catch (error: unknown) {
    console.error('[orders/track] failed', error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Unable to load order tracking.' },
      { status: 500 }
    );
  }
}
