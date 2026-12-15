// Task card list (phone) and Kanban board, moved out of TasksTab.
import React from 'react';
import { Pencil } from 'lucide-react';
import { EditableCell, Card, C } from '../Common';
import { hasChildren, isoToDmy, resourceLabel, PROCESS_STATUS_STYLE } from '../../utils';
import type { Task, Member } from '../../types';
import { PctCell } from './TaskCells';
import { TaskRow, TaskStatus, formatPredecessorInput, getTaskStatus } from './taskUtils';

/** Phone view: one card per task. */
export function TaskCardList({ handlePct, handleUpdatePredecessor, loading, projectMembers, projectTasks, requestDelete, selected, setEditModal, setSelected, tasks, visible }: {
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
    <div style={{ flex:1, minHeight:0, overflowY:'auto', padding: 12 }}>
      {loading && <div style={{ padding:40, textAlign:'center', color:C.text3 }}>Loading...</div>}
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
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, fontWeight: 700, color: C.text, minWidth: 70 }}>{task.wbs || '—'}</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{task.taskName || 'Untitled task'}</span>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  {(() => {
                    const status = getTaskStatus(task);
                    const style = PROCESS_STATUS_STYLE[status] || { bg: C.bg2, color: C.text };
                    return (
                      <span style={{
                        padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700,
                        background: style.bg, color: style.color, whiteSpace: 'nowrap'
                      }}>
                        {status}
                      </span>
                    );
                  })()}
                </div>
                {!isExpanded ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11, color: C.text2 }}>
                    <span title={task.resource || undefined}>{task.resource ? resourceLabel(task.resource, projectMembers) : 'No owner'}</span>
                    <span>{task.startDate ? isoToDmy(task.startDate) : 'TBD'} — {task.endDate ? isoToDmy(task.endDate) : 'TBD'}</span>
                    <span>Predecessor: {formatPredecessorInput(task, projectTasks) || '—'}</span>
                    <span>{Number(task.effortManday || 0).toFixed(3)} MD</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 11, color: C.text2 }}>
                    <span>Resource: {task.resource || '—'}</span>
                    <span>Level: {task.level ?? 0}</span>
                    <span>Effort: {Number(task.effortManday || 0).toFixed(3)} MD</span>
                  </div>
                )}
              </div>
              <div style={{ minWidth: 100, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                <PctCell value={task.percentComplete} isParent={isPar} onSave={n => handlePct(task.id, n)} />
              </div>
            </div>
            {isExpanded ? (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8, marginTop: 12, fontSize: 11, color: C.text2 }}>
                  <div><strong style={{ color: C.text, fontWeight: 600 }}>Start:</strong> {task.startDate ? isoToDmy(task.startDate) : '—'}</div>
                  <div><strong style={{ color: C.text, fontWeight: 600 }}>Finish:</strong> {task.endDate ? isoToDmy(task.endDate) : '—'}</div>
                  <div><strong style={{ color: C.text, fontWeight: 600 }}>Actual:</strong> {task.actualFinish ? isoToDmy(task.actualFinish) : '—'}</div>
                  <div><strong style={{ color: C.text, fontWeight: 600 }}>Days:</strong> {task.duration}d</div>
                  <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ color: C.text, fontWeight: 600, flexShrink: 0 }}>Predecessor:</strong>
                    <div style={{ minWidth: 140, flex: 1 }}>
                      <EditableCell value={formatPredecessorInput(task, projectTasks)} placeholder="e.g. 1FS+2d" onSave={(value) => handleUpdatePredecessor(task, value)} />
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 11, color: C.text2 }}>
                    {isPar ? 'Parent task' : task.parentId ? 'Sub task' : 'Root task'}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={e => { e.stopPropagation(); setEditModal(task); }}
                      style={{ height: 32, background: C.primaryBg, border: 'none', borderRadius: 8, padding: '0 14px', fontSize: 11, color: C.primary, cursor: 'pointer', fontWeight: 600 }}>
                      Edit
                    </button>
                    <button onClick={e => { e.stopPropagation(); requestDelete(task); }}
                      style={{ height: 32, background: C.redBg, border: 'none', borderRadius: 8, padding: '0 10px', fontSize: 11, color: C.red, cursor: 'pointer', fontWeight: 600 }}>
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
        <div style={{ padding: 40, textAlign: 'center', color: C.text3 }}>No tasks. Click "+ Add Task".</div>
      )}
    </div>
  );
}


