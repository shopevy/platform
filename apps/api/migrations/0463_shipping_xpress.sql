-- Shipping Xpress beside Shiprocket for stores in India (THIRD-PARTY-ACCESS §3.2; DATA-MODEL §7.2, §7.6): connected with an API
-- token alone, so its row has no email, and sent an order that has no tracking number until the merchant picks its courier
-- there. Backward-compatible: every check only widens, and is added `not valid`, so this scans no rows; 0464 validates them.

alter table store_courier drop constraint store_courier_provider_check;
alter table store_courier add constraint store_courier_provider_check check (provider in ('shiprocket', 'shippingxpress', 'usps', 'ups', 'fedex')) not valid;

alter table courier_account drop constraint courier_account_provider_check;
alter table courier_account add constraint courier_account_provider_check check (provider in ('shiprocket', 'shippingxpress')) not valid;
alter table courier_account alter column email drop not null;
alter table courier_account add constraint courier_account_email_given check (email is not null or provider = 'shippingxpress') not valid;

alter table fulfilment drop constraint fulfilment_courier_provider_check;
alter table fulfilment add constraint fulfilment_courier_provider_check check (courier_provider in ('shiprocket', 'shippingxpress', 'usps', 'ups', 'fedex')) not valid;
alter table fulfilment drop constraint fulfilment_booked;
alter table fulfilment add constraint fulfilment_booked check (
  (kind = 'booked') = (courier_provider is not null and provider_ref is not null and booked_at is not null)
  and (kind <> 'booked' or tracking_number is not null or courier_provider = 'shippingxpress')
) not valid;
