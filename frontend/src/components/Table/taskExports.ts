// Task exports (Excel / PDF), moved out of TasksTab.
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import { useStore } from '../../store';
import { hasChildren, fmtDatePdf, compareWbs, computeBaselineProgress } from '../../utils';
import { ensureThaiFont } from '../../utils/pdfFont';
import { HEALTH_LOOK, healthLevel } from '../../utils/projectHealth';
import { internalTaskIds, type Task, type Project } from '../../types';
import { PhaseOption, TASK_IMPORT_HEADERS, TASK_STATUS_OPTIONS, getTaskStatus } from './taskUtils';

/** What the task exports need from the Tasks screen. `onDone` closes the Export menu. */
export interface TaskExportContext {
  projectId: string;
  projectTasks: Task[];
  tasks: Task[];
  phaseOptions: PhaseOption[];
  activeProject: Project | null;
  onDone: () => void;
}
export type TaskPdfOptions = { includeBaselineColumns?: boolean; fileName?: string; successMessage?: string; customer?: boolean };

/** Tasks as an Excel file the Import can read back (with a Reference sheet). */
export function exportTasksXlsx({ projectId, projectTasks, tasks, phaseOptions: effectivePhaseOptions, onDone }: TaskExportContext) {
  const taskById = new Map(projectTasks.map((task) => [task.id, task]));
  const sortedTasks = [...projectTasks].sort((a, b) => compareWbs(a.wbs, b.wbs));
  const exampleRows = [
    ['1', 'Project Preparation', '', '2026-05-01', '2026-05-05', '', 100, 'Done', effectivePhaseOptions[0]?.value || 'Project Initiation', '', 'PM Team', 0, 'FS', 0],
    ['1.1', 'Kickoff Meeting', '1', '2026-05-01', '2026-05-01', '2026-05-01', 100, 'Done', effectivePhaseOptions[0]?.value || 'Project Initiation', '', 'PM Team', 0.5, 'FS', 0],
    ['1.2', 'Requirement Workshop', '1', '2026-05-02', '2026-05-05', '', 60, 'In Progress', effectivePhaseOptions[1]?.value || 'Requirement & Gap Analysis', '1.1', 'Business Analyst', 2, 'FS', 1],
    ['2', 'Blueprint Phase', '', '2026-05-06', '2026-05-12', '', 0, 'Todo', effectivePhaseOptions[2]?.value || 'Business Blueprint', '1.2', 'Consulting Team', 0, 'SS', 0],
    ['2.1', 'Design Approval', '2', '2026-05-10', '2026-05-12', '', 0, 'Todo', effectivePhaseOptions[2]?.value || 'Business Blueprint', '', 'Project Sponsor', 1, 'FS', 0],
  ];
  const exportRows = sortedTasks.length > 0
    ? sortedTasks.map((task) => [
        task.wbs,
        task.taskName,
        task.parentId ? (taskById.get(task.parentId)?.wbs || '') : '',
        task.startDate,
        task.endDate,
        task.actualFinish || '',
        task.percentComplete,
        getTaskStatus(task),
        task.phase || '',
        task.relatedTask ? (taskById.get(task.relatedTask)?.wbs || '') : '',
        task.resource || '',
        Number(task.effortManday || 0),
        task.relatedTaskType || 'FS',
        Number(task.relatedTaskLagDays || 0),
      ])
    : exampleRows;
  const ws = XLSX.utils.aoa_to_sheet([
    [...TASK_IMPORT_HEADERS],
    ...exportRows,
  ]);
  ws['!cols'] = [{wch:10},{wch:38},{wch:14},{wch:14},{wch:14},{wch:14},{wch:12},{wch:16},{wch:26},{wch:18},{wch:24},{wch:14},{wch:18},{wch:20}];

  const referenceSheet = XLSX.utils.aoa_to_sheet([
    ['Field', 'Rule'],
    ['WBS', 'Required, unique per project. Example: 1, 1.1, 1.1.1'],
    ['Parent WBS', 'Leave blank for root task. Must point to another WBS in this file'],
    ['Start Date / End Date / Actual Finish', 'Use YYYY-MM-DD'],
    ['% Complete', '0-100'],
    ['Status', TASK_STATUS_OPTIONS.join(', ')],
    ['Phase', effectivePhaseOptions.map((option) => option.value).join(', ') || 'Use existing project phase values'],
    ['Predecessor WBS', 'Leave blank or reference another WBS in this file'],
    ['Predecessor Type', 'FS / SS / FF / SF (optional, default FS)'],
    ['Predecessor Lag Days', 'Integer days, use negative for lead (optional, default 0)'],
    ['Owner', 'Mapped to Resource field in current system'],
    ['Overwrite Import', 'Import will delete all current tasks in this project and recreate from sheet'],
  ]);
  referenceSheet['!cols'] = [{ wch: 24 }, { wch: 90 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tasks');
  XLSX.utils.book_append_sheet(wb, referenceSheet, 'Reference');
  XLSX.writeFile(wb, `tasks-${projectId}.xlsx`);
  toast.success(sortedTasks.length > 0 ? 'Exported XLSX' : 'Exported XLSX with example rows'); onDone();
}

/** Plan vs Baseline as an Excel sheet. */
export function exportPlanVsBaselineXlsx({ projectId, projectTasks, tasks, onDone }: TaskExportContext) {
  const sortedTasks = [...projectTasks].sort((a, b) => compareWbs(a.wbs, b.wbs));
  if (!sortedTasks.length) {
    toast.error('No tasks to export');
    return;
  }

  const rows = sortedTasks.map((task) => [
    task.wbs || '',
    task.taskName || '',
    task.baselineStartDate || '',
    task.baselineEndDate || '',
    task.startDate || '',
    task.endDate || '',
    task.duration ?? 0,
    Number(task.percentComplete || 0),
    getTaskStatus(task),
    task.resource || '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([
    ['WBS', 'Task Name', 'Baseline Start', 'Baseline Finish', 'Start Date', 'End Date', 'Days', '% Complete', 'Status', 'Owner'],
    ...rows,
  ]);
  ws['!cols'] = [
    { wch: 10 },
    { wch: 42 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 8 },
    { wch: 12 },
    { wch: 16 },
    { wch: 24 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Plan vs Baseline');
  XLSX.writeFile(wb, `tasks-plan-vs-baseline-${projectId}.xlsx`);
  toast.success('Exported Plan vs Baseline XLSX');
  onDone();
}

// ── PDF export: redesigned with Poppins-like styling ──────────────────────
export async function exportTasksPdf({ projectId, projectTasks, activeProject, onDone }: TaskExportContext, opts?: TaskPdfOptions) {
  const includeBaselineColumns = opts?.includeBaselineColumns === true;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const proj = useStore.getState().activeProject;
  const today = new Date();
  const reportDateStr = [
    String(today.getDate()).padStart(2, '0'),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getFullYear()),
  ].join('-');

  // ── Colors ──
  const colText:    [number,number,number] = [30,  30,  30 ];
  const colMuted:   [number,number,number] = [100, 116, 139];
  const colGray:    [number,number,number] = [203, 213, 225];
  const colRowMain: [number,number,number] = [219, 234, 254]; // indigo-100
  const colRowSub:  [number,number,number] = [241, 245, 249]; // slate-100

  // ── Layout ──
  const PL = 8, PR = 8;
  const hdrH = 18;
  const ftrH = 10;
  const cW = W - PL - PR;
  const startY = hdrH + 5;
  const ftrLineY = H - ftrH;
  const ftrTextY = H - ftrH + 5;

  // ── Column widths (mm) ──
  const CW = includeBaselineColumns
    ? { wbs: 12, name: 56, baselineStart: 18, baselineEnd: 18, start: 18, end: 18, dur: 11, pct: 10, status: 16, owner: 16 }
    : { wbs: 12, name: 68, start: 20, end: 20, dur: 11, pct: 10, status: 18, owner: 24 };
  const tableW = Object.values(CW).reduce((s, v) => s + v, 0);
  const gW = cW - tableW;
  const gX = PL + tableW;
  const tHdrH = 8;
  const baseRowH = 6.2;

  // Thai-capable font (Sarabun); falls back to Helvetica if it cannot load.
  const pdfFont = await ensureThaiFont(doc);
  const setPdfFont = (style: 'normal' | 'bold' = 'normal') => doc.setFont(pdfFont, style);

  // ── Helper: row height ──
  const getRowH = (task: Task): number => {
    doc.setFontSize(5.8);
    const ind = task.level * 2;
    const lines = doc.splitTextToSize(task.taskName || '', Math.max(5, CW.name - ind - 2));
    return Math.max(baseRowH, 2.2 + Math.min(3, Array.isArray(lines) ? lines.length : 1) * 1.9);
  };

  // ── Paginate ──
  // Customer version: internal tasks (and everything under them) are left out
  const hidden = opts?.customer ? internalTaskIds(projectTasks) : new Set<string>();
  const all = [...projectTasks].filter((t) => !hidden.has(t.id)).sort((a, b) => compareWbs(a.wbs, b.wbs));
  const maxBody = H - startY - tHdrH - ftrH - 4;
  const pages: Task[][] = [];
  let curPage: Task[] = [], curH = 0;
  all.forEach(t => {
    const h = getRowH(t);
    if (curPage.length && curH + h > maxBody) { pages.push(curPage); curPage = [t]; curH = h; }
    else { curPage.push(t); curH += h; }
  });
  if (curPage.length || !pages.length) pages.push(curPage);
  const totalPages = pages.length;

  // ── Date range & months (day-accurate scale like Tasks tab) ──
  const valid = all.filter(t => t.startDate && t.endDate);
  const allD = valid.flatMap(t => [new Date(t.startDate), new Date(t.endDate)]);
  const rawMinD = allD.length ? new Date(Math.min(...allD.map(d => d.getTime()))) : new Date();
  const rawMaxD = allD.length ? new Date(Math.max(...allD.map(d => d.getTime()))) : new Date();
  rawMinD.setHours(0, 0, 0, 0);
  rawMaxD.setHours(0, 0, 0, 0);
  // Expand to full months so month headers auto-fit evenly and avoid cramped first/last segments.
  const minD = new Date(rawMinD.getFullYear(), rawMinD.getMonth(), 1);
  const maxD = new Date(rawMaxD.getFullYear(), rawMaxD.getMonth() + 1, 0);
  minD.setHours(0, 0, 0, 0);
  maxD.setHours(0, 0, 0, 0);
  const months: Date[] = [];
  const mc = new Date(minD.getFullYear(), minD.getMonth(), 1);
  while (mc <= maxD) { months.push(new Date(mc)); mc.setMonth(mc.getMonth() + 1); }
  const mCnt = months.length;
  const MS_DAY = 86400000;
  const totalDays = Math.max(1, Math.floor((maxD.getTime() - minD.getTime()) / MS_DAY) + 1);
  const dayW = gW / totalDays;
  const mFontSz = mCnt <= 4 ? 6 : mCnt <= 8 ? 5.5 : mCnt <= 14 ? 5 : 4.5;
  const dayOffset = (d: Date) => Math.floor((d.getTime() - minD.getTime()) / MS_DAY);

  // ── Calculate Project Status & Overall Progress ──
  const rootTasks = all.filter(t => !t.parentId);
  const overallProgress = rootTasks.length ? Math.round(rootTasks.reduce((sum, t) => sum + Number(t.percentComplete || 0), 0) / rootTasks.length) : 0;
  const todayIso = today.toISOString().slice(0, 10);
  const todayBaseline = computeBaselineProgress(all, [todayIso]);
  const plannedPercent = todayBaseline[0]?.baselinePercent ?? 0;
  const scheduleGap = plannedPercent - overallProgress;
  // Same status, words and colours as the Project page, One Page and the External report.
  const healthLook = HEALTH_LOOK[healthLevel({
    actual: overallProgress, planned: plannedPercent, gap: scheduleGap,
    status: !todayBaseline.length ? 'Plan N/A' : scheduleGap > 20 ? 'Stoper' : scheduleGap > 3 ? 'Delay' : 'On Track',
  }, activeProject?.startDate, todayIso)];
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  const scheduleStatus = healthLook.label;
  const scheduleColor = rgb(healthLook.fg);
  const scheduleBg = rgb(healthLook.bg);

  // ── Render pages ──
  for (let pg = 0; pg < totalPages; pg++) {
    if (pg > 0) doc.addPage('a4', 'landscape');
    const rows = pages[pg] || [];

    // ── HEADER: white rounded rect, thin gray border ──
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...colGray);
    doc.setLineWidth(0.3);
    doc.roundedRect(PL, 2, cW, hdrH, 3, 3, 'FD');

    // Left: Client name
    doc.setFontSize(9.5); setPdfFont('bold'); doc.setTextColor(...colText);
    doc.text(proj?.client || proj?.name || 'Project', PL + 5.5, 10.8);

    // Left: Fixed title
    doc.setFontSize(11.5); setPdfFont('bold'); doc.setTextColor(...colText);
    doc.text('Project Implementation Schedule', PL + 5.5, 16.2);

    // Right: Status boxes (Project Status, Overall %) stacked vertically + Print Date text
    const boxW = 30;
    const boxH = 4.8;
    const boxGap = 1.2;
    const boxX = W - PR - boxW - 4;
    const boxY = 4.8;
    const overallBoxY = boxY + boxH + boxGap;

    // Project Status box (top)
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...scheduleColor);
    doc.setLineWidth(0.35);
    doc.roundedRect(boxX, boxY, boxW, boxH, 1.2, 1.2, 'FD');
    doc.setFontSize(5.2); setPdfFont('bold'); doc.setTextColor(...scheduleColor);
    doc.text(scheduleStatus, boxX + boxW / 2, boxY + 2.8, { align: 'center' });

    // Overall Progress box (middle)
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...colText);
    doc.setLineWidth(0.3);
    doc.roundedRect(boxX, overallBoxY, boxW, boxH, 1.2, 1.2, 'FD');
    doc.setFontSize(4.8); setPdfFont('bold'); doc.setTextColor(...colText);
    doc.text('Overall', boxX + boxW / 2, overallBoxY + 1.6, { align: 'center' });
    doc.setFontSize(6.5); setPdfFont('bold'); doc.setTextColor(...colText);
    doc.text(`${overallProgress}%`, boxX + boxW / 2, overallBoxY + 3.6, { align: 'center' });

    // Report Date text (below boxes, centered under boxes)
    doc.setFontSize(5); setPdfFont('normal'); doc.setTextColor(...colText);
    doc.text(`Print Date : ${reportDateStr}`, boxX + boxW / 2, overallBoxY + boxH + 3.0, { align: 'center' });

    // ── TABLE HEADER ──
    let cy = startY;
    doc.setFillColor(239, 246, 255);
    doc.rect(PL, cy, cW, tHdrH, 'F');
    doc.setDrawColor(...colGray); doc.setLineWidth(0.2);
    doc.rect(PL, cy, cW, tHdrH, 'S');

    const hcols = [
      { l:'WBS', w: CW.wbs }, { l:'Task Name', w: CW.name },
      ...(includeBaselineColumns
        ? [{ l:'Baseline Start', w: (CW as any).baselineStart }, { l:'Baseline Finish', w: (CW as any).baselineEnd }]
        : []),
      { l:'Start', w: CW.start }, { l:'Finish', w: CW.end },
      { l:'Days', w: CW.dur }, { l:'%', w: CW.pct },
      { l:'Status', w: CW.status }, { l:'Owner', w: CW.owner },
    ];
    doc.setFontSize(5.8); setPdfFont('bold'); doc.setTextColor(49, 46, 129);
    let hx = PL;
    hcols.forEach(c => {
      const tw = doc.getTextWidth(c.l);
      doc.text(c.l, hx + (c.w - tw) / 2, cy + 5.3);
      hx += c.w;
    });

    // Month headers
    doc.setFillColor(249, 250, 251);
    doc.rect(gX, cy, gW, tHdrH, 'F');
    doc.setDrawColor(...colGray); doc.rect(gX, cy, gW, tHdrH, 'S');
    months.forEach((mo, i) => {
      const segS = new Date(Math.max(new Date(mo.getFullYear(), mo.getMonth(), 1).getTime(), minD.getTime()));
      const segE = new Date(Math.min(new Date(mo.getFullYear(), mo.getMonth() + 1, 0).getTime(), maxD.getTime()));
      const mx = gX + dayOffset(segS) * dayW;
      const mw = (dayOffset(segE) - dayOffset(segS) + 1) * dayW;
      const label = mo.toLocaleString('en', { month: 'short', year: '2-digit' }).toUpperCase();
      doc.setFontSize(mFontSz); setPdfFont('bold'); doc.setTextColor(70, 70, 70);
      const tw = doc.getTextWidth(label);
      doc.text(label, mx + (mw - tw) / 2, cy + 5.3);
      if (i < months.length - 1) {
        doc.setDrawColor(...colGray); doc.setLineWidth(0.1);
        doc.line(mx + mw, cy, mx + mw, cy + tHdrH);
      }
    });
    cy += tHdrH;

    // ── TASK ROWS ──
    rows.forEach(task => {
      const rH = getRowH(task);
      const ry = cy;
      const isMain = task.level === 0;
      const isPar = hasChildren(projectTasks, task.id);
      const isSubParent = !isMain && isPar;
      const isLeafSubTask = !isMain && !isPar;
      const indent = task.level * 2.5;
      const isMile = task.duration === 0;
      const pct = task.percentComplete;
      const pcArr: [number,number,number] = pct >= 100 ? [16,185,129] : pct >= 60 ? [59,130,246] : [99,102,241];
      const [pcR, pcG, pcB] = pcArr;

      // Row background by level
      if (isMain)       { doc.setFillColor(...colRowMain); }
      else if (isPar)   { doc.setFillColor(...colRowSub);  }
      else              { doc.setFillColor(255, 255, 255); }
      doc.rect(PL, ry, cW, rH, 'F');

      // Row border
      doc.setDrawColor(...colGray); doc.setLineWidth(0.15);
      doc.rect(PL, ry, cW, rH, 'S');

      // Column separators
      let sx = PL;
      Object.values(CW).forEach(w => {
        doc.setDrawColor(...colGray); doc.setLineWidth(0.1);
        doc.line(sx + w, ry, sx + w, ry + rH);
        sx += w;
      });

      const ymid = ry + rH / 2 + 0.5;

      // WBS
      doc.setFontSize(isMain ? 6 : 5.6);
      setPdfFont(isMain ? 'bold' : 'normal');
      doc.setTextColor(...colText);
      const wbsW = doc.getTextWidth(task.wbs || '');
      doc.text(task.wbs || '', PL + (CW.wbs - wbsW) / 2, ymid);

      // Task Name
      setPdfFont((isMain || isPar) ? 'bold' : 'normal');
      doc.setFontSize(isMain ? 6.1 : isPar ? 5.8 : 5.5);
      doc.setTextColor(...colText);
      const label = isMile ? `◆ ${task.taskName}` : task.taskName;
      const nLines = doc.splitTextToSize(label || '', Math.max(4, CW.name - indent - 1));
      doc.text(nLines, PL + CW.wbs + indent + 1, ymid - (Math.min(nLines.length, 2) - 1) * 1.1);

      // Baseline / Start / Finish / Duration
      const xD = PL + CW.wbs + CW.name;
      setPdfFont('normal'); doc.setTextColor(...colMuted); doc.setFontSize(5.4);
      let dateOffset = 0;
      if (includeBaselineColumns) {
        const baselineStart = (task as any).baselineStartDate;
        const baselineEnd = (task as any).baselineEndDate;
        doc.text(baselineStart ? fmtDatePdf(baselineStart) : '', xD + (CW as any).baselineStart / 2, ymid, { align: 'center' });
        doc.text(baselineEnd ? fmtDatePdf(baselineEnd) : '', xD + (CW as any).baselineStart + (CW as any).baselineEnd / 2, ymid, { align: 'center' });
        dateOffset = (CW as any).baselineStart + (CW as any).baselineEnd;
      }
      doc.text(task.startDate ? fmtDatePdf(task.startDate) : '', xD + dateOffset + CW.start / 2, ymid, { align: 'center' });
      doc.text(task.endDate   ? fmtDatePdf(task.endDate)   : '', xD + dateOffset + CW.start + CW.end / 2, ymid, { align: 'center' });
      doc.text(`${task.duration}d`, xD + dateOffset + CW.start + CW.end + CW.dur / 2, ymid, { align: 'center' });

      // %
      const xP = xD + dateOffset + CW.start + CW.end + CW.dur;
      setPdfFont('bold'); doc.setTextColor(pcR, pcG, pcB); doc.setFontSize(5.5);
      doc.text(`${pct}%`, xP + CW.pct / 2, ymid, { align: 'center' });

      // Status / Owner
      setPdfFont('normal'); doc.setTextColor(...colMuted); doc.setFontSize(5.4);
      doc.text(task.status || 'Todo', xP + CW.pct + CW.status / 2, ymid, { align: 'center' });
      doc.text(String(task.resource || '-'), xP + CW.pct + CW.status + CW.owner / 2, ymid, { align: 'center' });

      // ── GANTT BAR ──
      if (task.startDate && task.endDate) {
        const s1 = new Date(task.startDate);
        const e1 = new Date(task.endDate);
        s1.setHours(0, 0, 0, 0);
        e1.setHours(0, 0, 0, 0);
        const sOfs = Math.max(0, dayOffset(s1));
        const eOfs = Math.min(totalDays - 1, dayOffset(e1));
        const spanDays = Math.max(1, eOfs - sOfs + 1);
        const bx = gX + sOfs * dayW + 0.15;
        const bw = Math.max(spanDays * dayW - 0.3, 0.65);
        const barH = 2.05;
        const barY = ry + (rH - barH) / 2;
        const barR = 0.7;

        if (isMain) {
          // Main task: solid gray.
          doc.setFillColor(148, 163, 184);
          doc.roundedRect(bx, barY, bw, barH, barR, barR, 'F');
          doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.22);
          doc.roundedRect(bx, barY, bw, barH, barR, barR, 'S');
        } else if (isSubParent) {
          // Subtask with children: lighter gray.
          doc.setFillColor(203, 213, 225);
          doc.roundedRect(bx, barY, bw, barH, barR, barR, 'F');
          doc.setDrawColor(226, 232, 240); doc.setLineWidth(0.2);
          doc.roundedRect(bx, barY, bw, barH, barR, barR, 'S');
        } else if (isLeafSubTask) {
          // Leaf subtask: cyan fill.
          doc.setFillColor(109, 192, 222);
          doc.roundedRect(bx, barY, bw, barH, barR, barR, 'F');
          doc.setDrawColor(88, 164, 194); doc.setLineWidth(0.2);
          doc.roundedRect(bx, barY, bw, barH, barR, barR, 'S');
        }
      }

      // Month dividers per row
      months.forEach((mo, i) => {
        if (i < months.length - 1) {
          const nextMonthStart = new Date(mo.getFullYear(), mo.getMonth() + 1, 1);
          const splitX = gX + dayOffset(nextMonthStart) * dayW;
          doc.setDrawColor(...colGray); doc.setLineWidth(0.1);
          doc.line(splitX, ry, splitX, ry + rH);
        }
      });

      cy += rH;
    });

    // Keep single seam line from table column border; avoid duplicated separator here.

    // ── FOOTER ──
    doc.setDrawColor(...colGray); doc.setLineWidth(0.2);
    doc.line(PL, ftrLineY, W - PR, ftrLineY);
    doc.setFontSize(7); setPdfFont('normal'); doc.setTextColor(...colMuted);
    doc.text('Prepared by Humanica Public Company Limited', PL, ftrTextY);
    setPdfFont('bold'); doc.setTextColor(...colMuted);
    doc.text('Confidential', W / 2, ftrTextY, { align: 'center' });
    setPdfFont('normal'); doc.setTextColor(...colMuted);
    doc.text(`Project ID: ${proj?.code || projectId} | Page ${pg + 1} of ${totalPages}`, W - PR, ftrTextY, { align: 'right' });
  }

  const customerAbbreviation = String(proj?.customerAbbreviation || '').trim().replace(/[\\/:*?"<>|]/g, '-');
  const defaultFileName = `${customerAbbreviation ? `${customerAbbreviation} ` : ''}Project Schedule.pdf`;
  doc.save(opts?.fileName || defaultFileName);
  toast.success(opts?.successMessage || 'Exported PDF');
  onDone();
}
