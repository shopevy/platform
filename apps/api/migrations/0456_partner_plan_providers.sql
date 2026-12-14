-- A partner picks Razorpay or Stripe for each currency its merchants pay a plan in (SAAS §7.6). Additive: the previous
-- release reads nothing new. A currency missing from the object keeps §7.5's rule: INR through Razorpay, any other Stripe.
alter table partner add column plan_providers jsonb not null default '{}'::jsonb check (jsonb_typeof(plan_providers) = 'object');
grant update (plan_providers) on partner to app_partner;
