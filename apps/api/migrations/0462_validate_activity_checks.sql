-- 0461's wider activity_log checks, validated in their own transaction: a SHARE UPDATE EXCLUSIVE lock, so log writes go on.
alter table activity_log validate constraint activity_log_actor_kind_check;
alter table activity_log validate constraint activity_log_api_check;
