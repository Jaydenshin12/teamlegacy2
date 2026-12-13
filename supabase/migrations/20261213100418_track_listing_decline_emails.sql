alter table public.email_delivery_logs
  drop constraint if exists email_delivery_logs_email_type_check;

alter table public.email_delivery_logs
  add constraint email_delivery_logs_email_type_check
  check (email_type in ('listing_approved','listing_rejected','edit_approved','edit_rejected'));

alter table public.email_delivery_logs
  drop constraint if exists email_delivery_logs_target_check;

alter table public.email_delivery_logs
  add constraint email_delivery_logs_target_check
  check (
    (email_type in ('listing_approved','listing_rejected') and listing_id is not null and edit_request_id is null)
    or (email_type in ('edit_approved','edit_rejected') and listing_id is not null and edit_request_id is not null)
  );