/** Kanban board: a column per status; drag a card to change its status. */
export function TaskKanban({ handleCardDragStart, handleColumnDragOver, handleColumnDrop, kanbanColumns, projectMembers, selected, setEditModal, setSelected, tasks }: {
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
    <div style={{ flex:1, overflow:'hidden', minHeight:0, display:'flex', gap:16, padding:'16px', background:C.bg2 }}>
      {kanbanColumns.map(({ status, tasks }) => (
        <div key={status} onDragOver={handleColumnDragOver} onDrop={(e) => handleColumnDrop(status, e)}
          style={{ flex:1, minWidth:240, display:'flex', flexDirection:'column', gap:10, background:C.white, border:`1px solid ${C.border}`, borderRadius:16, padding:12 }}>
          {(() => {
          const headerStyle = PROCESS_STATUS_STYLE[status] || { bg: C.bg, color: C.text };
          return (
            <div style={{
              display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, marginBottom:12,
              padding:'10px 12px', background: headerStyle.bg, border:`1px solid ${headerStyle.color}33`, borderRadius:14
            }}>
              <div style={{ fontSize:13, fontWeight:700, color: headerStyle.color }}>{status}</div>
              <div style={{ fontSize:13, fontWeight:700, color: headerStyle.color }}>{tasks.length}</div>
            </div>
          );
        })()}
          <div style={{ flex:1, minHeight:0, overflowY:'auto', display:'flex', flexDirection:'column', gap:10 }}>
            {tasks.length === 0 ? (
              <div style={{ color:C.text3, fontSize:13, padding:'16px 8px', border:`1px dashed ${C.border}`, borderRadius:12, textAlign:'center' }}>No tasks</div>
            ) : tasks.map((task) => {
              const isSel = selected === task.id;
              const isExpanded = selected === task.id;
              return (
                <div key={task.id}
                  draggable
                  onDragStart={handleCardDragStart(task)}
                  onClick={() => setSelected(task.id)}
                  style={{ display:'flex', flexDirection:'column', gap:8, padding:12, borderRadius:14, border:isSel?`1px solid ${C.primary}`:`1px solid ${C.border}`, background:isSel?C.primaryBg:C.white, boxShadow:'0 1px 4px rgba(0,0,0,0.08)', cursor:'pointer' }}>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:8, flexWrap:'wrap' }}>
                    <div style={{ minWidth:0, flex:1 }}>
                      <div style={{ fontSize:13, fontWeight:700, color:C.text, marginBottom:4, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{task.taskName || 'Untitled task'}</div>
                      <div style={{ display:'flex', flexWrap:'wrap', gap:8, fontSize:11, color:C.text2 }}>
                        <span title={task.resource || undefined}>{task.resource ? resourceLabel(task.resource, projectMembers) : 'No owner'}</span>
                        <span>{task.startDate ? isoToDmy(task.startDate) : 'TBD'} — {task.endDate ? isoToDmy(task.endDate) : 'TBD'}</span>
                      </div>
                      {isExpanded && (
                        <div style={{ display:'flex', flexWrap:'wrap', gap:6, fontSize:11, color:C.text3, marginTop:6 }}>
                          <span>{task.wbs || '—'}</span>
                          <span>{task.duration}d</span>
                          <span>{task.percentComplete}%</span>
                          <span>{Number(task.effortManday || 0).toFixed(3)} MD</span>
                        </div>
                      )}
                      {isExpanded && (
                        <div style={{ marginTop: 6 }}>
                          {(() => {
                            const status = getTaskStatus(task);
                            const style = PROCESS_STATUS_STYLE[status] || { bg: C.bg2, color: C.text };
                            return (
                              <span style={{
                                display: 'inline-flex', alignItems: 'center', padding: '4px 10px', borderRadius: 999,
                                fontSize: 11, fontWeight: 700, background: style.bg, color: style.color
                              }}>
                                {status}
                              </span>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                    <div style={{ display:'flex', gap:6, alignItems:'center', flexShrink:0 }}>
                      <button onClick={(e) => { e.stopPropagation(); setEditModal(task); }}
                        title="Edit"
                        style={{ width:28, height:28, display:'inline-flex', alignItems:'center', justifyContent:'center', borderRadius:8, border:'none', background:C.primaryBg, color:C.primary, cursor:'pointer' }}>
                        <Pencil size={14} />
                      </button>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:6, fontSize:11, color:C.text2 }}>
                      <div><strong style={{ color:C.text, fontWeight:600 }}>Start:</strong> {task.startDate ? isoToDmy(task.startDate) : '—'}</div>
                      <div><strong style={{ color:C.text, fontWeight:600 }}>Finish:</strong> {task.endDate ? isoToDmy(task.endDate) : '—'}</div>
                      <div><strong style={{ color:C.text, fontWeight:600 }}>Actual:</strong> {task.actualFinish ? isoToDmy(task.actualFinish) : '—'}</div>
                      <div><strong style={{ color:C.text, fontWeight:600 }}>Resource:</strong> {task.resource || '—'}</div>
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
