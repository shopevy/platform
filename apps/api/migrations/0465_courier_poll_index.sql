-- 0414's poll index, now for both couriers asked for their tracking. The old one goes last, so only writes wait on the build
-- (migrations run in a transaction, so not `concurrently`).
create index fulfilment_courier_poll_idx on fulfilment (tracking_polled_at nulls first)
  where kind = 'booked' and courier_provider in ('shiprocket', 'shippingxpress') and delivered_at is null;
drop index fulfilment_tracking_poll_idx;
