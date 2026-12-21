-- A confirmed order records the exact offer and token so a lost response can
-- be retried without issuing a second grant. This table contains bearer grants
-- bound to a device and must only be exposed to authorized Super Admins.
CREATE TABLE match_credit_orders (
  order_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  request_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  grant_id TEXT NOT NULL UNIQUE,
  client_name TEXT NOT NULL,
  device_code TEXT NOT NULL,
  pack TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  price_mad INTEGER NOT NULL CHECK(price_mad >= 0),
  payment_reference TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  token TEXT NOT NULL,
  UNIQUE(actor_id, request_key)
);

-- One payment reference cannot accidentally issue the same pack twice to one PC.
CREATE UNIQUE INDEX match_credit_orders_payment_pack ON match_credit_orders(lower(trim(payment_reference)), device_code, pack);
