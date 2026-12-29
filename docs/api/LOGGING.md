# LOGGING.md: the activity log and technical logs

What the platform records about who did what, at every level (admin console, partner
console, merchant portal, storefront and the system itself), where it is stored, who may
see which entries, and how people search it. **The activity log is the audit log**: older
text that says "audit log" or `audit_log` means the activity log specified here.

Decided 2026-09-28: log every action and sign-in by every kind of user, shoppers included;
store it in Postgres; shopper activity is visible to the merchant and to staff only; keep
13 months searchable, then archive for 7 years.

Last updated: 2026-12-24 (#2140: `old_hooks_host`, §9). Before: 2026-12-23 (#2139: dev's shops on `my-store.one`, §9). Before: 2026-12-16 (#2035: `storefront.workflow_updated`, §3). Before: 2026-12-14 (`partner.plan_provider_set` and `billing.provider_moved`, SAAS §7.6). Before: 2026-12-09 (#1939: `billing.plan_changed` by the `Billing` job with `scheduled`, §3). Before: 2026-12-08 (#1843: plan switch and domain entries, §3). Before: 2026-12-08 (#1842: the offer, currency and language plan keep entries, §3). Before: 2026-12-08 (#1942: `billing.plan_notice_dismissed`, §3). Before: 2026-12-08 (#1943: `partner.stripe_connected` and `partner.stripe_disconnected`, and the Stripe plan billing entries). Before: 2026-12-07 (#1841: the plan keep entries for staff, suppliers and riders, §3). Before: 2026-12-07 (partner sign-up's `partner.created` by the new Owner; `partner.went_live` replaces `partner.submitted`, §2). Before: 2026-12-03 (#1825: `store.pricing_currency_changed`, §3). Before: 2026-12-01 (#1837: `plan.made_default`, §3). Before: 2026-11-26 (#1744: Razorpay plan billing's entries). Before: 2026-11-25 (#1645: `wishlist.test_reminder_sent`, §3). Before: 2026-11-24 (`storefront_template.demo_created` and `storefront_template.preview_opened`, §3). Before: 2026-11-24 (#1579: `email_sender_refused` when SES refuses a partner's own Email sender address). Before: 2026-11-23 (`order.marked_paid` by the job "Shiprocket remittance"). Before: 2026-11-19 (#1612: the Google Maps key's entries, `platform.maps_*`, `partner.maps_*` and Admin's `partner.df_maps_*`). Before: 2026-11-17 (#1543: Shopevy's SMS and WhatsApp accounts' entries, `platform.sms_*` and `platform.whatsapp_*`, Admin's switches `partner.df_sms_*` and `partner.df_whatsapp_*`, and `partner.whatsapp_account_chosen`, §3). Before: 2026-11-16 (#1529: the store categories' and sample catalogs' actions, §3). Before: 2026-11-16 (#1506: `person.code_sent` with the channel, `person.second_factor_skipped` with `phone_channels_off`, §3). Before: 2026-11-16 (#1504: the partner's WhatsApp account and switch, `partner.whatsapp_account_saved`, `_tested`, `_removed`, `partner.whatsapp_enabled`, `_disabled`, §3). Before: 2026-11-16 (#1017 part 2: `partner.sms_route_set`, §3). Before: 2026-11-16 (#1017: the partner's SMS accounts and switch, `partner.sms_account_saved`, `_tested`, `_removed`, `partner.sms_enabled` and `partner.sms_disabled`, §3). Before: 2026-11-12 (#1404: a shopper changing their mobile number is `customer.code_requested` and `customer.updated` with reason `phone`, §3). Before: 2026-11-11 (#1416: `core_upgrade_skeleton` and the `paths` key, §9). Before: 2026-11-09 (#1367: a product's questions and Copy are `product.updated`; a cart's answers and files, and `upload.delete`, aren't entries; answers, files, their keys and links never in an entry or a log line, §3, §4.1). Before: 2026-11-06 (#1328: `support_session.write_code_issued`, `write_code_used` and `extended`, §3). Before: 2026-11-05 (#1215: `wishlist_reminders.saved`, `wishlist.reminder_sent`, `wishlist.reminders_stopped`, `wishlist.reminders_resumed`, §3). Before: 2026-11-05 (#1243: `storefront.questions_answered`, `storefront.plan_changed` and `storefront.plan_built`, §3). Before: 2026-11-04 (#1241: the `studio_activity` unlogged rule, §5; the studio's stop and save lines, §9). Before: 2026-11-04 (#1213: `customer.wishlist_added`, `customer.wishlist_removed`, §3). Before: 2026-11-04 (#1211: `storefront.repo_push_taken`, §3). Before: 2026-11-03 (#1186: `customer.orders_linked`, §3). Before: 2026-11-01 (#1086: Postgres is on PlanetScale, §1). Before: 2026-10-31 (`core_rollout.not_started`, and `core_rollout.started` by a release, §3). Before: 2026-10-29 (#874: a rider's erasure, §8). Before: 2026-10-29 (#872: the dispatch `metric` line and failure lines, §9). Before: 2026-10-28 (#876: `checkout_refused`, §9). Before: 2026-10-27 (#858: `customer.push_device_registered` and `customer.push_device_removed`, §3). Before: 2026-10-26 (#843: the carrying entries and `order.shipped`'s `local`, §3). Before: 2026-10-26 (#842: dispatch, offer rounds and positions). Before: 2026-10-26 (#841: `shipping.saved` names own delivery among the methods, `warehouse.saved` says when own delivery turns on or off, §3). Before: 2026-10-26 (#840: `rider.push_device_registered` and `rider.push_device_removed`, §3). Before: 2026-10-23 (#839: the `rider` actor kind and the `delivery` API built (migration 0360), the riders' sign-in entries, §3, §4). Before: 2026-10-23 (#838: the `rider.*` entries of Settings › Riders, §3). Before: 2026-10-22 (the `rider` actor kind, §4, proposed: DELIVERY.md). Before: 2026-10-15 (#744: previews and live shops on `SHOP_DOMAIN`, both zones' Logpush, §9). Before: 2026-10-14 (#733: the API Worker's invocation logs and traces stay off, §9; ARCHITECTURE §7 agrees). Before: 2026-10-14 (#730: `job.retried` and `job.undone` now written for a failed `create-storefront` job). Before: 2026-10-12 (#485: `storefront.core_pinned` built). Before: 2026-10-12 (#471: `custom_domain.check_requested`; #471: `storefront.seo_changed` names its fields). Before: 2026-10-11 (#484: `storefront.rolled_back`; #338: the content page and post entries). Before: 2026-10-11 (#517: a store build's entries and `build_call`; #317: `storefront.publish_failed`, `storefront.preview_opened`, store-proxy's request line). Before: 2026-10-09 (#520: credentials in a URL path are never logged, §9).

---

## 1. Decisions

| Decision | Rejected | Why |
|---|---|---|
| **Log every write and every sign-in, by every caller**, shoppers' account events included | Only privileged writes; also every read and page view; also shopper browsing | Answers "who did what" for any person at any level. Reads and browsing multiply volume by 10–50×, log personal-data access at scale and, for browsing, need consent: that is analytics, not an audit log. |
| **One append-only `activity_log` table in Postgres** (PlanetScale), partitioned by month | An external log service (Axiom, Better Stack); both | Written in the same transaction as the change, so nothing is lost and nothing is logged for a rolled-back change. The consoles query it through the APIs with the same tenant scoping as all other data. No new vendor holding personal data. |
| **One log for all levels**, with scope columns (partner, store, seller, customer) and a visibility level | A log per portal | A person acts in many stores and portals with one login; one table lets staff follow one person across everything and lets each viewer see exactly their scope. |
| **Shopper activity visible to the merchant (Owner, Manager) and to staff** | Staff only; partners too | Merchants own their customers; partners never see customers outside a support session (USERS-AND-DOMAINS §4). |
| **13 months searchable, then archived to R2 for 7 years** | Forever; 90 days | A full year plus comparison online; long enough for billing disputes, chargebacks and investigations offline; storage and privacy exposure stay bounded. |
| **Technical logs are separate**: Workers Logs and Logpush, no personal data | Mixing request logs into the activity log | Engineers need every request and error; users need a clean history of actions. The request id links the two. |

---

## 2. Three kinds of record

| Record | Holds | Stored in | Seen by |
|---|---|---|---|
| **Activity log** (this document) | Every write, sign-in and security event, attributed to a person or caller | `activity_log` in Postgres | Each viewer within their scope (§6) |
| **Technical logs** | Every request, error, timing and job run; ids and codes only | Workers Logs, then Logpush *(destination open, ARCHITECTURE §8)* | Engineers |
| **Business records** | Jobs, publish runs, AI runs, billing events | Their own tables (SAAS.md §12) | The consoles, as data |

---

## 3. What is recorded, at each level

Every entry has an `action`: a stable, dotted code (`product.updated`). The lists below are
the categories; each API's resolvers declare their own action codes (§5).

| Level | Who acts | Recorded |
|---|---|---|
| **Admin console** (Admin API) | Shopevy staff | Sign-in, sign-out, failed sign-in, re-authentication; every write: partner created, approved, sent back, paused, contract set; store suspended, restored, archived (`store.archived`, the reason as its reason; #1056), trial extended; job retried or undone; staff invited, role changed, removed, invitation resent or revoked; impersonation started, **extended** and ended (and every action inside it, as the user with the staff member on behalf); setup session started and ended; exports; Shopevy's SMS and WhatsApp accounts saved, tested, removed, routed, switched, and enabled per partner (#1543, below) |
| **Partner console** (Platform API) | Partner users | Sign-in, sign-out, failed sign-in; every write: branding, domains, email sender, plans and prices, the default plan (`plan.made_default`, the plan as target; #1837), merchant created, plan changed, trial extended, limit override added or removed, suspended, restored, archived (`store.archived`), owner invitation resent, setup step retried, billing status set; team changes; support sessions; going live (`partner.went_live`, SAAS §3.2; `partner.submitted` before 2026-12-07); a partner's own sign-up (`partner.created`, the new Owner as actor, written by the sign-up job) |
| **Merchant portal** (Store API) | Owner, Manager, Staff, vendors, API keys, apps, support sessions | Sign-in, sign-out, failed sign-in, store switched; every write in every area: products (a product's questions, saved with it or copied from another with `copyProductQuestions`, are its `product.updated`, never a question's text, a choice's name or an amount; #1367), stock, collections, orders, fulfilments, refunds, customers edited by staff, offers, storefront changes and publishes, settings, people, vendors, approvals, API keys, webhooks, app installs, support access setting |
| **Storefront** (Shop API) | Shoppers | Account created, email verified, sign-in, sign-out, failed sign-in, password reset, password or email changed, address added, changed or removed, order placed, order cancelled or return requested by the shopper, account deleted. **Not** page views, searches or carts, nor what a cart holds: a line's answers, a file uploaded for one or removed (by the shopper, with its line or from the modal; #1367) |
| **System** | Jobs, webhooks, schedules | Provisioning steps, billing status changes from Stripe, automatic publishes, dunning, retention jobs, with the job or provider as the actor. Not the outbox's `upload.delete` (deleting a removed file's object), which is the shopper's own removal carried out (#1367) |
| **Security** (any level) | Anyone, or unknown | Failed sign-ins for unknown accounts, rate-limit hits, attempted tenant crossings (ACCESS.md §4), denied authorizations. Visibility: staff only |

**Merchant-portal action codes added 2026-10-02 (#182)**, for what the Store prototype now
designs (ACCESS.md §4, §7.3, §7.5; PLATFORM-PROMPT §5.4): `return.started`,
`return.received`, `return.cancelled`, `refund.issued` (with the owner of the lines),
`refund.overridden` (the store refunding a supplier's lines; the ledger entry is its change),
`supplier.invited` (the access level as its reason; #295), `supplier.access_changed` (the level's before and after), `supplier.shipping_mode_changed`, `supplier.suspended`, `supplier.resumed`,
`supplier.removed` (with the products it hid), `supplier.person_added` (the Owner's "Add a person", the role as its reason), `supplier_team.invited` (the role as its reason), `supplier_team.invitation_resent`, `supplier_team.invitation_revoked`, `supplier_team.role_changed` (the role's before and after), `supplier_team.removed` (a Supplier admin's own team, the supplier's seller on each; #295), `two_factor.enabled`, `two_factor.disabled`,
`two_factor.method_changed`, `backup_codes.generated`, `backup_code.used` (a sign-in entry's
detail, never the code), `person.signed_in` (`google` as its reason when Google opened the session, #1046), `person.signed_out`, `person.sign_in_refused` (`invalid_credentials`, `locked`, or for Google `google_no_account` and `google_refused`), `person.second_factor_refused` (the reason code, never the code typed), `person.code_sent` (a portal code sent to the person's own number, the channel, `whatsapp` or `sms`, as its reason, never the number or the code; #1506), `person.second_factor_skipped` (a phone-method sign-in while neither channel reaches the number, `phone_channels_off` as its reason, written with `person.signed_in`; #1506), `person.locked`, `person.switched_store`, `person.invitation_accepted` (the store's own log, the role as its reason), `person.password_reset_requested`, `person.password_reset` (never the token or the password), `person.profile_updated`, `person.password_changed`, `person.email_change_requested`, `person.email_changed` (neither address in the entry), `member.invited` (the role as its reason), `member.invitation_resent`, `member.invitation_revoked`, `member.role_changed` (the role's before and after), `member.removed` (#290), `api_key.created` (its scopes, supplier and expiry, never the secret), `api_key.rotated` (the old and new prefix), `api_key.revoked`, `webhook.saved` (the events and the host, never the path or the secret), `webhook.removed`, `webhook.turned_on` (the status it was in), `webhook.delivery_replayed` (the event), `app.installed` (the scopes), `app.uninstalled`, and on the Admin API `app.registered` and `app.status_changed` (staff only) (#330), `core_rollout.started`, `core_rollout.paused`, `core_rollout.resumed` and `core_rollout.rolled_back` (staff only: the state before and after, the reason given; `core_rollout.paused` also by the rollout's own job with `canary_failed`, `core_rollout.started` by the image retirement job with `retire_images` and by the `core-release` job with `release`, and `core_rollout.not_started` by that job with `rollout_active`, the release as its target; #485), `core_release.retired` (by the image retirement job, the version as its target, staff only) and `core_release.image_deleted` (by `retire-images.yml` once Cloudflare's registry deleted the version's image, which can't be undone; staff only), each with `retire_images`, `product.created`, `product.updated`, `product.duplicated`, `product.deleted`, `product.shown`, `product.hidden` (one entry per product, the supplier's seller on its own; #293; `product.updated` with reason `kind` for a download's, service's or gift card's own details, #323), `product.licence_keys_added` (the count added, never a key; #323), `asset.uploaded` (the file's type, never its bytes; #293), `collection.saved`, `collection.deleted`, `filter.saved`, `filter.deleted`, `filter.values_merged` (the count merged), `menu.saved`, `catalogue.settings_saved` (the switches as key:on/off), `badge.saved`, `badge.deleted`, `size_chart.saved`, `size_chart.deleted` (#293), `product_story.saved`, `product_story.published`, `product_story.copied` (one entry per product it reached, labelled with the source product's name), `story_block.saved`, `story_block.deleted` (#293), `stock.threshold_set` (the threshold, or default), `warehouse.saved` (including made the default; reason `own delivery on` or `off` when that changes, #841), `warehouse.deleted` (#294), `sessions.others_ended`, `customer.consent_recorded`,
`customer.exported`, `customer.added`, `customer.edited` (the names of the fields that changed, never their values), `customer.tags_changed` (how many, never the tags), `customer.note_changed` (never the note), `customer.consent_recorded` (the state before and after), `customer.groups_changed` (how many), `customer_group.created`, `customer_group.updated` (the name before and after), `customer_group.deleted` (#312), `offer.created`, `offer.updated` (the names of the fields that changed), `offer.paused`, `offer.resumed`, `offer.ended`, `offer.duplicated` (the offer copied), `offer.deleted`, `offer.codes_generated` (how many), `offer.codes_exported` (the run, never a code) (#320), `cart_reminders.saved` (the switches' before and after; #321), `cart.reminder_sent` ("Send reminder now", the code's percentage as its reason), `cart.reminders_stopped`, `cart.reminders_resumed` (never the team's note, which stays on the cart), `cart.test_reminder_sent` (the step), `customer.consent_recorded` from the Shop API too, when a shopper presses a cart reminder's unsubscribe link (actor `anonymous`, the customer as target and subject; #321), `storefront.template_chosen` (the template's key; whether the words were kept), `storefront.created` (system actor: the repo's name, the template and the core version) and `storefront.create_failed` (system actor: everything undone; #316), a store build's calls by GitHub Actions as provider, staff only (#517): `storefront.build_started`, `storefront.build_passed`, `storefront.build_failed` (the failing checks' names, or `manifest` when "uploaded" refused the manifest), `storefront.build_credentials_issued` (never the credential), `storefront.build_uploaded` (how many files) and, as `security`, `storefront.build_refused` (the refusal's code, for a run that proved itself and named a real build), `storefront.design_requested` (that a request was made and its outcome, never the text), `storefront.design_stopped` (that a running change was stopped), `storefront.questions_answered` (how many answers, or `skipped`), `storefront.plan_changed` (the change's number), `storefront.plan_built` (the outcome, the pages planned and built, `stopped` as the reason when Stop ended it; #1243; `storefront.design_requested`'s outcome is `questions` or `plan` when the AI asked instead), `asset.renamed`, `asset.deleted` (the file, never its name), `storefront.image_imported` (that an image was fetched from a public address into the store's files, never the address), `storefront.publish_started` (who pressed Publish, Publish everything before or Publish now, with the kind; #318), `storefront.repo_push_taken` (who pressed Publish, when it first took into the draft the theme files that went live after the draft started, with the live commit taken; #1211), `storefront.repo_publish` (by GitHub as `provider`, labelled with the pusher's GitHub login, the commit as its change: a push to the store repo's `main` that started or joined a publish, or as `security` `denied` with `workflow_changed`, staff only; #968), `storefront.workflow_updated` (by the `Publishing` job: the repo's outdated build workflow replaced with the template's before a build, with the commits before and after, never the file; #2035), `storefront.published` (system actor: the version, and since #806 the names of the advisory checks that failed, never their words), `storefront.publish_failed` (system actor: the error code, since #517 also `upload_timed_out`, `manifest_refused`, `file_missing` or `file_mismatch`, and since #483 `gate_failed`, `bisected`, `report_timed_out`, `no_source`, `no_address` or `no_repo`, since #968 `workflow_changed`, and since #2154 `build_stopped`; the live build stays; #317), `storefront.reverted` (the version gone back to), `storefront.discarded`, `storefront.preview_opened` (who opened a preview link, never the link or its token; #317), `storefront.preview_links_ended` (who ended them, never a link or token), `storefront.change_undone`, `storefront.text_edited` (the language and the key, never the words), `storefront.publish_refused` (the version and the failing check), `storefront.rolled_back` (system actor: the version withdrawn and the one put back, with the failed check's code, or `vitals_regressed`, as its reason; #484), `storefront.baseline_served` and `storefront.core_pinned` (system actor: the core version; #470; built on #485, the baseline's with the code its own theme failed with, the pin's with the code that left the store pinned, `gate_failed`, `rolled_back`'s check, `studio_busy`, `store_busy` or `build_timed_out`, as the reason), `storefront.brand_changed` (the names of the fields that changed, never their values), `storefront.seo_changed` (the same, `title`, `description` or `share_image`; #471), `content_page.saved`, `blog_post.saved` (the state it was saved in, `draft`, `scheduled` or `published`, as the reason), `content_page.deleted`, `blog_post.deleted`, `content.translated` (the language, or `{language} removed`), `blog_post.published` (actor `job`, a scheduled post whose time came) (#338), `custom_domain.connected`, `custom_domain.made_primary`, `custom_domain.removed` (the host; #470), `custom_domain.check_requested` (the host, only when a check was queued; #471), `store.created` (by the partner, or by the new Owner with the reason `signup`, #290, or `another_store` for a signed-in person's next store, #1136), `stores.exported`, `branding.file_uploaded` (the key and the kind),
`impersonation.started`, `impersonation.extended`, `impersonation.ended`,
`staff_session.link_reissued` (never the link), `support_session.started`, `support_session.link_reissued`,
`support_session.ended`, `support_session.entered` (the store's exchange), `support_session.viewed` (each query a session ran, by field and the id it named; #331), `support_session.write_requested`, `support_session.write_allowed`, `support_session.write_denied`, `support_session.write_code_issued`, `support_session.write_code_used` (each try, `denied` when wrong; never the code), `support_session.extended` (its one 30-minute extension, #1328), `support_access.changed` (the switch's before and after), `partner_user.reauthenticated` (never the proof),
`partner_user.invitation_accepted`, `partner_user.password_reset_requested`,
`partner_user.password_reset` (never the token or the password), `partner_user.name_changed` and `partner_user.password_changed` (My profile, #1053: the user as target, never the name or the password), `access_request.sent`, `access_request.resolved`, `stock.adjusted` (with
the reason), `catalog.import_started`, `catalog.imported` (the products and the matching chosen), `shopify.connect_started`, `shopify.connected`, `shopify.disconnected`, `shopify.approved` and `shopify.callback_rejected` (Shopify's own answer at the callback, logged as the `provider`, with `signature` or `exchange_failed`), `domain.status_changed`, `product.sent_back_for_approval` (the field that caused
it: `name`, `price`, `photos`, or `resubmitted` and `A+ content`; #295), `product.proposed` (a Stock-only supplier's new product), `product.approved`, `product.sent_back` (the reason
the supplier sees), `catalogue.approval_changed` (on or off), `store.languages_saved` (the list), `store.agents_saved` (which of agent access, cross-store listing and the return policy changed), `store.main_language_changed` (before and after), `store.category_chosen` (the store category's key before and after, DATA-MODEL §7.2), `store_category.created`, `store_category.updated`, `store_category.archived`, `store_category.restored`, `store_category.sample_saved` (also the sample editor's Save: currency, collections, photo count and the refs of photos it adds; an editor upload is logged only by the Save that names it) and `store_category.sample_removed` (staff, with their reason and the fields changed; an archive with the stores using it), `storefront_template.demo_created` (a Super admin's Preview of a category template made its demo store, the first or one replacing a demo older than the category's sample, `demo_store` before and after (#1777); the template as target, the demo store as store; staff only) and `storefront_template.preview_opened` (who opened a template's demo preview, never the link or its token; staff only) (admin FIRST-RELEASE §11d), `catalog.sample_added` (the merchant's "Add sample catalog", the import it started and the category), `store.currencies_saved` (each with its mode), `store.pricing_currency_changed` (before and after; #1825), `market.saved`, `market.deleted`, `market.fallback_changed`, `product.translated`, `catalogue.translated` (a collection's or filter's; each with the language), `catalogue.names_translated` (the shared option and choice names, with the language and how many), `store.info_saved` (the names of the fields that changed, legal name, address, contact and tax id among them, never their values) (#296), `store.setup_step_skipped` (Home's checklist: the step, `payments`, `shipping` or `brand`, and `skipped` or `undone` as the reason; #719), `tax.inclusive_changed` (included or added), `tax_class.saved` (default when made so), `tax_class.deleted`, `tax_zone.saved`, `tax_zone.deleted`, `invoice_settings.saved` (#297), `tax_rate.set` (one category's rate in one zone; #300's review), `product.tax_class_changed` (one entry per product; #298), `product.collections_set` (the hand-picked collections the editor put it in, as a count; #298), `shipping.saved` (the methods on, `own_delivery` among them since #841, the free rule and the area), `shipping.area_replaced` (the file's name, how many codes), `courier.connected` (pricing or standby), `courier.disconnected` (which courier prices orders now), `courier.pricing_changed`, `courier.options_saved`, `courier.tested` (each courier's result) (#305), `rider.invited`, `rider.invitation_resent`, `rider.suspended`, `rider.restored` and `rider.removed` (the rider's name as the target label, never the phone; #838), on the Delivery API with actor kind `rider` (#839): `rider.code_requested` (by `anonymous`, never the number), `rider.sign_in_failed`, `rider.joined` (an invited rider's first code), `rider.signed_in`, `rider.signed_out`, `rider.profile_saved` (the fields changed, never their values), `rider.account_deleted`, and `asset.uploaded` for a profile photo; on #840 `rider.push_device_registered` (the platform, never the token; only for a phone new to the rider or moved to them) and `rider.push_device_removed`, on the Shop API (#858) `customer.push_device_registered` (the platform, never the token; only for a phone new to the customer or guest order, or moved to it) and `customer.push_device_removed`, `customer.code_requested` (the channel, never the address; also a signed-in shopper's code for a new mobile number, with the shopper as actor, #1404), `customer.signed_up`, `customer.signed_in`, `customer.sign_in_failed`, `customer.signed_out`, `customer.agent_connected` and `customer.agent_disconnected` (an assistant given access to a customer's orders, and giving it up, by the agent; api/AGENTS.md §3), `customer.password_changed`, `customer.orders_linked` (how many guest orders a sign-in linked, never the email or number; #1186), `customer.updated` (a name change, or `phone` as its reason when a shopper saved a new mobile number, `failed` for a refused code, never the number or the code; #1404), `customer.address_saved`, `customer.address_removed`, `customer.wishlist_added`, `customer.wishlist_removed` (the product; only when something changed; #1213), `wishlist_reminders.saved` (the switches' before and after), `wishlist.reminder_sent` ("Send reminder now"), `wishlist.reminders_stopped`, `wishlist.reminders_resumed` (never the team's note, which stays on the customer; #1215), `wishlist.test_reminder_sent` ("Send me a test": the step, never the address; #1645), `store.customer_accounts_saved` (the mode) (#308), `order.placed` (by the shopper or a guest), `order.marked_paid` (the way it was paid; by the job "Shiprocket remittance" when Shiprocket has paid a COD parcel's cash out), `order.cancelled` (`unpaid_transfer` by the system after 3 days), `payment_method.turned_on` (a card provider's keys with the mode as reason, part 3), `payment_method.turned_off` (#309), `payment_method.connect_started`, `payment_method.connect_approved` and `payment_method.connect_failed` (Stripe's answer on the hooks host, by Stripe as provider), `payment_method.connected`, `payment_method.disconnected` (Stripe ending the platform's access, by Stripe), `order.payment_retried` (a new card attempt), `order.paid`, `order.oversold`, `order.licence_keys_short` (by the system: how many keys a paid order still waits for, which the merchant's next keys go to; #323), `gift_card.issued` (the amount, never the recipient or the code; #323), `order.paid_after_cancel`, `order.paid_twice` (an earlier attempt paid too, for a refund) and `payment.amount_mismatch` (once, as the order leaves the sweep for the merchant; also a Shiprocket Checkout order whose total differs from ours, placed anyway) (each by the provider that answered), `fastrr.order_refused` (by Shiprocket Checkout: a paid Fastrr order not placed, `items_changed` or `cart_gone` as the reason, for the merchant to handle in Fastrr; THIRD-PARTY-ACCESS §3.1), `order.cancelled` with `unpaid` (a card payment not completed in 30 minutes, by the system; #2163) (#309 part 2), `order.note_added` (a team note on an order, its text as the reason, the store's alone: never a supplier's entry; #310), `order.shipped` (`manual`, `pickup`, `booked` or `local` as the reason; `booked` for a label bought through the store's courier, #311; `local` for own delivery's pickup, #843), `order.sent_to_store` (a to-store supplier's hand-off) and `order.tracking_added`, `order.pickup_requested`, `order.delivered` (#311; by the courier's tracking, actor `job`) (each the store's full entry and, on a supplier's part, its thin one; #310 part 2), `order.cancelled` by the store (`shopper`, `store` or `out_of_stock` as its reason) and `orders.exported` (the chip, and only whether there was a search; #310 part 4), `billing.plan_changed`, `billing.change_scheduled` and `billing.change_cancelled` (the plan, period and when, before and after), `billing.payment_method_set` (the card's last 4 only), `billing.details_saved` (the names of the fields that changed, never their values), and, by Stripe as provider, `store.past_due`, `store.paid`, `store.restored` and `store.cancelled`, and by the dunning job `store.suspended` with `unpaid` (#329); `billing.products_kept` (how many picks), `store.cancelled` by the Owner (when the storefront stops), `store.data_exported` (the parts) and, by the `Billing` job, `store.trial_ended` with `free_plan` or `no_free_plan` (#329 part 2), and `billing.plan_changed` with `scheduled`, a partner's scheduled move taking effect (the plan before and after; #1939). The two-factor and backup-code entries carry no secret, code or phone number. **The
entries a supplier may see** (its own refunds, overrides against it, returns and hand-offs on
its parts, filed under its `seller_id`) **carry no free text and no shopper field**: the store's
full entry, with the reason, the note and the customer, is written with `seller_id` null and
store visibility, and a second thin entry for the supplier names only the action, the order
number, the lines and the amount (ACCESS.md §7.3; DATA-MODEL.md §2.2).

**#1017 partner SMS entries** (Platform API, partner visibility, the partner's own log): `partner.sms_account_saved` (the
provider, `replaced` as its reason when it replaced the provider's account), `partner.sms_account_tested` (the status before
and after), `partner.sms_account_removed`, `partner.sms_route_set` (the route as its reason, the provider before and after, only when it
changed), `partner.sms_enabled` and `partner.sms_disabled` (the switch's before and after, only when it changed). None
carries an auth key, a token, an access key, a SID or a template id.

**#1504 partner WhatsApp entries** (Platform API, partner visibility, the partner's own log): `partner.whatsapp_account_saved`
(the phone-number id before and after, `replaced` as its reason when it replaced the account), `partner.whatsapp_account_tested`
(the status before and after, and what Meta refused as its reason: `token`, `phone_number`, `business_account` or `template`),
`partner.whatsapp_account_removed` (the switch going off with it, when it was on), `partner.whatsapp_enabled` and
`partner.whatsapp_disabled` (the switch's before and after, only when it changed; `test_rejected` as its reason when a
rejected check turned it off). None carries the token. `partner.whatsapp_account_chosen` (#1543): whose account sends,
`own` or `dripfunnel`, before and after, only when it changed; a route set to Shopevy's is `partner.sms_route_set` with
`dripfunnel` as its after.

**#1543 Shopevy's SMS and WhatsApp entries** (Admin API, the staff member as actor). Shopevy's own accounts, staff
visibility, the staff member's reason as the reason (none for a test): `platform.sms_account_saved` (the provider, before
and after: null when new), `platform.sms_account_tested` (the status before and after), `platform.sms_account_removed`,
`platform.sms_route_set` (the route's provider before and after, only when it changed), `platform.whatsapp_account_saved`
(the phone-number id before and after), `platform.whatsapp_account_tested` (the status before and after; what Meta refused
as its reason), `platform.whatsapp_account_removed` (the switch going off with it, when it was on), `platform.whatsapp_enabled`
and `platform.whatsapp_disabled` (before and after; `test_rejected` as its reason when a rejected check turned it off).
Admin's switches for one partner, partner visibility, on the partner's own log, the partner as target, the reason given:
`partner.df_sms_enabled`, `partner.df_sms_disabled`, `partner.df_whatsapp_enabled`, `partner.df_whatsapp_disabled`,
`partner.df_maps_enabled`, `partner.df_maps_disabled` (`df_sms_enabled`, `df_whatsapp_enabled` or `df_maps_enabled` before and
after, only when it changed). None carries an auth key, a token, an access key, a SID or a template id.

Google Maps keys (#1612). Shopevy's, staff visibility, the reason given: `platform.maps_key_saved` (`key` going from `saved`
to `replaced` when it replaced one), `platform.maps_key_tested` (the status before and after; what Google refused as its
reason), `platform.maps_key_removed`, `platform.maps_enabled` and `platform.maps_disabled` (`maps_enabled` before and after;
`test_rejected` as the reason when a rejected check turned it off). A partner's own, on its own log: `partner.maps_key_saved`
(`replaced` as its reason when it replaced one), `partner.maps_key_tested`, `partner.maps_key_removed` and
`partner.maps_key_chosen` (`maps_account` before and after). None carries a key, not even its last four.

**#1744 plan billing entries.** On the partner's log: `partner.razorpay_connected` (the mode as its reason; the key hint
before and after, never a secret) and `partner.razorpay_disconnected`. On the store's: `billing.plan_changed` (by the Owner,
or by Razorpay with `razorpay` or `paid` as its reason), `billing.payment_method_set` (the method before and after: a card's brand and last four, or UPI's masked handle),
`billing.renewed` (the period's end before and after), and `store.past_due` (`razorpay_pending`, `razorpay_halted` or
`razorpay_cancelled` as its reason), `store.paid` and `store.restored` with Razorpay as the actor. None carries a key, a token
or a card number.

**#1841 plan keep entries** (SAAS §6.2). By the Owner: `billing.staff_kept`, `billing.suppliers_kept` and
`billing.riders_kept`, beside `billing.products_kept`. By the job labelled `Billing`, the plan's name as the reason, one per
person: `member.plan_paused` and `member.plan_restored`, `supplier.plan_paused` and `supplier.plan_restored`,
`rider.plan_paused` and `rider.plan_restored`. A paused rider's first sign-in refused is `rider.sign_in_failed` with `plan_limit`.

**#1842 plan keep entries** (SAAS §6.2). By the Owner: `billing.offers_kept`, `billing.currencies_kept` and
`billing.languages_kept`. By the job labelled `Billing`, the plan's name as the reason, one per item: `offer.plan_paused`
and `offer.plan_restored`, `currency.plan_paused` and `currency.plan_restored`, `language.plan_paused` and
`language.plan_restored`.

**#1843 plan switch entries** (SAAS §6.2), by the job labelled `Billing`, the plan's name as the reason:
`plan.feature_paused` and `plan.feature_restored` per switch (target the plan key); `domain.plan_ending` (with
`serves_until`), `domain.plan_paused` when the cron passes that date, and `domain.plan_restored`.

**#1943 plan billing entries.** On the partner's log: `partner.stripe_connected` (the mode as its reason; the key hint before
and after, never a secret) and `partner.stripe_disconnected`. On the store's: `billing.plan_changed` (by the Owner on
Checkout's return, with the plan and the card's brand and last four, or by Stripe), and `store.past_due`, `store.paid` and
`store.restored` with Stripe as the actor, as #329's are. None carries a key, a token or a card number.

**Plan provider per currency (SAAS §7.6).** On the partner's log: `partner.plan_provider_set` (the currency as its reason;
the provider before and after). On the store's: `billing.provider_moved` by the job, reason `partner_changed_provider`, the
provider before and after, once its old subscription is cancelled and forgotten. Neither carries an id from the provider.

**#1942:** `billing.plan_notice_dismissed`, by the Owner who dismissed the partner's plan-change notice for every Owner
(SAAS §6.2), the store as its target.

**#842 dispatch entries.** `delivery.created`, `delivery.ready`, `delivery.offered` (one per broadcast),
`delivery.accepted`, `delivery.assigned`, `delivery.cancelled`, `delivery.declined`, `delivery.unassigned`
and `delivery.handed_back` name the delivery; `rider.went_online` and `rider.went_offline` name the rider.
**#868 mobile app entries.** `mobile_app.file_uploaded` (an app image stored, naming the key and its kind) and `mobile_app.assets_saved` (a new version of the store's app images and listing text, naming the version), both the Owner's as `person`; neither holds the text or the image.
The sweep and the offer job write as `job`, a rider as `rider`, and a merchant member as `person` (a support
session's entries are rewritten to the session, §4); `delivery.created` at placement takes the placing actor.
A rider's position is never logged (`rider_position`, §5; DELIVERY §7).
**#843 carrying entries.** `delivery.picked_up` (with the `local` shipment's `order.shipped`, by the rider on the
`delivery` API), `delivery.delivered` (by the rider, with `order.marked_paid` by the rider for cash on delivery; or by the
merchant with its reason, and `order.marked_paid` by the merchant when it says the cash was received), `delivery.failed` (the reason, never the note), `delivery.code_refused` (the try's number, never the
code), `delivery.code_unconfirmed` and `delivery.recalled` (`recalled` or `unconfirmed`) name the delivery.

**Reads are not logged**, with one exception: every support session logs what it opened,
because the merchant has a right to know what support looked at (ACCESS.md §8). Built on #331: each query field
a support session runs is a `support_session.viewed` entry, store visibility, naming the field and
any id it was given, never its other arguments, and so is each file it opens through `/api/assets` or
`/api/documents`, by the file's id; the shell's 15-second `storeState` poll is not one.
A session's lifecycle (entered, write requested, allowed or denied, ended) has partner visibility,
so the partner reads it as the store does. A second
exception: **staff opening a customer's detail page** in the admin console is logged
(`customer.viewed`, staff-only visibility). Staff
impersonation (ACCESS.md §8.1) logs reads the same way, as the user with the staff member
`on_behalf_of`.

---

## 4. The entry

| Field | Holds |
|---|---|
| `id`, `occurred_at` | Opaque id; UTC time |
| `category` | `auth`, `write`, `support`, `system`, `security` |
| `action` | Stable code, e.g. `store.suspended`, `product.updated`, `customer.signed_in` |
| `result` | `success`, `denied`, `failed` |
| `actor_kind`, `actor_id` | `staff`, `partner_user`, `person` (merchant or vendor), `customer`, `rider` (#839, DELIVERY.md §4), `api_key`, `app_grant`, `support_session`, `job`, `provider`, `anonymous`, `agent` (an AI agent through a store's MCP server or a payment link it asked for, its label as `actor_label`, the API `mcp`: `order.placed`, `order.cancelled`, `order.return_requested`, `customer.agent_connected`, `customer.agent_disconnected`; [AGENTS.md](AGENTS.md) §7) |
| `actor_label` | Name and email at the time, so the entry reads well after renames (§8 on erasure). A `person` entry recorded without one takes it from the person's user row when it is written (#1488), once, in the activity writer, so no module has to pass it; `job` entries and entries recorded before then stay nameless, and the log shows "The system" for those only. Every action code a store can see has wording in the merchant portal, checked by a test |
| `on_behalf_of` | The real agent: the partner user behind a support session, or the staff member impersonating a user (with the impersonation id). Null for a staff setup session (ACCESS.md §8.2), where the staff member is the `actor` |
| `access_ref` | The support session, impersonation or setup session the action ran under, as an id; null for a person's own session |
| `partner_id`, `store_id`, `seller_id` | The scope the action happened in; null where it doesn't apply |
| `customer_id` | The shopper the action concerns, as actor or subject |
| `target_type`, `target_id`, `target_label` | What was acted on (`product`, `order #1042`, `partner Northstar`) |
| `changes` | For updates: the fields changed, with before and after for non-sensitive fields (§4.1) |
| `reason` | Required where the action needs one (suspend, support session, staff and partner writes to a store's account). For `staff.sign_in_refused` it is the refusal code (§4.2) |
| `api`, `host`, `request_id` | Which API, which host, and the request id that links to technical logs |
| `ip`, `user_agent` | For `auth` and `security` entries only; both shown in full to every staff role, and to nobody outside Shopevy (decided on #44: viewing one entry is not bulk extraction, so the export leaves the IP out) |
| `visibility` | Lowest audience allowed: `staff`, `partner`, `store`, `self` (§6) |

### 4.1 What never goes in an entry

- Passwords, tokens, API key secrets, session ids, verification codes, payment credentials,
  full card numbers, bank details. A field on the redaction list is recorded as "changed"
  with no values.
- Whole request payloads. Only the changed fields, and only as §4 allows.
- Shopper personal data beyond `customer_id` and `actor_label` (for example, an address
  change records "address changed", not the address).
- The free text of a search. An export's entry records its filter with the search text
  replaced by `searched`, since it is often a person's name or email.
- A shopper's answers to a product's questions (#1367): the text typed, the choices picked, an
  uploaded file's contents or name, its R2 key and any signed link to it. An entry about an
  order or its line names them, never their answers; the same holds for every technical log
  line (§9), an `ANSWERS_INVALID` refusal included, which names the question and the reason only.

The redaction list lives in `apps/api/src/core/redaction.ts` (in `core/`, so the writer in
`saas/` can use it; built on #15), matched on whole words of the field name, and a test fails
if a field on it appears in any entry.

### 4.2 Why a staff sign-in was refused

Every refused staff sign-in answers the caller identically (CONSOLE-DESIGN A1), so the cause
lives only in the entry's `reason`, as one of a fixed set of codes:

| Code | Meaning |
|---|---|
| `missing_code` | The callback arrived with no authorization code |
| `missing_handshake` | No handshake cookie, so the sign-in did not start here |
| `state_mismatch` | The `state` did not match the one we issued: a forged or replayed callback |
| `bad_claims` | The provider returned claims that failed validation |
| `unknown_subject` | No `staff_user` has that `sso_subject` |
| `staff_suspended` | The staff member is suspended |
| `staff_not_active` | The staff member exists but is not active for another reason (invited) |
| `provider_refused` | The provider rejected the exchange |
| `provider_unconfigured` | No identity provider is wired up (#89) |

They are literals, never interpolated, so an entry cannot carry a subject or an email.

---

## 5. How entries are written

- **By declaration, never by hand.** Every mutation's scope declaration (ACCESS.md §3.1)
  names its action code; the GraphQL layer writes the entry. A mutation without an action
  code fails the structural test.
- **In the same transaction** as the change. If the entry can't be written, the change
  doesn't commit; a rolled-back change leaves no entry.
- **Sign-ins, sign-outs and failures** are written by `auth/`, including the Shop API's
  customer sign-in.
- **Denied** attempts are written with `result = denied` in the same request.
- **Jobs and webhooks** write with `actor_kind = job` or `provider`.
- **Append-only**: the application's database role may insert, never update or delete
  (except the retention job, §8). A test proves it.
- Code lives in `apps/api/src/saas/activity/` (writing and querying),
  `apps/api/src/db/schema/activity.ts` (the row) and `apps/api/src/db/scoped/activity.ts`
  (the SQL, behind the scoped layer like every tenant table). `apps/api/src/auth/activity.ts`
  holds the entry shape and the sign-in entries; the writer is passed in from the
  composition root, since `auth/` sits below `saas/` (api/README.md §4).
- **Built on #15, decided on #33.** A mutation's declaration carries `audit: '<action>'` and
  the schema refuses to build without it, or `unlogged: '<rule>'` naming one of the writes §3 leaves out (`cart`: a shopper's cart, built on #308;
  `payment_return`: a shopper back from paying, whose read-back writes only the settlement, which the provider's
  `order.paid` records, #309; `studio_renewal`: a studio session's renewal every two minutes, which only re-checks the seat
  and moves the session's expiry, #318; `studio_activity`: the studio's focus or typing at most every 30 seconds, which
  writes nothing but wakes the store's container, #1241; `rider_position`: a rider's position report, whose coordinates never enter a log, #842); the rule is a closed list in `apis/graphql/scope.ts`, so a new one is a change
  to this section. The entry is written **by the service, inside the
  transaction that makes the change**, because only the service holds that transaction; the
  declaration names the action the mutation records when it does what it is named for, and a
  structural test checks every declared action is one the service writes
  (`saas/partners/service.ts` `partnerAudit`). A mutation records one entry per fact it
  changes: creating a partner and sending its Owner invitation in one call is two entries,
  and the first of two approvals is `partner.approval_recorded`, not `partner.approved`.
- **The table is partitioned by month** (§1). The migration creates the partitions to the end
  of 2027 plus a default one; the retention job (§8) creates later months and drops old ones.
  Nothing is granted on a partition, so rows are reachable only through the parent and its
  policies.
- **Side effects** go in `outbox` in the same transaction (api/README.md §5), through
  `saas/outbox`, with an idempotency key the scoped layer prefixes with the kind and the
  scope. `jobs/queues/outbox-relay.ts` delivers them after commit from a one-minute schedule
  that claims what is due **and has a registered deliverer**; a kind nobody delivers yet waits
  untouched. Each attempt takes a lease, times out, and backs off exponentially to a limit,
  after which the row is marked failed and kept; `delivered_at` makes a replay a no-op. A
  request may insert into the outbox and nothing else. A per-row path fed by a Queue message
  is added by the first effect that needs lower latency than the sweep.

---

## 6. Who sees what

Each API only ever returns entries in its caller's scope; filtering is on the server, like
every other tenant read.

| Viewer | Where | Sees |
|---|---|---|
| **Shopevy staff** (every staff role) | Admin console › Activity log; Activity tabs on partner and store pages | Everything, including `security` entries, IPs and user agents. Can follow **one person across every store and partner** |
| **Partner user** | Partner console › Settings › Activity log; Activity tab on each merchant | Its own users' actions; staff actions on its partner account and merchants' accounts; support sessions its users opened; account-level events on its merchants (plan, trial, suspension, provisioning). **Never** anything inside a store, or any shopper |
| **Merchant Owner** | Merchant portal › Settings › Activity log | Everything in the store: people, vendors, API keys, apps, support sessions (and what they opened), shoppers' account events and orders |
| **Merchant Manager** | Merchant portal › Store activity (user menu, since Settings is the Owner's); customer page › Activity; own activity | Everything the Owner sees, to read; the export stays the Owner's (below; decided on #184); their own actions |
| **Merchant Staff** | Own activity | Their own actions |
| **Vendor** | Own activity | Their own actions only (decided on #184) |
| **Shopper** | Storefront account › Sign-in activity and order history | Their own sign-ins *(release: decide)*, and the events of their own orders (placed, paid, shipped, return, refund), which is how the storefront's order history is read (DATA-MODEL.md §2.2) |

- **"Own activity"** is a profile screen in every portal: the signed-in person's own
  entries in that scope, so anyone can check what was done under their name.
- Accounts are per partner (ACCESS.md §2), so a person's timeline in a portal covers one
  account. Only staff see across stores and partners, and can find every account with the
  same email.
- **Exports** (CSV) of a filtered view: in the admin console, **Super admin and Engineer on
  call only** (decided on #44); every other staff role sees the control disabled with the
  reason. Partner Owner and Admin, merchant Owner in their portals. Every export is itself
  logged. An admin export has no IP column, caps at 100,000 entries, and its download link
  expires after 1 hour (built on #38: an `export_job` of kind `staff_activity`, ending as too
  large rather than as a partial file past the cap). **A partner export (built on #198)** is an `export_job` row
  (DATA-MODEL §2.6): queued through the outbox and built in the partner's own scope, so this
  section's policy decides what it holds. It caps at 10,000 entries (saying when it was cut),
  has no IP or user-agent column, and its CSV is readable for 1 hour after it's built, then deleted
  (the request itself stays in the log as `activity.exported`).
  A **report** export (built on #200) holds no log entries, only account-level totals, so every
  partner role may ask for one (ACCESS §5.3 `exports`); it is logged as `report.exported`.
  A store's **product or stock export** (built on #301) is a `catalog_export` row (DATA-MODEL
  §7.10) built the same way in the asker's scope, so a supplier's holds its own rows; it caps at
  10,000 rows, its CSV is readable by the asker for 1 hour, and the request is logged as
  `catalog.exported` with any search text replaced by `searched`.
  **A store's Activity log** (built on #331) is read by the Owner and the Manager (`activity.read`),
  through the log's own policy, and exported by the Owner alone (`activity.export`, never a support
  session) as a `catalog_export` of kind `activity`: built in the Owner's scope, capped at 10,000
  entries (its last line says when it was cut), with the partner export's columns and no IP or user
  agent, readable by the asker for 1 hour, and logged as `activity.exported` with the search text
  replaced by `searched`.

---

## 7. Searching and filtering

The same log screen in all three portals, fed by each app's API. The component lives in
`apps/ui/admin/src/features/common/` until a second **portal** needs it, then moves to
`apps/ui/shared/` (decided on #44); the admin console's screen is FIRST-RELEASE.md §9.

- **Filter by person first**: a typeahead over the people in the viewer's scope (staff,
  partner users, merchants, vendors, shoppers). Choosing one shows that person's timeline.
- **Other filters**: actor kind, category, action, result, target (type and id), store,
  partner, vendor, date range. Staff also: IP. Every filter is in the URL, so a filtered view
  can be bookmarked and shared.
- **Search box** over actor and target labels ("Priya", "order 1042", "Northstar").
- **Newest first**, keyset pagination (never page numbers over millions of rows).
- **Every name is a link**: clicking a person opens their timeline, clicking a target opens
  its page (with its own Activity tab).
- **An entry expanded** shows the changes (before and after), the reason, the session or
  support agent, and for staff the request id.
- **Plain words** (the Platform API returns the code and its facts, and the partner console
  words them, built on #198): each action code has a message per locale ("Priya suspended Mehta
  Textiles: chargeback"), never the raw code. The codes so far are listed in
  `apps/ui/admin/src/api/activityActions.ts`, the draft contract offered to #38.

**Indexes** (declared on the parent, so per monthly partition; built on #15): each of
`(actor_kind, actor_id)`, `(store_id)`, `(partner_id)`, `(customer_id)`,
`(target_type, target_id)` and `(action)` followed by `(occurred_at desc, id desc)`, plus
`(occurred_at desc, id desc)` alone for the unfiltered page. The keyset cursor is the pair
`(occurred_at, id)`, opaque to the client, and every page also bounds `occurred_at` so the
planner prunes partitions. The search box (built on #331, for the store's log) is a plain `ilike` over
`actor_label`, `on_behalf_of_label` and `target_label` within the store's own rows, and the store's
"What" filters by an action's family (`product` of `product.updated`). Trigram indexes on `actor_label` and `target_label` for the search
box *(decide)*. Row-level security per §6, not only on `store_id`: a partner reads entries with
`visibility = partner` in its partner; a store reads `store` and `self` entries in its store and
the `partner` ones that name it (account-level events: plan, trial, suspension, provisioning);
a supplier only those under its `seller_id`; a shopper only their own `customer_id`.

---

## 8. Retention, archive and erasure

- **13 months searchable**: partitions older than 13 months are exported by a monthly Cron
  job to compressed files on R2 (one per month, `activity/YYYY-MM`), verified, then dropped.
- **7 years in the archive**, then deleted. Staff can restore a month for an investigation;
  restoring is logged.
- **Erasure requests** (GDPR, DPDP): a deleted shopper, merchant person or partner user is
  **pseudonymised**: their `actor_label` becomes "Deleted user" and their personal fields in
  entries are cleared; ids stay, so the history of what happened stays intact. Archive files
  hold ids and codes only, never labels, so they need no rewriting *(confirm)*.
- **A rider** (#874): erasing one (the Owner's `eraseRider`, or their own Delete my account) replaces their name in the entries
  that name them, `target_label` and `actor_label`, with "Former rider". The log stays append-only for every role: the one
  function that may change those two columns, `erase_rider_labels()` (migration 0372), is run by the erasure in system scope
  and touches only entries naming that rider. The erasure itself is logged as `rider.erased` with its reason, and an export of
  their data as `rider.data_exported`, each under the label "Former rider" or the rider's name as it was.
- A closed store's entries follow the store's retention window (SAAS.md §4.2), then the same
  archive rules.
- **The outbox** (decided on #15): its payload is what a deliverer needs and may hold an
  address, so the same retention job deletes delivered rows after 30 days and failed ones after
  90, and an erasure request clears the payload of any row that names the person. Nothing is
  archived from it.

---

## 9. Technical logs

- Structured JSON from the Worker: request id, API, host, partner, store and seller ids,
  status, duration, error code. **No personal data, no payloads.**
- Workers Logs for recent search; Logpush for long-term storage *(destination open)*.
- The activity entry's `request_id` links a user's action to its technical trace.
- An error names what failed as a class and a SQLSTATE or system code (`PostgresError:28P01`),
  never its message. A Workflow step's error arrives as a plain `Error` whose message starts
  with its class and a colon; it names that class only when the caller lists it as one its
  steps throw, and nothing else of the message (#784). `sign_in_unavailable` is an outage
  during the staff sign-in (the browser lands on the sign-in screen's unavailable state, and
  no refusal is recorded);
  `request_failed` is an error nothing caught, answered as a plain 500; `db_ping_failed` and
  `db_health_check_failed` are the health check's probe and its connection. Email (#274):
  `email_sent`, `email_skipped` (`link_closed`, `no_recipient`, `suppressed`, `held`, and `tenant_mismatch` when the payload's store or partner isn't the outbox row's),
  `email_sender_refused` with SES's error type when it refuses a partner's own Email sender address and the email is resent from the fallback (#1579),
  `email_refused` with SES's error type when the last address is refused too, and `ses_event` for the bounce hook. Never an address.
  A store build's calls (#517): `build_call` with `<step>:<outcome>` (`start:accepted`, `credentials:refused:wrong_state`,
  `report:unavailable:keys_unavailable`), never the token, the credential or a link.
  Checkout (#876): `checkout_refused`, one line for each call the Shop API's checkout refuses (`placeOrder`, `payOrder`, `orderHistory`), with the request id, the store id and `<operation>:<reason>` as the code (`placeOrder:OUT_OF_STOCK`, `payOrder:PAYMENT_UNAVAILABLE`); a payment provider's failure arrives as its refusal's reason, and the engine's `payment_refused` already names the provider. Never the cart, the amount, the address or who the shopper is.
  Dispatch (#872): `metric` is one measurement (`metric` names it, `value` is its number, `code` is Expo's error code for `push_send_failed`), tagged with the store id only (DELIVERY §3, Measured). A failure is `dispatch_offer_failed` (the offer job), `push_failed` and `push_receipts_failed` (a send or a receipt read that failed outright), or `dispatch_sweep_failed`, each with the error's class and SQLSTATE or system code, never its message.
  The studio (#1241): `studio_stopped` when the alarm stops a container, with the rule as the code (`closed-stop`,
  `idle-stop`, `cap-stop`, storefront AI-STUDIO §7); `studio_save_failed` when a change's save behind the frame gave up
  after its retries (the change stays kept in the Durable Object), with the error's class and code;
  `studio_save_unconfirmed` when a request answered a change whose save gave up, the change applied and kept (`kept`,
  or the RPC's error); `studio_reapply_refused` when a kept change reapplied after a restart failed the gate, with its first rule.
  Never a file, a request's words or a commit.
  Core upgrades (#1416): `core_upgrade_skeleton` once an upgrade's commit is made, with the new core as the code and
  `paths`, the platform's own template files it wrote or removed (storefront ARCHITECTURE §7.1), never their contents.
  The old hooks host (#2140): `old_hooks_host`, one line for each call on `OLD_HOOKS_HOST`, with the request id and the route kind
  as the code (`fastrr`, `couriers:shiprocket`, `razorpay_partner`, `stripe_partner`, `maps`, `stripe`, `github`, `shopify`, `ses`,
  `builds`, `other`) and the store or partner id the address names; a payment address's code is `payments:<provider>:<payment account id>`,
  which names the store in the database. Never the query or the body. It names who still has to update their dashboard.
  Couriers (#311): `label_not_kept` and `pickup_not_kept` when a label or pickup was bought at the courier but couldn't be
  kept here, with `<courier>:<the courier's id>` as the code, so support can cancel or refund it there.
- **Credentials in a URL, in its path or its query, are never logged:**
  - the studio frame's session id (storefront AI-STUDIO §8) is written as `/__studio/:session/…`;
  - the preview link's token (storefront PREVIEW §5 step 2) is written as `/__open?t=:token`;
  - the edge Worker's automatic invocation logs are off;
  - the API Worker's automatic invocation logs and traces are off on dev and prod (#733): they record the request and outbound fetch URLs, and some routes carry a token in the query (`?token=` on the support and impersonation handoffs, a link token); only the app's own redacted lines are kept;
  - the shop zone's request logs (`my-store.one`, dev's shops included since #2139) leave out the request path and query
    (`ClientRequestURI`, `ClientRequestPath`, `ClientRequestQuery` are not among each zone's Logpush
    fields; set by hand in the Cloudflare dashboard, setup/dev.md and setup/prod.md).

  A logging test fails if either value appears in a log line. **Built on #317**: store-proxy writes one line per
  request with the host, the path redacted as above and never a query, the status and the time
  (`store-proxy/src/index.ts` `loggedPath`); its `observability` and `logpush` are off in `wrangler.jsonc`.

---

## 10. Testing

- **Structural**: every mutation declares an action code; nothing on the redaction list
  appears in any entry; the application role can't update or delete entries.
- **Transactional**: a rolled-back change leaves no entry; a failed entry write rolls back the
  change.
- **Isolation**: log queries join the isolation matrix (ACCESS.md §11): a partner never sees
  another partner's entries or any shopper entry; a vendor sees only their own; a merchant
  never sees another store's.
- **Coverage**: one test per level that performs a sign-in and a write and finds both entries.

---

## 11. Open questions

- ~~May Managers see the whole store log, or only customers' activity and their own?~~ **Settled
  2026-10-04** on #184 (§6): the whole store log.
- ~~Do vendors see their own actions (proposed), or nothing?~~ **Settled 2026-10-04** on #184 (§6):
  their own.
- Do shoppers get a "Sign-in activity" screen in their storefront account, and in which
  release?
- IP addresses: kept for 13 months for `auth` and `security` entries, staff-only (proposed),
  or truncated?
- Free-text search: Postgres trigram indexes, or full-text search?
- Archive format on R2 (compressed JSON lines or Parquet), and who may restore.
