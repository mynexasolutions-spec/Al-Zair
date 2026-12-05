import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  fetchRazorpayPayment,
  verifyCheckoutSignature,
} from '@/lib/razorpay';
import { incrementCouponUsage, markOrderPaid } from '@/lib/order-record';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type RequestBody = {
  razorpay_order_id?: unknown;
  razorpay_payment_id?: unknown;
  razorpay_signature?: unknown;
};

function requiredString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as RequestBody;
    const razorpayOrderId = requiredString(body.razorpay_order_id);
    const razorpayPaymentId = requiredString(body.razorpay_payment_id);
    const razorpaySignature = requiredString(body.razorpay_signature);

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return NextResponse.json(
        { success: false, message: 'Incomplete Razorpay payment response.' },
        { status: 400 }
      );
    }

    const { data: order, error: lookupError } = await supabaseAdmin
      .from('orders')
      .select('*')
      .eq('razorpay_order_id', razorpayOrderId)
      .maybeSingle();

    if (lookupError) {
      throw new Error(`Unable to find payment order: ${lookupError.message}`);
    }
    if (!order) {
      return NextResponse.json(
        { success: false, message: 'Payment order was not found.' },
        { status: 404 }
      );
    }

    if (!verifyCheckoutSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature)) {
      return NextResponse.json(
        { success: false, message: 'Payment signature verification failed.' },
        { status: 400 }
      );
    }

    const payment = await fetchRazorpayPayment(razorpayPaymentId);
    const expectedAmount = Math.round(Number(order.total_amount) * 100);
    if (
      payment.order_id !== razorpayOrderId ||
      payment.amount !== expectedAmount ||
      payment.status !== 'captured'
    ) {
      return NextResponse.json(
        { success: false, message: 'Payment is not captured for the expected order amount.' },
        { status: 400 }
      );
    }

    const result = await markOrderPaid(razorpayOrderId, razorpayPaymentId, razorpaySignature);
    if (result.transitioned) {
      await incrementCouponUsage(result.order.coupon_code);
    }

    return NextResponse.json({ success: true, data: result.order });
  } catch (error: unknown) {
    console.error('[payments/razorpay/verify] failed', error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Unable to verify payment.' },
      { status: 500 }
    );
  }
}
