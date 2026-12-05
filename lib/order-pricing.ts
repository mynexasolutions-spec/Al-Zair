import { supabaseAdmin } from '@/lib/supabase/admin';

type CartItemInput = {
  id: string;
  quantity: number;
};

export type PricedOrderItem = {
  id: string;
  name: string;
  price: number;
  image: string | null;
  weight: string;
  quantity: number;
};

export type PricedOrder = {
  items: PricedOrderItem[];
  subtotal: number;
  discount: number;
  total: number;
  couponCode: string | null;
};

function readCartItems(rawItems: unknown): CartItemInput[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new Error('At least one cart item is required.');
  }

  const quantities = new Map<string, number>();

  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object') {
      throw new Error('Invalid cart item.');
    }

    const item = rawItem as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const quantity = Number(item.quantity);

    if (!id || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new Error('Invalid cart item quantity.');
    }

    quantities.set(id, (quantities.get(id) || 0) + quantity);
  }

  return Array.from(quantities.entries()).map(([id, quantity]) => ({ id, quantity }));
}

function calculateCouponDiscount(coupon: Record<string, unknown>, subtotal: number): number {
  const discountType = coupon.discount_type || 'percentage';
  const discountValue = Number(coupon.discount_value) || 0;
  const maxDiscount = coupon.max_discount ? Number(coupon.max_discount) : null;

  if (discountType === 'percentage') {
    const discount = Math.round(subtotal * (discountValue / 100));
    return maxDiscount && discount > maxDiscount ? maxDiscount : discount;
  }

  return Math.min(subtotal, discountValue);
}

export async function priceOrder(rawItems: unknown, rawCouponCode: unknown): Promise<PricedOrder> {
  const requestedItems = readCartItems(rawItems);
  const productIds = requestedItems.map((item) => item.id);
  const { data: products, error: productsError } = await supabaseAdmin
    .from('products')
    .select('*')
    .in('id', productIds);

  if (productsError) {
    throw new Error(`Unable to validate cart items: ${productsError.message}`);
  }

  const productById = new Map((products || []).map((product: any) => [String(product.id), product]));
  const items: PricedOrderItem[] = requestedItems.map((requestedItem) => {
    const product = productById.get(requestedItem.id);
    if (!product) {
      throw new Error(`Product ${requestedItem.id} is no longer available.`);
    }
    if (product.in_stock === false) {
      throw new Error(`${product.name || 'A product'} is out of stock.`);
    }

    const price = Number(product.price);
    if (!Number.isFinite(price) || price <= 0) {
      throw new Error(`Product ${requestedItem.id} has an invalid price.`);
    }

    return {
      id: requestedItem.id,
      name: String(product.name || 'Premium Dates'),
      price,
      image: typeof product.image === 'string' ? product.image : null,
      weight: String(product.weight || '500g'),
      quantity: requestedItem.quantity,
    };
  });

  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const couponCode = typeof rawCouponCode === 'string' ? rawCouponCode.trim().toUpperCase() : '';
  let discount = 0;

  if (couponCode) {
    const { data: coupon, error: couponError } = await supabaseAdmin
      .from('coupons')
      .select('*')
      .ilike('code', couponCode)
      .maybeSingle();

    if (couponError) {
      throw new Error(`Unable to validate coupon: ${couponError.message}`);
    }

    if (coupon) {
      if (coupon.is_active === false) {
        throw new Error(`Coupon code "${couponCode}" is currently inactive.`);
      }
      if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
        throw new Error(`Coupon code "${couponCode}" has expired.`);
      }

      const minimumOrder = Number(coupon.min_order_amount) || 0;
      if (minimumOrder > 0 && subtotal < minimumOrder) {
        throw new Error(`Coupon code "${couponCode}" requires a minimum order of ₹${minimumOrder}.`);
      }

      const usageLimit = coupon.usage_limit ? Number(coupon.usage_limit) : null;
      const usageCount = Number(coupon.usage_count) || 0;
      if (usageLimit !== null && usageCount >= usageLimit) {
        throw new Error(`Coupon code "${couponCode}" has reached its usage limit.`);
      }

      discount = calculateCouponDiscount(coupon, subtotal);
    } else {
      const productCoupon = products?.find((product: any) => {
        const productCode = String(product.coupon_code || product.couponCode || '').toUpperCase();
        const productDiscount = String(product.coupon_discount || product.couponDiscount || '').toUpperCase();
        return productCode === couponCode || productDiscount === couponCode;
      });

      if (productCoupon) {
        const discountText = String(productCoupon.coupon_discount || productCoupon.couponDiscount || '');
        const percentageMatch = discountText.match(/(\d+)%/);
        const flatMatch = discountText.match(/₹?\s*(\d+)/);
        discount = percentageMatch
          ? Math.round(subtotal * (Number(percentageMatch[1]) / 100))
          : flatMatch && !discountText.includes('%')
          ? Math.min(subtotal, Number(flatMatch[1]))
          : Math.round(subtotal * 0.15);
      } else {
        const percentageMatch = couponCode.match(/(\d{1,2})$/);
        const percentage = percentageMatch ? Number(percentageMatch[1]) : 0;
        if (percentage < 1 || percentage > 50) {
          throw new Error('Invalid or expired coupon code.');
        }
        discount = Math.round(subtotal * (percentage / 100));
      }
    }
  }

  return {
    items,
    subtotal,
    discount,
    total: Math.max(0, subtotal - discount),
    couponCode: couponCode || null,
  };
}
