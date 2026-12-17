-- Employee directory per team: the source for project Members (internal) and for new user accounts.
-- Seen and managed only by the team's managers: Super Admin, the Team Lead (acting as Team Lead),
-- and anyone who is PM (members.project_role = 'pm') of a project of that team. Staff do not see it.
-- Editing an employee updates the project Members linked to them (name, nickname, email, tel, position).

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id),
  full_name text not null check (length(btrim(full_name)) > 0),
  nickname text not null default '',
  email text not null default '',
  tel text not null default '',
  position text not null default '',
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists employees_email_key on public.employees (lower(email)) where email <> '';
create index if not exists employees_team_idx on public.employees (team_id);

alter table public.members add column if not exists employee_id uuid references public.employees(id) on delete set null;
create index if not exists members_employee_idx on public.members (employee_id);

-- Teams whose employees the current user manages.
create or replace function public.my_employee_teams()
returns setof uuid language sql stable security definer set search_path = public as $$
  select t.id from public.teams t
  where public.is_active_admin()
     or (public.current_user_role() = 'team_lead' and t.id = public.my_lead_team())
     or (public.current_user_role() not in ('sponsor', 'client', '')
         and exists (select 1 from public.projects pr where pr.team_id = t.id and public.my_project_role(pr.id) = 'pm'));
$$;
create or replace function public.can_manage_employees(p_team_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.my_employee_teams() x where x = p_team_id);
$$;
-- "Has a sign-in account" for the list (profiles of other people are not readable by a PM).
create or replace function public.has_user(e public.employees)
returns boolean language sql stable security definer set search_path = public as $$
  select e.email <> '' and exists (select 1 from public.profiles p where lower(p.email) = lower(e.email));
$$;
grant execute on function public.my_employee_teams() to authenticated;
grant execute on function public.can_manage_employees(uuid) to authenticated;
grant execute on function public.has_user(public.employees) to authenticated;

alter table public.employees enable row level security;
drop policy if exists employees_select on public.employees;
drop policy if exists employees_insert on public.employees;
drop policy if exists employees_update on public.employees;
drop policy if exists employees_delete on public.employees;
create policy employees_select on public.employees for select to authenticated using (public.can_manage_employees(team_id));
create policy employees_insert on public.employees for insert to authenticated with check (public.can_manage_employees(team_id));
create policy employees_update on public.employees for update to authenticated using (public.can_manage_employees(team_id)) with check (public.can_manage_employees(team_id));
create policy employees_delete on public.employees for delete to authenticated using (public.is_active_admin());
grant select, insert, update, delete on public.employees to authenticated;

-- Tidy text, stamp updated_at.
create or replace function public.employees_before_write()
returns trigger language plpgsql as $$
begin
  new.full_name := btrim(new.full_name);
  new.nickname := btrim(coalesce(new.nickname, ''));
  new.email := lower(btrim(coalesce(new.email, '')));
  new.tel := btrim(coalesce(new.tel, ''));
  new.position := btrim(coalesce(new.position, ''));
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists employees_before_write on public.employees;
create trigger employees_before_write before insert or update on public.employees
  for each row execute function public.employees_before_write();

-- Changes flow to the linked project Members (all projects, regardless of the editor's project rights).
create or replace function public.employees_sync_members()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.full_name, new.nickname, new.email, new.tel, new.position) is distinct from (old.full_name, old.nickname, old.email, old.tel, old.position) then
    update public.members m
       set name = new.full_name, nickname = new.nickname, email = new.email, tel = new.tel, position = new.position
     where m.employee_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists employees_sync_members on public.employees;
create trigger employees_sync_members after update on public.employees
  for each row execute function public.employees_sync_members();

-- Import: one employee per internal member email (latest row wins for each field that is filled),
-- team = the team of their projects; then signed-in staff of a team not yet listed.
insert into public.employees (team_id, full_name, nickname, email, tel, position, created_by)
select distinct on (lower(m.email))
       p.team_id,
       m.name,
       coalesce((select m2.nickname from public.members m2 where m2.type = 'internal' and lower(m2.email) = lower(m.email) and coalesce(m2.nickname, '') <> '' order by m2.created_at desc limit 1), ''),
       m.email,
       coalesce((select m2.tel from public.members m2 where m2.type = 'internal' and lower(m2.email) = lower(m.email) and coalesce(m2.tel, '') <> '' order by m2.created_at desc limit 1), ''),
       coalesce((select m2.position from public.members m2 where m2.type = 'internal' and lower(m2.email) = lower(m.email) and coalesce(m2.position, '') <> '' order by m2.created_at desc limit 1), ''),
       null
from public.members m join public.projects p on p.id = m.project_id
where m.type = 'internal' and coalesce(btrim(m.email), '') <> '' and p.team_id is not null and coalesce(btrim(m.name), '') <> ''
order by lower(m.email), m.created_at desc
on conflict do nothing;

insert into public.employees (team_id, full_name, email, created_by)
select pr.team_id, coalesce(nullif(btrim(pr.full_name), ''), split_part(pr.email, '@', 1)), pr.email, null
from public.profiles pr
where pr.team_id is not null and coalesce(pr.email, '') <> '' and pr.role not in ('client')
  and not exists (select 1 from public.employees e where lower(e.email) = lower(pr.email))
on conflict do nothing;

update public.members m set employee_id = e.id
from public.employees e
where m.type = 'internal' and m.employee_id is null and coalesce(m.email, '') <> '' and lower(m.email) = lower(e.email);
