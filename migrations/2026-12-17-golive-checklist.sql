-- Go-live Checklist: checks that the system works correctly and completely before go-live.
--   golive_topics  standard topics (Settings › Checklists › Go-live Checklist), by section:
--                  readiness (Go / No-Go) · module (per Work System bought) · data (reconciliation) · service (per service bought)
--                  scope = the module / service the topic applies to ('' = every project)
--   golive_items   a project's copy of the topics it needs (from what the customer bought) plus its own topics,
--                  with the result (pass / fail / n/a / pending), who checked, the customer's confirmation, evidence and the issue raised.

BEGIN;

CREATE TABLE IF NOT EXISTS public.golive_topics (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section        text NOT NULL CHECK (section IN ('readiness', 'module', 'data', 'service')),
  scope          text NOT NULL DEFAULT '',
  title          text NOT NULL,
  how_to_check   text NOT NULL DEFAULT '',
  needs_customer boolean NOT NULL DEFAULT false,
  sort_order     int NOT NULL DEFAULT 0,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.golive_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id     uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  topic_id       uuid REFERENCES public.golive_topics(id) ON DELETE SET NULL,
  section        text NOT NULL CHECK (section IN ('readiness', 'module', 'data', 'service')),
  scope          text NOT NULL DEFAULT '',
  title          text NOT NULL,
  how_to_check   text NOT NULL DEFAULT '',
  needs_customer boolean NOT NULL DEFAULT false,
  sort_order     int NOT NULL DEFAULT 0,
  result         text NOT NULL DEFAULT 'pending' CHECK (result IN ('pending', 'pass', 'fail', 'na')),
  checked_by     text NOT NULL DEFAULT '',
  checked_on     date,
  customer_name  text NOT NULL DEFAULT '',
  customer_on    date,
  evidence       text NOT NULL DEFAULT '',
  remark         text NOT NULL DEFAULT '',
  issue_id       uuid REFERENCES public.issues(id) ON DELETE SET NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, topic_id)
);
CREATE INDEX IF NOT EXISTS idx_golive_items_project ON public.golive_items(project_id, section, sort_order);

CREATE OR REPLACE FUNCTION public.touch_golive_items()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;
DROP TRIGGER IF EXISTS trg_touch_golive_items ON public.golive_items;
CREATE TRIGGER trg_touch_golive_items BEFORE UPDATE ON public.golive_items FOR EACH ROW EXECUTE FUNCTION public.touch_golive_items();

-- Topics: everyone signed in reads; Super Admin changes.
ALTER TABLE public.golive_topics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS golive_topics_read ON public.golive_topics;
DROP POLICY IF EXISTS golive_topics_write ON public.golive_topics;
CREATE POLICY golive_topics_read ON public.golive_topics FOR SELECT TO authenticated USING (true);
CREATE POLICY golive_topics_write ON public.golive_topics FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin());
REVOKE ALL ON public.golive_topics FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.golive_topics TO authenticated;

-- Items: read with the project; write with the Checklist screen (PM, Project Lead, Advisor, Member, Team Lead, Super Admin; never Sponsors).
ALTER TABLE public.golive_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS golive_items_read ON public.golive_items;
DROP POLICY IF EXISTS golive_items_write ON public.golive_items;
CREATE POLICY golive_items_read ON public.golive_items FOR SELECT TO authenticated USING (public.can_read_project(project_id));
CREATE POLICY golive_items_write ON public.golive_items FOR ALL TO authenticated
  USING (public.can_access_project_screen(project_id, 'checklists', 'write'))
  WITH CHECK (public.can_access_project_screen(project_id, 'checklists', 'write'));
REVOKE ALL ON public.golive_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.golive_items TO authenticated;

