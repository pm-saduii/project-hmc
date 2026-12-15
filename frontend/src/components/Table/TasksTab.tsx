import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import { useStore } from '../../store';
import { useMasterCodes } from '../../queries';
import { tasks as tasksData } from '../../queries/projectData';
import { useProjectMembers } from '../../queries/projectData';
import { taskApi } from '../../services/api';
import { methodologyApi, type DeliverableStatus } from '../../services/methodology';
import { C, ConfirmModal } from '../Common';
import { flattenTree, hasChildren, compareWbs } from '../../utils';
import GanttChart from '../Gantt/GanttChart';
import type { Task, ViewMode } from '../../types';
import { TaskEditModal, TaskModal } from './TaskModals';
import { COLS, DEFAULT_COLUMN_VISIBILITY, HDR_H, MANDATORY_COLUMN_IDS, MIN_COLUMN_WIDTHS, PHASE_OPTIONS, PhaseOption, ROW_H, TABLE_BOTTOM_SPACER_ROWS, TASK_STATUS_OPTIONS, TaskColumnId, TaskImportPreview, getColumnPrefsUserKeyFromLocalStorage, getLocalIsoDate, getTaskStatus, makeColumnVisibilityStorageKey, normalizeColumnVisibility } from './taskUtils';
import { exportTasksXlsx, exportPlanVsBaselineXlsx, exportTasksPdf, type TaskPdfOptions } from './taskExports';
import { parseImportRows } from './taskImport';
import { TaskCardList, TaskKanban } from './TaskViews';
import { TaskTableRow, type TaskRowCtx } from './TaskTableRow';
import TasksToolbar from './TasksToolbar';
import { useTaskStructure } from './useTaskStructure';
import { useTaskCellEdits } from './useTaskCellEdits';
import { useDateSuggestions } from './useDateSuggestions';
import { ImportPreviewModal, MoveToMainModal, MoveToSubModal, SuggestDatesModal, TaskColumnsModal, TaskContextMenu, UnlockSuggestionModal } from './TaskDialogs';

interface Props {
  projectId: string;
  extraActions?: React.ReactNode;
}

const NO_TASKS: Task[] = [];

