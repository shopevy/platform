-- #1862: a plan paid for in the trial waits for its end (SAAS §7.4). A partner's key change forgets the subscription that
-- was to charge for it, and the pick goes with it, in the same transaction (0420, 0449).
grant update (next_interval) on store_subscription to app_partner;
