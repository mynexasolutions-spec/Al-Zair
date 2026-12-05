ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shiprocket_order_id TEXT,
  ADD COLUMN IF NOT EXISTS shiprocket_shipment_id TEXT,
  ADD COLUMN IF NOT EXISTS shiprocket_awb_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS orders_shiprocket_order_id_idx
  ON public.orders (shiprocket_order_id)
  WHERE shiprocket_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS orders_shiprocket_shipment_id_idx
  ON public.orders (shiprocket_shipment_id)
  WHERE shiprocket_shipment_id IS NOT NULL;
