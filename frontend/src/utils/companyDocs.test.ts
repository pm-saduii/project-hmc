import fs from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { Member, Project } from '../types';
import { defaultSignoffForm, signoffDoc, signoffXml, type SignoffForm } from './companyDocs';

/** The cell helpers of the real template filler (public/vendor/hub/cr-docx.js). */
const U = (() => {
  const ctx: Record<string, unknown> = {}; ctx.window = ctx; ctx.self = ctx;
  const src = fs.readFileSync(`${__dirname}/../../public/vendor/hub/cr-docx.js`, 'utf8').replace(/typeof module !== "undefined"/g, 'false');
  vm.runInNewContext(src, ctx);
  return (ctx.PSRCR as { _u: Parameters<typeof signoffXml.fillSigners>[2] })._u;
})();

const project = { client: 'ACME Co', name: 'ACME', code: 'P-001', customerAbbreviation: 'ACME', softwareVersion: 'HRMi', startDate: '2026-01-05' } as unknown as Project;
const member = (name: string, type: 'client' | 'internal', role: string, position = '') => ({ id: name, name, type, role, position } as Member);
const members = [
  member('Somchai', 'client', 'Project Manager', 'HR Manager'), member('Khun S', 'client', 'Project Sponsor'),
  member('Duii', 'internal', 'Project Manager'), member('Boss', 'internal', 'Project Sponsor'),
];

