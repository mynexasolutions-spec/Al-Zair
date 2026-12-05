import { randomUUID } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { PricedOrderItem } from '@/lib/order-pricing';

export type StoredOrder = {
  id: string;
  order_number: string;
  customer_id: string | null;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  shipping_address: string;
  city: string;
  postal_code: string;
  state: string;
  total_amount: number;
  payment_status: 'pending' | 'paid' | 'failed' | 'refunded';
  order_status: 'pending' | 'processing' | 'shipped' | 'delivered' | 'cancelled';
  payment_method: 'cod' | 'online' | 'upi';
  coupon_code: string | null;
  razorpay_order_id: string | null;
  razorpay_payment_id: string | null;
  razorpay_signature: string | null;
  items: PricedOrderItem[];
  notes: string;
  created_at: string;
  updated_at: string;
};

export type NewStoredOrder = Omit<StoredOrder, 'id' | 'order_number' | 'created_at' | 'updated_at'> & {
  guest_tracking_token_hash?: string | null;
  orderNumber?: string;
};

export function createOrderNumber(): string {
  return `ALZ-${Math.floor(100000 + Math.random() * 900000)}`;
}

export async function insertStoredOrder(input: NewStoredOrder): Promise<StoredOrder> {
  const id = randomUUID();
  const now = new Date().toISOString();
  const newOrder: StoredOrder = {
    id,
    order_number: input.orderNumber || createOrderNumber(),
    customer_id: input.customer_id,
    customer_name: input.customer_name,
    customer_email: input.customer_email,
    customer_phone: input.customer_phone,
    shipping_address: input.shipping_address,
    city: input.city,
    postal_code: input.postal_code,
    state: input.state,
    total_amount: input.total_amount,
    payment_status: input.payment_status,
    order_status: input.order_status,
    payment_method: input.payment_method,
    coupon_code: input.coupon_code,
    razorpay_order_id: input.razorpay_order_id,
    razorpay_payment_id: input.razorpay_payment_id,
    razorpay_signature: input.razorpay_signature,
    items: input.items,
    notes: input.notes,
    created_at: now,
    updated_at: now,
  };

  const { error: orderError } = await supabaseAdmin.from('orders').insert([{
    ...newOrder,
    guest_tracking_token_hash: input.guest_tracking_token_hash || null,
  }]);
  if (orderError) {
    throw new Error(`Unable to save order: ${orderError.message}`);
  }

  if (newOrder.items.length > 0) {
    const itemRows = newOrder.items.map((item) => ({
      id: randomUUID(),
      order_id: newOrder.id,
      product_id: item.id,
      product_name: item.name,
      product_image: item.image,
      price: item.price,
      quantity: item.quantity,
      weight: item.weight,
      total_price: item.price * item.quantity,
      created_at: now,
    }));
    const { error: itemsError } = await supabaseAdmin.from('order_items').insert(itemRows);
    if (itemsError) {
      await supabaseAdmin.from('orders').delete().eq('id', newOrder.id);
      throw new Error(`Unable to save order items: ${itemsError.message}`);
    }
  }

  return newOrder;
}

export async function markOrderPaid(
  razorpayOrderId: string,
  razorpayPaymentId: string | null,
  razorpaySignature: string | null
): Promise<{ order: StoredOrder; transitioned: boolean }> {
  const { data: existingOrder, error: lookupError } = await supabaseAdmin
    .from('orders')
    .select('*')
    .eq('razorpay_order_id', razorpayOrderId)
    .maybeSingle();

  if (lookupError) {
    throw new Error(`Unable to find payment order: ${lookupError.message}`);
  }
  if (!existingOrder) {
    throw new Error('Payment order was not found.');
  }
  if (existingOrder.payment_status === 'paid') {
    if (
      (razorpayPaymentId && !existingOrder.razorpay_payment_id) ||
      (razorpaySignature && !existingOrder.razorpay_signature)
    ) {
      const { data: completedOrder, error: completedOrderError } = await supabaseAdmin
        .from('orders')
        .update({
          razorpay_payment_id: existingOrder.razorpay_payment_id || razorpayPaymentId,
          razorpay_signature: existingOrder.razorpay_signature || razorpaySignature,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingOrder.id)
        .select('*')
        .maybeSingle();

      if (completedOrderError) {
        throw new Error(`Unable to save payment details: ${completedOrderError.message}`);
      }

      return { order: (completedOrder || existingOrder) as StoredOrder, transitioned: false };
    }

    return { order: existingOrder as StoredOrder, transitioned: false };
  }

  const { data: updatedOrder, error: updateError } = await supabaseAdmin
    .from('orders')
    .update({
      payment_status: 'paid',
      order_status: 'processing',
      razorpay_payment_id: razorpayPaymentId,
      razorpay_signature: razorpaySignature,
      updated_at: new Date().toISOString(),
    })
    .eq('id', existingOrder.id)
    .eq('payment_status', 'pending')
    .select('*')
    .maybeSingle();

  if (updateError) {
    throw new Error(`Unable to confirm payment: ${updateError.message}`);
  }

  return {
    order: (updatedOrder || existingOrder) as StoredOrder,
    transitioned: Boolean(updatedOrder),
  };
}

export async function incrementCouponUsage(couponCode: string | null): Promise<void> {
  if (!couponCode) return;

  const { data: coupon, error: lookupError } = await supabaseAdmin
    .from('coupons')
    .select('id, usage_count')
    .ilike('code', couponCode)
    .maybeSingle();

  if (lookupError) {
    console.error('[orders] coupon usage lookup failed', { code: lookupError.code, message: lookupError.message });
    return;
  }
  if (!coupon) return;

  const { error: updateError } = await supabaseAdmin
    .from('coupons')
    .update({ usage_count: (Number(coupon.usage_count) || 0) + 1 })
    .eq('id', coupon.id);

  if (updateError) {
    console.error('[orders] coupon usage update failed', { code: updateError.code, message: updateError.message });
  }
}
