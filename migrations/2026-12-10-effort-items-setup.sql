-- Effort items (Budget Control lines) maintained in Settings instead of hard-coded in the app:
-- main headings (effort_item_groups) and their items (effort_items).
-- Seeded with the lines the app used until now (company Budget Control template). Safe to run more than once.
--
-- An Effort line belongs to an item by the item's code at the start of its name ("2.3 …") or by its full name,
-- so a code should not change once projects use it. template_row is the item's row in
-- public/templates/budget-control-template.xlsx; items without a row are left out of the Excel export.

CREATE TABLE IF NOT EXISTS public.effort_item_groups (
  id         text PRIMARY KEY,
  code       text NOT NULL,                 -- "1"
  name       text NOT NULL,                 -- "Project Management"
  sort_order integer NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.effort_items (
  id           text PRIMARY KEY,
  group_id     text NOT NULL REFERENCES public.effort_item_groups(id) ON DELETE CASCADE,
  code         text NOT NULL,               -- "1.1"
  name         text NOT NULL,               -- "Kickoff Meeting"
  template_row integer,
  sort_order   integer NOT NULL DEFAULT 0,
  active       boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS effort_items_code_key ON public.effort_items (code);
CREATE INDEX IF NOT EXISTS effort_items_group_idx ON public.effort_items (group_id, sort_order);

INSERT INTO public.effort_item_groups (id, code, name, sort_order) VALUES
  ('G1', '1', 'Project Management', 1),
  ('G2', '2', 'Implementation & Consults', 2),
  ('G3', '3', 'Data Conversion', 3),
  ('G4', '4', 'Training', 4)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.effort_items (id, group_id, code, name, template_row, sort_order) VALUES
  ('1.1', 'G1', '1.1', 'Kickoff Meeting', 13, 1),
  ('1.2', 'G1', '1.2', 'Project Meeting', 14, 2),
  ('1.3', 'G1', '1.3', 'Project Document (Minute, Progress status, Issue Log, Change Request)', 15, 3),
  ('2.1', 'G2', '2.1', 'Requirement Assessment', 17, 1),
  ('2.2', 'G2', '2.2', 'Analysis & Design (BBP)', 18, 2),
  ('2.3', 'G2', '2.3', 'System Configuration', 19, 3),
  ('2.4', 'G2', '2.4', 'Customization', 20, 4),
  ('2.5', 'G2', '2.5', 'User Acceptance Test (UAT)', 21, 5),
  ('2.6', 'G2', '2.6', 'Support Parallel & Golive', 22, 6),
  ('3.1', 'G3', '3.1', 'Migration Template Training', 24, 1),
  ('3.2', 'G3', '3.2', 'Migration data on Test base', 25, 2),
  ('3.3', 'G3', '3.3', 'Migration data on Production base', 26, 3),
  ('4.1', 'G4', '4.1', 'HR Training', 28, 1),
  ('4.2', 'G4', '4.2', 'ESS Training', 29, 2)
ON CONFLICT (id) DO NOTHING;

-- Everyone signed in reads; only admins change them (same as the methodology tables).
ALTER TABLE public.effort_item_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.effort_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.effort_item_groups, public.effort_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.effort_item_groups, public.effort_items TO authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['effort_item_groups', 'effort_items'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)', t || '_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.is_active_admin()) WITH CHECK (public.is_active_admin())', t || '_admin_write', t);
  END LOOP;
END $$;
