-- Permission tests (roles, teams, projects). Run with:  cd frontend && npm run test:db
-- Everything runs in one transaction that is always rolled back: the test users, teams and
-- projects below never reach the database. Each check prints PASS or stops with FAIL.

-- ── Fixtures (as the database owner) ─────────────────────────────────────────
CREATE FUNCTION pg_temp.ok(cond boolean, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF cond IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL: %', label; END IF;
  RAISE NOTICE 'PASS: %', label;
END $$;
GRANT EXECUTE ON FUNCTION pg_temp.ok(boolean, text) TO authenticated;

-- Act as a user: auth.uid() / auth.jwt() read these claims.
CREATE FUNCTION pg_temp.act(uid uuid, mail text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'email', mail)::text, true);
$$;

INSERT INTO auth.users (instance_id, id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'zz-staff@test.local',   '{"full_name":"T Staff"}',   now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'zz-pm@test.local',      '{"full_name":"T PM"}',      now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'zz-out@test.local',     '{"full_name":"T Out"}',     now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'zz-sponsor@test.local', '{"full_name":"T Sponsor"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'zz-lead@test.local',    '{"full_name":"T Lead"}',    now(), now());

INSERT INTO public.teams (id, code, name) VALUES
  ('b0000000-0000-4000-8000-00000000000a', 'ZZTX', 'Test team X'),
  ('b0000000-0000-4000-8000-00000000000b', 'ZZTY', 'Test team Y');
INSERT INTO public.projects (id, code, name, team_id) VALUES
  ('c0000000-0000-4000-8000-00000000000a', 'ZZ-PA', 'Test project A (team X)', 'b0000000-0000-4000-8000-00000000000a'),
  ('c0000000-0000-4000-8000-00000000000b', 'ZZ-PB', 'Test project B (team Y)', 'b0000000-0000-4000-8000-00000000000b');
INSERT INTO public.members (project_id, name, email, type, user_id, project_role) VALUES
  ('c0000000-0000-4000-8000-00000000000a', 'T Staff', 'zz-staff@test.local', 'internal', 'a0000000-0000-4000-8000-000000000001', 'member'),
  ('c0000000-0000-4000-8000-00000000000a', 'T PM',    'zz-pm@test.local',    'internal', 'a0000000-0000-4000-8000-000000000002', 'pm');
UPDATE public.profiles SET role = 'sponsor', is_sponsor = true WHERE id = 'a0000000-0000-4000-8000-000000000004';
INSERT INTO public.team_leads (team_id, user_id) VALUES ('b0000000-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-000000000005');
UPDATE public.profiles SET role = 'team_lead' WHERE id = 'a0000000-0000-4000-8000-000000000005';

SET LOCAL ROLE authenticated;

-- ── Staff (member of project A) ──────────────────────────────────────────────
SELECT pg_temp.act('a0000000-0000-4000-8000-000000000001', 'zz-staff@test.local');
SELECT pg_temp.ok(public.can_read_project('c0000000-0000-4000-8000-00000000000a'), 'Staff reads own project');
SELECT pg_temp.ok(NOT public.can_read_project('c0000000-0000-4000-8000-00000000000b'), 'Staff cannot read a project they are not in');
SELECT pg_temp.ok((SELECT count(*) FROM public.projects WHERE code IN ('ZZ-PA', 'ZZ-PB')) = 1, 'Staff project list shows only their project (RLS)');
SELECT pg_temp.ok(NOT public.can_manage_project('c0000000-0000-4000-8000-00000000000a'), 'Staff cannot manage the project');
SELECT pg_temp.ok(public.can_access_project_screen('c0000000-0000-4000-8000-00000000000a', 'tasks', 'write'), 'Staff can edit tasks');
SELECT pg_temp.ok(NOT public.can_access_project_screen('c0000000-0000-4000-8000-00000000000a', 'risks', 'write'), 'Staff cannot edit risks');
SELECT pg_temp.ok(NOT public.can_view_budget('c0000000-0000-4000-8000-00000000000a'), 'Staff cannot see the budget without the tick');
-- self-promotion
DO $$ BEGIN UPDATE public.profiles SET is_super_admin = true WHERE id = auth.uid(); EXCEPTION WHEN others THEN NULL; END $$;
SELECT pg_temp.ok((SELECT is_super_admin IS NOT TRUE FROM public.profiles WHERE id = auth.uid()), 'Staff cannot make themself Super Admin');
DO $$ BEGIN PERFORM public.switch_role('admin'); EXCEPTION WHEN others THEN NULL; END $$;
SELECT pg_temp.ok((SELECT role FROM public.profiles WHERE id = auth.uid()) = 'member', 'Staff cannot switch to a role they do not hold');
DO $$ DECLARE blocked boolean := false;
BEGIN
  BEGIN INSERT INTO public.audit_log (action) VALUES ('fake'); EXCEPTION WHEN others THEN blocked := true; END;
  PERFORM pg_temp.ok(blocked, 'Staff cannot write the audit log directly');
END $$;

-- ── PM of project A ──────────────────────────────────────────────────────────
SELECT pg_temp.act('a0000000-0000-4000-8000-000000000002', 'zz-pm@test.local');
SELECT pg_temp.ok(public.can_manage_project('c0000000-0000-4000-8000-00000000000a'), 'PM manages their project');
SELECT pg_temp.ok(NOT public.can_manage_project('c0000000-0000-4000-8000-00000000000b'), 'PM cannot manage another project');
SELECT pg_temp.ok(public.can_access_project_screen('c0000000-0000-4000-8000-00000000000a', 'risks', 'write'), 'PM can edit risks');
SELECT pg_temp.ok(public.can_view_budget('c0000000-0000-4000-8000-00000000000a'), 'PM sees the budget');

-- ── Outsider (in no project) ─────────────────────────────────────────────────
SELECT pg_temp.act('a0000000-0000-4000-8000-000000000003', 'zz-out@test.local');
SELECT pg_temp.ok(NOT public.can_read_project('c0000000-0000-4000-8000-00000000000a'), 'Outsider cannot read project A');
SELECT pg_temp.ok((SELECT count(*) FROM public.projects WHERE code IN ('ZZ-PA', 'ZZ-PB')) = 0, 'Outsider project list is empty (RLS)');

-- ── Project Sponsor (every project, view only) ───────────────────────────────
SELECT pg_temp.act('a0000000-0000-4000-8000-000000000004', 'zz-sponsor@test.local');
SELECT pg_temp.ok(public.can_read_project('c0000000-0000-4000-8000-00000000000a') AND public.can_read_project('c0000000-0000-4000-8000-00000000000b'), 'Sponsor reads every team''s projects');
SELECT pg_temp.ok(NOT public.can_manage_project('c0000000-0000-4000-8000-00000000000a'), 'Sponsor cannot manage');
SELECT pg_temp.ok(NOT public.can_access_project_screen('c0000000-0000-4000-8000-00000000000a', 'tasks', 'write'), 'Sponsor cannot edit tasks');

-- ── Team Lead of team X ──────────────────────────────────────────────────────
SELECT pg_temp.act('a0000000-0000-4000-8000-000000000005', 'zz-lead@test.local');
SELECT pg_temp.ok(public.can_manage_project('c0000000-0000-4000-8000-00000000000a'), 'Team Lead manages their team''s project');
SELECT pg_temp.ok(NOT public.can_read_project('c0000000-0000-4000-8000-00000000000b'), 'Team Lead cannot read another team''s project');
SELECT pg_temp.ok((SELECT count(*) FROM public.projects WHERE code IN ('ZZ-PA', 'ZZ-PB')) = 1, 'Team Lead project list is their team only (RLS)');
