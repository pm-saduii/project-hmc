-- Methodology deliverable status follows its linked task (project plan).
--   task 0%               → planned
--   task 1–99%            → draft
--   client_review         → kept until the task is done (with the customer: a manual step)
--   task Done / 100%      → final, or signed for sign-off documents; completed_date = task's actual finish, else end date
--   not_required          → never changed
-- Phase gates are not changed (passing a gate stays a PM decision).
-- Runs whenever a task's status / % / dates change, and when a deliverable is linked to a task.
-- Safe to run more than once.

-- tasks.end_date / actual_finish are text and may be empty: take the date only when it looks like YYYY-MM-DD.
CREATE OR REPLACE FUNCTION public.task_date(p text)
RETURNS date
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p ~ '^\d{4}-\d{2}-\d{2}' THEN left(p, 10)::date END;
$$;

CREATE OR REPLACE FUNCTION public.deliverable_status_from_task(p_current text, p_signoff boolean, p_task_status text, p_pct numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_current = 'not_required' THEN p_current
    WHEN p_task_status = 'Done' OR coalesce(p_pct, 0) >= 100 THEN CASE WHEN p_signoff THEN 'signed' ELSE 'final' END
    WHEN p_current = 'client_review' THEN p_current   -- with the customer: a manual step, kept until the task is done
    WHEN coalesce(p_pct, 0) > 0 THEN 'draft'
    ELSE 'planned'
  END;
$$;

-- 1. A linked task changed → update its deliverables (any user who may edit the task; RLS on deliverables is bypassed on purpose).
CREATE OR REPLACE FUNCTION public.sync_deliverables_from_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_done boolean := NEW.status = 'Done' OR coalesce(NEW.percent_complete, 0) >= 100;
BEGIN
  UPDATE public.project_deliverables pd
     SET status = public.deliverable_status_from_task(pd.status, md.requires_signoff, NEW.status, NEW.percent_complete),
         completed_date = CASE
           WHEN pd.status = 'not_required' THEN pd.completed_date
           WHEN v_done THEN coalesce(public.task_date(NEW.actual_finish), public.task_date(NEW.end_date), pd.completed_date, current_date)
           ELSE NULL END
    FROM public.methodology_deliverables md
   WHERE pd.task_id = NEW.id
     AND md.id = pd.deliverable_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tasks_sync_deliverables ON public.tasks;
CREATE TRIGGER trg_tasks_sync_deliverables
  AFTER UPDATE OF status, percent_complete, actual_finish, end_date ON public.tasks
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.percent_complete IS DISTINCT FROM NEW.percent_complete
        OR OLD.actual_finish IS DISTINCT FROM NEW.actual_finish OR OLD.end_date IS DISTINCT FROM NEW.end_date)
  EXECUTE FUNCTION public.sync_deliverables_from_task();

-- 2. A deliverable is linked to a (different) task → take the status from that task straight away.
CREATE OR REPLACE FUNCTION public.deliverable_status_on_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t record;
  v_signoff boolean;
BEGIN
  IF NEW.task_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.task_id IS NOT DISTINCT FROM OLD.task_id) THEN
    RETURN NEW;
  END IF;
  SELECT status, percent_complete, actual_finish, end_date INTO t FROM public.tasks WHERE id = NEW.task_id;
  IF NOT FOUND THEN RETURN NEW; END IF;
  SELECT requires_signoff INTO v_signoff FROM public.methodology_deliverables WHERE id = NEW.deliverable_id;
  NEW.status := public.deliverable_status_from_task(NEW.status, coalesce(v_signoff, false), t.status, t.percent_complete);
  IF NEW.status IN ('final', 'signed') THEN
    NEW.completed_date := coalesce(public.task_date(t.actual_finish), public.task_date(t.end_date), NEW.completed_date, current_date);
  ELSIF NEW.status <> 'not_required' THEN
    NEW.completed_date := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_project_deliverables_status_on_link ON public.project_deliverables;
CREATE TRIGGER trg_project_deliverables_status_on_link
  BEFORE INSERT OR UPDATE OF task_id ON public.project_deliverables
  FOR EACH ROW EXECUTE FUNCTION public.deliverable_status_on_link();

-- 3. Bring the deliverables already linked today in line with their tasks.
UPDATE public.project_deliverables pd
   SET status = public.deliverable_status_from_task(pd.status, md.requires_signoff, t.status, t.percent_complete),
       completed_date = CASE
         WHEN pd.status = 'not_required' THEN pd.completed_date
         WHEN t.status = 'Done' OR coalesce(t.percent_complete, 0) >= 100
           THEN coalesce(public.task_date(t.actual_finish), public.task_date(t.end_date), pd.completed_date, current_date)
         ELSE NULL END
  FROM public.tasks t, public.methodology_deliverables md
 WHERE t.id = pd.task_id
   AND md.id = pd.deliverable_id;