const tc = (t: string) => `<w:tc><w:p><w:r><w:rPr><w:rFonts w:ascii="Montserrat" w:hAnsi="Montserrat"/><w:sz w:val="18"/></w:rPr><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const tr = (...cells: string[]) => `<w:tr>${cells.map(tc).join('')}</w:tr>`;
const sigBlock = tr(' ', '') + tr('Name', '', 'Name', '') + tr('Title', '', 'Title', '') + tr('Date', '', 'Date', '');
const docXml = `<w:body><w:tbl>${tr('CLIENT')}${tr('Name', 'Title and Responsibility', 'From – To Date')}${tr('Ann', 'HR', '')}${tr('', '', '')}${tr('', '', '')}`
  + `${tr('HUMANICA')}${tr('Name', 'Title and Responsibility', 'From – To Date')}${tr('', '', '')}${tr('', '', '')}</w:tbl>`
  + `<w:tbl>${tr('Signatures')}${tr('CLIENT', 'HUMANICA')}${sigBlock}${sigBlock}</w:tbl></w:body>`;
const rows = (xml: string) => (xml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((r) => U.cellsOf(r).map((c) => U.text(c)));

describe('defaultSignoffForm', () => {
  it('takes the signatories (PM and Sponsor of each side) from Members', () => {
    const f = defaultSignoffForm(project, 'BBP', 'Design', members);
    expect(f.clientSigners).toEqual([{ name: 'Somchai', title: 'Project Manager' }, { name: 'Khun S', title: 'Project Sponsor' }]);
    expect(f.hmcSigners).toEqual([{ name: 'Duii', title: 'Project Manager' }, { name: 'Boss', title: 'Project Sponsor' }]);
    expect(f.clientParticipants[0]).toEqual({ name: 'Somchai', title: 'HR Manager' });
  });
});

describe('signoffDoc', () => {
  const base = defaultSignoffForm(project, 'BBP', 'Design', members);
  it('prints the signers exactly as saved, one row per signature block', () => {
    const form: SignoffForm = { ...base, clientSigners: [{ name: 'A', title: 'CIO' }], hmcSigners: [{ name: 'B', title: 'PM' }, { name: 'C', title: 'Advisor' }, { name: '', title: '' }] };
    expect(signoffDoc(project, 'BBP', form, null).signers).toEqual([
      [{ name: 'A', title: 'CIO' }, { name: 'B', title: 'PM' }],
      [{ name: '', title: '' }, { name: 'C', title: 'Advisor' }],
    ]);
  });
  it('falls back to the deliverable name and "All modules in scope", and names the file by the signed date', () => {
    const d = signoffDoc(project, 'BBP', { ...base, deliverables: '', description: '', module: '' }, '2026-04-01');
    expect(d.deliverables).toEqual(['BBP']);
    expect(d.description).toBe('BBP');
    expect(d.module).toBe('All modules in scope');
    expect(d.fileBase).toBe('20260401 ACME BBP Sign-off');
  });
});

describe('Word sign-off XML', () => {
  it('adds a signature block for each signer row beyond the template\'s two', () => {
    expect(rows(signoffXml.addSignatureBlocks(docXml, 3)).filter((r) => r[0] === 'Name' && r.length === 4)).toHaveLength(3);
    expect(signoffXml.addSignatureBlocks(docXml, 2)).toBe(docXml);
  });
  it('writes saved names and titles, blanks the date where nobody signs, and drops blank participant rows', () => {
    const filled = docXml.replace(/<w:t>Date<\/w:t><\/w:r><\/w:p><\/w:tc><w:tc><w:p><w:r><w:rPr>[^]*?<w:t><\/w:t>/g, (m) => m.replace(/<w:t><\/w:t>$/, '<w:t>1 April 2026</w:t>'));
    const out = rows(signoffXml.fillSigners(filled, [[{ name: 'A', title: 'CIO' }, { name: 'B', title: 'PM' }], [{ name: '', title: '' }, { name: 'C', title: 'Sponsor' }]], U));
    expect(out.filter((r) => r[0] === 'Name' && r.length === 4)).toEqual([['Name', 'A', 'Name', 'B'], ['Name', '', 'Name', 'C']]);
    expect(out.filter((r) => r[0] === 'Title' && r.length === 4)).toEqual([['Title', 'CIO', 'Title', 'PM'], ['Title', '', 'Title', 'Sponsor']]);
    expect(out.filter((r) => r[0] === 'Date' && r.length === 4)).toEqual([['Date', '1 April 2026', 'Date', '1 April 2026'], ['Date', '', 'Date', '1 April 2026']]);
    expect(out.filter((r) => r.length === 3)).toEqual([
      ['Name', 'Title and Responsibility', 'From – To Date'], ['Ann', 'HR', ''],
      ['Name', 'Title and Responsibility', 'From – To Date'], ['', '', ''],   // nobody listed: one blank row stays
    ]);
  });
  it('sets Poppins (Tahoma for Thai) and the smaller sizes', () => {
    const x = signoffXml.restyle('<w:rFonts w:ascii="Montserrat Medium" w:hAnsi="Montserrat"/><w:sz w:val="28"/><w:szCs w:val="18"/><w:sz w:val="14"/>');
    expect(x).toBe('<w:rFonts w:ascii="Poppins" w:hAnsi="Poppins" w:cs="Tahoma"/><w:sz w:val="24"/><w:szCs w:val="16"/><w:sz w:val="14"/>');
  });
  it('puts the sign-off title above the client / Job Code line in the page header', () => {
    const run = (t: string, b = '') => `<w:r><w:rPr>${b}<w:sz w:val="14"/></w:rPr><w:t>${t}</w:t></w:r>`;
    const hdr = `<w:hdr><w:p w:x="1"><w:pPr><w:jc w:val="right"/></w:pPr>${run('Confidential Document')}</w:p>`
      + `<w:p w14:paraId="1"><w:pPr><w:pStyle w:val="Header"/></w:pPr>${run('ACME Project | Project / Job Code: P-001')}<w:r><w:ptab w:alignment="right"/></w:r>${run('Project Deliverable', '<w:b/>')}${run(' Sign off', '<w:b/>')}</w:p></w:hdr>`;
    const lines = (signoffXml.titleFirstHeader(hdr).match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map((p) => (p.match(/<w:t>([^<]*)<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join(''));
    expect(lines).toEqual(['Confidential Document', 'Project Deliverable Sign off', 'ACME Project | Project / Job Code: P-001']);
    expect(signoffXml.titleFirstHeader(hdr)).not.toContain('w:ptab');
  });
});
