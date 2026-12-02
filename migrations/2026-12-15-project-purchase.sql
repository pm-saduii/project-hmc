-- What the customer bought, recorded on the project (New Project screen):
--   software  'Humatrix' | 'Workplaze' (existing column software_version)
--   modules   work systems / modules bought (codes of the Work Systems lookup)
--   services  services bought (codes of the new "Purchased Services" lookup)
--   employees number of employees in scope, users = system users / licences, notes
-- Also the task template the project started from.

BEGIN;

ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS purchase jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES public.task_templates(id) ON DELETE SET NULL;

INSERT INTO public.masters_code (code_type, code_key, code_value, label, sort_order, active, text_color, bg_color)
SELECT 'purchased_service', v.k, v.v, v.l, v.o, true, '#0F172A', '#E8F1F8'
FROM (VALUES
  ('10', 'Implementation', 'Implementation (standard set-up)', 10),
  ('20', 'Data Migration', 'Data migration', 20),
  ('30', 'Customization', 'Customization (program changes)', 30),
  ('40', 'Interface', 'Interface / integration', 40),
  ('50', 'Report Development', 'Report development', 50),
  ('60', 'Training', 'Training', 60),
  ('70', 'Parallel Run', 'Payroll parallel run', 70),
  ('80', 'Hypercare', 'Hypercare / post go-live support', 80)
) AS v(k, v, l, o)
WHERE NOT EXISTS (SELECT 1 FROM public.masters_code m WHERE m.code_type = 'purchased_service' AND m.code_value = v.v);

COMMIT;