-- Standard topics (first draft; edit in Settings)
INSERT INTO public.golive_topics (section, scope, title, how_to_check, needs_customer, sort_order)
SELECT v.section, v.scope, v.title, v.how, v.cust, v.ord FROM (VALUES
  ('readiness', '', 'UAT signed off by the customer', 'UAT sign-off document signed (Methodology › UAT)', true, 10),
  ('readiness', 'Payroll', 'Payroll parallel run results signed off', 'Payroll results sign-off signed by the customer', true, 20),
  ('readiness', '', 'No open high-impact defects', 'Issues: no open item blocking go-live; remaining items have a plan', false, 30),
  ('readiness', '', 'Cut-over plan agreed with the customer', 'Cut-over plan with dates and owners approved', true, 40),
  ('readiness', '', 'Production environment ready', 'Production URL, SSL and login checked', false, 50),
  ('readiness', '', 'User accounts and roles created for go-live users', 'All go-live users can sign in with the right role', false, 60),
  ('readiness', '', 'End-user training completed', 'Training attendance / materials delivered', true, 70),
  ('readiness', '', 'Hypercare plan and support contacts agreed', 'Support channel, hours and contacts shared with the customer', true, 80),
  ('readiness', '', 'Go / No-Go decision recorded', 'Go/No-Go meeting held and decision minuted', true, 90),
  ('module', 'Organization', 'Company, branch and department structure matches the org chart', 'Compare with the customer org chart', true, 10),
  ('module', 'Organization', 'Positions and reporting lines correct', 'Spot-check managers and approvers', false, 20),
  ('module', 'Workforce', 'Employee master data complete', 'Mandatory fields filled for every employee', false, 30),
  ('module', 'Workforce', 'Employee count matches the source system', 'Active headcount by company equals the source', true, 40),
  ('module', 'Time', 'Shifts, work calendars and holidays set up', 'Check against the customer time policy', false, 50),
  ('module', 'Time', 'Time data from clocks imports correctly', 'Import one period and compare', false, 60),
  ('module', 'Leave', 'Leave types and entitlement rules set up', 'Check against the leave policy', false, 70),
  ('module', 'Leave', 'Leave balances carried forward correctly', 'Balances equal the legacy system', true, 80),
  ('module', 'Payroll', 'Payroll results match the parallel run / legacy system', 'Net pay difference = 0 or explained', true, 90),
  ('module', 'Payroll', 'Withholding tax calculation correct', 'Sample employees per tax case', false, 100),
  ('module', 'Payroll', 'Social security calculation correct', 'Rate and ceiling checked', false, 110),
  ('module', 'Payroll', 'Provident fund calculation correct', 'Rates per employee group checked', false, 120),
  ('module', 'Payroll', 'Bank transfer file accepted by the bank', 'Test file accepted by the bank', true, 130),
  ('module', 'Payroll', 'Payslips correct and delivered', 'Layout, language and delivery channel checked', false, 140),
  ('module', 'Benefit', 'Benefit plans and eligibility set up', 'Check against the benefit policy', false, 150),
  ('module', 'Learning', 'Courses and enrolment set up', 'Sample course enrolment works', false, 160),
  ('module', 'Performance', 'Appraisal forms, cycle and approvers set up', 'Run one appraisal end to end', false, 170),
  ('module', 'Recruitment', 'Requisition and hiring workflow works', 'Run one requisition to hire', false, 180),
  ('module', 'Talent', 'Talent and succession data loaded', 'Spot-check key positions', false, 190),
  ('module', 'IDP', 'IDP templates and workflow work', 'Create and approve one IDP', false, 200),
  ('module', 'Security', 'Roles and data access per user group checked', 'Each role sees only its data', true, 210),
  ('module', 'Security', 'Sign-in (including SSO) works for every user group', 'One user per group signs in', false, 220),
  ('data', '', 'Headcount reconciled between source and production', 'Counts by company and status match', true, 10),
  ('data', 'Payroll', 'Year-to-date income and tax reconciled', 'YTD totals equal the legacy system', true, 20),
  ('data', 'Leave', 'Leave balances reconciled', 'Balances by leave type match', false, 30),
  ('data', 'Payroll', 'Employee bank accounts verified', 'Account numbers checked against the source', false, 40),
  ('data', '', 'Production data matches the last approved UAT data', 'Migration log and record counts compared', false, 50),
  ('service', 'Customization', 'All customized functions tested in production', 'Each customization item retested', true, 10),
  ('service', 'Customization', 'Custom programs deployed to the production version', 'Version / release note checked', false, 20),
  ('service', 'Integration', 'Interfaces tested end to end in production', 'GL, SSO and other interfaces run once', true, 30),
  ('service', 'Integration', 'Interface schedules and monitoring in place', 'Jobs scheduled; failure alerts go to someone', false, 40),
  ('service', 'Payroll Outsource', 'Outsourced payroll process, cut-off dates and data submission agreed', 'Process document agreed with the customer', true, 50),
  ('service', 'Payroll Outsource', 'First payroll period responsibilities confirmed', 'Who sends, checks and approves in period 1', true, 60)
) AS v(section, scope, title, how, cust, ord)
WHERE NOT EXISTS (SELECT 1 FROM public.golive_topics);

COMMIT;
