import React from 'react';
import { format, parseISO } from 'date-fns';
import { Btn, C } from '../Common';
import { standardGroups, standardLineOf } from '../../utils/budgetControl';
import { useStore } from '../../store';
import type { Effort } from '../../types';

const F = 'Poppins, sans-serif';
const n = (v: number) => (Math.round(v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

const NUM_STYLE: React.CSSProperties = { width: 56, height: 28, textAlign: 'right', border: `1px solid ${C.border}`, borderRadius: 6, padding: '0 6px', fontFamily: F, fontSize: 13, color: C.text, background: C.white, boxSizing: 'border-box' };

/** Number cell that saves on blur / Enter. Declared at module level so it keeps focus across re-renders. */
function NumInput({ value, onCommit, label, highlight }: { value: number; onCommit: (v: number) => void; label: string; highlight?: boolean }) {
  const [draft, setDraft] = React.useState(value ? String(value) : '');
  React.useEffect(() => { setDraft(value ? String(value) : ''); }, [value]);
  return (
    <input type="number" min={0} step={0.5} value={draft} aria-label={label} placeholder="–"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { const v = Number(draft) || 0; if (v !== value) onCommit(v); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      style={{ ...NUM_STYLE, background: value > 0 ? (highlight ? '#E8F1F8' : '#FFFBEB') : C.white }} />
  );
}

interface Props {
  lines: Effort[];               // this project's standard-line efforts
  months: string[];              // YYYY-MM columns
  currentMonth: string;
  canEdit: boolean;
  missingCount: number;
  adding: boolean;
  onAddMissing: () => void;
  onBudget: (effort: Effort, manday: number) => void;
  onMonthly: (effort: Effort, month: string, manday: number) => void;
}

/** Effort in the layout of the Budget Control report: template lines by group × months, with totals. */
export default function BudgetLinesSection({ lines, months, currentMonth, canEdit, missingCount, adding, onAddMissing, onBudget, onMonthly }: Props) {
  const effortLines = useStore((s) => s.effortLines);
  const groups = standardGroups(effortLines);
  const byCode = (code: string) => lines.filter((e) => standardLineOf(e.module, effortLines)?.code === code);
  const used = (e: Effort) => Object.values(e.monthly || {}).reduce((a, v) => a + (Number(v) || 0), 0);
  const budget = lines.reduce((a, e) => a + (Number(e.budgetManday) || 0), 0);
  const usedTotal = lines.reduce((a, e) => a + used(e), 0);
  const monthTotal = (m: string) => lines.reduce((a, e) => a + (Number(e.monthly?.[m]) || 0), 0);
  let acc = 0;
  const accumulated = months.map((m) => { acc += monthTotal(m); return acc; });

  const cell: React.CSSProperties = { padding: '4px 6px', borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`, fontSize: 13, color: C.text, textAlign: 'right', whiteSpace: 'nowrap', background: C.white };
  const head: React.CSSProperties = { ...cell, padding: '8px 6px', background: '#13284C', color: '#FFFFFF', fontSize: 11, fontWeight: 700, textAlign: 'center', position: 'sticky', top: 0, zIndex: 1 };
  const sticky: React.CSSProperties = { position: 'sticky', left: 0, zIndex: 2, textAlign: 'left', whiteSpace: 'normal', minWidth: 280, maxWidth: 320 };

  return (
    <section className="bg-white border border-line rounded-xl overflow-hidden font-sans">
      <div className="flex items-center gap-3 flex-wrap py-3.5 px-4 border-b border-b-line">
        <div className="flex-[1_1_320px]">
          <h3 className="m-0 text-[16px] font-bold text-ink">Budget Control lines</h3>
          <div className="text-[13px] text-ink-2">The company template's activities. Enter the budget man-days and the man-days used each month; these feed the monthly Budget Control report.</div>
        </div>
        {canEdit && missingCount > 0 && (
          <Btn small onClick={onAddMissing} disabled={adding}>{adding ? 'Adding…' : `Set up ${missingCount} missing line${missingCount > 1 ? 's' : ''}`}</Btn>
        )}
      </div>
      <div className="overflow-auto max-h-[70vh]">
        <table className="min-w-full" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
          <thead>
            <tr>
              <th className="z-[3] text-left" style={{ ...head, ...sticky }}>Stage / Phase · Activity</th>
              <th style={head}>Budget (MD)</th>
              {months.map((m) => <th key={m} style={{ ...head, background: m === currentMonth ? '#3D66C4' : '#13284C' }}>{format(parseISO(`${m}-01`), 'MMM yy')}</th>)}
              <th style={head}>Sum</th>
              <th style={head}>Balance</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <React.Fragment key={g}>
                <tr>
                  <td colSpan={months.length + 4} className="font-bold bg-[#E2E8F0] text-left" style={{ ...cell, ...sticky }}>{g}</td>
                </tr>
                {effortLines.filter((l) => l.group === g).map((std) => {
                  const efforts = byCode(std.code);
                  if (!efforts.length) {
                    return (
                      <tr key={std.code}>
                        <td className="text-ink-3" style={{ ...cell, ...sticky }}>{std.name} <span className="text-[11px] text-[#B45309]">· not set up</span></td>
                        <td colSpan={months.length + 3} className="text-ink-3 text-left text-[11px]" style={{ ...cell }}>{canEdit ? 'Use "Set up missing lines" above.' : ''}</td>
                      </tr>
                    );
                  }
                  return efforts.map((e, k) => {
                    const u = used(e);
                    const bal = (Number(e.budgetManday) || 0) - u;
                    return (
                      <tr key={e.id}>
                        <td style={{ ...cell, ...sticky }}>{std.name}{k > 0 && <span className="text-[11px] text-[#B45309]"> · duplicate</span>}</td>
                        <td style={cell}>{canEdit ? <NumInput value={Number(e.budgetManday) || 0} onCommit={(v) => onBudget(e, v)} label={`${std.name} budget`} highlight /> : n(Number(e.budgetManday) || 0)}</td>
                        {months.map((m) => (
                          <td key={m} style={{ ...cell, background: m === currentMonth ? '#F5F7FF' : C.white }}>
                            {canEdit ? <NumInput value={Number(e.monthly?.[m]) || 0} onCommit={(v) => onMonthly(e, m, v)} label={`${std.name} ${m}`} /> : (Number(e.monthly?.[m]) ? n(Number(e.monthly?.[m])) : '–')}
                          </td>
                        ))}
                        <td className="font-bold" style={{ ...cell }}>{n(u)}</td>
                        <td className="font-bold" style={{ ...cell, color: bal < 0 ? '#B91C1C' : C.text }}>{n(bal)}</td>
                      </tr>
                    );
                  });
                })}
              </React.Fragment>
            ))}
            <tr>
              <td className="font-extrabold bg-[#F1F5F9]" style={{ ...cell, ...sticky }}>TOTAL MAN-DAY</td>
              <td className="font-extrabold bg-[#F1F5F9]" style={{ ...cell }}>{n(budget)}</td>
              {months.map((m) => <td key={m} className="font-bold bg-[#F1F5F9]" style={{ ...cell }}>{monthTotal(m) ? n(monthTotal(m)) : '–'}</td>)}
              <td className="font-extrabold bg-[#F1F5F9]" style={{ ...cell }}>{n(usedTotal)}</td>
              <td className="font-extrabold bg-[#F1F5F9]" style={{ ...cell, color: budget - usedTotal < 0 ? '#B91C1C' : C.text }}>{n(budget - usedTotal)}</td>
            </tr>
            <tr>
              <td style={{ ...cell, ...sticky }}>ACCUMULATED MAN-DAY</td>
              <td style={cell} />
              {accumulated.map((v, i) => <td key={months[i]} style={cell}>{v ? n(v) : '–'}</td>)}
              <td style={cell} /><td style={cell} />
            </tr>
            <tr>
              <td style={{ ...cell, ...sticky }}>% ACCUMULATED OF BUDGET</td>
              <td style={cell} />
              {accumulated.map((v, i) => <td key={months[i]} style={{ ...cell, color: budget && v / budget > 1 ? '#B91C1C' : C.text }}>{budget && v ? `${Math.round((v / budget) * 100)}%` : '–'}</td>)}
              <td style={cell} /><td style={cell} />
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
