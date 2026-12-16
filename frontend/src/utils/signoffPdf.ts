/**
 * Project Deliverable Sign-off v1.3 as a PDF: the same sections, rows and wording as the company
 * Word template (companyDocs.ts), set in Poppins (Sarabun for Thai text) on US Letter.
 */
import type { SignoffAppendix, SignoffDoc } from './companyDocs';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = (iso?: string | null) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? { y: m[1], m: Number(m[2]) - 1, d: Number(m[3]) } : null; };
/** 5 January 2026 */
export const dateLong = (iso?: string | null) => { const p = parts(iso); return p ? `${p.d} ${MONTHS[p.m]} ${p.y}` : ''; };
/** 5 Jan 2026 */
const dateShort = (iso?: string | null) => { const p = parts(iso); return p ? `${p.d} ${MONTHS[p.m].slice(0, 3)} ${p.y}` : ''; };

const INK: [number, number, number] = [17, 17, 17];
const HEAD = [201, 201, 201] as [number, number, number];   // C9C9C9 section bars
const LABEL = [237, 237, 237] as [number, number, number];  // EDEDED label cells
const GREY: [number, number, number] = [110, 110, 110];

type Cell = { content: string; colSpan?: number; styles?: Record<string, unknown> };
type AutoTable = (doc: import('jspdf').jsPDF, o: Record<string, unknown>) => void;

