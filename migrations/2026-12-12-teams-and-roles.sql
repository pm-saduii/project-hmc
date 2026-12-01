-- Teams and roles (Phase 1)
--
-- Teams: 5 main teams, each with 1–3 sub-teams. A project belongs to a main team and a sub-team.
-- The sub-team is a reference / filter only; access follows the main team.
--
-- System roles a person can hold (more than one at a time):
--   admin      Super Admin: every team, every setting, every change          (profiles.is_super_admin)
--   team_lead  Lead of ONE main team: creates and edits that team's projects (team_leads)
--   sponsor    Project Sponsor: sees every project, changes nothing          (profiles.is_sponsor)
--   member     Staff: only the projects they are assigned to                 (always)
-- profiles.role is now the role the person is ACTING as. They switch it themselves (switch_role)
-- to any role they hold; after signing in it starts at the lowest one (reset_active_role).
-- Every rule below reads the acting role, so a Sponsor acting as Sponsor can never write.
--
-- Role in a project (members.project_role, internal members only):
--   pm       everything in the project, adds members, prepares Budget Control
--   advisor  approves Budget Control; work screens like a project lead
--   lead     tasks, issues, risks, CR, activities, checklist, lessons, program URL
--   member   tasks, issues, activities, checklist, lessons
-- plus two ticks per person: can_view_budget, can_edit_effort.
-- Per-user screen permissions (profiles.screen_permissions) are no longer used.

BEGIN;

-- ── Teams ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.teams (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE,
  name       text NOT NULL,
  sort_order int  NOT NULL DEFAULT 0,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.sub_teams (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id    uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  code       text NOT NULL UNIQUE,
  name       text NOT NULL DEFAULT '',
  sort_order int  NOT NULL DEFAULT 0,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- A person leads at most one main team; a team can have several leads.
CREATE TABLE IF NOT EXISTS public.team_leads (
  team_id    uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id),
  UNIQUE (user_id)
);

ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS sub_team_id uuid REFERENCES public.sub_teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_projects_team ON public.projects(team_id);

ALTER TABLE public.members ADD COLUMN IF NOT EXISTS project_role text;
ALTER TABLE public.members DROP CONSTRAINT IF EXISTS members_project_role_check;
ALTER TABLE public.members ADD CONSTRAINT members_project_role_check CHECK (project_role IS NULL OR project_role IN ('pm', 'advisor', 'lead', 'member'));
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS can_view_budget boolean NOT NULL DEFAULT false;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS can_edit_effort boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_sponsor boolean NOT NULL DEFAULT false;

-- ── Data: teams, sub-teams, current projects ─────────────────────────────
INSERT INTO public.teams (code, name, sort_order) VALUES
  ('TEAM1', 'Team 1', 1), ('TEAM2', 'Team 2', 2), ('TEAM3', 'Team 3', 3), ('TEAM4', 'Team 4', 4), ('TEAM5', 'Team 5', 5)
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.sub_teams (team_id, code, name, sort_order)
SELECT t.id, s.code, s.code, s.ord
FROM (VALUES ('TEAM1', 'TPS01', 1), ('TEAM1', 'TPS06', 2), ('TEAM1', 'TPS08', 3),
             ('TEAM2', 'TPS03', 1), ('TEAM2', 'TPS04', 2),
             ('TEAM3', 'TPS02', 1), ('TEAM4', 'TPS05', 1), ('TEAM5', 'TPS07', 1)) AS s(team, code, ord)
JOIN public.teams t ON t.code = s.team
ON CONFLICT (code) DO NOTHING;

UPDATE public.projects SET
  team_id = (SELECT id FROM public.teams WHERE code = 'TEAM5'),
  sub_team_id = (SELECT id FROM public.sub_teams WHERE code = 'TPS07')
WHERE team_id IS NULL;

-- Role in the project from the position in the member list (internal staff only)
UPDATE public.members SET project_role = CASE role
    WHEN 'Project Manager' THEN 'pm'
    WHEN 'Project Advisor' THEN 'advisor'
    WHEN 'Project Leader'  THEN 'lead'
    ELSE 'member' END
WHERE type = 'internal' AND project_role IS NULL;
UPDATE public.members SET can_view_budget = true, can_edit_effort = true WHERE project_role = 'pm';
UPDATE public.members SET can_view_budget = true WHERE project_role = 'advisor';

-- ── Roles ─────────────────────────────────────────────────────────────────
ALTER TABLE public.profiles DISABLE TRIGGER trg_guard_profile_privileges;
UPDATE public.profiles SET is_super_admin = (lower(email) = 'saduii@yahoo.com');
INSERT INTO public.team_leads (team_id, user_id)
SELECT t.id, p.id FROM public.profiles p, public.teams t
WHERE lower(p.email) = 'pongsapat.s@humanica.com' AND t.code = 'TEAM5'
ON CONFLICT DO NOTHING;
-- Old roles: admin (not super admin), pm, director, am → staff; screen permissions and "all projects" scope retire.
UPDATE public.profiles SET
  role = CASE WHEN is_super_admin THEN 'admin' WHEN role = 'client' THEN 'client' ELSE 'member' END,
  screen_permissions = NULL,
  project_access_scope = 'member';
ALTER TABLE public.profiles ENABLE TRIGGER trg_guard_profile_privileges;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('admin', 'team_lead', 'sponsor', 'member', 'client'));

