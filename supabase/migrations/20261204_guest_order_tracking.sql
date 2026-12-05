-- Store only a one-way hash. The raw bearer token is returned once to the customer
-- and is never persisted in Supabase.
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS guest_tracking_token_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS orders_guest_tracking_token_hash_idx
  ON public.orders (guest_tracking_token_hash)
  WHERE guest_tracking_token_hash IS NOT NULL;

-- Direct browser inserts cannot choose a tracking credential. The application API
-- uses the service role and remains able to write the generated hash.
DROP POLICY IF EXISTS "Public can create orders" ON public.orders;

CREATE POLICY "Public can create orders"
  ON public.orders
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (guest_tracking_token_hash IS NULL);
