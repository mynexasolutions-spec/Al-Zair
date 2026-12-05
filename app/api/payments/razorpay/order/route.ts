import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createGuestTrackingCredentials } from '@/lib/guest-order-tracking';
import { createRazorpayOrder, getRazorpayPublicKey } from '@/lib/razorpay';
import { priceOrder } from '@/lib/order-pricing';
import { createOrderNumber, insertStoredOrder } from '@/lib/order-record';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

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

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as RequestBody;
    const user = getSessionUser();
    const pricedOrder = await priceOrder(body.items, body.couponCode);
    const totalPaise = Math.round(pricedOrder.total * 100);

    if (totalPaise < 100) {
      return NextResponse.json(
        { success: false, message: 'Payment amount must be at least ₹1.' },
        { status: 400 }
      );
    }

    const customerName = textValue(body.customerName, 'Full name');
    const customerEmail = textValue(body.customerEmail || user?.email, 'Email');
    const customerPhone = textValue(body.customerPhone, 'Phone number');
    const shippingAddress = textValue(body.shippingAddress, 'Shipping address');
    const city = textValue(body.city, 'City');
    const state = textValue(body.state, 'State');
    const postalCode = textValue(body.postalCode, 'PIN code');
    const orderNumber = createOrderNumber();
    const customerId = user && isUuid(user.id) ? user.id : null;
    const guestTracking = user ? null : createGuestTrackingCredentials();
    const razorpayOrder = await createRazorpayOrder(totalPaise, orderNumber);

    if (razorpayOrder.amount !== totalPaise || razorpayOrder.currency !== 'INR') {
      throw new Error('Razorpay returned an unexpected order amount.');
    }

    const order = await insertStoredOrder({
      orderNumber,
      customer_id: customerId,
      customer_name: customerName,
      customer_email: customerEmail.toLowerCase(),
      customer_phone: customerPhone,
      shipping_address: shippingAddress,
      city,
      postal_code: postalCode,
      state,
      total_amount: pricedOrder.total,
      payment_status: 'pending',
      order_status: 'pending',
      payment_method: 'online',
      coupon_code: pricedOrder.couponCode,
      razorpay_order_id: razorpayOrder.id,
      razorpay_payment_id: null,
      razorpay_signature: null,
      guest_tracking_token_hash: guestTracking?.tokenHash || null,
      items: pricedOrder.items,
      notes: typeof body.notes === 'string' ? body.notes.trim() : '',
    });

    return NextResponse.json({
      success: true,
      data: {
        key: getRazorpayPublicKey(),
        order: razorpayOrder,
        localOrder: order,
        guestTrackingToken: guestTracking?.token || null,
        subtotal: pricedOrder.subtotal,
        discount: pricedOrder.discount,
        total: pricedOrder.total,
      },
    });
  } catch (error: unknown) {
    console.error('[payments/razorpay/order] failed', error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Unable to start payment.' },
      { status: 500 }
    );
  }
}
