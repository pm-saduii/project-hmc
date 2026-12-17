-- Reset password: a Super Admin / Team Lead gives a user a generated password; the user must change it at next sign-in.
alter table public.profiles add column if not exists must_change_password boolean not null default false;

-- The temporary password's hash, to check the user really chose a new one. No policies: nobody reads it through the API.
create table if not exists public.password_resets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  temp_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.password_resets enable row level security;
revoke all on public.password_resets from anon, authenticated;

-- Server only (service role): mark the password just set as temporary.
create or replace function public.mark_password_temporary(p_user_id uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  insert into public.password_resets (user_id, temp_hash)
  select id, encrypted_password from auth.users where id = p_user_id
  on conflict (user_id) do update set temp_hash = excluded.temp_hash, created_at = now();
  perform set_config('hmc.password_flag', 'on', true);
  update public.profiles set must_change_password = true where id = p_user_id;
end $$;
revoke all on function public.mark_password_temporary(uuid) from public, anon, authenticated;
grant execute on function public.mark_password_temporary(uuid) to service_role;

-- Called by the app after the user set their own password: clears the flag only if the password really changed.
create or replace function public.password_changed()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if exists (select 1 from public.password_resets r join auth.users u on u.id = r.user_id
             where r.user_id = auth.uid() and u.encrypted_password = r.temp_hash) then
    raise exception 'PASSWORD_NOT_CHANGED';
  end if;
  delete from public.password_resets where user_id = auth.uid();
  perform set_config('hmc.password_flag', 'on', true);
  update public.profiles set must_change_password = false where id = auth.uid();
end $$;
revoke all on function public.password_changed() from public, anon;
grant execute on function public.password_changed() to authenticated;

-- Nobody turns the flag on or off by editing their profile (only the two functions above, or a Super Admin / the server).
create or replace function public.guard_must_change_password()
returns trigger language plpgsql security definer set search_path = public as $$
declare claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if new.must_change_password is distinct from old.must_change_password
     and coalesce(current_setting('hmc.password_flag', true), '') <> 'on'
     and coalesce(claims ->> 'role', '') <> 'service_role'
     and claims is not null
     and not public.is_active_admin() then
    raise exception 'FORBIDDEN: the password change flag is set by the system';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_must_change_password on public.profiles;
create trigger trg_guard_must_change_password before update on public.profiles
  for each row execute function public.guard_must_change_password();
