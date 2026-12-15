// Task card list (phone) and Kanban board, moved out of TasksTab.
import React from 'react';
import { Pencil } from 'lucide-react';
import { EditableCell, Card, C } from '../Common';
import { hasChildren, isoToDmy, PROCESS_STATUS_STYLE } from '../../utils';
import { ResourceAvatars } from '../Common/Resource';
import { resourceCodes } from '../../utils/resource';
import type { Task, Member } from '../../types';
import { PctCell } from './TaskCells';
import { TaskRow, TaskStatus, formatPredecessorInput, getTaskStatus } from './taskUtils';

/** Phone view: one card per task. */
export function TaskCardList({ handlePct, handleUpdatePredecessor, loading, projectMembers, projectTasks, requestDelete, selected, setEditModal, setSelected, visible }: {
  handlePct: (id: string, pct: number) => unknown;
  handleUpdatePredecessor: (task: TaskRow, value: string) => unknown;
  loading: boolean;
  projectMembers: Member[];
  projectTasks: Task[];
  requestDelete: (task: Task) => void;
  selected: string | null;
  setEditModal: (task: Task | null) => void;
  setSelected: (id: string | null) => void;
  tasks: Task[];
  visible: Task[];
}) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-3">
      {loading && <div className="p-10 text-center text-ink-3">Loading...</div>}
      {!loading && visible.map((task, i) => {
        const isPar = hasChildren(projectTasks, task.id);
        const isSel = selected === task.id;
        const isExpanded = selected === task.id;
        return (
          <Card key={task.id} style={{
            padding: 14,
            marginBottom: 12,
            background: isSel ? C.primaryBg : i % 2 === 0 ? C.white : C.bg,
            border: isSel ? `1px solid ${C.primary}` : `1px solid transparent`,
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
            cursor: 'pointer'
          }} onClick={() => setSelected(task.id)}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                  <span className="text-[13px] font-bold text-ink min-w-[70px]">{task.wbs || '—'}</span>
                  <span className="text-[13px] font-bold text-ink">{task.taskName || 'Untitled task'}</span>
                </div>
                <div className="inline-flex items-center gap-2 flex-wrap mb-1.5">
                  {(() => {
                    const status = getTaskStatus(task);
                    const style = PROCESS_STATUS_STYLE[status] || { bg: C.bg2, color: C.text };
                    return (
                      <span className="py-1 px-2.5 rounded-full text-[11px] font-bold whitespace-nowrap" style={{ background: style.bg, color: style.color }}>
                        {status}
                      </span>
                    );
                  })()}
                </div>
                {!isExpanded ? (
                  <div className="flex flex-wrap gap-2.5 text-[11px] text-ink-2">
                    <ResourceAvatars value={task.resource} members={projectMembers} size={20} empty={<span>No owner</span>} />
                    <span>{task.startDate ? isoToDmy(task.startDate) : 'TBD'} — {task.endDate ? isoToDmy(task.endDate) : 'TBD'}</span>
                    <span>Predecessor: {formatPredecessorInput(task, projectTasks) || '—'}</span>
                    <span>{Number(task.effortManday || 0).toFixed(3)} MD</span>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2.5 text-[11px] text-ink-2">
                    <span>Resource: {resourceCodes(task.resource, projectMembers) || '—'}</span>
                    <span>Level: {task.level ?? 0}</span>
                    <span>Effort: {Number(task.effortManday || 0).toFixed(3)} MD</span>
                  </div>
                )}
              </div>
              <div className="min-w-[100px] flex items-center justify-end">
                <PctCell value={task.percentComplete} isParent={isPar} onSave={n => handlePct(task.id, n)} />
              </div>
            </div>
            {isExpanded ? (
              <>
                <div className="grid grid-cols-[repeat(auto-fit,_minmax(140px,_1fr))] gap-2 mt-3 text-[11px] text-ink-2">
                  <div><strong className="text-ink font-semibold">Start:</strong> {task.startDate ? isoToDmy(task.startDate) : '—'}</div>
                  <div><strong className="text-ink font-semibold">Finish:</strong> {task.endDate ? isoToDmy(task.endDate) : '—'}</div>
                  <div><strong className="text-ink font-semibold">Actual:</strong> {task.actualFinish ? isoToDmy(task.actualFinish) : '—'}</div>
                  <div><strong className="text-ink font-semibold">Days:</strong> {task.duration}d</div>
                  <div className="col-[1/-1] flex items-center gap-2">
                    <strong className="text-ink font-semibold shrink-0">Predecessor:</strong>
                    <div className="min-w-[140px] flex-1">
                      <EditableCell value={formatPredecessorInput(task, projectTasks)} placeholder="e.g. 1FS+2d" onSave={(value) => handleUpdatePredecessor(task, value)} />
                    </div>
                  </div>
                </div>
                <div className="flex justify-between items-center gap-2.5 mt-3 flex-wrap">
                  <div className="text-[11px] text-ink-2">
                    {isPar ? 'Parent task' : task.parentId ? 'Sub task' : 'Root task'}
                  </div>
                  <div className="flex gap-2">
                    <button onClick={e => { e.stopPropagation(); setEditModal(task); }}
                      className="h-8 bg-brand-light border-0 rounded-lg py-0 px-3.5 text-[11px] text-brand cursor-pointer font-semibold">
                      Edit
                    </button>
                    <button onClick={e => { e.stopPropagation(); requestDelete(task); }}
                      className="h-8 bg-red-100 border-0 rounded-lg py-0 px-2.5 text-[11px] text-red-500 cursor-pointer font-semibold">
                      Delete
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </Card>
        );
      })}
      {!loading && visible.length === 0 && (
        <div className="p-10 text-center text-ink-3">No tasks. Click "+ Add Task".</div>
      )}
    </div>
  );
}

