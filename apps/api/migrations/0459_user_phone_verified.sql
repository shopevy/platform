-- How a merchant's number was proven (ACCESS.md §4): by the sign-up code or the SMS 2-factor set-up, and by which channel.
-- A number changed without a code clears both. Rows before this have no record; staff read them on a store's Overview.
alter table "user"
  add column phone_verified_at timestamptz(3),
  add column phone_verified_channel text check (phone_verified_channel in ('whatsapp', 'sms')),
  add constraint user_phone_verified_whole check ((phone_verified_at is null) = (phone_verified_channel is null)),
  add constraint user_phone_verified_has_phone check (phone_verified_at is null or phone is not null);

grant select (phone, phone_verified_at, phone_verified_channel) on "user" to app_platform;
