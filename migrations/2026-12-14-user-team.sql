-- Users belong to a main team (profiles.team_id).
-- A Team Lead adds Staff to their own team, sees them on the Users page and can deactivate / activate them;
-- they cannot give anyone the Team Lead, Sponsor or Super Admin role (only a Super Admin can).
-- Staff still see only the projects they are assigned to (unchanged).

BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_team ON public.profiles(team_id);

-- Existing people: Team Leads belong to the team they lead; staff to the team of the projects they work in.
ALTER TABLE public.profiles DISABLE TRIGGER trg_guard_profile_privileges;
ALTER TABLE public.profiles DISABLE TRIGGER trg_audit_profiles;
UPDATE public.profiles p SET team_id = tl.team_id FROM public.team_leads tl WHERE tl.user_id = p.id AND p.team_id IS NULL;
UPDATE public.profiles p SET team_id = x.team_id
FROM (
  SELECT DISTINCT ON (lower(m.email)) lower(m.email) AS email, pr.team_id
  FROM public.members m JOIN public.projects pr ON pr.id = m.project_id
  WHERE m.type = 'internal' AND pr.team_id IS NOT NULL
  ORDER BY lower(m.email), pr.created_at DESC
) x
WHERE lower(p.email) = x.email AND p.team_id IS NULL AND p.role <> 'client';
ALTER TABLE public.profiles ENABLE TRIGGER trg_audit_profiles;
ALTER TABLE public.profiles ENABLE TRIGGER trg_guard_profile_privileges;

-- The team is a privileged column (changed by a Super Admin, or by the server API for a Team Lead's own team).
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
    NEW.is_active := true; NEW.is_super_admin := false; NEW.is_sponsor := false; NEW.team_id := NULL;
    NEW.screen_permissions := NULL; NEW.project_access_scope := 'member';
    RETURN NEW;
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin
     OR NEW.is_sponsor IS DISTINCT FROM OLD.is_sponsor
     OR NEW.team_id IS DISTINCT FROM OLD.team_id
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

-- A Team Lead is always in the team they lead.
CREATE OR REPLACE FUNCTION public.team_lead_joins_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.profiles SET team_id = NEW.team_id WHERE id = NEW.user_id AND team_id IS DISTINCT FROM NEW.team_id;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_team_lead_joins_team ON public.team_leads;
CREATE TRIGGER trg_team_lead_joins_team AFTER INSERT OR UPDATE ON public.team_leads FOR EACH ROW EXECUTE FUNCTION public.team_lead_joins_team();

-- Audit: team changes of a person
CREATE OR REPLACE FUNCTION public.audit_profiles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin THEN
    PERFORM public.audit_write(CASE WHEN NEW.is_super_admin THEN 'super_admin.add' ELSE 'super_admin.remove' END, NEW.email, NULL, NULL, '{}'::jsonb);
  END IF;
  IF NEW.is_sponsor IS DISTINCT FROM OLD.is_sponsor THEN
    PERFORM public.audit_write(CASE WHEN NEW.is_sponsor THEN 'sponsor.add' ELSE 'sponsor.remove' END, NEW.email, NULL, NULL, '{}'::jsonb);
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    PERFORM public.audit_write(CASE WHEN NEW.is_active THEN 'account.activate' ELSE 'account.deactivate' END, NEW.email, NULL, NEW.team_id, '{}'::jsonb);
  END IF;
  IF NEW.team_id IS DISTINCT FROM OLD.team_id THEN
    PERFORM public.audit_write('team.change', NEW.email, NULL, NEW.team_id, jsonb_build_object(
      'from', (SELECT name FROM public.teams WHERE id = OLD.team_id), 'to', (SELECT name FROM public.teams WHERE id = NEW.team_id)));
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