-- ── Helpers ───────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT p.role FROM public.profiles p WHERE p.id = auth.uid() AND p.is_active IS DISTINCT FROM false), '');
$$;

CREATE OR REPLACE FUNCTION public.is_active_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin' AND p.is_super_admin AND p.is_active IS DISTINCT FROM false);
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_active_admin();
$$;

/** The main team the signed-in user leads (whatever role they act as). */
CREATE OR REPLACE FUNCTION public.my_lead_team()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT team_id FROM public.team_leads WHERE user_id = auth.uid() LIMIT 1;
$$;

/** Acting as Team Lead of the project's team. */
CREATE OR REPLACE FUNCTION public.is_team_lead_of_project(p_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.current_user_role() = 'team_lead'
    AND EXISTS (SELECT 1 FROM public.projects pr WHERE pr.id = p_project_id AND pr.team_id = public.my_lead_team());
$$;

/** The member-list rows of the signed-in user in a project (by user id or email). */
CREATE OR REPLACE FUNCTION public.my_member_rows(p_project_id uuid)
RETURNS SETOF public.members LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.* FROM public.members m
  WHERE m.project_id = p_project_id
    AND (m.user_id = auth.uid() OR lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

/** Role in the project: pm > advisor > lead > member; 'client' for customer contacts; NULL when not in it. */
CREATE OR REPLACE FUNCTION public.my_project_role(p_project_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN bool_or(r.project_role = 'pm') THEN 'pm'
    WHEN bool_or(r.project_role = 'advisor') THEN 'advisor'
    WHEN bool_or(r.project_role = 'lead') THEN 'lead'
    WHEN bool_or(r.type = 'internal') THEN 'member'
    WHEN bool_or(r.type = 'client') THEN 'client'
    WHEN EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.project_id = p_project_id AND pm.user_id = auth.uid()) THEN 'member'
    ELSE NULL END
  FROM public.my_member_rows(p_project_id) r;
$$;

CREATE OR REPLACE FUNCTION public.can_read_project(p_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.is_active IS DISTINCT FROM false)
    AND (public.is_active_admin()
      OR public.current_user_role() = 'sponsor'
      OR public.is_team_lead_of_project(p_project_id)
      OR public.my_project_role(p_project_id) IS NOT NULL);
$$;

/** Read: anyone who can read the project. Write: by acting role and role in the project; Sponsors never write. */
CREATE OR REPLACE FUNCTION public.can_access_project_screen(p_project_id uuid, p_screen text, p_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  acting text := public.current_user_role();
  prole text;
BEGIN
  IF acting = '' THEN RETURN false; END IF;
  IF public.is_active_admin() THEN RETURN true; END IF;
  IF p_action = 'read' THEN RETURN public.can_read_project(p_project_id); END IF;
  IF p_action <> 'write' OR acting IN ('sponsor', 'client') THEN RETURN false; END IF;
  IF public.is_team_lead_of_project(p_project_id) THEN RETURN true; END IF;
  prole := public.my_project_role(p_project_id);
  IF p_screen = 'effort' THEN
    RETURN prole = 'pm' OR EXISTS (SELECT 1 FROM public.my_member_rows(p_project_id) r WHERE r.can_edit_effort);
  END IF;
  RETURN CASE prole
    WHEN 'pm' THEN true
    WHEN 'advisor' THEN p_screen IN ('tasks', 'issues', 'risks', 'cr', 'activities', 'checklists', 'lessons', 'env', 'summary')
    WHEN 'lead' THEN p_screen IN ('tasks', 'issues', 'risks', 'cr', 'activities', 'checklists', 'lessons', 'env', 'summary')
    WHEN 'member' THEN p_screen IN ('tasks', 'issues', 'activities', 'checklists', 'lessons')
    ELSE false END;
END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_project_checklist(p_project_id uuid, p_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_access_project_screen(p_project_id, 'checklists', p_action);
$$;
CREATE OR REPLACE FUNCTION public.can_access_project_lessons(p_project_id uuid, p_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_access_project_screen(p_project_id, 'lessons', p_action);
$$;

/** See money: Super Admin, Sponsor, the team's lead, the project's PM / advisor, or members ticked "can view budget". */
CREATE OR REPLACE FUNCTION public.can_view_budget(p_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_active_admin()
    OR (public.current_user_role() = 'sponsor' AND public.can_read_project(p_project_id))
    OR public.is_team_lead_of_project(p_project_id)
    OR coalesce(public.my_project_role(p_project_id), '') IN ('pm', 'advisor')
    OR (public.current_user_role() NOT IN ('client', '') AND EXISTS (SELECT 1 FROM public.my_member_rows(p_project_id) r WHERE r.can_view_budget));
$$;

/** Change Budget Control: Super Admin, the team's lead, the PM (prepares) and the advisor (approves). */
CREATE OR REPLACE FUNCTION public.can_edit_budget(p_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_active_admin()
    OR public.is_team_lead_of_project(p_project_id)
    OR (public.current_user_role() NOT IN ('sponsor', 'client', '') AND coalesce(public.my_project_role(p_project_id), '') IN ('pm', 'advisor'));
$$;

/** Project-manager work (One Page, External Status, phase gates, integrations): Super Admin, the team's lead, the PM. */
CREATE OR REPLACE FUNCTION public.can_manage_project(p_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.is_active_admin()
    OR public.is_team_lead_of_project(p_project_id)
    OR (public.current_user_role() NOT IN ('sponsor', 'client', '') AND coalesce(public.my_project_role(p_project_id), '') = 'pm');
$$;
CREATE OR REPLACE FUNCTION public.can_edit_monthly_report(p_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_manage_project(p_project_id);
$$;

CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_read_project(p_project_id);
$$;

/** Everything the app needs to know about the signed-in user's access to one project. */
CREATE OR REPLACE FUNCTION public.my_project_access(p_project_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'actingRole', public.current_user_role(),
    'projectRole', public.my_project_role(p_project_id),
    'canRead', public.can_read_project(p_project_id),
    'canManage', public.can_manage_project(p_project_id),
    'canViewBudget', public.can_view_budget(p_project_id),
    'canEditBudget', public.can_edit_budget(p_project_id),
    'isTeamLead', public.is_team_lead_of_project(p_project_id),
    'write', (SELECT jsonb_object_agg(s, public.can_access_project_screen(p_project_id, s, 'write'))
              FROM unnest(ARRAY['tasks', 'summary', 'members', 'ms', 'effort', 'checklists', 'lessons', 'cr', 'issues', 'risks', 'activities', 'env', 'onepage']) s)
  );
$$;

/** The same for every project the user can read (lists, Budget Control, notifications). */
CREATE OR REPLACE FUNCTION public.my_projects_access()
RETURNS TABLE (project_id uuid, project_role text, can_manage boolean, can_view_budget boolean, can_edit_budget boolean, is_team_lead boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT pr.id, public.my_project_role(pr.id), public.can_manage_project(pr.id), public.can_view_budget(pr.id),
         public.can_edit_budget(pr.id), public.is_team_lead_of_project(pr.id)
  FROM public.projects pr WHERE public.can_read_project(pr.id);
$$;

-- ── Role switching ────────────────────────────────────────────────────────
/** Roles the signed-in user holds, lowest first. */
CREATE OR REPLACE FUNCTION public.my_roles()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN p.role = 'client' THEN 'client' END,
    CASE WHEN p.role <> 'client' AND (
        EXISTS (SELECT 1 FROM public.members m WHERE m.type = 'internal' AND (m.user_id = p.id OR lower(m.email) = lower(p.email)))
        OR EXISTS (SELECT 1 FROM public.project_members pm WHERE pm.user_id = p.id)
        OR NOT (p.is_super_admin OR p.is_sponsor OR EXISTS (SELECT 1 FROM public.team_leads tl WHERE tl.user_id = p.id)))
      THEN 'member' END,
    CASE WHEN p.is_sponsor THEN 'sponsor' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.team_leads tl WHERE tl.user_id = p.id) THEN 'team_lead' END,
    CASE WHEN p.is_super_admin THEN 'admin' END
  ], NULL)
  FROM public.profiles p WHERE p.id = auth.uid() AND p.is_active IS DISTINCT FROM false;
$$;

CREATE OR REPLACE FUNCTION public.switch_role(p_role text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (p_role = ANY (coalesce(public.my_roles(), ARRAY[]::text[]))) THEN RAISE EXCEPTION 'ROLE_NOT_HELD'; END IF;
  UPDATE public.profiles SET role = p_role WHERE id = auth.uid();
  RETURN p_role;
END;
$$;

/** After signing in: act as the lowest role held. */
CREATE OR REPLACE FUNCTION public.reset_active_role()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r text := (public.my_roles())[1];
BEGIN
  IF r IS NULL THEN RETURN NULL; END IF;
  UPDATE public.profiles SET role = r WHERE id = auth.uid() AND role IS DISTINCT FROM r;
  RETURN r;
END;
$$;

-- Privileged profile columns: only a Super Admin (acting), the service role or the SQL editor.
-- A user may change their own role only to one they hold.
CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  privileged boolean :=
    coalesce(claims ->> 'role', '') = 'service_role'
    OR (claims IS NULL AND session_user <> 'supabase_auth_admin')
    OR public.is_active_admin();
  held boolean;
BEGIN
  IF privileged THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.role IS NULL OR NEW.role NOT IN ('member', 'client') THEN NEW.role := 'member'; END IF;
    NEW.is_active := true; NEW.is_super_admin := false; NEW.is_sponsor := false;
    NEW.screen_permissions := NULL; NEW.project_access_scope := 'member';
    RETURN NEW;
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin
     OR NEW.is_sponsor IS DISTINCT FROM OLD.is_sponsor
     OR NEW.screen_permissions IS DISTINCT FROM OLD.screen_permissions
     OR NEW.project_access_scope IS DISTINCT FROM OLD.project_access_scope THEN
    RAISE EXCEPTION 'FORBIDDEN: only a super admin can change access settings';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    held := NEW.id = auth.uid() AND CASE NEW.role
      WHEN 'member' THEN OLD.role <> 'client'
      WHEN 'sponsor' THEN OLD.is_sponsor
      WHEN 'team_lead' THEN EXISTS (SELECT 1 FROM public.team_leads tl WHERE tl.user_id = OLD.id)
      WHEN 'admin' THEN OLD.is_super_admin
      ELSE false END;
    IF NOT held THEN RAISE EXCEPTION 'FORBIDDEN: you do not hold that role'; END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ── Budget Control: PM prepares, the project advisor approves (or returns) ──
CREATE OR REPLACE FUNCTION public.guard_budget_report()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  old_status text := CASE WHEN TG_OP = 'INSERT' THEN 'draft' ELSE OLD.status END;
  is_admin boolean := public.is_active_admin();
  prole text := public.my_project_role(NEW.project_id);
  acting text := public.current_user_role();
  is_pm boolean := acting NOT IN ('sponsor', 'client', '') AND (prole = 'pm' OR public.is_team_lead_of_project(NEW.project_id));
  is_advisor boolean := acting NOT IN ('sponsor', 'client', '') AND prole = 'advisor';
  me text := coalesce((SELECT nullif(trim(p.full_name), '') FROM public.profiles p WHERE p.id = auth.uid()),
                      (SELECT p.email FROM public.profiles p WHERE p.id = auth.uid()), '');
BEGIN
  NEW.updated_at := now();
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.status IS DISTINCT FROM old_status THEN
    IF NEW.status = 'submitted' THEN
      IF old_status NOT IN ('draft', 'returned') THEN RAISE EXCEPTION 'Only a draft or returned report can be submitted'; END IF;
      IF NOT (is_admin OR is_pm) THEN RAISE EXCEPTION 'Only the project manager can submit'; END IF;
      IF NEW.snapshot IS NULL THEN RAISE EXCEPTION 'A submitted report needs its figures'; END IF;
      NEW.prepared_by := auth.uid(); NEW.prepared_name := me; NEW.prepared_at := now();
      NEW.reviewed_by := NULL; NEW.reviewed_name := ''; NEW.reviewed_at := NULL; NEW.approved_by := NULL; NEW.approved_name := ''; NEW.approved_at := NULL;
    ELSIF NEW.status IN ('reviewed', 'approved') THEN
      IF old_status NOT IN ('submitted', 'reviewed') THEN RAISE EXCEPTION 'Only a submitted report can be approved'; END IF;
      IF NOT (is_admin OR is_advisor) THEN RAISE EXCEPTION 'Only the project advisor can review and approve'; END IF;
      NEW.status := 'approved';
      NEW.reviewed_by := auth.uid(); NEW.reviewed_name := me; NEW.reviewed_at := now();
      NEW.approved_by := auth.uid(); NEW.approved_name := me; NEW.approved_at := now();
    ELSIF NEW.status = 'returned' THEN
      IF old_status NOT IN ('submitted', 'reviewed') THEN RAISE EXCEPTION 'Only a submitted report can be returned'; END IF;
      IF NOT (is_admin OR is_advisor) THEN RAISE EXCEPTION 'Only the project advisor can return a report'; END IF;
      IF coalesce(trim(NEW.return_reason), '') = '' THEN RAISE EXCEPTION 'Give a reason for returning the report'; END IF;
      NEW.returned_by := auth.uid(); NEW.returned_name := me; NEW.returned_at := now();
    ELSIF NEW.status = 'draft' THEN
      IF NOT is_admin THEN RAISE EXCEPTION 'Only a super admin can reopen a report'; END IF;
      NEW.prepared_by := NULL; NEW.prepared_name := ''; NEW.prepared_at := NULL;
      NEW.reviewed_by := NULL; NEW.reviewed_name := ''; NEW.reviewed_at := NULL;
      NEW.approved_by := NULL; NEW.approved_name := ''; NEW.approved_at := NULL;
    END IF;
  ELSIF TG_OP = 'UPDATE' AND old_status IN ('submitted', 'reviewed', 'approved') AND NOT is_admin THEN
    RAISE EXCEPTION 'This report is locked while it is in review';
  END IF;
  RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS budget_reports_insert ON public.budget_reports;
DROP POLICY IF EXISTS budget_reports_update ON public.budget_reports;
CREATE POLICY budget_reports_insert ON public.budget_reports FOR INSERT TO authenticated WITH CHECK (public.can_edit_budget(project_id));
CREATE POLICY budget_reports_update ON public.budget_reports FOR UPDATE TO authenticated
  USING (public.can_edit_budget(project_id)) WITH CHECK (public.can_edit_budget(project_id));

-- ── Projects: Super Admin anywhere; a Team Lead creates and runs their team's projects; the PM edits theirs ──
DROP POLICY IF EXISTS projects_insert_admin ON public.projects;
DROP POLICY IF EXISTS projects_update_creator_or_admin ON public.projects;
DROP POLICY IF EXISTS projects_delete_creator_or_admin ON public.projects;
CREATE POLICY projects_insert ON public.projects FOR INSERT TO authenticated
  WITH CHECK (public.is_active_admin() OR (public.current_user_role() = 'team_lead' AND team_id = public.my_lead_team()));
CREATE POLICY projects_update ON public.projects FOR UPDATE TO authenticated
  USING (public.can_manage_project(id)) WITH CHECK (public.can_manage_project(id));
CREATE POLICY projects_delete ON public.projects FOR DELETE TO authenticated
  USING (public.is_active_admin() OR public.is_team_lead_of_project(id));

-- Only a Super Admin moves a project to another main team; others may change the sub-team within it.
CREATE OR REPLACE FUNCTION public.guard_project_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_active_admin() THEN RETURN NEW; END IF;
  IF NEW.team_id IS DISTINCT FROM OLD.team_id THEN RAISE EXCEPTION 'Only a super admin can move a project to another team'; END IF;
  IF NEW.sub_team_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.sub_teams s WHERE s.id = NEW.sub_team_id AND s.team_id = NEW.team_id) THEN
    RAISE EXCEPTION 'The sub-team must belong to the project''s team';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_project_team ON public.projects;
CREATE TRIGGER trg_guard_project_team BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.guard_project_team();

-- Team Leads (and Super Admins) see the people they can assign
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_active_admin() OR public.current_user_role() = 'team_lead');

-- ── Teams: everyone signed in reads; only a Super Admin changes ───────────
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sub_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_leads ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['teams', 'sub_teams', 'team_leads'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin())', t || '_write', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;

-- Old admin RPCs that set roles outside these rules
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname IN ('admin_update_user_role', 'admin_update_user_access', 'admin_update_user_profile') LOOP
    EXECUTE format('DROP FUNCTION %s', f.sig);
  END LOOP;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['my_lead_team()', 'is_team_lead_of_project(uuid)', 'my_member_rows(uuid)', 'my_project_role(uuid)', 'can_edit_budget(uuid)',
                           'my_project_access(uuid)', 'my_projects_access()', 'my_roles()', 'switch_role(text)', 'reset_active_role()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;

COMMIT;
