-- Cover foreign keys flagged by the Supabase performance advisor.
create index if not exists business_listing_edit_requests_reviewed_by_idx on public.business_listing_edit_requests (reviewed_by);
create index if not exists business_listing_private_owner_id_idx on public.business_listing_private (owner_id);
create index if not exists buyer_inquiries_listing_id_idx on public.buyer_inquiries (listing_id);
create index if not exists buyer_listing_interests_listing_id_idx on public.buyer_listing_interests (listing_id);
create index if not exists listing_files_owner_id_idx on public.listing_files (owner_id);
create index if not exists user_notifications_listing_id_idx on public.user_notifications (listing_id);
