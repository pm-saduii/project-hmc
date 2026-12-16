/**
 * Company Word documents generated from the official templates (the Implementation Hub's fillers,
 * served from /vendor/hub/*.js with the templates embedded):
 *   - Change Request Form v1.4
 *   - Project Deliverable Sign-off v1.3
 * Layout and checkboxes of each template are kept; only cells are written. The sign-off is set in Poppins
 * at a smaller size, and can also be saved as PDF with the same sections (signoffPdf.ts).
 */
import type { ChangeRequest, Member, Project } from '../types';
import { downloadBytes } from './xlsxPatch';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/* ── loading the fillers ─────────────────────────────────────────────────── */
type Filler = {
  fill?: (buf: Uint8Array, cr: unknown, ctx: unknown, JSZip: unknown) => Promise<{ generateAsync: (o: unknown) => Promise<Uint8Array> }>;
  fillSignoff?: (buf: Uint8Array, so: unknown, ctx: unknown, JSZip: unknown) => Promise<{ generateAsync: (o: unknown) => Promise<Uint8Array> }>;
};
declare global {
  interface Window { PSRCR?: Filler; PSRDOCS?: Filler; PSR_CR_TEMPLATE?: string; PSR_DOC_TPL?: Record<string, string> }
}
const loaded = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { loaded.delete(src); reject(new Error('The document template could not be loaded')); };
      document.head.appendChild(s);
    }));
  }
  return loaded.get(src)!;
}
const b64 = (s: string) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i += 1) u[i] = bin.charCodeAt(i); return u; };
const utc = (iso?: string | null) => { if (!iso) return null; const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`); return Number.isNaN(d.getTime()) ? null : d.getTime(); };
const ymd = (iso?: string | null) => (iso || new Date().toISOString()).slice(0, 10).replace(/-/g, '');
const lines = (t?: string) => String(t || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/* ── people on the forms, from the project's member list ─────────────────── */
export interface DocContacts { sponsorClient: string; sponsorHmc: string; pmClient: string; pmHmc: string; leadClient: string; leadHmc: string }
export function contactsFromMembers(members: Member[]): DocContacts {
  const pick = (role: RegExp, client: boolean) => members.find((m) => role.test(m.role || '') && (client ? m.type === 'client' : m.type !== 'client'))?.name || '';
  return {
    sponsorClient: pick(/sponsor/i, true), sponsorHmc: pick(/sponsor/i, false),
    pmClient: pick(/project manager/i, true), pmHmc: pick(/project manager/i, false),
    leadClient: pick(/project lead/i, true) || pick(/project manager/i, true), leadHmc: pick(/project lead/i, false) || pick(/project manager/i, false),
  };
}

/* ── Change Request Form v1.4 ────────────────────────────────────────────── */
export const CR_MODULES = ['Organization Master', 'Personnel', 'Payroll', 'Time & Attendance', 'Leave', 'Benefits', 'Recruitment', 'PMS', 'Merit', 'Training', 'Workflow', 'User Access', 'Integration'];
export const CR_MILESTONES: { name: string; pic: string }[] = [
  { name: 'Change Request Confirmation', pic: 'Client' },
  { name: 'Requirement Confirmation', pic: 'Client' },
  { name: 'Software Configuration', pic: 'HMC' },
  { name: 'Software Modification (design, develop, testing)', pic: 'HMC' },
  { name: 'Functional Test', pic: 'HMC' },
  { name: 'User Acceptance Test (HMC / Client)', pic: 'HMC / Client' },
  { name: 'Production Deployment: 21:00 – 24:00 (System Downtime)', pic: 'HMC' },
  { name: 'System go-live / Rollout', pic: 'HMC' },
];

/** Extra fields of the CR form (saved in change_requests.form). */
export interface CrForm {
  serviceType: 'Chargeable' | 'Non-chargeable';
  preparedBy: string;
  projectModel: string;
  expectedFinish: string;            // YYYY-MM-DD
  background: string;
  scope: string;
  requirement: string;
  risks: string;
  priority: 'Urgent' | 'Normal';
  remarks: string;
  modules: string[];
  moduleDetails: Record<string, string>;
  manday: { sa: number; dev: number; qa: number; imp: number };
  rate: number;
  payment: '' | 'Partial' | 'Advance';
  milestones: string[];              // planned finish per CR_MILESTONES ('' = N/A)
  assumptions: string;
  references: string;
}

export function defaultCrForm(cr: ChangeRequest & { items?: { detail: string; manday: number }[] }): CrForm {
  return {
    serviceType: 'Chargeable', preparedBy: '', projectModel: '', expectedFinish: '',
    background: cr.notes || '', scope: (cr.items || []).map((i) => i.detail).filter(Boolean).join('\n'), requirement: '', risks: '',
    priority: 'Normal', remarks: '', modules: [], moduleDetails: {},
    manday: { sa: 0, dev: 0, qa: 0, imp: Number(cr.totalManday) || 0 }, rate: 15000, payment: '',
    milestones: CR_MILESTONES.map(() => ''), assumptions: '', references: '',
  };
}

const STATUS_FOR_FORM: Record<string, string> = { Approved: 'Approved', Implemented: 'Completed', Close: 'Completed', Rejected: 'Rejected' };

export async function downloadCrForm(project: Project, cr: ChangeRequest, form: CrForm, contacts: DocContacts) {
  const [{ default: JSZip }] = await Promise.all([import('jszip'), loadScript('/vendor/hub/cr-docx.js')]);
  const filler = window.PSRCR;
  if (!filler?.fill || !window.PSR_CR_TEMPLATE) throw new Error('The CR template is not available');
  const md = { sa: Number(form.manday.sa) || 0, dev: Number(form.manday.dev) || 0, qa: Number(form.manday.qa) || 0, imp: Number(form.manday.imp) || 0 };
  const total = md.sa + md.dev + md.qa + md.imp;
  const model = {
    no: cr.crId, date: utc(cr.requestDate), finish: utc(form.expectedFinish), job: project.code, type: form.serviceType, prep: form.preparedBy,
    name: cr.title, bg: form.background, scope: form.scope, req: form.requirement, risks: form.risks, prio: form.priority, rem: form.remarks,
    status: STATUS_FOR_FORM[cr.status] || cr.status, dec: utc(cr.approvalDate),
    mods: form.modules, det: form.moduleDetails, rate: Number(form.rate) || 15000,
    md, total, cost: total ? total * (Number(form.rate) || 15000) - (Number(cr.discount) || 0) : null,
    ms: form.milestones.map((d) => utc(d)), asm: lines(form.assumptions), refs: lines(form.references),
    pay: form.payment === 'Advance' ? 'Paid in Advance' : form.payment === 'Partial' ? 'Partial Payment' : '',
  };
  const ctx = {
    lang: 'en', client: project.client || project.name, model: form.projectModel,
    sponsorC: contacts.sponsorClient, sponsorH: contacts.sponsorHmc, pmC: contacts.pmClient, pmH: contacts.pmHmc,
    MODULES: CR_MODULES, MS: CR_MILESTONES.map((m) => m.name), inScope: null,
  };
  const zip = await filler.fill(b64(window.PSR_CR_TEMPLATE), model, ctx, JSZip);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: DOCX });
  downloadBytes(bytes, `${ymd(cr.requestDate)} ${cr.crId || 'CR'} ${project.customerAbbreviation || project.code} Change Request Form.docx`, DOCX);
}

/* ── Project Deliverable Sign-off v1.3 ───────────────────────────────────── */
export interface Participant { name: string; title: string }
/** Extra fields of the sign-off form (saved in project_deliverables.form). */
export interface SignoffForm {
  documentNo: string;
  application: string;
  module: string;
  projectModel: string;
  place: string;
  phase: string;
  start: string;                     // YYYY-MM-DD
  end: string;
  description: string;
  deliverables: string;              // one per line
  leadClient: string;
  leadHmc: string;
  clientParticipants: Participant[];
  hmcParticipants: Participant[];
  /** People who sign, as saved on the form (name + title), client and HUMANICA side. */
  clientSigners: Participant[];
  hmcSigners: Participant[];
}

export function defaultSignoffForm(project: Project, deliverableName: string, phaseName: string, members: Member[]): SignoffForm {
  const people = (client: boolean) => members.filter((m) => (client ? m.type === 'client' : m.type !== 'client'))
    .slice(0, 6).map((m) => ({ name: m.name, title: m.position || m.role || '' }));
  const c = contactsFromMembers(members);
  const signers = (pm: string, sponsor: string) => [{ name: pm, title: 'Project Manager' }, { name: sponsor, title: 'Project Sponsor' }];
  return {
    documentNo: '', application: project.softwareVersion || '', module: '', projectModel: '', place: '',
    phase: phaseName, start: project.startDate?.slice(0, 10) || '', end: '', description: deliverableName, deliverables: deliverableName,
    leadClient: c.leadClient, leadHmc: c.leadHmc,
    clientParticipants: people(true), hmcParticipants: people(false),
    clientSigners: signers(c.pmClient, c.sponsorClient), hmcSigners: signers(c.pmHmc, c.sponsorHmc),
  };
}

/** Everything printed on the sign-off, shared by the Word and the PDF version. */
export interface SignoffDoc {
  client: string; job: string; application: string; module: string; projectModel: string; documentNo: string;
  leadClient: string; leadHmc: string; place: string; start: string; end: string; phase: string;
  description: string; deliverables: string[];
  clientParticipants: Participant[]; hmcParticipants: Participant[];
  signers: [Participant, Participant][];   // one row per signature block: [client, HUMANICA]
  signedDate: string | null;
  fileBase: string;
}
const filled = (list: Participant[] | undefined) => (list || []).filter((p) => p.name.trim() || p.title.trim());
export function signoffDoc(project: Project, deliverableName: string, form: SignoffForm, signedDate: string | null): SignoffDoc {
  const cs = filled(form.clientSigners), hs = filled(form.hmcSigners), blank = { name: '', title: '' };
  const n = Math.max(1, cs.length, hs.length);
  const items = lines(form.deliverables);
  return {
    client: project.client || project.name, job: project.code, application: form.application, module: form.module || 'All modules in scope',
    projectModel: form.projectModel, documentNo: form.documentNo, leadClient: form.leadClient || '', leadHmc: form.leadHmc || '',
    place: form.place, start: form.start, end: form.end, phase: form.phase, description: form.description || deliverableName,
    deliverables: items.length ? items : [deliverableName],
    clientParticipants: form.clientParticipants.filter((p) => p.name.trim()), hmcParticipants: form.hmcParticipants.filter((p) => p.name.trim()),
    signers: Array.from({ length: n }, (_, k) => [cs[k] || blank, hs[k] || blank] as [Participant, Participant]),
    signedDate,
    fileBase: `${ymd(signedDate)} ${project.customerAbbreviation || project.code} ${deliverableName} Sign-off`,
  };
}

/* Word look: Poppins in place of Montserrat, a smaller and calmer type scale (half-points), compact rows. */
const SIZE: Record<string, string> = { 28: '24', 20: '18', 18: '16', 16: '15' };
function restyle(xml: string): string {
  return xml
    .replace(/w:(ascii|hAnsi)="Montserrat(?: Medium)?"/g, 'w:$1="Poppins"')
    .replace(/<w:rFonts ([^>]*)\/>/g, (m, a) => (/w:ascii="Poppins"/.test(a) && !/w:cs=/.test(a) ? `<w:rFonts ${a} w:cs="Tahoma"/>` : m))   // Thai text: Tahoma
    .replace(/<w:(sz|szCs) w:val="(\d+)"\/>/g, (m, tag, v) => (SIZE[v] ? `<w:${tag} w:val="${SIZE[v]}"/>` : m));
}
/** Page header: "Project Deliverables Sign off" on its own line first, the client / Job Code line under it. */
function titleFirstHeader(xml: string): string {
  return xml.replace(/<w:p [^>]*>(?:(?!<\/w:p>).)*Job Code:(?:(?!<\/w:p>).)*<\/w:p>/s, (p) => {
    const pPr = p.match(/<w:pPr>.*?<\/w:pPr>/s)?.[0] ?? '';
    const runs = p.match(/<w:r[ >](?:(?!<\/w:r>).)*<\/w:r>/gs) ?? [];
    const tab = runs.findIndex((r) => r.includes('<w:ptab'));
    if (tab < 0) return p;
    const para = (rs: string[]) => `<w:p>${pPr}${rs.join('')}</w:p>`;
    return para(runs.slice(tab + 1)) + para(runs.slice(0, tab));
  });
}
function restyleStyles(xml: string): string {
  return xml
    .replace(/<w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorHAnsi" w:hAnsiTheme="minorHAnsi" w:cstheme="minorBidi"\/>/,
      '<w:rFonts w:ascii="Poppins" w:eastAsia="Poppins" w:hAnsi="Poppins" w:cs="Tahoma"/>')
    .replace(/(<w:rPrDefault><w:rPr>[\s\S]*?)<w:sz w:val="22"\/><w:szCs w:val="28"\/>/, '$1<w:sz w:val="16"/><w:szCs w:val="16"/>')
    .replace(/(<w:pPrDefault><w:pPr>)<w:spacing w:after="160" w:line="259" w:lineRule="auto"\/>/, '$1<w:spacing w:after="0" w:line="252" w:lineRule="auto"/>')
    .replace(/w:(ascii|hAnsi)="Montserrat(?: Medium)?"/g, 'w:$1="Poppins"');
}
type Cells = { cellsOf: (tr: string) => string[]; setCells: (tr: string, c: string[]) => string; fillCell: (tc: string, v: unknown, o?: unknown) => string; text: (x: string) => string };
const ROW = /<w:tr[ >][\s\S]*?<\/w:tr>/g;
/** The template has two signature blocks (spacer, Name, Title, Date); add blocks for more signers. */
function addSignatureBlocks(doc: string, blocks: number): string {
  if (blocks <= 2) return doc;
  const at = doc.indexOf('Signatures'); const end = doc.indexOf('</w:tbl>', at);
  if (at < 0 || end < 0) return doc;
  const rows = doc.slice(at, end).match(ROW) || [];
  if (rows.length < 4) return doc;
  const last = rows.slice(-4).join('');
  return doc.slice(0, end) + last.repeat(blocks - 2) + doc.slice(end);
}
/** Write the saved signers (name + title) into the signature blocks; drop the empty participant rows. */
function fillSigners(doc: string, signers: [Participant, Participant][], U: Cells): string {
  const at = doc.indexOf('Signatures'); let nb = -1;
  // participant lists: after the "Name | Title | From – To" heading, drop the rows the form left blank (one stays when nobody is listed)
  const head = doc.slice(0, at), rows = [...head.matchAll(ROW)];
  const drop = new Set<number>();
  let run: { k: number; empty: boolean }[] = [];
  const close = () => { const data = run.slice(1); if (data.length) data.filter((r) => r.empty).slice(data.every((r) => r.empty) ? 1 : 0).forEach((r) => drop.add(r.k)); run = []; };
  rows.forEach((m, k) => { if (U.cellsOf(m[0]).length === 3) run.push({ k, empty: !U.text(m[0]).trim() }); else close(); });
  close();
  let n = -1;
  let out = head.replace(ROW, (tr) => { n += 1; return drop.has(n) ? '' : tr; });
  out += doc.slice(at).replace(ROW, (tr) => {
    const c = U.cellsOf(tr); if (c.length !== 4) return tr;
    const label = U.text(c[0]).replace(/\s+/g, ' ').trim();
    if (label === 'Name') nb += 1; else if (label !== 'Title' && label !== 'Date') return tr;
    const pair = signers[nb]; if (!pair) return tr;
    if (label === 'Date') { pair.forEach((p, k) => { if (!p.name.trim()) c[k * 2 + 1] = U.fillCell(c[k * 2 + 1], ''); }); return U.setCells(tr, c); }
    const key = label === 'Name' ? 'name' : 'title';
    c[1] = U.fillCell(c[1], pair[0][key]); c[3] = U.fillCell(c[3], pair[1][key]);
    return U.setCells(tr, c);
  });
  return out;
}
/** The XML steps of the Word sign-off, exported for unit tests. */
export const signoffXml = { restyle, restyleStyles, addSignatureBlocks, fillSigners, addAppendix, titleFirstHeader };

async function loadSignoff() {
  const [{ default: JSZip }] = await Promise.all([import('jszip'), loadScript('/vendor/hub/cr-docx.js')]);
  await loadScript('/vendor/hub/project-docs.js');
  const filler = window.PSRDOCS;
  const tpl = window.PSR_DOC_TPL?.signoff;
  const U = (window.PSRCR as unknown as { _u?: Cells } | undefined)?._u;
  if (!filler?.fillSignoff || !tpl || !U) throw new Error('The sign-off template is not available');
  return { JSZip, filler, tpl, U };
}

/**
 * A table printed on a new page after the sign-off (e.g. the go-live checklist). No signatures on that page.
 * `widths` are parts of the page width (they are scaled to fit).
 */
export interface SignoffAppendix {
  title: string;
  summary?: string;
  columns: string[];
  widths: number[];
  rows: ({ section: string } | { cells: string[] })[];
}

const xe = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const RUN = (sz: number, bold = false) => `<w:rPr><w:rFonts w:ascii="Poppins" w:hAnsi="Poppins" w:cs="Tahoma"/>${bold ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
const para = (text: string, sz: number, bold = false, extra = '') =>
  `<w:p><w:pPr>${extra}<w:spacing w:after="0"/></w:pPr>${text ? `<w:r>${RUN(sz, bold)}<w:t xml:space="preserve">${xe(text)}</w:t></w:r>` : ''}</w:p>`;
/** The appendix as WordprocessingML: page break, title, summary, then a grid table (header row repeats on each page). */
function appendixXml(a: SignoffAppendix): string {
  const W = 10790, total = a.widths.reduce((x, y) => x + y, 0) || 1;
  const cols = a.widths.map((w) => Math.round((w / total) * W));
  const cell = (w: number, text: string, opts: { fill?: string; bold?: boolean; span?: number; center?: boolean } = {}) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${opts.span ? `<w:gridSpan w:val="${opts.span}"/>` : ''}${opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>`
    + String(text || '').split('\n').map((l) => para(l, 15, opts.bold, opts.center ? '<w:jc w:val="center"/>' : '')).join('') + '</w:tc>';
  const head = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${a.columns.map((c, k) => cell(cols[k], c, { fill: 'C9C9C9', bold: true, center: true })).join('')}</w:tr>`;
  const body = a.rows.map((r) => ('section' in r
    ? `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(W, r.section, { fill: 'EDEDED', bold: true, span: cols.length })}</w:tr>`
    : `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.cells.map((c, k) => cell(cols[k], c)).join('')}</w:tr>`)).join('');
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
    + para(a.title, 24, true, '<w:jc w:val="center"/>')
    + (a.summary ? para(a.summary, 16, false, '<w:jc w:val="center"/>') : '') + para('', 16)
    + `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>`
    + `<w:tblGrid>${cols.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${head}${body}</w:tbl>` + para('', 16);
}
/** Put the appendix at the end of the document body (before the final section properties). */
function addAppendix(doc: string, a: SignoffAppendix | undefined): string {
  if (!a) return doc;
  const at = doc.lastIndexOf('<w:sectPr', doc.lastIndexOf('</w:body>'));
  return at < 0 ? doc : doc.slice(0, at) + appendixXml(a) + doc.slice(at);
}

export async function downloadSignoff(project: Project, deliverableName: string, form: SignoffForm, signedDate: string | null, appendix?: SignoffAppendix) {
  const { JSZip, filler, tpl, U } = await loadSignoff();
  const d = signoffDoc(project, deliverableName, form, signedDate);
  // the template, with one signature block per signer row
  const src = await JSZip.loadAsync(b64(tpl));
  src.file('word/document.xml', addSignatureBlocks(await src.file('word/document.xml')!.async('string'), d.signers.length));
  const prepared = await src.generateAsync({ type: 'uint8array' });
  const so = {
    app: d.application, module: d.module, no: d.documentNo, place: d.place, start: utc(d.start), end: utc(d.end), phase: d.phase,
    desc: d.description, name: deliverableName, items: d.deliverables, pc: d.clientParticipants, ph: d.hmcParticipants,
    status: signedDate ? 'Signed' : '', signed: utc(signedDate),
  };
  const ctx = {
    lang: 'en', tr: (v: string) => v, client: d.client, job: d.job, model: d.projectModel,
    leadC: d.leadClient, leadH: d.leadHmc, pmC: '', pmH: '', sponsorC: '', sponsorH: '',
  };
  const zip = await filler.fillSignoff!(prepared, so, ctx, JSZip) as unknown as InstanceType<typeof JSZip>;
  zip.file('word/document.xml', addAppendix(restyle(fillSigners(await zip.file('word/document.xml')!.async('string'), d.signers, U)), appendix));
  for (const name of Object.keys(zip.files).filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n))) zip.file(name, titleFirstHeader(restyle(await zip.file(name)!.async('string'))));
  zip.file('word/styles.xml', restyleStyles(await zip.file('word/styles.xml')!.async('string')));
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: DOCX });
  downloadBytes(bytes, `${d.fileBase}.docx`, DOCX);
}

/** The same sign-off as a PDF (same sections, Poppins; the company logo is taken from the Word template). */
export async function downloadSignoffPdf(project: Project, deliverableName: string, form: SignoffForm, signedDate: string | null, appendix?: SignoffAppendix) {
  const { JSZip, tpl } = await loadSignoff();
  const zip = await JSZip.loadAsync(b64(tpl));
  const logo = await zip.file('word/media/image1.png')?.async('base64');
  const { renderSignoffPdf } = await import('./signoffPdf');
  await renderSignoffPdf(signoffDoc(project, deliverableName, form, signedDate), logo ? `data:image/png;base64,${logo}` : null, appendix);
}
