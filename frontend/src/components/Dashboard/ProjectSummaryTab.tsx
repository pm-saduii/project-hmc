import { changeRequests as crData, issues as issuesData, members as membersData, milestones as msData, progressSnapshots as snapshotsData, risks as risksData } from '../../queries/projectData';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { Check, Trash2 } from 'lucide-react';
import { StatStrip, Btn, Card, C, TH, TD } from '../Common';
import { fmtDate, getHalfMonthSnapshotDates, computeBaselineProgress } from '../../utils';
import { ensureThaiFont } from '../../utils/pdfFont';
import type { Project, ProjectProgressSnapshot } from '../../types';

const NO_SNAPSHOTS: ProjectProgressSnapshot[] = [];
import { useStore } from '../../store';

interface Props { project: Project; }

interface DraftRow {
  actualPercent: string;
  note: string;
}

export default function ProjectSummaryTab({ project }: Props) {
  const {
    tasks,
    fetchTasks,
  } = useStore();
  const projectProgressSnapshots = snapshotsData.useList(project.id).data ?? NO_SNAPSHOTS;
  const { save: saveProjectProgressSnapshot, remove: deleteProjectProgressSnapshot } = snapshotsData.useMutations(project.id);

  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [savingSnapshot, setSavingSnapshot] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const [chartWidth, setChartWidth] = useState<number>(typeof window !== 'undefined' ? Math.max(window.innerWidth - 56, 760) : 760);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const ROW_H = 32;
  const chartWrapperRef = useRef<HTMLDivElement | null>(null);
  const isMobile = windowWidth < 768;

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!chartWrapperRef.current) return;
    const updateWidth = () => {
      const width = chartWrapperRef.current?.clientWidth ?? window.innerWidth - 56;
      setChartWidth(Math.max(320, width));
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(chartWrapperRef.current);
    return () => observer.disconnect();
  }, [windowWidth]);


  const projectTasks = useMemo(
    () => tasks.filter((t) => t.projectId === project.id),
    [tasks, project.id],
  );

  const snapshotDates = useMemo(
    () => getHalfMonthSnapshotDates(project.startDate, project.endDate),
    [project.startDate, project.endDate],
  );

  const baselineProgress = useMemo(() => computeBaselineProgress(projectTasks, snapshotDates), [projectTasks, snapshotDates]);

  const savedByDate = useMemo(() => {
    const map = new Map<string, ProjectProgressSnapshot>();
    projectProgressSnapshots
      .filter((s) => s.projectId === project.id)
      .forEach((s) => map.set(s.snapshotDate, s));
    return map;
  }, [projectProgressSnapshots, project.id]);

  const rows = useMemo(() => snapshotDates.map((date, index) => {
    const saved = savedByDate.get(date);
    const draft = drafts[date];
    const baselinePercent = baselineProgress[index]?.baselinePercent ?? 0;
    const originalActualInput = saved ? String(saved.actualPercent ?? 0) : '';
    const actualInput = draft?.actualPercent ?? originalActualInput;
    const actualPercent = actualInput.trim() === '' ? 0 : Number(actualInput);
    const note = draft?.note ?? saved?.note ?? '';
    const originalNote = saved?.note ?? '';
    return {
      id: saved?.id || '',
      snapshotDate: date,
      baselinePercent,
      actualPercent,
      actualInput,
      note,
      dirty: draft ? (draft.actualPercent !== originalActualInput || draft.note !== originalNote) : false,
      canSave: !!saved || !!draft,
    };
  }), [snapshotDates, baselineProgress, savedByDate, drafts]);

  const updateDraft = (date: string, next: DraftRow) => {
    setDrafts((prev) => ({ ...prev, [date]: next }));
  };

  const handleActualChange = (date: string, value: string) => {
    const current = drafts[date] || {
      actualPercent: savedByDate.get(date)?.actualPercent?.toString() ?? '',
      note: savedByDate.get(date)?.note ?? '',
    };
    updateDraft(date, { ...current, actualPercent: value });
  };

  const handleNoteChange = (date: string, value: string) => {
    const current = drafts[date] || {
      actualPercent: savedByDate.get(date)?.actualPercent?.toString() ?? '',
      note: savedByDate.get(date)?.note ?? '',
    };
    updateDraft(date, { ...current, note: value });
  };

  const handleSave = async (date: string) => {
    const draft = drafts[date];
    const saved = savedByDate.get(date);
    if (!draft && !saved) return;
    setSavingSnapshot(date);
    try {
      await saveProjectProgressSnapshot({
        id: saved?.id,
        projectId: project.id,
        snapshotDate: date,
        baselinePercent: baselineProgress[snapshotDates.indexOf(date)]?.baselinePercent ?? 0,
        actualPercent: draft?.actualPercent?.trim() === ''
          ? 0
          : Number(draft?.actualPercent ?? saved?.actualPercent ?? 0),
        note: draft?.note ?? saved?.note ?? '',
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[date];
        return next;
      });
      await snapshotsData.fetch(project.id, true);
    } finally {
      setSavingSnapshot(null);
    }
  };

  const handleDelete = async (id: string, date: string) => {
    if (!id) return;
    setSavingSnapshot(date);
    try {
      await deleteProjectProgressSnapshot(id);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[date];
        return next;
      });
    } finally {
      setSavingSnapshot(null);
    }
  };

  const saveAll = async () => {
    for (const row of rows) {
      if (!row.dirty) continue;
      await handleSave(row.snapshotDate);
    }
  };

  const refreshBaseline = async () => {
    if (!project.id) return;
    setRefreshing(true);
    try {
      await fetchTasks(project.id);

      const currentSaved = new Map<string, ProjectProgressSnapshot>();
      projectProgressSnapshots
        .filter((s) => s.projectId === project.id)
        .forEach((s) => currentSaved.set(s.snapshotDate, s));

      for (const [index, snapshotDate] of snapshotDates.entries()) {
        const saved = currentSaved.get(snapshotDate);
        const draft = drafts[snapshotDate];
        await saveProjectProgressSnapshot({
          id: saved?.id,
          projectId: project.id,
          snapshotDate,
          baselinePercent: baselineProgress[index]?.baselinePercent ?? 0,
          actualPercent: draft?.actualPercent?.trim() === ''
            ? 0
            : Number(draft?.actualPercent ?? saved?.actualPercent ?? 0),
          note: draft?.note ?? saved?.note ?? '',
        });
      }

      setDrafts({});
      await snapshotsData.fetch(project.id, true);
    } finally {
      setRefreshing(false);
    }
  };

  const graphRows = useMemo(() => {
    const points = rows.map((row, index) => ({
      ...row,
      actualPercent: row.actualPercent,
      baselinePercent: row.baselinePercent,
      xIndex: index,
    }));
    return points;
  }, [rows]);

  const chartHeight = isMobile ? 220 : 240;
  const chartMargin = { top: 20, right: 24, bottom: 38, left: 44 };
  const innerWidth = chartWidth - chartMargin.left - chartMargin.right;
  const innerHeight = chartHeight - chartMargin.top - chartMargin.bottom;

  const chartPoints = graphRows.map((row, index) => {
    const x = chartMargin.left + (graphRows.length > 1 ? (innerWidth * index) / (graphRows.length - 1) : innerWidth / 2);
    return {
      ...row,
      x,
      baselineY: chartMargin.top + innerHeight * (1 - row.baselinePercent / 100),
      actualY: chartMargin.top + innerHeight * (1 - row.actualPercent / 100),
    };
  });

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const exportXLSX = () => {
    const data = [
      ['Snapshot date', 'Baseline %', 'Actual %', 'Notes'],
      ...rows.map((row) => [fmtDate(row.snapshotDate), row.baselinePercent, row.actualPercent, row.note || '']),
    ];
    const ws = XLSX.utils.aoa_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Summary');
    XLSX.writeFile(wb, `${project.code || project.name}-summary.xlsx`);
  };

  const exportGraphImage = () => {
    const svgElement = svgRef.current;
    if (!svgElement) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgElement);
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = svgElement.clientWidth * scale;
      canvas.height = svgElement.clientHeight * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        toast.error('Unable to export graph image');
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((result) => {
        if (result) {
          downloadBlob(result, `${project.code || project.name}-summary-graph.png`);
          toast.success('Graph image exported');
        } else {
          toast.error('Unable to export graph image');
        }
        URL.revokeObjectURL(url);
      }, 'image/png');
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      toast.error('Unable to export graph image');
    };
    image.src = url;
  };

  const exportPDF = async () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pdfFont = await ensureThaiFont(doc); // Thai-capable (Sarabun)
    doc.setFontSize(14);
    doc.setFillColor(241, 245, 255);
    doc.rect(14, 10, 268, 20, 'F');
    doc.setTextColor(15, 23, 42);
    doc.text(`${project.name} · Project Summary`, 16, 24);
    doc.setFontSize(10);
    doc.text(`Snapshot count: ${rows.length} · Export date: ${fmtDate(new Date().toISOString())}`, 16, 30);

    const graphX = 14;
    const graphY = 36;
    const graphW = 240;
    const graphH = 90;
    const graphBottom = graphY + graphH;
    const graphLeft = graphX + 20;

    doc.setDrawColor(226, 232, 240);
    for (let i = 0; i <= 4; i += 1) {
      const y = graphY + (graphH * i) / 4;
      doc.line(graphLeft, y, graphLeft + graphW, y);
    }

    doc.setDrawColor(12, 76, 125);
    doc.setLineWidth(1.6);
    const baselinePoints = rows.map((row, index) => {
      const x = graphLeft + (graphW * index) / Math.max(rows.length - 1, 1);
      const y = graphY + graphH * (1 - row.baselinePercent / 100);
      return { x, y, percent: row.baselinePercent };
    });
    baselinePoints.forEach((pt, index) => {
      if (index > 0) {
        const prev = baselinePoints[index - 1];
        doc.line(prev.x, prev.y, pt.x, pt.y);
      }
      doc.circle(pt.x, pt.y, 1.5, 'F');
      doc.setFontSize(7);
      doc.setTextColor(12, 76, 125);
      doc.text(`${pt.percent}%`, pt.x, pt.y - 4, { align: 'center' });
    });

    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(1.6);
    const actualPoints = rows.map((row, index) => {
      const x = graphLeft + (graphW * index) / Math.max(rows.length - 1, 1);
      const y = graphY + graphH * (1 - row.actualPercent / 100);
      return { x, y, percent: row.actualPercent };
    });
    actualPoints.forEach((pt, index) => {
      if (index > 0) {
        const prev = actualPoints[index - 1];
        doc.line(prev.x, prev.y, pt.x, pt.y);
      }
      doc.circle(pt.x, pt.y, 1.5, 'F');
      doc.setFontSize(7);
      doc.setTextColor(16, 185, 129);
      doc.text(`${pt.percent}%`, pt.x, pt.y + 6, { align: 'center' });
    });

    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('0%', graphLeft - 12, graphBottom);
    doc.text('100%', graphLeft - 12, graphY + 3);
    rows.forEach((row, index) => {
      const x = graphLeft + (graphW * index) / Math.max(rows.length - 1, 1);
      doc.text(fmtDate(row.snapshotDate), x, graphBottom + 8, { align: 'center' });
    });
    doc.text('Snapshot', graphLeft + graphW / 2, graphBottom + 16, { align: 'center' });

    const body = rows.map((row) => [
      fmtDate(row.snapshotDate),
      `${row.baselinePercent}%`,
      `${row.actualPercent}%`,
      row.note || '–',
    ]);

    autoTable(doc, {
      startY: graphBottom + 24,
      head: [['Snapshot', 'Baseline %', 'Actual %', 'Notes']],
      body,
      theme: 'grid',
      headStyles: { fillColor: '#F8FAFC', textColor: '#0F172A', halign: 'left' },
      styles: { font: pdfFont, fontSize: 9, cellPadding: 3 },
    });
    doc.save(`${project.code || project.name}-project-summary.pdf`);
  };

  return (
    <div className="p-6 bg-page-2 min-h-full font-sans">
      <div className="flex flex-wrap gap-2 mb-2.5 items-center py-2 px-3 rounded-xl bg-[#EFF6FF]">
        <h3 title="15-day baseline progress with actual tracking and snapshot persistence." className="m-0 text-[14px] text-ink">Project Summary</h3>
        <div className="ml-auto flex gap-2.5 flex-wrap">
          <Btn variant="outline" onClick={refreshBaseline} small disabled={refreshing || savingSnapshot !== null}>
            {refreshing ? 'Recalculating…' : 'Recalculate baseline'}
          </Btn>
          <Btn variant="ghost" onClick={exportXLSX} small>Export Excel</Btn>
          <Btn variant="ghost" onClick={exportGraphImage} small>Export Image</Btn>
          <Btn variant="ghost" onClick={exportPDF} small>Export PDF</Btn>
          <Btn variant="ghost" small title="Weekly External Status Report (PowerPoint)" onClick={() => {
            const st = useStore.getState();
            const mine = <T extends { projectId: string }>(list: T[]) => list.filter((x) => x.projectId === project.id);
            void Promise.all([import('../../utils/statusPptx'), risksData.fetch(project.id), issuesData.fetch(project.id), crData.fetch(project.id), msData.fetch(project.id), membersData.fetch(project.id)]).then(([{ downloadWeeklyStatus }, projectRisks, projectIssues, projectCRs, projectMilestones, projectMembers]) => downloadWeeklyStatus({
              project, tasks: mine(st.tasks), milestones: projectMilestones, issues: projectIssues, risks: projectRisks,
              changeRequests: projectCRs, members: projectMembers,
            })).catch((e) => toast.error(e instanceof Error ? e.message : 'Could not create the PowerPoint'));
          }}>Weekly status (PPT)</Btn>
          <Btn variant="primary" onClick={saveAll} small disabled={!rows.some((r) => r.dirty) || refreshing || savingSnapshot !== null}>Save all</Btn>
        </div>
      </div>

      <StatStrip items={[
        { label: 'Snapshots',            value: rows.length,                                      color: C.text },
        { label: 'Most recent baseline', value: `${rows[rows.length - 1]?.baselinePercent ?? 0}%`, color: C.primary },
        { label: 'Last actual',          value: `${rows[rows.length - 1]?.actualPercent ?? 0}%`,   color: C.green },
        { label: 'Changes pending',      value: rows.filter((r) => r.dirty).length,                color: C.primary },
      ]} />

      <Card style={{ padding: 14, marginBottom: 14 }}>
        <div className="flex items-center justify-between flex-wrap gap-3 mb-2">
          <div className="text-[14px] font-bold text-ink">Baseline vs Actual</div>
          <div className="flex gap-2.5 items-center">
            <div className="flex gap-1.5 items-center text-[13px] text-ink-2">
              <span className="w-3 h-3 rounded-full bg-brand inline-block" /> Baseline
            </div>
            <div className="flex gap-1.5 items-center text-[13px] text-ink-2">
              <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block" /> Actual
            </div>
          </div>
        </div>
        <div ref={chartWrapperRef} style={{ overflowX: isMobile ? 'hidden' : 'auto' }}>
          <svg ref={svgRef} width={chartWidth} height={chartHeight} className="block font-sans w-full max-w-full">
            {[0, 25, 50, 75, 100].map((value) => {
              const y = chartMargin.top + innerHeight * (1 - value / 100);
              return (
                <g key={value}>
                  <line x1={chartMargin.left} y1={y} x2={chartWidth - chartMargin.right} y2={y} stroke="#E2E8F0" strokeWidth={1} />
                  <text x={chartMargin.left - 10} y={y + 4} textAnchor="end" fontSize={10} fill={C.text2}>{value}%</text>
                </g>
              );
            })}
            <line x1={chartMargin.left} y1={chartMargin.top} x2={chartMargin.left} y2={chartHeight - chartMargin.bottom} stroke={C.text3} strokeWidth={1.4} />
            <line x1={chartMargin.left} y1={chartHeight - chartMargin.bottom} x2={chartWidth - chartMargin.right} y2={chartHeight - chartMargin.bottom} stroke={C.text3} strokeWidth={1.4} />

            <polyline
              fill="none"
              stroke={C.primary}
              strokeWidth={2.5}
              points={chartPoints.map((pt) => `${pt.x},${pt.baselineY}`).join(' ')}
            />
            <polyline
              fill="none"
              stroke={C.green}
              strokeWidth={2.5}
              points={chartPoints.map((pt) => `${pt.x},${pt.actualY}`).join(' ')}
            />

            {chartPoints.map((pt) => (
              <g key={pt.snapshotDate}>
                <circle cx={pt.x} cy={pt.baselineY} r={4} fill={C.primary} />
                <text x={pt.x} y={pt.baselineY - 8} textAnchor="middle" fontSize={8} fill={C.primary}>{pt.baselinePercent}%</text>
                <circle cx={pt.x} cy={pt.actualY} r={4} fill={C.green} />
                <text x={pt.x} y={pt.actualY + 16} textAnchor="middle" fontSize={8} fill={C.green}>{pt.actualPercent}%</text>
                <text x={pt.x} y={chartHeight - chartMargin.bottom + 16} textAnchor="middle" fontSize={9} fill={C.text2}>{fmtDate(pt.snapshotDate)}</text>
              </g>
            ))}
          </svg>
        </div>
      </Card>

      <div>
        {isMobile ? (
          <div className="grid gap-1.5">
            {rows.map((row) => (
              <Card key={row.snapshotDate} style={{ padding: 8, minHeight: ROW_H, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div className="flex justify-between flex-wrap gap-2 mb-2 items-center" style={{ minHeight: ROW_H }}>
                  <div className="min-w-0 flex-[1_1_120px]">
                    <div className="text-[11px] font-bold text-ink">{fmtDate(row.snapshotDate)}</div>
                    <div className="mt-1 text-[11px] text-ink-2 leading-[1.3] max-w-[160px] overflow-hidden text-ellipsis" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{row.note || 'No notes yet'}</div>
                  </div>
                  <div className="grid gap-1 min-w-20 text-right">
                    <div className="text-[11px] text-ink-2">Baseline</div>
                    <div className="text-[13px] font-bold text-brand">{row.baselinePercent}%</div>
                    <div className="text-[11px] text-ink-2">Actual</div>
                    <div className="text-[13px] font-bold text-emerald-500">{row.actualPercent}%</div>
                  </div>
                </div>
                <div className="grid gap-1.5 mb-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={row.actualInput}
                    onChange={(e) => handleActualChange(row.snapshotDate, e.target.value)}
                    placeholder="0-100"
                    className="w-full h-8 py-1.5 px-2.5 rounded-lg border border-line text-[13px] font-sans"
                  />
                  <textarea
                    rows={1}
                    value={row.note}
                    onChange={(e) => handleNoteChange(row.snapshotDate, e.target.value)}
                    className="w-full min-w-0 h-8 py-1.5 px-2.5 rounded-lg border border-line text-[13px] font-sans resize-none leading-[1.3] overflow-hidden"
                  />
                </div>
                <div className="flex gap-1.5 flex-wrap justify-end items-center">
                  <button
                    type="button"
                    onClick={() => handleSave(row.snapshotDate)}
                    disabled={!row.dirty || savingSnapshot === row.snapshotDate}
                    className="w-5 h-5 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0" style={{ border: `1px solid ${row.dirty ? C.primary : C.border}`, background: row.dirty ? C.primary : C.white, color: row.dirty ? '#fff' : C.text }}
                  >
                    {savingSnapshot === row.snapshotDate ? <span className="text-[11px]">…</span> : <Check size={12} />}
                  </button>
                  {row.id && (
                    <button
                      type="button"
                      onClick={() => handleDelete(row.id, row.snapshotDate)}
                      disabled={savingSnapshot === row.snapshotDate}
                      className="w-5 h-5 rounded-lg border border-red-500 bg-red-100 text-red-500 inline-flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] bg-white border border-line rounded-[14px] overflow-hidden" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
              <thead className="bg-page-2">
                <tr>
                  <th style={TH}>Snapshot date</th>
                  <th style={TH}>Baseline %</th>
                  <th style={TH}>Actual %</th>
                  <th style={TH}>Notes</th>
                  <th style={TH}>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.snapshotDate} style={{ background: row.dirty ? '#FEFBF7' : undefined, height: ROW_H, minHeight: ROW_H }}>
                    <td className="align-middle py-2 px-2.5" style={{ ...TD, height: ROW_H }}>{fmtDate(row.snapshotDate)}</td>
                    <td className="align-middle py-2 px-2.5" style={{ ...TD, height: ROW_H }}>{row.baselinePercent}%</td>
                    <td className="align-middle py-2 px-2.5" style={{ ...TD, height: ROW_H }}>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={row.actualInput}
                        onChange={(e) => handleActualChange(row.snapshotDate, e.target.value)}
                        placeholder=""
                        className="w-[72px] h-7 py-1.5 px-2.5 rounded-lg border border-line text-[13px] font-sans"
                      />
                    </td>
                    <td className="align-middle py-2 px-2.5" style={{ ...TD, height: ROW_H }}>
                      <textarea
                        rows={1}
                        value={row.note}
                        onChange={(e) => handleNoteChange(row.snapshotDate, e.target.value)}
                        className="w-full min-w-[220px] h-7 py-1.5 px-2.5 rounded-lg border border-line text-[13px] font-sans resize-none leading-[1.3] overflow-hidden"
                      />
                    </td>
                    <td className="align-middle py-2 px-2.5" style={{ ...TD, height: ROW_H }}>
                      <div className="flex gap-2 flex-wrap items-center">
                        <button
                          type="button"
                          onClick={() => handleSave(row.snapshotDate)}
                          disabled={!row.dirty || savingSnapshot === row.snapshotDate}
                          className="w-5 h-5 rounded-lg inline-flex items-center justify-center cursor-pointer shrink-0" style={{ border: `1px solid ${row.dirty ? C.primary : C.border}`, background: row.dirty ? C.primary : C.white, color: row.dirty ? '#fff' : C.text }}
                        >
                          {savingSnapshot === row.snapshotDate ? <span className="text-[11px]">…</span> : <Check size={12} />}
                        </button>
                        {row.id && (
                          <button
                            type="button"
                            onClick={() => handleDelete(row.id, row.snapshotDate)}
                            disabled={savingSnapshot === row.snapshotDate}
                            className="w-5 h-5 rounded-lg border border-red-500 bg-red-100 text-red-500 inline-flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
