import React from 'react';
import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp } from 'lucide-react';
import { Btn, C, Card, FormRow, Input, Modal, Select } from '../Common';
import { fmtDate } from '../../utils';
import type { Task } from '../../types';
import { COLS, type InsertAction, type TaskColumnId, type TaskImportPreview } from './taskUtils';
import type { buildSuggestionPreview } from './taskSuggestions';

/** Menus and dialogs of the Tasks tab. They only show what they are given; TasksTab keeps the state and does the saving. */

/** Right-click menu of a task row: move it, add tasks around it, change its level. */
export function TaskContextMenu({ menuRef, x, y, taskLevel, onReorder, onInsert, onMoveToMain, onMoveToSub }: {
  menuRef: React.RefObject<HTMLDivElement>; x: number; y: number; taskLevel: number;
  onReorder: (mode: 'up' | 'down' | 'top' | 'bottom') => void; onInsert: (action: InsertAction) => void;
  onMoveToMain: () => void; onMoveToSub: () => void;
}) {
  return (
    <div ref={menuRef} className="fixed z-[3000] bg-white border border-line rounded-xl shadow-[0_4px_16px_rgba(0,0,0,0.10)] min-w-[220px] max-w-[calc(100vw_-_24px)] max-h-[calc(100vh_-_24px)] overflow-y-auto overflow-x-hidden" style={{ top: y, left: x }}>
      <button type="button" onClick={() => onReorder('top')}
        className="flex items-center gap-2 w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px] whitespace-nowrap" style={{ background:'none' }}>
        <ChevronsUp size={13} />
        <span>Move Top</span>
      </button>
      <button type="button" onClick={() => onReorder('up')}
        className="flex items-center gap-2 w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px] whitespace-nowrap" style={{ background:'none' }}>
        <ArrowUp size={13} />
        <span>Move Up</span>
      </button>
      <button type="button" onClick={() => onReorder('down')}
        className="flex items-center gap-2 w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px] whitespace-nowrap" style={{ background:'none' }}>
        <ArrowDown size={13} />
        <span>Move Down</span>
      </button>
      <button type="button" onClick={() => onReorder('bottom')}
        className="flex items-center gap-2 w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px] whitespace-nowrap" style={{ background:'none' }}>
        <ChevronsDown size={13} />
        <span>Move Bottom</span>
      </button>
      <div className="border-t border-t-line" />
      {taskLevel === 0 ? (
        <>
          <button type="button" onClick={() => onInsert('main-before')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Maintask Before
          </button>
          <button type="button" onClick={() => onInsert('main-after')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Maintask After
          </button>
          <button type="button" onClick={() => onInsert('sub-after')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Subtask After
          </button>
          <button type="button" onClick={onMoveToSub}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Move to Sub Task Level 1
          </button>
        </>
      ) : taskLevel === 1 ? (
        <>
          <button type="button" onClick={() => onInsert('sub-before')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Subtask Before
          </button>
          <button type="button" onClick={() => onInsert('sub-after')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Subtask After
          </button>
          <button type="button" onClick={() => onInsert('child-under')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Childtask
          </button>
          <button type="button" onClick={onMoveToMain}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Move to Main Task
          </button>
          <button type="button" onClick={onMoveToSub}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Move to Sub Task Level 2
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => onInsert('child-before')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Childtask Before
          </button>
          <button type="button" onClick={() => onInsert('child-after')}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Add Childtask After
          </button>
          <button type="button" onClick={onMoveToSub}
            className="block w-full text-left py-2.5 px-3.5 border-0 text-ink cursor-pointer text-[13px]" style={{ background:'none' }}>
            Move to Sub Task Level 1
          </button>
        </>
      )}
    </div>
  );
}

/** Show / hide table columns (saved per project and user). */
export function TaskColumnsModal({ isColumnVisible, onToggle, onReset, onClose }: {
  isColumnVisible: (id: TaskColumnId) => boolean; onToggle: (id: TaskColumnId) => void; onReset: () => void; onClose: () => void;
}) {
  return (
    <Modal title="Task Columns" onClose={onClose} width={560}>
      <div className="grid gap-3.5">
        <div className="text-[13px] text-ink-2">
          Save by project and user. WBS and Task Name are always visible.
        </div>
        <div className="grid gap-2 max-h-[420px] overflow-y-auto pr-1">
          {COLS.map((col) => {
            const checked = isColumnVisible(col.id);
            return (
              <div key={col.id} className="flex items-center justify-between border border-line rounded-[10px] py-2.5 px-3 bg-white">
                <div className="text-[13px] text-ink font-semibold">{col.label || 'Actions'}</div>
                <button
                  type="button"
                  onClick={() => onToggle(col.id)}
                  disabled={!col.canHide}
                  className="w-12 h-[26px] border-0 rounded-full relative" style={{ cursor: col.canHide ? 'pointer' : 'not-allowed', background: checked ? C.primary : C.border2, opacity: col.canHide ? 1 : 0.55, transition:'all 0.2s ease' }}
                  title={col.canHide ? (checked ? 'Hide column' : 'Show column') : 'Required column'}
                >
                  <span
                    className="absolute top-[3px] w-5 h-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)]" style={{ left: checked ? 25 : 3, transition:'all 0.2s ease' }}
                  />
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex justify-between gap-2.5">
          <Btn variant="ghost" onClick={onReset}>Reset All</Btn>
          <div className="flex gap-2.5">
            <Btn variant="ghost" onClick={onClose}>Close</Btn>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export type MoveToSubState = { task: Task; targetParentId: string; targetLevel: 1 | 2 };
/** Make a task a sub task of another task. */
export function MoveToSubModal({ state, setState, parents, onConfirm, onClose }: {
  state: MoveToSubState; setState: React.Dispatch<React.SetStateAction<MoveToSubState | null>>; parents: Task[]; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal title={`Move to Sub Task Level ${state.targetLevel}`} onClose={() => onClose()} width={560}>
      <div className="grid gap-3.5">
        <div className="text-[13px] text-ink-2">
          Choose target {state.targetLevel === 1 ? 'Main Task' : 'Sub Task Level 1'} for: <span className="text-ink font-bold">{state.task.taskName}</span>
        </div>
        <FormRow label={state.targetLevel === 1 ? 'Target Main Task' : 'Target Sub Task Level 1'}>
          <Select
            value={state.targetParentId}
            onChange={(v) => setState((prev) => prev ? ({ ...prev, targetParentId: v }) : prev)}
            options={parents.map((t) => ({ value: t.id, label: `${t.wbs || ''} ${t.taskName}`.trim() }))}
          />
        </FormRow>
        <div className="flex justify-end gap-2.5">
          <Btn variant="ghost" onClick={() => onClose()}>Cancel</Btn>
          <Btn onClick={onConfirm} disabled={!state.targetParentId}>Move to Sub Task Level {state.targetLevel}</Btn>
        </div>
      </div>
    </Modal>
  );
}

export type MoveToMainState = { task: Task; targetIndex: number };
/** Make a sub task a main task at a chosen row. */
export function MoveToMainModal({ state, setState, positions, onConfirm, onClose }: {
  state: MoveToMainState; setState: React.Dispatch<React.SetStateAction<MoveToMainState | null>>;
  positions: { value: string; label: string }[]; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal title="Move to Main Task" onClose={() => onClose()} width={620}>
      <div className="grid gap-3.5">
        <div className="text-[13px] text-ink-2">
          Select target position for: <span className="text-ink font-bold">{state.task.taskName}</span>
        </div>
        <FormRow label="Target Row / Main WBS">
          <Select
            value={String(state.targetIndex)}
            onChange={(v) => setState((prev) => prev ? ({ ...prev, targetIndex: Number(v) || 1 }) : prev)}
            options={positions}
          />
        </FormRow>
        <div className="text-[13px] text-ink-2">
          This task will become main task at row <strong>{state.targetIndex}</strong> (WBS <strong>{state.targetIndex}</strong>).
        </div>
        <div className="flex justify-end gap-2.5">
          <Btn variant="ghost" onClick={() => onClose()}>Cancel</Btn>
          <Btn onClick={onConfirm}>Move to Main Task</Btn>
        </div>
      </div>
    </Modal>
  );
}

/** What an Excel import will do, before it overwrites the project's tasks. */
export function ImportPreviewModal({ preview, importing, isMobile, onConfirm, onCancel }: {
  preview: TaskImportPreview; importing: boolean; isMobile: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal title="Preview Task Import" onClose={() => !importing && onCancel()} width={920}>
      <div className="grid gap-3 mb-[18px]" style={{ gridTemplateColumns: isMobile ? '1fr' : 'repeat(4, minmax(0, 1fr))' }}>
        <Card style={{ padding: '14px 16px' }}>
          <div className="text-[11px] text-ink-2 mb-1.5">FILE</div>
          <div className="text-[13px] font-bold text-ink break-words">{preview.fileName}</div>
        </Card>
        <Card style={{ padding: '14px 16px' }}>
          <div className="text-[11px] text-ink-2 mb-1.5">ROWS</div>
          <div className="text-[16px] font-extrabold text-brand">{preview.rows.length}</div>
        </Card>
        <Card style={{ padding: '14px 16px' }}>
          <div className="text-[11px] text-ink-2 mb-1.5">ROOT TASKS</div>
          <div className="text-[16px] font-extrabold text-ink">{preview.rows.filter((row) => !row.parentWbs).length}</div>
        </Card>
        <Card style={{ padding: '14px 16px' }}>
          <div className="text-[11px] text-ink-2 mb-1.5">WITH PREDECESSOR</div>
          <div className="text-[16px] font-extrabold text-ink">{preview.rows.filter((row) => !!row.predecessorWbs).length}</div>
        </Card>
      </div>

      <div className="py-3 px-3.5 rounded-xl bg-red-100 text-red-500 text-[13px] font-semibold mb-4">
        This import deletes every existing task in this project and recreates them all from this file.
      </div>

      <div className="border border-line rounded-xl overflow-hidden mb-[18px]">
        <div className="grid grid-cols-[90px_1.4fr_110px_110px_110px_120px] gap-0 bg-page-2 border-b border-b-line">
          {['WBS', 'Task Name', 'Parent', 'Status', '%', 'Owner'].map((label) => (
            <div key={label} className="py-2.5 px-3 text-[11px] font-bold text-ink-2">{label}</div>
          ))}
        </div>
        <div className="max-h-[320px] overflow-y-auto">
          {preview.rows.slice(0, 15).map((row, index) => (
            <div key={`${row.wbs}-${index}`} className="grid grid-cols-[90px_1.4fr_110px_110px_110px_120px] gap-0 border-b border-b-line">
              <div className="py-2.5 px-3 text-[13px] text-ink">{row.wbs}</div>
              <div className="py-2.5 px-3 text-[13px] text-ink">{row.taskName}</div>
              <div className="py-2.5 px-3 text-[13px] text-ink-2">{row.parentWbs || '-'}</div>
              <div className="py-2.5 px-3 text-[13px] text-ink-2">{row.status || '-'}</div>
              <div className="py-2.5 px-3 text-[13px] text-ink-2">{row.percentComplete}%</div>
              <div className="py-2.5 px-3 text-[13px] text-ink-2">{row.resource || '-'}</div>
            </div>
          ))}
        </div>
      </div>

      {preview.rows.length > 15 && (
        <div className="text-[13px] text-ink-2 mb-[18px]">
          Showing first 15 rows from {preview.rows.length} rows in the file.
        </div>
      )}

      <div className="flex justify-end gap-2.5">
        <Btn variant="ghost" onClick={onCancel} disabled={importing}>Cancel</Btn>
        <Btn variant="danger" onClick={onConfirm} disabled={importing}>{importing ? 'Importing…' : 'Confirm Overwrite Import'}</Btn>
      </div>
    </Modal>
  );
}

/** Suggested dates for leaf tasks (from dependencies, durations and WBS order). */
export function SuggestDatesModal({ preview, isMobile, applying, onApply, onClose }: {
  preview: ReturnType<typeof buildSuggestionPreview>; isMobile: boolean; applying: boolean; onApply: () => void; onClose: () => void;
}) {
  return (
    <Modal title="Suggest Task Dates" onClose={onClose} width={980}>
      <div className="grid gap-4">
        <Card style={{ padding: '14px 16px' }}>
          <div className="grid gap-3" style={{ gridTemplateColumns: isMobile ? '1fr' : 'repeat(4, minmax(0, 1fr))' }}>
            <div>
              <div className="text-[11px] text-ink-2">PROJECT RANGE</div>
              <div className="text-[13px] font-bold text-ink">{fmtDate(preview.projectStart)} - {fmtDate(preview.projectEnd)}</div>
            </div>
            <div>
              <div className="text-[11px] text-ink-2">DURATION</div>
              <div className="text-[16px] font-extrabold text-brand">{preview.projectDurationDays} days</div>
            </div>
            <div>
              <div className="text-[11px] text-ink-2">WORKING DAYS</div>
              <div className="text-[16px] font-extrabold text-ink">{preview.workingDayCount}</div>
            </div>
            <div>
              <div className="text-[11px] text-ink-2">LEAF TASKS TO UPDATE</div>
              <div className="text-[16px] font-extrabold text-ink">{preview.assignments.length}</div>
            </div>
          </div>
          <div className="text-[13px] text-ink-2 mt-3">
            Dates are calculated from dependencies (FS/SS/FF/SF), lag/lead, duration and WBS order, skipping weekends. Only leaf tasks are updated; parent tasks then roll up from their children.
          </div>
          {preview.unresolvedDependencyCount > 0 && (
            <div className="text-[13px] text-red-500 mt-2">
              {preview.unresolvedDependencyCount} task(s) have dependencies that cannot be resolved (for example a loop, or a predecessor without dates). These follow WBS order instead.
            </div>
          )}
        </Card>

        <Card style={{ padding: '14px 16px' }}>
          <div className="text-[13px] font-bold text-ink mb-2.5">Suggested Leaf Task Dates</div>
          <div className="max-h-[320px] overflow-auto border border-line rounded-[10px]">
            <table className="w-full" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr className="bg-page">
                  {['Task', 'Level', 'Start Date', 'End Date'].map((label) => (
                    <th key={label} className="text-left py-2.5 px-3 text-[11px] text-ink-2 border-b border-b-line">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.assignments.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-3 text-[13px] text-ink border-b border-b-line">{item.taskName}</td>
                    <td className="py-2.5 px-3 text-[13px] text-ink-2 border-b border-b-line">{item.level}</td>
                    <td className="py-2.5 px-3 text-[13px] text-ink-2 border-b border-b-line">{fmtDate(item.startDate)}</td>
                    <td className="py-2.5 px-3 text-[13px] text-ink-2 border-b border-b-line">{fmtDate(item.endDate)}</td>
                  </tr>
                ))}
                {!preview.assignments.length && (
                  <tr>
                    <td colSpan={4} className="py-[18px] px-3 text-[13px] text-ink-3 text-center">No suggested dates available. Check project start/end date and task list.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="flex justify-end gap-2.5">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn onClick={onApply} disabled={!preview.assignments.length || applying}>{applying ? 'Applying…' : 'Apply Suggested Dates'}</Btn>
        </div>
      </div>
    </Modal>
  );
}

/** Password prompt to unlock "Suggest dates". */
export function UnlockSuggestionModal({ password, onPasswordChange, onConfirm, onClose }: {
  password: string; onPasswordChange: (value: string) => void; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal title="Unlock Suggestion" onClose={onClose} width={520}>
      <div className="grid gap-3">
        <FormRow label="Password">
          <Input value={password} onChange={onPasswordChange} placeholder="*********" />
        </FormRow>
        <div className="flex justify-end gap-2.5">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn onClick={onConfirm}>Unlock</Btn>
        </div>
      </div>
    </Modal>
  );
}