/** Kanban board: a column per status; drag a card to change its status. */
export function TaskKanban({ handleCardDragStart, handleColumnDragOver, handleColumnDrop, kanbanColumns, projectMembers, selected, setEditModal, setSelected }: {
  handleCardDragStart: (task: Task) => (e: React.DragEvent<HTMLDivElement>) => void;
  handleColumnDragOver: (e: React.DragEvent<HTMLDivElement>) => void;
  handleColumnDrop: (status: TaskStatus, e: React.DragEvent<HTMLDivElement>) => unknown;
  kanbanColumns: { status: TaskStatus; tasks: Task[] }[];
  projectMembers: Member[];
  selected: string | null;
  setEditModal: (task: Task | null) => void;
  setSelected: (id: string | null) => void;
  tasks: Task[];
}) {
  return (
    <div className="flex-1 overflow-hidden min-h-0 flex gap-4 p-4 bg-page-2">
      {kanbanColumns.map(({ status, tasks }) => (
        <div key={status} onDragOver={handleColumnDragOver} onDrop={(e) => handleColumnDrop(status, e)}
          className="flex-1 min-w-[240px] flex flex-col gap-2.5 bg-white border border-line rounded-2xl p-3">
          {(() => {
          const headerStyle = PROCESS_STATUS_STYLE[status] || { bg: C.bg, color: C.text };
          return (
            <div className="flex justify-between items-center gap-2 mb-3 py-2.5 px-3 rounded-[14px]" style={{ background: headerStyle.bg, border:`1px solid ${headerStyle.color}33` }}>
              <div className="text-[13px] font-bold" style={{ color: headerStyle.color }}>{status}</div>
              <div className="text-[13px] font-bold" style={{ color: headerStyle.color }}>{tasks.length}</div>
            </div>
          );
        })()}
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5">
            {tasks.length === 0 ? (
              <div className="text-ink-3 text-[13px] py-4 px-2 border border-line border-dashed rounded-xl text-center">No tasks</div>
            ) : tasks.map((task) => {
              const isSel = selected === task.id;
              const isExpanded = selected === task.id;
              return (
                <div key={task.id}
                  draggable
                  onDragStart={handleCardDragStart(task)}
                  onClick={() => setSelected(task.id)}
                  className="flex flex-col gap-2 p-3 rounded-[14px] shadow-[0_1px_4px_rgba(0,0,0,0.08)] cursor-pointer" style={{ border:isSel?`1px solid ${C.primary}`:`1px solid ${C.border}`, background:isSel?C.primaryBg:C.white }}>
                  <div className="flex justify-between items-start gap-2 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-bold text-ink mb-1 overflow-hidden text-ellipsis whitespace-nowrap">{task.taskName || 'Untitled task'}</div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-ink-2">
                        <ResourceAvatars value={task.resource} members={projectMembers} size={20} empty={<span>No owner</span>} />
                        <span>{task.startDate ? isoToDmy(task.startDate) : 'TBD'} — {task.endDate ? isoToDmy(task.endDate) : 'TBD'}</span>
                      </div>
                      {isExpanded && (
                        <div className="flex flex-wrap gap-1.5 text-[11px] text-ink-3 mt-1.5">
                          <span>{task.wbs || '—'}</span>
                          <span>{task.duration}d</span>
                          <span>{task.percentComplete}%</span>
                          <span>{Number(task.effortManday || 0).toFixed(3)} MD</span>
                        </div>
                      )}
                      {isExpanded && (
                        <div className="mt-1.5">
                          {(() => {
                            const status = getTaskStatus(task);
                            const style = PROCESS_STATUS_STYLE[status] || { bg: C.bg2, color: C.text };
                            return (
                              <span className="inline-flex items-center py-1 px-2.5 rounded-full text-[11px] font-bold" style={{ background: style.bg, color: style.color }}>
                                {status}
                              </span>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1.5 items-center shrink-0">
                      <button onClick={(e) => { e.stopPropagation(); setEditModal(task); }}
                        title="Edit"
                        className="w-7 h-7 inline-flex items-center justify-center rounded-lg border-0 bg-brand-light text-brand cursor-pointer">
                        <Pencil size={14} />
                      </button>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div className="grid grid-cols-[1fr_1fr] gap-1.5 text-[11px] text-ink-2">
                      <div><strong className="text-ink font-semibold">Start:</strong> {task.startDate ? isoToDmy(task.startDate) : '—'}</div>
                      <div><strong className="text-ink font-semibold">Finish:</strong> {task.endDate ? isoToDmy(task.endDate) : '—'}</div>
                      <div><strong className="text-ink font-semibold">Actual:</strong> {task.actualFinish ? isoToDmy(task.actualFinish) : '—'}</div>
                      <div><strong className="text-ink font-semibold">Resource:</strong> {resourceCodes(task.resource, projectMembers) || '—'}</div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
