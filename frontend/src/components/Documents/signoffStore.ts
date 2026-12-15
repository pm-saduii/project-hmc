import { supabase } from '../../services/supabase';
import type { SignoffForm } from '../../utils/companyDocs';

/** Save the sign-off form of one deliverable (project_deliverables.form). Returns an error message, or null. */
export async function saveSignoffForm(projectId: string, deliverableId: string, form: SignoffForm): Promise<string | null> {
  const { error } = await supabase.from('project_deliverables')
    .upsert({ project_id: projectId, deliverable_id: deliverableId, form }, { onConflict: 'project_id,deliverable_id' });
  if (!error) return null;
  return /column .*form/i.test(error.message) ? 'Run the migration 2026-11-28-document-forms.sql to save sign-off forms.' : error.message;
}

/** The saved form, status and completed date of one deliverable of a project. */
export async function loadSignoffRecord(projectId: string, deliverableId: string): Promise<{ form: Partial<SignoffForm> | null; signedDate: string | null }> {
  const { data, error } = await supabase.from('project_deliverables').select('form,status,completed_date')
    .eq('project_id', projectId).eq('deliverable_id', deliverableId).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { form: Partial<SignoffForm> | null; status: string | null; completed_date: string | null } | null;
  return { form: row?.form || null, signedDate: row?.status === 'signed' ? row.completed_date || null : null };
}
