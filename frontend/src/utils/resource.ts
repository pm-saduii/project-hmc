/**
 * Task Resource = a list of people and/or companies, stored as text: "PS,AK,HMC".
 * People are the project's members, written as their code (initials of the English first + last name,
 * unique in the project — see migrations/2026-12-19-member-code-photo.sql). Older tasks may name a
 * member by full name, nickname, Thai name or email: those are still recognised. Anything else
 * (HMC, the customer's abbreviation, a team) is a company / free label.
 */
import type { Member } from '../types';

export type ResourceItem =
  | { kind: 'person'; token: string; code: string; member: Member }
  | { kind: 'company'; token: string; code: string };

const norm = (v?: string | null) => String(v ?? '').trim().toLowerCase();

export const splitResource = (value: string | null | undefined): string[] =>
  String(value || '').split(/[,;/]/).map((s) => s.trim()).filter(Boolean);

/** A member's code; members saved before codes existed fall back to their initials. */
export function memberCode(m: Pick<Member, 'code' | 'name'>): string {
  if (m.code) return m.code.toUpperCase();
  const words = String(m.name || '').trim().split(/\s+/).map((w) => w.replace(/[^A-Za-z]/g, '')).filter(Boolean);
  if (!words.length) return String(m.name || '').trim().slice(0, 2).toUpperCase();
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : words[0][1] || '')).toUpperCase();
}

/** The member a Resource token names: by code first, then by name / nickname / Thai name / email. */
export function findMember(token: string, members: Member[]): Member | undefined {
  const k = norm(token);
  if (!k) return undefined;
  return members.find((m) => norm(memberCode(m)) === k)
    || members.find((m) => [m.name, m.nickname, m.thaiName, m.email].some((v) => norm(v) && norm(v) === k));
}

export function resolveResource(value: string | null | undefined, members: Member[]): ResourceItem[] {
  const seen = new Set<string>();
  const out: ResourceItem[] = [];
  for (const token of splitResource(value)) {
    const m = findMember(token, members);
    const item: ResourceItem = m ? { kind: 'person', token, code: memberCode(m), member: m } : { kind: 'company', token, code: token };
    const key = item.kind === 'person' ? `p:${item.member.id}` : `c:${norm(token)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** Store form: people as their code, companies as typed. */
export const resourceText = (items: ResourceItem[]): string => items.map((i) => i.code).join(',');

/** Label for one item, e.g. "Pongsapat Suwankhlai (PS) · HMC · Project Manager". */
export function resourceTitle(i: ResourceItem): string {
  if (i.kind === 'company') return i.code;
  const m = i.member;
  const side = m.type === 'client' ? 'Client' : 'HMC';
  return [`${m.name} (${i.code})`, side, m.position || m.role].filter(Boolean).join(' · ');
}

/** Short text for exports and narrow places: "PS, AK, HMC". */
export const resourceCodes = (value: string | null | undefined, members: Member[]): string =>
  resolveResource(value, members).map((i) => i.code).join(', ');