export async function renderSignoffPdf(d: SignoffDoc, logo: string | null, appendix?: SignoffAppendix): Promise<void> {
  const [{ default: JsPDF }, { default: autoTable }, { ensurePoppinsFont, hasThai }] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'), import('./pdfFont'),
  ]);
  const doc = new JsPDF({ unit: 'pt', format: 'letter' });
  const fonts = await ensurePoppinsFont(doc);
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 36, CW = W - M * 2;

  const sec = (text: string, span: number, extra: Record<string, unknown> = {}): Cell =>
    ({ content: text, colSpan: span, styles: { fillColor: HEAD, fontStyle: 'bold', halign: 'center', fontSize: 9, ...extra } });
  const lab = (text: string, extra: Record<string, unknown> = {}): Cell => ({ content: text, styles: { fillColor: LABEL, fontStyle: 'bold', ...extra } });
  const val = (text: string, extra: Record<string, unknown> = {}): Cell => ({ content: text || '', styles: { ...extra } });

  const base = {
    theme: 'grid', margin: { left: M, right: M, top: 64, bottom: 44 },
    styles: { font: fonts.latin, fontSize: 8, textColor: INK, lineColor: [0, 0, 0], lineWidth: 0.5, cellPadding: { top: 3.5, bottom: 3.5, left: 5, right: 5 }, valign: 'middle', overflow: 'linebreak' },
    rowPageBreak: 'avoid',
    didParseCell: (h: { cell: { text: string[]; styles: { font: string } } }) => { if (hasThai(h.cell.text.join(' '))) h.cell.styles.font = fonts.thai; },
  };
  const at = () => ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80) + 14;
  const table = (o: Record<string, unknown>) => (autoTable as unknown as AutoTable)(doc, { ...base, ...o });

  // title
  doc.setFont(fonts.latin, 'bold'); doc.setFontSize(13); doc.setTextColor(...INK);
  doc.text('PROJECT DELIVERABLES SIGN OFF', W / 2, 84, { align: 'center' });

  // General Information
  const q = CW / 4;
  table({
    startY: 96, columnStyles: { 0: { cellWidth: q }, 1: { cellWidth: q }, 2: { cellWidth: q }, 3: { cellWidth: q } },
    body: [
      [sec('General Information', 4)],
      [lab('Client (Company Name)'), val(d.client), lab('Project / Job Code'), val(d.job)],
      [lab('Application'), val(d.application), lab('Module'), val(d.module)],
      [lab('Project Model'), val(d.projectModel), lab('Request Number'), val(d.documentNo)],
      [lab('Project Lead (Client)'), val(d.leadClient), lab('Project Lead (HMC)'), val(d.leadHmc)],
    ],
  });

  // Deliverables / Phase Information
  table({
    startY: at(), columnStyles: { 0: { cellWidth: q }, 1: { cellWidth: CW - q } },
    body: [
      [sec('Deliverables / Phase Information', 2)],
      [lab('Place of Service'), val(d.place)],
      [lab('Start Date'), val(dateLong(d.start))],
      [lab('Completion Date'), val(dateLong(d.end))],
      [lab('Phase Name'), val(d.phase)],
      [lab('Brief Description of Requested Services'), val(d.description)],
      [lab('Deliverables'), val(d.deliverables.join('\n'))],
    ],
  });

  // Consultants & Participants Information
  const period = d.start ? `${dateShort(d.start)} – ${dateShort(d.end)}` : '';
  const side = (title: string, list: { name: string; title: string }[]) => [
    [{ ...lab(title, { halign: 'center' }), colSpan: 3 }],
    [lab('Name', { halign: 'center' }), lab('Title and Responsibility', { halign: 'center' }), lab('From – To Date', { halign: 'center' })],
    ...(list.length ? list : [{ name: '', title: '' }]).map((p) => [val(p.name), val(p.title), val(p.name ? period : '', { halign: 'center' })]),
  ];
  const w3 = CW * 0.25;
  table({
    startY: at(), columnStyles: { 0: { cellWidth: w3 }, 1: { cellWidth: (CW - w3) / 2 }, 2: { cellWidth: (CW - w3) / 2 } },
    body: [[sec('Consultants & Participants Information', 3)], ...side('CLIENT', d.clientParticipants), ...side('HUMANICA', d.hmcParticipants)],
  });

  // Signatures — one block per signer row: space to sign, Name, Title, Date
  const c0 = CW * 0.0913, c1 = CW * 0.4086, c2 = CW * 0.0835, c3 = CW - c0 - c1 - c2;
  const signed = dateLong(d.signedDate);
  const blocks = d.signers.flatMap(([cl, hm]) => [
    [{ content: '', colSpan: 2, styles: { minCellHeight: 46 } }, { content: '', colSpan: 2, styles: { minCellHeight: 46 } }],
    [lab('Name'), val(cl.name), lab('Name'), val(hm.name)],
    [lab('Title'), val(cl.title), lab('Title'), val(hm.title)],
    [lab('Date'), val(cl.name ? signed : ''), lab('Date'), val(hm.name ? signed : '')],
  ]);
  let y = at();
  const need = 40 + d.signers.length * 100;
  if (y + Math.min(need, 260) > H - 44) { doc.addPage(); y = 64; }
  table({
    startY: y, columnStyles: { 0: { cellWidth: c0 }, 1: { cellWidth: c1 }, 2: { cellWidth: c2 }, 3: { cellWidth: c3 } },
    body: [
      [sec('Signatures (The signatures of the people below will document the acceptance and approval of the formal Sign off)', 4, { halign: 'left', fontSize: 8 })],
      [{ ...lab('CLIENT', { halign: 'center' }), colSpan: 2 }, { ...lab('HUMANICA', { halign: 'center' }), colSpan: 2 }],
      ...blocks,
    ],
  });

  // appendix (e.g. the go-live checklist): a new page with its own table, no signatures
  if (appendix) {
    doc.addPage();
    doc.setFont(fonts.latin, 'bold'); doc.setFontSize(12); doc.setTextColor(...INK);
    doc.text(appendix.title, W / 2, 80, { align: 'center' });
    if (appendix.summary) { doc.setFont(fonts.latin, 'normal'); doc.setFontSize(8); doc.text(appendix.summary, W / 2, 94, { align: 'center' }); }
    const total = appendix.widths.reduce((x, y) => x + y, 0) || 1;
    const n = appendix.columns.length;
    table({
      startY: 104, showHead: 'everyPage',
      styles: { ...base.styles, fontSize: 7.5, cellPadding: { top: 3, bottom: 3, left: 4, right: 4 } },
      columnStyles: Object.fromEntries(appendix.widths.map((w, k) => [k, { cellWidth: (w / total) * CW }])),
      head: [appendix.columns.map((c) => ({ content: c, styles: { fillColor: HEAD, textColor: INK, fontStyle: 'bold', halign: 'center' } }))],
      body: appendix.rows.map((r) => ('section' in r
        ? [{ content: r.section, colSpan: n, styles: { fillColor: LABEL, fontStyle: 'bold' } }]
        : r.cells.map((c) => ({ content: c })))),
    });
  }

  // header and footer on every page, as on the Word template
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    if (logo) doc.addImage(logo, 'PNG', W - M - 86, 22, 86, 15);
    doc.setFont(fonts.latin, 'bold'); doc.setFontSize(7); doc.setTextColor(...INK);
    doc.text('Project Deliverables Sign off', M, 34);
    doc.setFont(fonts.fontFor(d.client), 'normal'); doc.setTextColor(...GREY);
    doc.text(`${d.client} Project | Project / Job Code: ${d.job || 'NA'}`, M, 44);
    doc.setFont(fonts.latin, 'normal'); doc.setTextColor(...GREY);
    doc.text('Confidential Document', W - M, 46, { align: 'right' });
    doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.5); doc.line(M, 50, W - M, 50);
    doc.text('Copyright © 2022 Humanica Public Company Ltd,. All rights reserved.', M, H - 24);
    doc.text(`Page ${p}`, W - M, H - 24, { align: 'right' });
  }
  doc.save(`${d.fileBase}.pdf`);
}
