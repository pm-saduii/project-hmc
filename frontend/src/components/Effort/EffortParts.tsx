import React, { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Card, Btn, Modal, FormRow, Input, Select, C, TH, TD } from '../Common';
import { fmtMoney, fmtMonth } from '../../utils';
import type { Effort } from '../../types';

/* Parts of the Effort tab: one phase of the old effort lines (cards on phones, monthly grid on desktop) and the edit dialog. */

export type PhaseTotals = { budgetAmount: number; budgetManday: number; usedManday: number; remaining: number };

export function EffortPhaseSection({ phase, lines, totals, months, isMobile, canEdit, maskAmount, copySelect, onEdit, onDelete, onMonthly }: {
  phase: string; lines: Effort[]; totals: PhaseTotals; months: string[]; isMobile: boolean; canEdit: boolean;
  maskAmount: (amount: number) => number; copySelect: (e: Effort) => React.ReactNode;
  onEdit: (e: Effort) => void; onDelete: (e: Effort) => void; onMonthly: (id: string, month: string, value: string) => void;
}) {
  const displayPhaseBudgetAmount = maskAmount(totals.budgetAmount);
  return (
    <div style={{ marginBottom: isMobile ? 18 : 24 }}>
      <div className="flex justify-between gap-2.5 mb-3" style={{ flexDirection: isMobile ? 'column' : 'row', alignItems: isMobile ? 'flex-start' : 'center' }}>
        <div>
          <div className="text-[13px] font-bold text-ink mb-1">{phase}</div>
          <div className="text-[13px] text-ink-2">
            Budget {totals.budgetManday} MD • Used {totals.usedManday} MD • Remaining {totals.remaining} MD
          </div>
        </div>
        <div className="flex gap-2.5 flex-wrap">
          <div className="text-[13px] text-ink-2">฿{fmtMoney(displayPhaseBudgetAmount)}</div>
          <div className="text-[13px] text-ink-2">{lines.length} tasks</div>
        </div>
      </div>
      {isMobile ? (
        <div className="grid gap-3">
          {lines.map((e) => {
            const used = Object.values(e.monthly || {}).reduce((s, v) => s + v, 0);
            const rem  = e.budgetManday - used;
            return (
              <Card key={e.id} style={{ padding: 14 }}>
                <div className="flex justify-between gap-2.5 items-start mb-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-ink mb-1">{e.module || <span className="text-red-500 italic" title="This line lost its name in an earlier save. Copy it into the right Budget Control line, then delete it.">(no name)</span>}</div>
                    <div className="text-[13px] text-ink-2">{e.budgetManday} MD • ฿{fmtMoney(maskAmount(e.budgetAmount))}</div>
                  </div>
                  <div className="flex gap-1.5 items-center">
                    {canEdit && copySelect(e)}
                    <button onClick={() => onEdit(e)} className="w-[34px] h-[34px] inline-flex items-center justify-center bg-brand-light border-0 rounded-lg text-brand cursor-pointer">
                      <Pencil size={16} />
                    </button>
                    <button onClick={() => onDelete(e)} className="w-[34px] h-[34px] inline-flex items-center justify-center bg-red-100 border-0 rounded-lg text-red-500 cursor-pointer">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-[1fr_1fr] gap-2.5 mb-3">
                  <div className="bg-page-2 rounded-[10px] p-2.5">
                    <div className="text-[11px] text-ink-2 mb-1">Used MD</div>
                    <div className="text-[13px] font-bold text-amber-500">{used}</div>
                  </div>
                  <div className="bg-page-2 rounded-[10px] p-2.5">
                    <div className="text-[11px] text-ink-2 mb-1">Remaining</div>
                    <div className="text-[13px] font-bold" style={{ color: rem < 0 ? C.red : C.green }}>{rem}</div>
                  </div>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,_minmax(100px,_1fr))] gap-2">
                  {months.map(mo => (
                    <div key={mo} className="bg-white border border-line rounded-[10px] p-2.5 min-h-[72px]">
                      <div className="text-[11px] font-bold text-ink-2 mb-1.5">{fmtMonth(mo)}</div>
                      <input
                        type="number" min={0}
                        value={(e.monthly || {})[mo] || ''}
                        onChange={ev => onMonthly(e.id, mo, ev.target.value)}
                        placeholder="—"
                        className="w-full text-center border border-line rounded-lg py-1.5 px-1.5 font-sans text-[13px] text-ink outline-none" style={{ background: ((e.monthly || {})[mo] > 0) ? C.amberBg : C.white }}
                        onFocus={ev => ev.target.style.borderColor = C.primary}
                        onBlur={ev  => ev.target.style.borderColor = C.border}
                      />
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card style={{ overflowX: 'auto' }}>
          <table className="w-full min-w-[800px]" style={{ borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              <col className="w-[160px]" />
              <col className="w-[110px]" />
              <col className="w-20" />
              {months.map(mo => <col key={mo} className="w-[72px]" />)}
              <col className="w-20" />
              <col className="w-[90px]" />
              <col className="w-[210px]" />
            </colgroup>
            <thead>
              <tr className="bg-page">
                <th style={{ ...TH }}>Task</th>
                <th style={{ ...TH }}>Budget (฿)</th>
                <th className="text-center" style={{ ...TH }}>Budget MD</th>
                {months.map(mo => (
                  <th key={mo} className="bg-brand-light text-brand text-center" style={{ ...TH }}>
                    {fmtMonth(mo)}
                  </th>
                ))}
                <th className="bg-[#FFFBEB] text-amber-500 text-center" style={{ ...TH }}>Used MD</th>
                <th className="bg-[#F0FDF4] text-emerald-500 text-center" style={{ ...TH }}>Remaining</th>
                <th style={{ ...TH }}></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((e, i) => {
                const used = Object.values(e.monthly || {}).reduce((s, v) => s + v, 0);
                const rem  = e.budgetManday - used;
                return (
                  <tr key={e.id} style={{ background: i % 2 === 0 ? C.white : C.bg }}>
                    <td className="font-semibold" style={{ ...TD }}>{e.module || <span className="text-red-500 italic" title="This line lost its name in an earlier save. Copy it into the right Budget Control line, then delete it.">(no name)</span>}</td>
                    <td className="font-sans text-brand font-semibold" style={{ ...TD }}>฿{fmtMoney(maskAmount(e.budgetAmount))}</td>
                    <td className="text-center font-bold text-blue-500" style={{ ...TD }}>{e.budgetManday}</td>
                    {months.map(mo => (
                      <td key={mo} className="text-center py-1.5 px-1.5" style={{ ...TD }}>
                        <input
                          type="number" min={0}
                          value={(e.monthly || {})[mo] || ''}
                          onChange={ev => onMonthly(e.id, mo, ev.target.value)}
                          placeholder="—"
                          className="w-[54px] text-center border border-line rounded-md py-1 px-1 font-sans text-[13px] text-ink outline-none" style={{ background: ((e.monthly || {})[mo] > 0) ? C.amberBg : C.white }}
                          onFocus={ev => ev.target.style.borderColor = C.primary}
                          onBlur={ev  => ev.target.style.borderColor = C.border}
                        />
                      </td>
                    ))}
                    <td className="text-center font-bold text-amber-500 bg-[#FFFBEB]" style={{ ...TD }}>{used}</td>
                    <td className="text-center font-bold" style={{ ...TD, color: rem < 0 ? C.red : C.green, background: rem < 0 ? '#FFF1F2' : '#F0FDF4' }}>{rem}</td>
                    <td style={TD}>
                      <div className="flex gap-[5px] items-center">
                        {canEdit && copySelect(e)}
                        <button onClick={() => onEdit(e)} className="bg-brand-light border-0 rounded-md py-1 px-2.5 text-[11px] text-brand cursor-pointer font-semibold">
                          <Pencil size={11} />
                        </button>
                        <button onClick={() => onDelete(e)} className="bg-red-100 border-0 rounded-md py-1 px-2.5 text-[11px] text-red-500 cursor-pointer font-semibold">
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {lines.length > 0 && (
                <tr className="bg-page-2 border-t-2 border-t-line-strong">
                  <td className="font-extrabold" style={{ ...TD }}>TOTAL</td>
                  <td className="font-sans font-bold text-brand" style={{ ...TD }}>฿{fmtMoney(maskAmount(totals.budgetAmount))}</td>
                  <td className="text-center font-bold text-blue-500" style={{ ...TD }}>{totals.budgetManday}</td>
                  {months.map(mo => {
                    const sum = lines.reduce((s, e) => s + ((e.monthly || {})[mo] || 0), 0);
                    return (
                      <td key={mo} className="text-center font-bold" style={{ ...TD, color: sum > 0 ? C.amber : C.text3 }}>
                        {sum || '—'}
                      </td>
                    );
                  })}
                  <td className="text-center font-extrabold text-amber-500" style={{ ...TD }}>{totals.usedManday}</td>
                  <td className="text-center font-extrabold" style={{ ...TD, color: totals.remaining < 0 ? C.red : C.green }}>{totals.remaining}</td>
                  <td style={TD} />
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

// ── Effort Modal ──────────────────────────────────────────────────────────────
export function EffortModal({ data, phaseOptions, isMobile, onClose, onSave }: { data: Partial<Effort>; phaseOptions: { value: string; label: string }[]; isMobile: boolean; onClose: () => void; onSave: (f: Partial<Effort>) => void }) {
  const [form, setForm] = useState<Partial<Effort>>({ phase: phaseOptions[0]?.value ?? 'Phase 1', module: '', budgetAmount: 0, budgetManday: 0, ...data });
  const up = (k: string, v: string | number) => setForm(p => ({ ...p, [k]: v }));
  return (
    <Modal title={form.id ? 'Edit Task' : 'Add Task'} onClose={onClose} width={440}>
      <FormRow label="Task Name" required>
        <Input autoFocus value={form.module ?? ''} onChange={v => up('module', v)} placeholder="e.g. Frontend Development" />
      </FormRow>
      <FormRow label="Phase" required>
        <Select
          value={phaseOptions.some((o) => o.value === form.phase) ? String(form.phase) : (phaseOptions[0]?.value ?? 'Phase 1')}
          onChange={v => up('phase', v)}
          options={phaseOptions}
        />
      </FormRow>
      <div className="grid gap-3" style={{ gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr' }}>
        <FormRow label="Budget Manday">
          <Input type="number" value={form.budgetManday ?? 0} onChange={v => {
              const md = Number(v) || 0;
              setForm(p => ({ ...p, budgetManday: md, budgetAmount: md * 15000 }));
            }} />
        </FormRow>
        <FormRow label="Budget Amount (฿)">
          <Input type="number" value={form.budgetAmount ?? 0} onChange={v => up('budgetAmount', Number(v))} />
        </FormRow>
      </div>
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => {
          if (!form.module?.trim()) return toast.error('Please enter task name');
          const normalizedPhase = phaseOptions.some((o) => o.value === form.phase) ? String(form.phase) : (phaseOptions[0]?.value ?? 'Phase 1');
          onSave({ ...form, phase: normalizedPhase });
        }}>Save</Btn>
      </div>
    </Modal>
  );
}
