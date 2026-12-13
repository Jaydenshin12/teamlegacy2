revoke execute on function public.create_profile_for_new_user() from public, anon, authenticated;
grant execute on function public.create_profile_for_new_user() to supabase_auth_admin;
