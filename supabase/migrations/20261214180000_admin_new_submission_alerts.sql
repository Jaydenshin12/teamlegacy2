-- Admin email alerts when a seller submits a listing, resubmits a declined one,
-- or submits an edit request. Sent by the notify-admins-new-submission edge function.
grant select on public.marketplace_admins to service_role;

alter table public.email_delivery_logs
  drop constraint if exists email_delivery_logs_email_type_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_email_type_check
  check (email_type in ('listing_approved','listing_rejected','edit_approved','edit_rejected','admin_new_listing','admin_new_edit'));

alter table public.email_delivery_logs
  drop constraint if exists email_delivery_logs_target_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_target_check
  check (
    (email_type in ('listing_approved','listing_rejected','admin_new_listing') and listing_id is not null and edit_request_id is null)
    or (email_type in ('edit_approved','edit_rejected','admin_new_edit') and listing_id is not null and edit_request_id is not null)
  );
