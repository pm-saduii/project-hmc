/* Exports of Project › Summary (S-curve snapshots): Excel, chart image, PDF. */
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { fmtDate } from '../../utils';
import { ensureThaiFont } from '../../utils/pdfFont';
import type { Project } from '../../types';

/** One half-month snapshot row. */
export interface SummaryRow { snapshotDate: string; baselinePercent: number; actualPercent: number; note?: string }

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Snapshots as an Excel sheet. */
export function exportSummaryXlsx(project: Project, rows: SummaryRow[]) {
  const data = [
    ['Snapshot date', 'Baseline %', 'Actual %', 'Notes'],
    ...rows.map((row) => [fmtDate(row.snapshotDate), row.baselinePercent, row.actualPercent, row.note || '']),
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Summary');
  XLSX.writeFile(wb, `${project.code || project.name}-summary.xlsx`);
}

/** The progress chart (the SVG on screen) as a PNG. */
export function exportSummaryGraph(project: Project, svgElement: SVGSVGElement | null) {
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
}

/** Chart + snapshot table as a landscape A4 PDF. */
export async function exportSummaryPdf(project: Project, rows: SummaryRow[]) {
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
}
