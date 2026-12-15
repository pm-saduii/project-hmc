import { describe, expect, it } from 'vitest';
import type { Member, Task } from '../types';
import { findMember, memberCode, resolveResource, resourceCodes, resourceText } from './resource';
import { isMyTask, myIdentityNames } from './myTasks';

const m = (id: string, name: string, code: string, type: 'internal' | 'client' = 'internal', extra: Partial<Member> = {}) =>
  ({ id, projectId: 'p1', name, code, type, nickname: '', thaiName: '', email: '', role: '', position: '', ...extra } as Member);
const members = [
  m('1', 'Pongsapat Suwankhlai', 'PS', 'internal', { email: 'pongsapat.s@humanica.com', nickname: 'Duii' }),
  m('2', 'Piyada Sukjai', 'PSU', 'client'),
  m('3', 'Anan Kittisak', 'AK'),
];

describe('Resource by person', () => {
  it('finds people by code (any case), then by name, nickname or email', () => {
    expect(findMember('ps', members)?.id).toBe('1');
    expect(findMember('PSU', members)?.id).toBe('2');
    expect(findMember('Anan Kittisak', members)?.id).toBe('3');
    expect(findMember('duii', members)?.id).toBe('1');
    expect(findMember('HMC', members)).toBeUndefined();
  });
  it('keeps several people and companies, without repeats, and stores codes', () => {
    const items = resolveResource('PS, Anan Kittisak; HMC/ps', members);
    expect(items.map((i) => `${i.kind}:${i.code}`)).toEqual(['person:PS', 'person:AK', 'company:HMC']);
    expect(resourceText(items)).toBe('PS,AK,HMC');
    expect(resourceCodes('HMC,FTAI', members)).toBe('HMC, FTAI');
  });
  it('falls back to initials for a member without a saved code', () => {
    expect(memberCode({ code: '', name: 'Pongsapat Suwankhlai' })).toBe('PS');
    expect(memberCode({ code: 'cth', name: 'Chanipha Thiphila' })).toBe('CTH');
  });
  it('My tasks: a code means the user only in that member\'s own project', () => {
    const names = myIdentityNames('pongsapat.s@humanica.com', '', members);
    const task = (projectId: string, resource: string) => ({ id: 't', projectId, resource } as Task);
    expect(isMyTask(task('p1', 'AK,PS'), names, new Set())).toBe(true);
    expect(isMyTask(task('p2', 'PS'), names, new Set())).toBe(false);
    expect(isMyTask(task('p1', 'PSU'), names, new Set())).toBe(false);
  });
});
