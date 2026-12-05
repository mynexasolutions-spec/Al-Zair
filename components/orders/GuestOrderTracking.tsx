'use client';

import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Package,
  Search,
  Truck,
} from 'lucide-react';
import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';

type TrackingItem = {
  id: string;
  product_name: string;
  price: number;
  quantity: number;
  weight: string | null;
  total_price: number;
};

type TrackingOrder = {
  order_number: string;
  customer_name: string;
  shipping_address: string;
  city: string;
  state: string;
  postal_code: string;
  total_amount: number;
  payment_status: string;
  order_status: string;
  payment_method: string;
  tracking_url: string | null;
  shipping_partner: string | null;
  shiprocket_awb_code: string | null;
  created_at: string;
  updated_at: string;
  items: TrackingItem[];
};

type GuestOrderTrackingProps = {
  initialOrderNumber: string;
  initialToken: string;
};

function formatStatus(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function statusIcon(status: string) {
  if (status === 'delivered') return <CheckCircle2 size={18} />;
  if (status === 'shipped') return <Truck size={18} />;
  return <Clock3 size={18} />;
}

export function GuestOrderTracking({
  initialOrderNumber,
  initialToken,
}: GuestOrderTrackingProps) {
  const [orderNumber, setOrderNumber] = useState(initialOrderNumber);
  const [token, setToken] = useState(initialToken);
  const [order, setOrder] = useState<TrackingOrder | null>(null);
  const [loading, setLoading] = useState(Boolean(initialOrderNumber && initialToken));
  const [error, setError] = useState('');

  const lookupOrder = async (event?: FormEvent) => {
    event?.preventDefault();
    setError('');
    setOrder(null);

    const cleanOrderNumber = orderNumber.trim().toUpperCase();
    const cleanToken = token.trim();
    if (!cleanOrderNumber || !cleanToken) {
      setError('Enter both your order number and tracking access token.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(
        `/api/orders/track?order=${encodeURIComponent(cleanOrderNumber)}&token=${encodeURIComponent(cleanToken)}`,
        { cache: 'no-store' }
      );
      const result = await response.json();
      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.message || 'Unable to find this order.');
      }
      setOrder(result.data as TrackingOrder);
    } catch (lookupError: unknown) {
      setError(lookupError instanceof Error ? lookupError.message : 'Unable to find this order.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialOrderNumber && initialToken) {
      void lookupOrder();
    }
    // The tracking link is intentionally loaded once when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOrderNumber, initialToken]);

  return (
    <section className="min-h-[calc(100vh-160px)] bg-[#f5f0e7] px-5 py-16 font-sans sm:py-24">
      <div className="mx-auto max-w-5xl">
        <div className="max-w-2xl">
          <h1 className="font-serif text-4xl font-medium tracking-tight text-[#1a1714] sm:text-5xl">
            Track your order
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-[#786e60]">
            Use the order number and private access token from your confirmation link to see the latest delivery status.
          </p>
        </div>

        {!order && (
          <form
            onSubmit={lookupOrder}
            className="mt-10 rounded-2xl border border-[#dccbb4] bg-[#fdfbf7] p-6 shadow-[0_18px_40px_rgba(72,53,35,0.07)] sm:p-8"
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#554e44]">
                Order number
                <input
                  type="text"
                  value={orderNumber}
                  onChange={(event) => setOrderNumber(event.target.value)}
                  placeholder="ALZ-123456"
                  autoComplete="off"
                  className="mt-2 w-full rounded-xl border border-[#d5c7b3] bg-white p-3 text-sm font-mono text-[#1a1714] outline-none focus:border-[#a9823b] focus:ring-2 focus:ring-[#a9823b]/20"
                />
              </label>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#554e44]">
                Tracking access token
                <input
                  type="text"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="Paste the private token"
                  autoComplete="off"
                  spellCheck={false}
                  className="mt-2 w-full rounded-xl border border-[#d5c7b3] bg-white p-3 text-sm font-mono text-[#1a1714] outline-none focus:border-[#a9823b] focus:ring-2 focus:ring-[#a9823b]/20"
                />
              </label>
            </div>

            {error && (
              <div role="alert" className="mt-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#171513] px-6 py-3 text-xs font-bold text-white transition hover:bg-[#a9823b] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Search size={15} />
              {loading ? 'Checking order...' : 'View order status'}
            </button>
          </form>
        )}

        {loading && !order && !error && (
          <div className="mt-10 rounded-2xl border border-[#dccbb4] bg-[#fdfbf7] p-8 text-center text-sm text-[#786e60]">
            Checking your private order link...
          </div>
        )}

        {order && (
          <div className="mt-10 space-y-5">
            <div className="flex flex-col justify-between gap-4 border-b border-[#dccbb4] pb-5 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#786e60]">Order number</p>
                <h2 className="mt-1 font-mono text-2xl font-bold text-[#1a1714]">{order.order_number}</h2>
                <p className="mt-1 text-xs text-[#786e60]">Placed {formatDate(order.created_at)}</p>
              </div>
              <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[#c49a4a]/40 bg-[#ede5d8] px-3 py-1.5 text-xs font-bold text-[#8a6828]">
                {statusIcon(order.order_status)}
                {formatStatus(order.order_status)}
              </span>
            </div>

            <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
              <div className="rounded-2xl border border-[#dccbb4] bg-[#fdfbf7] p-6 shadow-[0_14px_30px_rgba(72,53,35,0.05)] sm:p-7">
                <div className="flex items-center gap-3 border-b border-[#ebdcca] pb-4">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ede5d8] text-[#a9823b]"><Package size={19} /></span>
                  <div>
                    <h3 className="text-sm font-bold text-[#1a1714]">Items in this order</h3>
                    <p className="text-xs text-[#786e60]">{order.items.length} product{order.items.length === 1 ? '' : 's'}</p>
                  </div>
                </div>
                <div className="divide-y divide-[#ebdcca]">
                  {order.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-4 py-4 text-sm">
                      <div>
                        <p className="font-semibold text-[#1a1714]">{item.product_name}</p>
                        <p className="mt-1 text-xs text-[#786e60]">Qty {item.quantity}{item.weight ? ` · ${item.weight}` : ''}</p>
                      </div>
                      <span className="shrink-0 font-semibold text-[#a9823b]">₹{Number(item.total_price).toLocaleString('en-IN')}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-[#d5c7b3] pt-4 text-sm font-bold text-[#1a1714]">
                  <span>Total paid / payable</span>
                  <span className="text-lg text-[#a9823b]">₹{Number(order.total_amount).toLocaleString('en-IN')}</span>
                </div>
              </div>

              <div className="space-y-5">
                <div className="rounded-2xl border border-[#dccbb4] bg-[#ede5d8]/65 p-6 sm:p-7">
                  <h3 className="text-sm font-bold text-[#1a1714]">Delivery details</h3>
                  <p className="mt-3 text-sm font-semibold text-[#1a1714]">{order.customer_name}</p>
                  <p className="mt-1 text-sm leading-6 text-[#554e44]">
                    {order.shipping_address}, {order.city}, {order.state} - {order.postal_code}
                  </p>
                  <div className="mt-5 border-t border-[#d5c7b3] pt-4 text-xs text-[#786e60]">
                    <p>Payment: <span className="font-semibold text-[#554e44]">{order.payment_method === 'cod' ? 'Cash on Delivery' : 'Online payment'}</span></p>
                    <p className="mt-2">Payment status: <span className="font-semibold capitalize text-[#554e44]">{order.payment_status}</span></p>
                    {order.shipping_partner && <p className="mt-2">Courier: <span className="font-semibold text-[#554e44]">{order.shipping_partner}</span></p>}
                    {order.shiprocket_awb_code && <p className="mt-2">AWB: <span className="font-mono font-semibold text-[#554e44]">{order.shiprocket_awb_code}</span></p>}
                  </div>
                </div>

                {order.tracking_url && (
                  <a
                    href={order.tracking_url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-2xl border border-[#a9823b]/40 bg-[#171513] p-5 text-sm font-bold text-white transition hover:bg-[#a9823b]"
                  >
                    Track shipment with courier
                    <ArrowRight size={17} />
                  </a>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-3 pt-2 sm:flex-row">
              <Link
                href="/products"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#a9823b] px-6 py-3 text-xs font-bold text-[#171513] transition hover:bg-[#8f6e2f]"
              >
                Continue shopping
                <ArrowRight size={15} />
              </Link>
              <button
                type="button"
                onClick={() => { setOrder(null); setError(''); }}
                className="inline-flex items-center justify-center rounded-xl border border-[#d5c7b3] bg-white px-6 py-3 text-xs font-bold text-[#554e44] transition hover:bg-[#ede5d8]"
              >
                Track another order
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
