-- Employees: Thai name (synced to the linked project Members like the other fields),
-- and merge the duplicate Chuenchom Techarungkiat (Members had the email typed as "humnaica.com").

alter table public.employees add column if not exists thai_name text not null default '';

-- Thai name from their Members: a value written in Thai first, then the most used, then the latest.
update public.employees e set thai_name = x.thai_name
from (
  select distinct on (m.employee_id) m.employee_id, btrim(m.thai_name) thai_name
  from public.members m
  where m.employee_id is not null and coalesce(btrim(m.thai_name), '') <> ''
  order by m.employee_id,
    (btrim(m.thai_name) ~ '[ก-๙]') desc,
    count(*) over (partition by m.employee_id, btrim(m.thai_name)) desc,
    m.created_at desc
) x
where x.employee_id = e.id and e.thai_name = '';

create or replace function public.employees_before_write()
returns trigger language plpgsql as $$
begin
  new.full_name := btrim(new.full_name);
  new.thai_name := btrim(coalesce(new.thai_name, ''));
  new.nickname := btrim(coalesce(new.nickname, ''));
  new.email := lower(btrim(coalesce(new.email, '')));
  new.tel := btrim(coalesce(new.tel, ''));
  new.position := btrim(coalesce(new.position, ''));
  new.updated_at := now();
  return new;
end $$;

create or replace function public.employees_sync_members()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.full_name, new.thai_name, new.nickname, new.email, new.tel, new.position)
     is distinct from (old.full_name, old.thai_name, old.nickname, old.email, old.tel, old.position) then
    update public.members m
       set name = new.full_name, thai_name = new.thai_name, nickname = new.nickname, email = new.email, tel = new.tel, position = new.position
     where m.employee_id = new.id;
  end if;
  return new;
end $$;

-- Duplicate: keep chuenchom.t@humanica.com; its Members from the typo row move over (email corrected), typo row removed.
do $$
declare keep uuid; dup uuid;
begin
  select id into keep from public.employees where email = 'chuenchom.t@humanica.com';
  select id into dup from public.employees where email = 'chuenchom.t@humnaica.com';
  if keep is not null and dup is not null then
    update public.members set employee_id = keep, email = 'chuenchom.t@humanica.com' where employee_id = dup;
    delete from public.employees where id = dup;
  end if;
end $$;
