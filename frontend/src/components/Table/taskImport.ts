// Reading the Tasks Excel import, moved out of TasksTab.
import * as XLSX from 'xlsx';
import { dmyToIso } from '../../utils';
import type { Task } from '../../types';
import { TASK_DEPENDENCY_OPTIONS, TASK_IMPORT_REQUIRED_HEADERS, TASK_STATUS_OPTIONS, TaskImportRow, TaskStatus } from './taskUtils';

/** An Excel cell (date, serial number or text) as YYYY-MM-DD, or "" when it is not a date. */
export const normalizeExcelDate = (value: unknown): string => {
  if (value == null || value === '') return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'number') {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (!parsed) return '';
    const yyyy = String(parsed.y).padStart(4, '0');
    const mm = String(parsed.m).padStart(2, '0');
    const dd = String(parsed.d).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  const text = String(value).trim();
  if (!text) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(text)) return dmyToIso(text) || '';
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

/** Rows of the Tasks sheet of an imported Excel file; throws a readable error when the layout is wrong. */
export const parseImportRows = (sheet: XLSX.WorkSheet): TaskImportRow[] => {
  const matrix = XLSX.utils.sheet_to_json<(string | number | Date)[]>(sheet, { header: 1, defval: '' });
  const headers = (matrix[0] || []).map((value) => String(value || '').trim());
  const missingHeaders = TASK_IMPORT_REQUIRED_HEADERS.filter((header) => !headers.includes(header));
  if (missingHeaders.length) {
    throw new Error(`Missing columns: ${missingHeaders.join(', ')}`);
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true });
  const importedRows = rows
    .map((row, index) => {
      const rawActualFinish = row['Actual Finish'];
      const actualFinish = normalizeExcelDate(rawActualFinish);
      if (String(rawActualFinish ?? '').trim() && !actualFinish) {
        throw new Error(`Row ${index + 2}: Actual Finish must be YYYY-MM-DD`);
      }

      const rawStartDate = row['Start Date'];
      const startDate = normalizeExcelDate(rawStartDate);
      if (String(rawStartDate ?? '').trim() && !startDate) {
        throw new Error(`Row ${index + 2}: Start Date must be YYYY-MM-DD`);
      }

      const rawEndDate = row['End Date'];
      const endDate = normalizeExcelDate(rawEndDate);
      if (String(rawEndDate ?? '').trim() && !endDate) {
        throw new Error(`Row ${index + 2}: End Date must be YYYY-MM-DD`);
      }

      const percent = Number(row['% Complete'] ?? 0);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        throw new Error(`Row ${index + 2}: % Complete must be between 0 and 100`);
      }

      const status = String(row['Status'] || '').trim() as TaskStatus;
      if (!TASK_STATUS_OPTIONS.includes(status)) {
        throw new Error(`Row ${index + 2}: Status must be one of ${TASK_STATUS_OPTIONS.join(', ')}`);
      }

      const effort = Number(row['Effort Manday'] ?? 0);
      if (!Number.isFinite(effort) || effort < 0) {
        throw new Error(`Row ${index + 2}: Effort Manday must be a non-negative number`);
      }

      const predecessorTypeRaw = String(row['Predecessor Type'] || '').trim().toUpperCase();
      const predecessorType = (TASK_DEPENDENCY_OPTIONS.includes(predecessorTypeRaw as 'FS' | 'SS' | 'FF' | 'SF')
        ? predecessorTypeRaw
        : 'FS') as 'FS' | 'SS' | 'FF' | 'SF';

      const lagRaw = String(row['Predecessor Lag Days'] ?? '').trim();
      const predecessorLagDays = lagRaw === '' ? 0 : Number(lagRaw);
      if (!Number.isFinite(predecessorLagDays) || !Number.isInteger(predecessorLagDays)) {
        throw new Error(`Row ${index + 2}: Predecessor Lag Days must be an integer`);
      }

      return {
        wbs: String(row['WBS'] || '').trim(),
        taskName: String(row['Task Name'] || '').trim(),
        parentWbs: String(row['Parent WBS'] || '').trim(),
        startDate,
        endDate,
        actualFinish,
        percentComplete: percent,
        status,
        phase: String(row['Phase'] || '').trim(),
        predecessorWbs: String(row['Predecessor WBS'] || '').trim(),
        predecessorType,
        predecessorLagDays,
        resource: String(row['Owner'] || '').trim(),
        effortManday: effort,
      };
    })
    .filter((row) => row.wbs || row.taskName || row.parentWbs || row.startDate || row.endDate || row.phase || row.predecessorWbs || row.resource);

  if (!importedRows.length) {
    throw new Error('No task rows found in the file');
  }

  return importedRows;
};