export default function TasksTab({ projectId, extraActions }: Props) {
  const { activeProject } = useStore();
  const masterCodes = useMasterCodes();
  const tasks = tasksData.useList(projectId).data ?? NO_TASKS;
  const { create: createTask, update: updateTask, reorder, remove: deleteTask } = tasksData.useMutations(projectId);
  const reorderTasks = useCallback((_projectId: string, orderedIds: string[]) => reorder(orderedIds), [reorder]);
  // Members of this project: their names in Resource are shown as initials.
  const projectMembers = useProjectMembers(projectId);
  const resourceCompanies = React.useMemo(() => ['HMC', activeProject?.customerAbbreviation || ''].filter(Boolean), [activeProject?.customerAbbreviation]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView]         = useState<ViewMode>('table');
  const [addModal, setAddModal] = useState(false);
  const [editModal, setEditModal] = useState<Task | null>(null);
  const [loading, setLoading]   = useState(false);
  const [todayIsoDate, setTodayIsoDate] = useState(() => getLocalIsoDate());
  const [importing, setImporting] = useState(false);
  const [savingBaseline, setSavingBaseline] = useState(false);
  const [confirmResave, setConfirmResave] = useState(false);
  const [importPreview, setImportPreview] = useState<TaskImportPreview | null>(null);
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const [tableViewportWidth, setTableViewportWidth] = useState(0);
  const [tableWidthRatio, setTableWidthRatio] = useState(1);
  const isMobile = windowWidth < 768;
  const [pendingDelete, setPendingDelete] = useState<Task | null>(null);
  const [splitW, setSplitW]     = useState<number>(() => {
    if (typeof window !== 'undefined') {
      return Math.max(640, Math.round(window.innerWidth * 0.66));
    }
    return 630;
  });
  const [zoomIndex, setZoomIndex] = useState(3); // default = Week
  const [colWidths, setColWidths] = useState<number[]>(COLS.map((c) => c.w));
  const [columnModalOpen, setColumnModalOpen] = useState(false);
  const [columnPrefsUserKey, setColumnPrefsUserKey] = useState('anonymous');
  const [columnPrefsLoaded, setColumnPrefsLoaded] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<Record<TaskColumnId, boolean>>({ ...DEFAULT_COLUMN_VISIBILITY });
  const [addPreset, setAddPreset] = useState<{ anchorId: string | null; mode: 'main' | 'sub'; position: 'before' | 'after' | 'append' }>({
    anchorId: null,
    mode: 'main',
    position: 'append',
  });

  // Scroll sync
  const tableViewportRef = useRef<HTMLDivElement>(null);
  const tableBodyRef = useRef<HTMLDivElement>(null);
  const tableHeaderRef = useRef<HTMLDivElement>(null);
  const ganttBodyRef = useRef<HTMLDivElement>(null);
  const syncing      = useRef(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Column resize
  const resizingColumn = useRef<number | null>(null);
  const resizeStartX = useRef(0);
  const resizeStartWidth = useRef(0);
  const resizeStartTableWidth = useRef(0);

  // Resize drag
  const dragRef    = useRef(false);
  const dragStartX = useRef(0);
  const dragStartW = useRef(0);

  useEffect(() => {
    setLoading(true);
    tasksData.fetch(projectId, true).catch(() => undefined).finally(() => setLoading(false));
  }, [projectId]);
  // Methodology deliverables linked to tasks, shown as small badges next to the task name
  const [deliverablesByTask, setDeliverablesByTask] = useState<Record<string, { deliverableId: string; name: string; status: DeliverableStatus }[]>>({});
  useEffect(() => {
    let alive = true;
    void methodologyApi.taskLinks(projectId).then((links) => {
      if (!alive) return;
      const map: Record<string, { deliverableId: string; name: string; status: DeliverableStatus }[]> = {};
      links.forEach((l) => { (map[l.taskId] = map[l.taskId] || []).push(l); });
      setDeliverablesByTask(map);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [projectId]);

  useEffect(() => {
    const timer = window.setInterval(() => setTodayIsoDate(getLocalIsoDate()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const parentIds = new Set(
      tasks.filter(t => t.projectId === projectId && t.parentId).map(t => t.parentId)
    );
    setExpanded(parentIds);
  }, [tasks.length, projectId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const defaultWidth = Math.max(640, Math.round(window.innerWidth * 0.66));
    setSplitW(defaultWidth);
  }, []);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const updateTableWidth = () => {
      setTableViewportWidth(tableViewportRef.current?.clientWidth || window.innerWidth);
    };
    updateTableWidth();
    if (typeof ResizeObserver === 'undefined' || !tableViewportRef.current) {
      window.addEventListener('resize', updateTableWidth);
      return () => window.removeEventListener('resize', updateTableWidth);
    }
    const observer = new ResizeObserver(updateTableWidth);
    observer.observe(tableViewportRef.current);
    return () => observer.disconnect();
  }, [view, isMobile, windowWidth]);

  useEffect(() => {
    setColumnPrefsUserKey(getColumnPrefsUserKeyFromLocalStorage());
  }, []);

  const columnStorageKey = useMemo(() => makeColumnVisibilityStorageKey(projectId, columnPrefsUserKey), [projectId, columnPrefsUserKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setColumnPrefsLoaded(false);
    try {
      const raw = window.localStorage.getItem(columnStorageKey);
      if (!raw) {
        setColumnVisibility({ ...DEFAULT_COLUMN_VISIBILITY });
      } else {
        setColumnVisibility(normalizeColumnVisibility(JSON.parse(raw)));
      }
    } catch {
      setColumnVisibility({ ...DEFAULT_COLUMN_VISIBILITY });
    } finally {
      setColumnPrefsLoaded(true);
    }
  }, [columnStorageKey]);

  useEffect(() => {
    if (!columnPrefsLoaded || typeof window === 'undefined') return;
    window.localStorage.setItem(columnStorageKey, JSON.stringify(columnVisibility));
  }, [columnStorageKey, columnPrefsLoaded, columnVisibility]);

  const projectTasks = tasks.filter(t => t.projectId === projectId);
  const hasSavedBaseline = useMemo(
    () => projectTasks.some((task) => Boolean((task as any).baselineStartDate || (task as any).baselineEndDate)),
    [projectTasks],
  );
  const phaseOptions = masterCodes
    .filter((code) => code.codeType === 'task_phase' && code.active)
    .sort((a, b) =>
      String(a.codeType).localeCompare(String(b.codeType), undefined, { numeric: true })
      || String(a.codeKey).localeCompare(String(b.codeKey), undefined, { numeric: true })
    )
    .map((code) => ({ value: code.codeValue, label: code.label }));
  const effectivePhaseOptions: PhaseOption[] = phaseOptions.length > 0
    ? phaseOptions
    : PHASE_OPTIONS.map((phase) => ({ value: phase, label: phase }));

  const visible = flattenTree(projectTasks, expanded);

  const {
    contextMenu, contextMenuRef, setNewTaskInsert, visibleWithInsert, getDescendantIds,
    moveToSubModal, setMoveToSubModal, moveToMainModal, setMoveToMainModal, availableMoveToSubParents, availableMoveToMainPositions,
    openTaskContextMenu, handleContextMenuSelect, handleMoveToMainTask, confirmMoveToMainTask, handleMoveToSubTask, confirmMoveToSubTask, handleReorderTask,
    dragTaskId, dropTarget, handleTableRowDragStart, handleTableRowDragEnd, handleTableRowDragOver, handleTableRowDrop,
    cancelNewTask, saveNewTask,
  } = useTaskStructure({ projectId, projectTasks, visible, activeProject, effectivePhaseOptions, setSelected, createTask, updateTask, reorderTasks });
  const { handleUpdate, handleCardDragStart, handleColumnDragOver, handleColumnDrop, handleUpdateDate, handleUpdateDuration, handleUpdatePredecessor, handlePct } =
    useTaskCellEdits({ projectId, projectTasks, updateTask, setNewTaskInsert });
  const {
    suggestionPreview, suggestModalOpen, setSuggestModalOpen, isSuggestionLocked, openSuggestionModal, toggleSuggestionLock, applySuggestedDates,
    unlockModalOpen, setUnlockModalOpen, unlockPassword, setUnlockPassword, confirmUnlockSuggestion,
  } = useDateSuggestions({ projectId, activeProject, projectTasks, setLoading });

  const viewModes: ViewMode[] = isMobile ? ['table'] : ['table', 'split', 'gantt', 'kanban'];
  const kanbanColumns = TASK_STATUS_OPTIONS.map((status) => ({
    status,
    tasks: projectTasks
      .filter((t) => getTaskStatus(t) === status)
      .sort((a, b) => compareWbs(a.wbs, b.wbs)),
  }));

  useEffect(() => {
    if (isMobile && view !== 'table') setView('table');
  }, [isMobile, view]);

  const toggle = (id: string) => setExpanded(p => {
    const s = new Set(p); s.has(id) ? s.delete(id) : s.add(id); return s;
  });

  const expandAll = () => {
    const parentIds = new Set(projectTasks.filter((t) => hasChildren(projectTasks, t.id)).map((t) => t.id));
    setExpanded(parentIds);
  };

  const collapseAll = () => setExpanded(new Set());

  const handleDelete = async (id: string) => {
    try { await deleteTask(id); toast.success('Deleted'); }
    catch { toast.error('Failed to delete'); }
  };

  const requestDelete = (task: Task) => setPendingDelete(task);

  const confirmPendingDelete = async () => {
    const task = pendingDelete;
    setPendingDelete(null);
    if (task) await handleDelete(task.id);
  };

  const handleCreate = async (form: Partial<Task>) => {
    try { await createTask({ ...form, projectId }); toast.success('Task created'); setAddModal(false); }
    catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to create';
      toast.error(msg || 'Failed to create');
    }
  };

  const handleEditSave = async (form: Partial<Task>) => {
    if (!form.id) return;
    try { await updateTask(form.id, form); toast.success('Saved'); setEditModal(null); }
    catch (e) { toast.error(e instanceof Error && e.message ? e.message : 'Failed to save'); }
  };

  const openAddTaskDefault = () => {
    const anchor = projectTasks.find(t => t.id === selected) || null;
    setAddPreset({
      anchorId: anchor?.id || null,
      mode: anchor?.parentId ? 'sub' : 'main',
      position: 'append',
    });
    setAddModal(true);
  };

  const openInsertAround = (anchor: Task, position: 'before' | 'after') => {
    setSelected(anchor.id);
    setEditModal(null);
    setAddPreset({
      anchorId: anchor.id,
      mode: anchor.parentId ? 'sub' : 'main',
      position,
    });
    setAddModal(true);
  };

  // Scroll sync
  const onTableScroll = useCallback(() => {
    if (!tableBodyRef.current) return;
    if (tableHeaderRef.current && tableHeaderRef.current.scrollLeft !== tableBodyRef.current.scrollLeft) {
      tableHeaderRef.current.scrollLeft = tableBodyRef.current.scrollLeft;
    }
    if (syncing.current || !ganttBodyRef.current) return;
    syncing.current = true;
    ganttBodyRef.current.scrollTop = tableBodyRef.current.scrollTop;
    requestAnimationFrame(() => { syncing.current = false; });
  }, []);

  const onHeaderScroll = useCallback(() => {
    if (!tableHeaderRef.current || !tableBodyRef.current) return;
    if (tableBodyRef.current.scrollLeft !== tableHeaderRef.current.scrollLeft) {
      tableBodyRef.current.scrollLeft = tableHeaderRef.current.scrollLeft;
    }
  }, []);

  const onColumnResizeStart = useCallback((index: number, e: React.MouseEvent<HTMLDivElement>) => {
    resizingColumn.current = index;
    resizeStartX.current = e.clientX;
    resizeStartWidth.current = e.currentTarget.parentElement?.getBoundingClientRect().width || colWidths[index];
    resizeStartTableWidth.current = (tableViewportWidth || windowWidth - 24) * tableWidthRatio;
    e.preventDefault();
    e.stopPropagation();
  }, [colWidths, tableViewportWidth, tableWidthRatio, windowWidth]);

  const onColumnResizeMove = useCallback((e: MouseEvent) => {
    if (resizingColumn.current === null) return;
    const delta = e.clientX - resizeStartX.current;
    const nextWidth = Math.max(60, resizeStartWidth.current + delta);
    if (resizingColumn.current === 1 && tableViewportWidth) {
      setTableWidthRatio(Math.max(0.6, Math.min(1, (resizeStartTableWidth.current + delta) / tableViewportWidth)));
    }
    setColWidths((prev) => {
      const next = [...prev];
      if (resizingColumn.current !== null) next[resizingColumn.current] = nextWidth;
      return next;
    });
  }, [tableViewportWidth]);

  const onColumnResizeEnd = useCallback(() => {
    resizingColumn.current = null;
  }, []);
  const onGanttScroll = useCallback(() => {
    if (syncing.current || !tableBodyRef.current || !ganttBodyRef.current) return;
    syncing.current = true;
    tableBodyRef.current.scrollTop = ganttBodyRef.current.scrollTop;
    requestAnimationFrame(() => { syncing.current = false; });
  }, []);

  const handleResaveBaseline = async () => {
    setConfirmResave(false);
    try {
      setSavingBaseline(true);
      const result = await taskApi.resaveBaseline(projectId);
      tasksData.setProject(projectId, result.data);
      toast.success('Baseline replaced with the current plan');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save baseline');
    } finally {
      setSavingBaseline(false);
    }
  };

  const handleSaveBaseline = async () => {
    if (savingBaseline) return;
    if (hasSavedBaseline) { setConfirmResave(true); return; }
    try {
      setSavingBaseline(true);
      const result = await taskApi.saveBaselineOnce(projectId);
      tasksData.setProject(projectId, result.data);
      toast.success('Saved baseline plan');
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'BASELINE_ALREADY_SAVED') {
        toast.error('Baseline already saved for this project');
      } else {
        toast.error(message || 'Failed to save baseline');
      }
    } finally {
      setSavingBaseline(false);
    }
  };

  // Resize handlers
  const onResizeStart = (e: React.MouseEvent) => {
    dragRef.current    = true;
    dragStartX.current = e.clientX;
    dragStartW.current = splitW;
    e.preventDefault();
  };
  const onResizeMove = useCallback((e: MouseEvent) => {
    if (!dragRef.current) return;
    const delta = e.clientX - dragStartX.current;
    setSplitW(Math.max(0, dragStartW.current + delta));
  }, []);
  const onResizeEnd = useCallback(() => { dragRef.current = false; }, []);
  useEffect(() => {
    window.addEventListener('mousemove', onResizeMove);
    window.addEventListener('mouseup', onResizeEnd);
    window.addEventListener('mousemove', onColumnResizeMove);
    window.addEventListener('mouseup', onColumnResizeEnd);
    return () => {
      window.removeEventListener('mousemove', onResizeMove);
      window.removeEventListener('mouseup', onResizeEnd);
      window.removeEventListener('mousemove', onColumnResizeMove);
      window.removeEventListener('mouseup', onColumnResizeEnd);
    };
  }, [onResizeMove, onResizeEnd, onColumnResizeMove, onColumnResizeEnd]);

  // ── XLSX export ──────────────────────────────────────────────────────────
  const exportCtx = { projectId, projectTasks, tasks, phaseOptions: effectivePhaseOptions, activeProject, onDone: () => undefined };
  const exportXLSX = () => exportTasksXlsx(exportCtx);

  const exportPlanVsBaselineXLSX = () => exportPlanVsBaselineXlsx(exportCtx);

  const openImportDialog = () => importInputRef.current?.click();

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
      const sheet = workbook.Sheets.Tasks || workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error('Tasks sheet not found');
      const importedRows = parseImportRows(sheet);
      setImportPreview({ fileName: file.name, rows: importedRows });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Import failed');
    }
  };

  const confirmImportOverwrite = async () => {
    if (!importPreview) return;
    try {
      setImporting(true);
      const result = await taskApi.replaceByImport(projectId, importPreview.rows);
      tasksData.setProject(projectId, result.data);
      setImportPreview(null);
      toast.success(`Imported ${result.data.length} tasks`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const exportPDF = (opts?: TaskPdfOptions) => exportTasksPdf(exportCtx, opts);

  // ── Table content ─────────────────────────────────────────────────────────
  const taskCardContent = <TaskCardList handlePct={handlePct} handleUpdatePredecessor={handleUpdatePredecessor} loading={loading} projectMembers={projectMembers} projectTasks={projectTasks} requestDelete={requestDelete} selected={selected} setEditModal={setEditModal} setSelected={setSelected} tasks={tasks} visible={visible} />;

  const isColumnVisible = useCallback((columnId: TaskColumnId) => columnVisibility[columnId] !== false, [columnVisibility]);

  const visibleHeaderColumns = useMemo(
    () => COLS.map((col, index) => ({ col, index })).filter(({ col }) => isColumnVisible(col.id)),
    [isColumnVisible],
  );

  const tableContentWidth = Math.max(320, Math.floor((tableViewportWidth || windowWidth - 24) * tableWidthRatio));
  const fittedColumnWidths = useMemo(() => {
    const visibleIndices = visibleHeaderColumns.map(({ index }) => index);
    if (!visibleIndices.length) return colWidths;

    const availableWidth = Math.max(320, tableContentWidth - 4);
    const minimumScale = Math.min(1, availableWidth / visibleIndices.reduce((sum, index) => sum + MIN_COLUMN_WIDTHS[index], 0));
    const minimums = MIN_COLUMN_WIDTHS.map((width) => width * minimumScale);
    const bases = colWidths.map((width, index) => Math.max(width, minimums[index]));
    const totalBaseWidth = visibleIndices.reduce((sum, index) => sum + bases[index], 0);
    const result = [...colWidths];
    const extraWidthTarget = visibleIndices.includes(1) ? 1 : visibleIndices[0];

    if (totalBaseWidth <= availableWidth) {
      // Fill the screen: the Task Name column takes the space left over.
      visibleIndices.forEach((index) => { result[index] = bases[index]; });
      result[extraWidthTarget] += Math.floor(availableWidth - totalBaseWidth);
      return result;
    }

    const shrinkCapacity = visibleIndices.reduce((sum, index) => sum + Math.max(0, bases[index] - minimums[index]), 0);
    const shrinkAmount = totalBaseWidth - availableWidth;
    visibleIndices.forEach((index) => {
      const capacity = Math.max(0, bases[index] - minimums[index]);
      result[index] = shrinkCapacity ? bases[index] - shrinkAmount * capacity / shrinkCapacity : minimums[index];
    });
    const fittedWidth = visibleIndices.reduce((sum, index) => sum + result[index], 0);
    result[extraWidthTarget] += availableWidth - fittedWidth;
    const roundedWidths = result.map((width) => Math.max(1, Math.round(width)));
    const roundedTotal = visibleIndices.reduce((sum, index) => sum + roundedWidths[index], 0);
    roundedWidths[extraWidthTarget] = Math.max(1, roundedWidths[extraWidthTarget] + availableWidth - roundedTotal);
    return roundedWidths;
  }, [colWidths, visibleHeaderColumns, tableContentWidth]);
  const renderedColumnWidths = view === 'table' ? fittedColumnWidths : colWidths;

  const handleToggleColumnVisibility = (columnId: TaskColumnId) => {
    if (MANDATORY_COLUMN_IDS.has(columnId)) return;
    setColumnVisibility((prev) => normalizeColumnVisibility({ ...prev, [columnId]: !prev[columnId] }));
  };

  const handleResetColumnVisibility = () => {
    setColumnVisibility({ ...DEFAULT_COLUMN_VISIBILITY });
  };

  const rowCtx: TaskRowCtx = { cancelNewTask, deliverablesByTask, dragTaskId, dropTarget, expanded, handlePct, handleTableRowDragEnd, handleTableRowDragOver, handleTableRowDragStart, handleTableRowDrop, handleUpdate, handleUpdateDate, handleUpdateDuration, handleUpdatePredecessor, isColumnVisible, openTaskContextMenu, projectMembers, resourceCompanies, projectTasks, renderedColumnWidths, requestDelete, saveNewTask, selected, setEditModal, setNewTaskInsert, setSelected, tasks, todayIsoDate, toggle, view };

  const tableContent = (
    <div className="flex flex-1 flex-col h-full overflow-hidden min-h-0">
      {isMobile ? taskCardContent : (
        <>
          <div ref={tableViewportRef} className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col">
            <div className="overflow-y-hidden min-w-0" style={{ overflowX:view === 'table' ? 'hidden' : 'auto' }}>
              {/* Table header — same height as Gantt header (HDR_H) */}
              <div ref={tableHeaderRef} onScroll={onHeaderScroll} className="flex bg-page border-b border-b-line shrink-0" style={{ width:view === 'table' ? tableContentWidth : undefined, minWidth:view === 'table' ? 0 : 'max-content', height:HDR_H }}>
                {visibleHeaderColumns.map(({ col, index }) => (
                  <div key={col.id} className="relative py-0 px-2 text-[11px] font-bold text-ink-2 uppercase tracking-[0.05em] shrink-0 flex items-center" style={{ width: renderedColumnWidths[index], minWidth: renderedColumnWidths[index] }}>
                    {col.label}
                    <div onMouseDown={e => onColumnResizeStart(index, e)}
                      className="absolute right-0 top-0 w-2 h-full z-[2]" style={{ cursor:'col-resize' }} />
                  </div>
                ))}
              </div>
            </div>
            <div ref={tableBodyRef} onScroll={onTableScroll}
              className="min-h-0 overflow-y-scroll" style={{ height:`calc(100% - ${HDR_H}px)`, overflowX:view === 'table' ? 'hidden' : 'auto', width:view === 'table' ? tableContentWidth : undefined, minWidth:view === 'table' ? 0 : 'max-content' }}>
              {loading && <div className="p-10 text-center text-ink-3">Loading...</div>}
              {!loading && visibleWithInsert.map((task, i) => <TaskTableRow key={task.id} task={task} i={i} ctx={rowCtx} />)}
              {!loading && visible.length === 0 && (
                <div className="p-10 text-center text-ink-3">No tasks. Click "+ Add Task".</div>
              )}
              {/* Reserve extra space at the bottom so users can work with last rows comfortably. */}
              <div className="shrink-0" style={{ height: ROW_H * TABLE_BOTTOM_SPACER_ROWS }} />
            </div>
            <div className="shrink-0 py-[5px] px-3 border-t border-t-line flex gap-4 text-[11px] text-ink-3">
              <span>{projectTasks.filter(t => !t.parentId).length} root</span>
              <span>{projectTasks.length} total</span>
              <span>{Math.round(projectTasks.reduce((s,t)=>s+t.percentComplete,0)/Math.max(projectTasks.length,1))}% avg</span>
            </div>
          </div>
        </>
      )}
    </div>
  );

  const kanbanContent = <TaskKanban handleCardDragStart={handleCardDragStart} handleColumnDragOver={handleColumnDragOver} handleColumnDrop={handleColumnDrop} kanbanColumns={kanbanColumns} projectMembers={projectMembers} selected={selected} setEditModal={setEditModal} setSelected={setSelected} tasks={tasks} />;

  return (
    <div className="flex flex-col h-full">
      <TasksToolbar projectId={projectId} projectTasks={projectTasks}
        view={view} viewModes={viewModes} onViewChange={setView} onExpandAll={expandAll} onCollapseAll={collapseAll}
        zoomIndex={zoomIndex} onZoomChange={setZoomIndex} extraActions={extraActions}
        importInputRef={importInputRef} onImportFile={handleImportFileChange} importing={importing} onImport={openImportDialog}
        savingBaseline={savingBaseline} hasSavedBaseline={hasSavedBaseline} onSaveBaseline={() => { void handleSaveBaseline(); }}
        confirmResave={confirmResave} onCancelResave={() => setConfirmResave(false)} onConfirmResave={() => { void handleResaveBaseline(); }}
        onExportXlsx={exportXLSX} onExportPdf={exportPDF} onExportPlanVsBaselineXlsx={exportPlanVsBaselineXLSX}
        onOpenColumns={() => setColumnModalOpen(true)}
        isSuggestionLocked={isSuggestionLocked} onToggleSuggestionLock={toggleSuggestionLock} onSuggestDates={openSuggestionModal}
        onAddTask={openAddTaskDefault} />

      {/* Content */}
      <div className="flex-1 overflow-hidden flex">
        {((view==='table') || (!isMobile && view==='split')) && (
          <div className="min-w-[300px] min-h-0 overflow-hidden flex flex-col shrink-0" style={{ width:view==='split'?splitW:undefined, flex:view==='table'?1:undefined }}>
            {tableContent}
          </div>
        )}
        {(view === 'kanban') && (
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {kanbanContent}
          </div>
        )}
        {/* Resizable divider */}
        {!isMobile && view==='split' && (
          <div onMouseDown={onResizeStart}
            className="w-1.5 bg-transparent shrink-0 flex items-center justify-center" style={{ cursor:'col-resize' }}
            onMouseEnter={e=>e.currentTarget.style.background=C.primaryBg}
            onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
            <div className="w-0.5 h-10 bg-line-strong rounded-sm" />
          </div>
        )}
        {!isMobile && (view==='gantt'||view==='split') && (
          <div className="flex-1 min-h-0 overflow-hidden min-w-[200px] flex flex-col">
            <GanttChart tasks={projectTasks} visibleTasks={visible} selectedId={selected}
              onSelect={setSelected} ganttBodyRef={ganttBodyRef} onGanttScroll={onGanttScroll}
              zoomIndex={zoomIndex} onZoomChange={setZoomIndex}
              bottomSpacerRows={TABLE_BOTTOM_SPACER_ROWS} members={projectMembers}
              onUpdate={async(id,field,value)=>handleUpdate(id,{[field]:value})} />
          </div>
        )}
      </div>

      {contextMenu.visible && contextMenu.task && typeof document !== 'undefined' && createPortal(
        <TaskContextMenu menuRef={contextMenuRef} x={contextMenu.x} y={contextMenu.y} taskLevel={contextMenu.taskLevel}
          onReorder={(mode) => { void handleReorderTask(mode); }} onInsert={handleContextMenuSelect}
          onMoveToMain={() => { void handleMoveToMainTask(); }} onMoveToSub={() => { void handleMoveToSubTask(); }} />,
        document.body,
      )}

      {columnModalOpen && (
        <TaskColumnsModal isColumnVisible={isColumnVisible} onToggle={handleToggleColumnVisibility}
          onReset={handleResetColumnVisibility} onClose={() => setColumnModalOpen(false)} />
      )}

      {moveToSubModal && (
        <MoveToSubModal state={moveToSubModal} setState={setMoveToSubModal} parents={availableMoveToSubParents}
          onConfirm={confirmMoveToSubTask} onClose={() => setMoveToSubModal(null)} />
      )}

      {moveToMainModal && (
        <MoveToMainModal state={moveToMainModal} setState={setMoveToMainModal} positions={availableMoveToMainPositions}
          onConfirm={confirmMoveToMainTask} onClose={() => setMoveToMainModal(null)} />
      )}

      {addModal  && (
        <TaskModal
          tasks={projectTasks}
          selectedTask={projectTasks.find(t => t.id === addPreset.anchorId) ?? null}
          preset={addPreset}
          phaseOptions={effectivePhaseOptions}
          onClose={()=>setAddModal(false)}
          onSave={handleCreate}
        />
      )}
      {editModal && (
        <TaskEditModal
          task={editModal}
          tasks={projectTasks}
          phaseOptions={effectivePhaseOptions}
          onClose={()=>setEditModal(null)}
          onSave={handleEditSave}
          onInsertBefore={() => openInsertAround(editModal, 'before')}
          onInsertAfter={() => openInsertAround(editModal, 'after')}
        />
      )}
      {importPreview && (
        <ImportPreviewModal preview={importPreview} importing={importing} isMobile={isMobile}
          onConfirm={confirmImportOverwrite} onCancel={() => setImportPreview(null)} />
      )}

      {suggestModalOpen && (
        <SuggestDatesModal preview={suggestionPreview} isMobile={isMobile} applying={loading}
          onApply={applySuggestedDates} onClose={() => setSuggestModalOpen(false)} />
      )}

      {pendingDelete && (() => {
        const childCount = getDescendantIds(pendingDelete.id).size;
        const label = `${pendingDelete.wbs ? `${pendingDelete.wbs} ` : ''}${pendingDelete.taskName || 'Untitled task'}`;
        return (
          <ConfirmModal
            message={childCount > 0
              ? `Delete "${label}" and its ${childCount} sub task(s)? This cannot be undone.`
              : `Delete "${label}"? This cannot be undone.`}
            onConfirm={() => { void confirmPendingDelete(); }}
            onCancel={() => setPendingDelete(null)}
          />
        );
      })()}

      {unlockModalOpen && (
        <UnlockSuggestionModal password={unlockPassword} onPasswordChange={setUnlockPassword}
          onConfirm={confirmUnlockSuggestion} onClose={() => setUnlockModalOpen(false)} />
      )}
    </div>
  );
}
