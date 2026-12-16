/* PDF of a project checklist (Project / Setup / Migrate Data), landscape A4 with header and footer on every page. */
import toast from 'react-hot-toast';
import { fmtDate } from '../../utils';
import { ensureThaiFont } from '../../utils/pdfFont';
import type { Project } from '../../types';
import {
  PROJECT_CHECKLIST_STAGES,
  type ProjectChecklistProgress,
  type ProjectChecklistCategoryId,
  type ProjectChecklistTopic,
} from '../../utils/projectChecklist';

export async function exportChecklistPdf({ project, projectId, category, requiresWorkSystem, currentTopics, moduleNames, progress }: {
  project: Project; projectId: string; category: ProjectChecklistCategoryId; requiresWorkSystem: boolean;
  /** Topics of this checklist in display order */
  currentTopics: ProjectChecklistTopic[]; moduleNames: string[]; progress: ProjectChecklistProgress;
}) {
  const title = category === 'project' ? 'Project Checklist' : category === 'setup' ? 'Setup Checklist' : 'Data Migration Checklist';
  const notRequiredMark = '__CHECKLIST_NOT_REQUIRED__';
  const doneMark = '__CHECKLIST_DONE__';
  let sequenceNo = 0;
  const columns = category === 'migrate-data'
    ? ['No.', 'Checklist Topic', 'Not Required', 'Done', 'Completion Date', 'Completed By', 'UAT Customer', 'UAT HMC', 'UAT Diff', 'Production Customer', 'Production HMC', 'Production Diff', 'Notes']
    : requiresWorkSystem
      ? ['No.', 'Checklist Topic', 'Not Required', 'Done', 'Completion Date', 'Completed By', 'Notes']
      : ['No.', 'Checklist Topic', 'Not Required', 'Done', 'Completion Date', 'Completed By', 'JIRA ID', 'Notes'];
  const pdfHead: any[][] = category === 'migrate-data'
    ? [
        [
          { content: 'No.', rowSpan: 2 }, { content: 'Checklist Topic', rowSpan: 2 },
          { content: 'Not Required', rowSpan: 2 }, { content: 'Done', rowSpan: 2 },
          { content: 'Completion Date', rowSpan: 2 }, { content: 'Completed By', rowSpan: 2 },
          { content: 'UAT Stage', colSpan: 3 }, { content: 'Production Stage', colSpan: 3 },
          { content: 'Notes', rowSpan: 2 },
        ],
        ['Customer', 'HMC', 'Diff', 'Customer', 'HMC', 'Diff'],
      ]
    : [columns];
  const body: any[] = [];
  const progressCells = (topic: ProjectChecklistTopic, rowNumber: number) => {
    const item = progress[topic.id] || { notRequired: false, done: false, completionDate: '', completedBy: '', jiraId: '', notes: '' };
    const row = [
      String(rowNumber).padStart(2, '0'),
      topic.title,
      item.notRequired ? notRequiredMark : '',
      !item.notRequired && (item.done || item.completionDate) ? doneMark : '',
      item.completionDate ? fmtDate(item.completionDate) : '',
      item.completedBy,
    ];
    if (category === 'migrate-data') {
      const diff = (customer?: string, hmc?: string) => {
        if (!customer && !hmc) return '';
        const difference = (Number(hmc) || 0) - (Number(customer) || 0);
        return String(Math.round(difference * 100) / 100);
      };
      row.push(item.uatCustomer || '', item.uatHmc || '', diff(item.uatCustomer, item.uatHmc));
      row.push(item.productionCustomer || '', item.productionHmc || '', diff(item.productionCustomer, item.productionHmc));
    } else if (!requiresWorkSystem) row.push(item.jiraId);
    row.push(item.notes);
    return row;
  };
  const groupRow = (label: string) => [{
    content: label,
    colSpan: columns.length,
    styles: { fillColor: [241, 245, 249], textColor: [30, 30, 30], fontStyle: 'bold' as const, halign: 'left' as const },
  }];

  if (category === 'project') {
    PROJECT_CHECKLIST_STAGES.forEach((stage) => {
      const stageTopics = currentTopics.filter((topic) => topic.stage === stage.id);
      body.push(groupRow(`Stage: ${stage.label}`));
      stageTopics.forEach((topic) => body.push(progressCells(topic, ++sequenceNo)));
    });
  } else {
    moduleNames.forEach((moduleName) => {
      const moduleTopics = currentTopics.filter((topic) => (topic.workSystem || '') === moduleName);
      body.push(groupRow(`Module: ${moduleName || '—'}`));
      moduleTopics.forEach((topic) => body.push(progressCells(topic, ++sequenceNo)));
    });
  }

  // Loaded on demand so opening a project does not download the PDF library.
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pdfFont = await ensureThaiFont(doc); // Thai-capable (Sarabun)
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 8;
  const right = 8;
  const headerHeight = 18;
  const footerHeight = 10;
  const contentWidth = pageWidth - left - right;
  autoTable(doc, {
    head: pdfHead,
    body,
    startY: headerHeight + 5,
    margin: { top: headerHeight + 5, bottom: footerHeight + 5, left, right },
    theme: 'grid',
    styles: { font: pdfFont, fontSize: 7, cellPadding: 2, textColor: [30, 30, 30], lineColor: [203, 213, 225], lineWidth: 0.15, overflow: 'linebreak' },
    headStyles: { fillColor: [239, 246, 255], textColor: [49, 46, 129], fontStyle: 'bold', halign: 'center' },
    columnStyles: category === 'migrate-data'
      ? {
          0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 58 },
          2: { cellWidth: 18, halign: 'center' }, 3: { cellWidth: 14, halign: 'center' },
          4: { cellWidth: 22, halign: 'center' }, 5: { cellWidth: 30 },
          6: { cellWidth: 17, halign: 'center' }, 7: { cellWidth: 15, halign: 'center' }, 8: { cellWidth: 14, halign: 'center' },
          9: { cellWidth: 17, halign: 'center' }, 10: { cellWidth: 15, halign: 'center' }, 11: { cellWidth: 14, halign: 'center' },
          12: { cellWidth: 37 },
        }
      : { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 76 }, 2: { cellWidth: 25, halign: 'center' }, 3: { cellWidth: 16, halign: 'center' }, 4: { cellWidth: 30 }, 5: { cellWidth: 38 } },
    showHead: 'everyPage',
    didParseCell: (data: any) => {
      if (data.cell.raw === notRequiredMark || data.cell.raw === doneMark) data.cell.text = [];
    },
    didDrawCell: (data: any) => {
      if (data.section !== 'body') return;
      const mark = data.cell.raw;
      if (mark !== notRequiredMark && mark !== doneMark) return;
      const centerX = data.cell.x + data.cell.width / 2;
      const centerY = data.cell.y + data.cell.height / 2;
      const size = Math.min(1.1, data.cell.height * 0.15);
      doc.setDrawColor(30, 41, 59);
      doc.setLineWidth(0.225);
      if (mark === notRequiredMark) {
        doc.line(centerX - size, centerY - size, centerX + size, centerY + size);
        doc.line(centerX + size, centerY - size, centerX - size, centerY + size);
      } else {
        doc.line(centerX - size, centerY, centerX - size * 0.2, centerY + size * 0.75);
        doc.line(centerX - size * 0.2, centerY + size * 0.75, centerX + size, centerY - size);
      }
    },
  });

  const today = new Date();
  const reportDate = fmtDate(today);
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(left, 2, contentWidth, headerHeight, 3, 3, 'FD');
    doc.setFont(pdfFont, 'bold');
    doc.setTextColor(30, 30, 30);
    doc.setFontSize(9.5);
    doc.text(doc.splitTextToSize(project.client || project.name || 'Project', 150)[0], left + 5.5, 10.8);
    doc.setFontSize(11.5);
    doc.text(title, left + 5.5, 16.2);
    doc.setFont(pdfFont, 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`Print Date : ${reportDate}`, pageWidth - right - 5, 11, { align: 'right' });

    const footerLineY = pageHeight - footerHeight;
    const footerTextY = pageHeight - footerHeight + 5;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(left, footerLineY, pageWidth - right, footerLineY);
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text('Prepared by Humanica Public Company Limited', left, footerTextY);
    doc.setFont(pdfFont, 'bold');
    doc.text('Confidential', pageWidth / 2, footerTextY, { align: 'center' });
    doc.setFont(pdfFont, 'normal');
    doc.text(`Project ID: ${project.code || projectId} | Page ${page} of ${totalPages}`, pageWidth - right, footerTextY, { align: 'right' });
  }

  const customerAbbreviation = String(project.customerAbbreviation || '').trim().replace(/[\\/:*?"<>|]/g, '-');
  doc.save(`${customerAbbreviation ? `${customerAbbreviation} ` : ''}${title}.pdf`);
  toast.success('Exported PDF');
}
