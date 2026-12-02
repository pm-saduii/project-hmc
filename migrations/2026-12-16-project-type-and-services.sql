-- Purchased services are only: Implementation, Customization, Integration, Payroll Outsource.
-- Type of project: SaaS, Outsource, Hybrid (lookup "project_type", stored in projects.project_type).

BEGIN;

-- Services: keep the four, rename Interface → Integration, drop the rest (nothing references them yet)
UPDATE public.projects SET purchase = jsonb_set(purchase, '{services}',
  coalesce((SELECT jsonb_agg(CASE WHEN s = 'Interface' THEN 'Integration' ELSE s END) FROM jsonb_array_elements_text(purchase -> 'services') s
            WHERE s IN ('Implementation', 'Customization', 'Interface', 'Integration', 'Payroll Outsource')), '[]'::jsonb))
WHERE purchase ? 'services';

DELETE FROM public.masters_code WHERE code_type = 'purchased_service'
  AND code_value NOT IN ('Implementation', 'Customization', 'Interface', 'Integration', 'Payroll Outsource');
-- (keys are unique per type: move them out of the way first)
UPDATE public.masters_code SET code_key = 'tmp-' || id WHERE code_type = 'purchased_service';
UPDATE public.masters_code SET code_value = 'Integration' WHERE code_type = 'purchased_service' AND code_value = 'Interface';
UPDATE public.masters_code m SET label = v.v, sort_order = v.o, code_key = v.k
FROM (VALUES ('10', 'Implementation', 10), ('20', 'Customization', 20), ('30', 'Integration', 30), ('40', 'Payroll Outsource', 40)) AS v(k, v, o)
WHERE m.code_type = 'purchased_service' AND m.code_value = v.v;
INSERT INTO public.masters_code (code_type, code_key, code_value, label, sort_order, active, text_color, bg_color)
SELECT 'purchased_service', v.k, v.v, v.v, v.o, true, '#0F172A', '#E8F1F8'
FROM (VALUES ('10', 'Implementation', 10), ('20', 'Customization', 20), ('30', 'Integration', 30), ('40', 'Payroll Outsource', 40)) AS v(k, v, o)
WHERE NOT EXISTS (SELECT 1 FROM public.masters_code m WHERE m.code_type = 'purchased_service' AND m.code_value = v.v);

-- Type of project
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS project_type text NOT NULL DEFAULT '';
INSERT INTO public.masters_code (code_type, code_key, code_value, label, sort_order, active, text_color, bg_color)
SELECT 'project_type', v.k, v.v, v.v, v.o, true, '#0F172A', '#E8F1F8'
FROM (VALUES ('10', 'SaaS', 10), ('20', 'Outsource', 20), ('30', 'Hybrid', 30)) AS v(k, v, o)
WHERE NOT EXISTS (SELECT 1 FROM public.masters_code m WHERE m.code_type = 'project_type' AND m.code_value = v.v);

COMMIT;
