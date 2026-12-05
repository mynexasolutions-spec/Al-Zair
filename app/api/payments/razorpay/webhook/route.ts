import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { incrementCouponUsage, markOrderPaid } from '@/lib/order-record';
import { verifyWebhookSignature } from '@/lib/razorpay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type UnknownRecord = Record<string, unknown>;

function recordValue(value: unknown): UnknownRecord {
  return value && typeof value === 'object' ? (value as UnknownRecord) : {};
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-razorpay-signature');

  try {
    if (!signature || !verifyWebhookSignature(rawBody, signature)) {
      return NextResponse.json({ success: false, message: 'Invalid webhook signature.' }, { status: 400 });
    }

    const payload = recordValue(JSON.parse(rawBody));
    const event = typeof payload.event === 'string' ? payload.event : '';
    const payloadData = recordValue(payload.payload);
    const payment = recordValue(recordValue(payloadData.payment).entity);
    const razorpayOrder = recordValue(recordValue(payloadData.order).entity);
    const razorpayOrderId =
      (typeof payment.order_id === 'string' && payment.order_id) ||
      (typeof razorpayOrder.id === 'string' && razorpayOrder.id) ||
      '';

    if (!razorpayOrderId) {
      return NextResponse.json({ success: true, ignored: true });
    }

    if (event === 'payment.captured' || event === 'order.paid') {
      const { data: order, error: lookupError } = await supabaseAdmin
        .from('orders')
        .select('id, total_amount')
        .eq('razorpay_order_id', razorpayOrderId)
        .maybeSingle();

      if (lookupError) {
        throw new Error(`Unable to find webhook order: ${lookupError.message}`);
      }
      if (!order) {
        return NextResponse.json({ success: true, ignored: true });
      }

      const providerAmount = Number(payment.amount || razorpayOrder.amount_paid || 0);
      const expectedAmount = Math.round(Number(order.total_amount) * 100);
      if (providerAmount > 0 && providerAmount !== expectedAmount) {
        return NextResponse.json({ success: false, message: 'Webhook amount mismatch.' }, { status: 400 });
      }

      const paymentId = typeof payment.id === 'string' ? payment.id : null;
      const result = await markOrderPaid(razorpayOrderId, paymentId, null);
      if (result.transitioned) {
        await incrementCouponUsage(result.order.coupon_code);
      }
    } else if (event === 'payment.failed') {
      const paymentId = typeof payment.id === 'string' ? payment.id : null;
      const { error: failedPaymentError } = await supabaseAdmin
        .from('orders')
        .update({
          payment_status: 'failed',
          razorpay_payment_id: paymentId,
          updated_at: new Date().toISOString(),
        })
        .eq('razorpay_order_id', razorpayOrderId)
        .eq('payment_status', 'pending');

      if (failedPaymentError) {
        throw new Error(`Unable to record failed payment: ${failedPaymentError.message}`);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('[payments/razorpay/webhook] failed', error);
    return NextResponse.json(
      { success: false, message: error instanceof Error ? error.message : 'Webhook processing failed.' },
      { status: 500 }
    );
  }
}
