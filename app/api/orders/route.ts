import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createGuestTrackingCredentials } from '@/lib/guest-order-tracking';
import { incrementCouponUsage, insertStoredOrder } from '@/lib/order-record';
import { priceOrder } from '@/lib/order-pricing';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

type RequestBody = Record<string, unknown>;

function textValue(value: unknown, fieldName: string): string {
  const valueText = typeof value === 'string' ? value.trim() : '';
  if (!valueText) {
    throw new Error(`${fieldName} is required.`);
  }
  return valueText;
}

function getSessionUser(): Record<string, unknown> | null {
  const cookieValue = cookies().get('alzair_customer_session')?.value;
  if (!cookieValue) return null;

  try {
    return JSON.parse(cookieValue) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const isAdmin = searchParams.get('admin') === 'true';

    // 1. If Admin request, return all orders from Supabase
    if (isAdmin) {
      const { data, error } = await supabaseAdmin
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, source: 'supabase', data: data || [] });
    }

    // 2. If Customer request, get customer session
    let customerEmail = '';
    let customerId = '';

    try {
      const cookieStore = cookies();
      const sessionCookie = cookieStore.get('alzair_customer_session');
      if (sessionCookie?.value) {
        const user = JSON.parse(sessionCookie.value);
        customerEmail = (user.email || '').toLowerCase();
        customerId = user.id || '';
      }
    } catch {}

    if (!customerEmail) {
      const cookieHeader = req.headers.get('cookie') || '';
      const match = cookieHeader.match(/alzair_customer_session=([^;]+)/);
      if (match && match[1]) {
        try {
          const user = JSON.parse(decodeURIComponent(match[1]));
          customerEmail = (user.email || '').toLowerCase();
          customerId = user.id || '';
        } catch {}
      }
    }

    if (!customerEmail && !customerId) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    // Fetch customer's orders from Supabase
    const { data, error } = await supabaseAdmin
      .from('orders')
      .select('*')
      .or(`customer_email.eq.${customerEmail},customer_id.eq.${customerId}`)
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, source: 'supabase', data: data || [] });
  } catch (err: any) {
    return NextResponse.json({ success: false, message: err?.message || 'Error fetching orders' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as RequestBody;
    const user = getSessionUser();
    const pricedOrder = await priceOrder(body.items, body.couponCode);
    const rawPaymentMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.toLowerCase() : 'cod';

    if (rawPaymentMethod !== 'cod') {
      return NextResponse.json(
        { success: false, message: 'Online payments must be completed through Razorpay Checkout.' },
        { status: 400 }
      );
    }

    const customerName = textValue(body.customerName || user?.fullName, 'Full name');
    const customerEmail = textValue(body.customerEmail || user?.email || 'guest@alzair.com', 'Email');
    const customerPhone = textValue(body.customerPhone || user?.phone, 'Phone number');
    const shippingAddress = textValue(body.shippingAddress || user?.address, 'Shipping address');
    const city = textValue(body.city || user?.city, 'City');
    const state = textValue(body.state || user?.state, 'State');
    const postalCode = textValue(body.postalCode || user?.postalCode, 'PIN code');
    const guestTracking = user ? null : createGuestTrackingCredentials();

    const order = await insertStoredOrder({
      customer_id: user && isUuid(user.id) ? user.id : null,
      customer_name: customerName,
      customer_email: customerEmail.toLowerCase(),
      customer_phone: customerPhone,
      shipping_address: shippingAddress,
      city,
      postal_code: postalCode,
      state,
      total_amount: pricedOrder.total,
      payment_status: 'pending',
      order_status: 'processing',
      payment_method: 'cod',
      coupon_code: pricedOrder.couponCode,
      razorpay_order_id: null,
      razorpay_payment_id: null,
      razorpay_signature: null,
      guest_tracking_token_hash: guestTracking?.tokenHash || null,
      items: pricedOrder.items,
      notes: typeof body.notes === 'string' ? body.notes.trim() : '',
    });

    await incrementCouponUsage(pricedOrder.couponCode);

    return NextResponse.json({
      success: true,
      message: 'Order placed successfully!',
      data: order,
      guestTrackingToken: guestTracking?.token || null,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to place order' },
      { status: 500 }
    );
  }
}
