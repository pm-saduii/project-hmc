import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Download, Upload, ChevronDown, ZoomIn, ZoomOut, Lock, Unlock, Sparkles, ArrowUp, ArrowDown, ChevronsUp, ChevronsDown, Pencil, Trash2, Check, X, SlidersHorizontal } from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import { useStore } from '../../store';
import { taskApi } from '../../services/api';
import { methodologyApi, type DeliverableStatus } from '../../services/methodology';
import { Btn, EditableCell, Card, Modal, FormRow, Input, Select, C, ConfirmModal } from '../Common';
import { flattenTree, hasChildren, calcDuration, fmtDate, compareWbs, isoToDmy, resourceLabel } from '../../utils';
import SuggestMilestonesModal from './SuggestMilestonesModal';
import GanttChart, { ZOOM_LEVELS } from '../Gantt/GanttChart';
import type { Task, ViewMode } from '../../types';
import { DeliverablesMark, MilestoneMark, PctCell } from './TaskCells';
import { TaskEditModal, TaskModal } from './TaskModals';
import { COLS, DEFAULT_COLUMN_VISIBILITY, HDR_H, InsertAction, MANDATORY_COLUMN_IDS, MIN_COLUMN_WIDTHS, NewTaskInsert, PHASE_OPTIONS, PhaseOption, ROW_H, TABLE_BOTTOM_SPACER_ROWS, TASK_STATUS_OPTIONS, TaskColumnId, TaskImportPreview, TaskRow, TaskStatus, calculateDependencyDateRange, calculateEndDateFromWorkingDays, formatPredecessorInput, getColumnPrefsUserKeyFromLocalStorage, getLocalIsoDate, getTaskStatus, getTodayPassword, isNewTaskInsert, makeColumnVisibilityStorageKey, normalizeColumnVisibility, normalizeDateInputToIso, normalizeTaskDateRange, parsePredecessorInput, roundEffortManday, toDependencyType, toDisplayDmy } from './taskUtils';
import { exportTasksXlsx, exportPlanVsBaselineXlsx, exportTasksPdf, type TaskPdfOptions } from './taskExports';
import { parseImportRows } from './taskImport';
import { buildSuggestionPreview } from './taskSuggestions';
import { TaskCardList, TaskKanban } from './TaskViews';

interface Props {
  projectId: string;
  extraActions?: React.ReactNode;
}

export default function TasksTab({ projectId, extraActions }: Props) {
  const { tasks, members, activeProject, fetchTasks, createTask, updateTask, reorderTasks, deleteTask, masterCodes } = useStore();
  // Members of this project: their names in Resource are shown as initials.
  const projectMembers = useMemo(() => members.filter((m) => m.projectId === projectId), [members, projectId]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView]         = useState<ViewMode>('table');
  const [addModal, setAddModal] = useState(false);
  const [editModal, setEditModal] = useState<Task | null>(null);
  const [loading, setLoading]   = useState(false);
  const [todayIsoDate, setTodayIsoDate] = useState(() => getLocalIsoDate());
  const [showExport, setShowExport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [savingBaseline, setSavingBaseline] = useState(false);
  const [confirmResave, setConfirmResave] = useState(false);
  const [suggestingMilestones, setSuggestingMilestones] = useState(false);
  const [importPreview, setImportPreview] = useState<TaskImportPreview | null>(null);
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const [tableViewportWidth, setTableViewportWidth] = useState(0);
  const [tableWidthRatio, setTableWidthRatio] = useState(1);
  const isMobile = windowWidth < 768;
  const [buttonFocus, setButtonFocus] = useState<'expand' | 'collapse' | null>(null);
  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number; task: Task | null; taskLevel: number }>({ visible: false, x: 0, y: 0, task: null, taskLevel: 0 });
  const [newTaskInsert, setNewTaskInsert] = useState<NewTaskInsert | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Task | null>(null);
  const [moveToSubModal, setMoveToSubModal] = useState<{ task: Task; targetParentId: string; targetLevel: 1 | 2 } | null>(null);
  const [moveToMainModal, setMoveToMainModal] = useState<{ task: Task; targetIndex: number } | null>(null);
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [isSuggestionLocked, setIsSuggestionLocked] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('task-suggestion-locked') === 'true';
  });
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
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
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: 'before' | 'after' } | null>(null);
  const dragTaskIdRef = useRef<string | null>(null);

  // Scroll sync
  const tableViewportRef = useRef<HTMLDivElement>(null);
  const tableBodyRef = useRef<HTMLDivElement>(null);
  const tableHeaderRef = useRef<HTMLDivElement>(null);
  const ganttBodyRef = useRef<HTMLDivElement>(null);
  const syncing      = useRef(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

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
    fetchTasks(projectId).finally(() => setLoading(false));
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
  const todayIso = new Date().toISOString().slice(0, 10);
  const nextWeekIso = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const visible = flattenTree(projectTasks, expanded);

  const getInsertMeta = (anchor: Task, action: InsertAction) => {
    if (action === 'main-before' || action === 'main-after') {
      return { parentId: '', sortOrder: Number(anchor.sortOrder || 0) + (action === 'main-before' ? -0.5 : 0.5), level: 0 };
    }

    if (action === 'sub-before' || action === 'sub-after') {
      if ((anchor.level ?? 0) === 0) {
        const children = projectTasks
          .filter((t) => t.parentId === anchor.id)
          .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
        const sortOrder = action === 'sub-before'
          ? (children.length ? Number(children[0].sortOrder || 0) - 0.5 : 1)
          : (children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1);
        return { parentId: anchor.id, sortOrder, level: 1 };
      }
      const parentId = anchor.parentId;
      return { parentId, sortOrder: Number(anchor.sortOrder || 0) + (action === 'sub-before' ? -0.5 : 0.5), level: 1 };
    }

    if (action === 'child-before' || action === 'child-after') {
      const parentId = anchor.parentId;
      return { parentId, sortOrder: Number(anchor.sortOrder || 0) + (action === 'child-before' ? -0.5 : 0.5), level: 2 };
    }

    if (action === 'child-under') {
      const children = projectTasks
        .filter((t) => t.parentId === anchor.id)
        .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
      const nextSortOrder = children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1;
      return { parentId: anchor.id, sortOrder: nextSortOrder, level: 2 };
    }

    const children = projectTasks
      .filter((t) => t.parentId === anchor.id)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    const nextSortOrder = children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1;
    return { parentId: anchor.id, sortOrder: nextSortOrder, level: 2 };
  };

  const getInsertIndex = (anchor: Task, action: InsertAction) => {
    const index = visible.findIndex((t) => t.id === anchor.id);
    if (index < 0) return visible.length;
    if (action.endsWith('before')) {
      return index;
    }
    const anchorLevel = anchor.level ?? 0;
    let next = index + 1;
    while (next < visible.length && (visible[next].level ?? 0) > anchorLevel) {
      next += 1;
    }
    return next;
  };

  const visibleWithInsert = newTaskInsert ? (() => {
    const result: TaskRow[] = [...visible];
    const anchor = projectTasks.find((t) => t.id === newTaskInsert.anchorId);
    if (!anchor) return result;
    const insertIndex = getInsertIndex(anchor, newTaskInsert.action);
    result.splice(insertIndex, 0, newTaskInsert);
    return result;
  })() : visible;

  const isTableView = view === 'table';
  const viewModes: ViewMode[] = isMobile ? ['table'] : ['table', 'split', 'gantt', 'kanban'];
  const kanbanColumns = TASK_STATUS_OPTIONS.map((status) => ({
    status,
    tasks: projectTasks
      .filter((t) => getTaskStatus(t) === status)
      .sort((a, b) => compareWbs(a.wbs, b.wbs)),
  }));

  const getDescendantIds = (taskId: string): Set<string> => {
    const ids = new Set<string>();
    const queue = [taskId];
    while (queue.length) {
      const cur = queue.shift()!;
      projectTasks
        .filter((t) => t.parentId === cur)
        .forEach((t) => { ids.add(t.id); queue.push(t.id); });
    }
    return ids;
  };

  const availableMoveToSubParents = moveToSubModal
    ? (() => {
      const descendantIds = getDescendantIds(moveToSubModal.task.id);
      return projectTasks
        .filter((t) => {
          if (t.id === moveToSubModal.task.id) return false;
          if (descendantIds.has(t.id)) return false;
          if (moveToSubModal.targetLevel === 1) return !t.parentId;
          return (t.level ?? 0) === 1;
        })
        .sort((a, b) => {
          const byWbs = compareWbs(a.wbs || '', b.wbs || '');
          if (byWbs !== 0) return byWbs;
          return Number(a.sortOrder || 0) - Number(b.sortOrder || 0);
        });
    })()
    : [];

  const availableMoveToMainPositions = moveToMainModal
    ? (() => {
      const roots = projectTasks
        .filter((t) => !t.parentId && t.id !== moveToMainModal.task.id)
        .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
      const options: { value: string; label: string }[] = [];
      for (let i = 1; i <= roots.length + 1; i += 1) {
        if (i <= roots.length) {
          const target = roots[i - 1];
          options.push({ value: String(i), label: `Row ${i} (WBS ${i}) - before ${target.wbs || i}. ${target.taskName}` });
        } else {
          options.push({ value: String(i), label: `Row ${i} (WBS ${i}) - end of main task list` });
        }
      }
      return options;
    })()
    : [];

  const suggestionPreview = useMemo(() => buildSuggestionPreview(activeProject, projectTasks), [activeProject?.endDate, activeProject?.startDate, projectTasks]); // eslint-disable-line react-hooks/exhaustive-deps

  const openTaskContextMenu = (task: Task) => (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const taskLevel = task.level ?? 0;
    const margin = 12;
    const x = Math.max(margin, Math.min(e.clientX, window.innerWidth - margin));
    const y = Math.max(margin, Math.min(e.clientY, window.innerHeight - margin));
    setSelected(task.id);
    setContextMenu({ visible: true, x, y, task, taskLevel });
  };

  const handleContextMenuSelect = (action: InsertAction) => {
    const anchor = contextMenu.task;
    if (!anchor) return;
    const { parentId, sortOrder, level } = getInsertMeta(anchor, action);
    setNewTaskInsert({
      id: `new-${Date.now()}`,
      anchorId: anchor.id,
      parentId,
      action,
      sortOrder,
      taskName: '',
      effortManday: 0,
      startDate: todayIso,
      endDate: nextWeekIso,
      duration: calcDuration(todayIso, nextWeekIso),
      actualFinish: '',
      resource: '',
      percentComplete: 0,
      phase: anchor.phase || effectivePhaseOptions[0]?.value || '',
      level,
      relatedTask: '',
      relatedTaskType: 'FS',
      relatedTaskLagDays: 0,
    });
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const handleMoveToMainTask = async () => {
    const anchor = contextMenu.task;
    if (!anchor) return;
    if (!anchor.parentId) {
      toast.error('This task is already a Main Task');
      setContextMenu((prev) => ({ ...prev, visible: false }));
      return;
    }

    const roots = projectTasks
      .filter((t) => !t.parentId && t.id !== anchor.id)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    const firstWbs = Number(String(anchor.wbs || '').split('.')[0] || 0);
    const suggestedIndex = Number.isFinite(firstWbs) && firstWbs > 0
      ? Math.min(roots.length + 1, Math.max(1, firstWbs + 1))
      : roots.length + 1;

    setMoveToMainModal({ task: anchor, targetIndex: suggestedIndex });
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const confirmMoveToMainTask = async () => {
    if (!moveToMainModal) return;
    const anchor = moveToMainModal.task;
    const roots = projectTasks
      .filter((t) => !t.parentId && t.id !== anchor.id)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
    const targetIndex = Math.max(1, Math.min(moveToMainModal.targetIndex, roots.length + 1));
    const insertAt = targetIndex - 1;

    let nextSortOrder = 1;
    if (roots.length === 0) {
      nextSortOrder = 1;
    } else if (insertAt <= 0) {
      nextSortOrder = Number(roots[0].sortOrder || 0) - 0.5;
    } else if (insertAt >= roots.length) {
      nextSortOrder = Number(roots[roots.length - 1].sortOrder || 0) + 1;
    } else {
      const prev = Number(roots[insertAt - 1].sortOrder || 0);
      const next = Number(roots[insertAt].sortOrder || 0);
      nextSortOrder = (prev + next) / 2;
    }

    try {
      await updateTask(anchor.id, {
        parentId: '',
        sortOrder: nextSortOrder,
      });
      toast.success(`Moved to Main Task (WBS ${targetIndex})`);
    } catch {
      toast.error('Failed to move task');
    } finally {
      setMoveToMainModal(null);
    }
  };

  const handleMoveToSubTask = async () => {
    const anchor = contextMenu.task;
    if (!anchor) return;

    const taskLevel = anchor.level ?? 0;
    const targetLevel: 1 | 2 = taskLevel === 1 ? 2 : 1;
    const candidates = projectTasks
      .filter((t) => {
        if (t.id === anchor.id) return false;
        if (targetLevel === 1) return !t.parentId;
        return (t.level ?? 0) === 1;
      })
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));

    if (!candidates.length) {
      toast.error(targetLevel === 1
        ? 'Cannot move to Sub Task Level 1: no target Main Task found'
        : 'Cannot move to Sub Task Level 2: no target Sub Task Level 1 found');
      setContextMenu((prev) => ({ ...prev, visible: false }));
      return;
    }

    setMoveToSubModal({ task: anchor, targetParentId: candidates[0].id, targetLevel });
    setContextMenu((prev) => ({ ...prev, visible: false }));
  };

  const confirmMoveToSubTask = async () => {
    if (!moveToSubModal) return;
    const anchor = moveToSubModal.task;
    const targetParentId = moveToSubModal.targetParentId;
    const targetLevel = moveToSubModal.targetLevel;
    const targetParent = projectTasks.find((t) => t.id === targetParentId);
    if (!targetParent) {
      toast.error(targetLevel === 1 ? 'Target Main Task not found' : 'Target Sub Task Level 1 not found');
      return;
    }

    if (targetLevel === 1 && targetParent.parentId) {
      toast.error('Target for Sub Task Level 1 must be a Main Task');
      return;
    }
    if (targetLevel === 2 && (targetParent.level ?? 0) !== 1) {
      toast.error('Target for Sub Task Level 2 must be Sub Task Level 1');
      return;
    }

    try {
      const children = projectTasks
        .filter((t) => t.parentId === targetParentId)
        .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
      const nextSortOrder = children.length ? Number(children[children.length - 1].sortOrder || 0) + 1 : 1;

      await updateTask(anchor.id, {
        parentId: targetParentId,
        sortOrder: nextSortOrder,
      });
      toast.success(`Moved to Sub Task Level ${targetLevel} under ${targetParent.taskName}`);
    } catch {
      toast.error('Failed to move task');
    } finally {
      setMoveToSubModal(null);
    }
  };

  const handleReorderTask = async (mode: 'up' | 'down' | 'top' | 'bottom') => {
    const anchor = contextMenu.task;
    if (!anchor || !activeProject) return;

    // Sort siblings by WBS — same order the user sees on screen
    const siblings = [...projectTasks]
      .filter((t) => (t.parentId || '') === (anchor.parentId || ''))
      .sort((a, b) => compareWbs(a.wbs || '', b.wbs || ''));
    const index = siblings.findIndex((t) => t.id === anchor.id);

    if (index < 0 || siblings.length <= 1) {
      setContextMenu((prev) => ({ ...prev, visible: false }));
      return;
    }

    let newIndex = index;
    if (mode === 'up') {
      if (index === 0) { toast('Task is already at top'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = index - 1;
    } else if (mode === 'down') {
      if (index === siblings.length - 1) { toast('Task is already at bottom'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = index + 1;
    } else if (mode === 'top') {
      if (index === 0) { toast('Task is already at top'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = 0;
    } else /* bottom */ {
      if (index === siblings.length - 1) { toast('Task is already at bottom'); setContextMenu((prev) => ({ ...prev, visible: false })); return; }
      newIndex = siblings.length - 1;
    }

    // Rebuild sibling list with anchor moved to new position
    const reordered = [...siblings];
    reordered.splice(index, 1);
    reordered.splice(newIndex, 0, anchor);

    try {
      await reorderTasks(activeProject.id, reordered.map((t) => t.id));
      toast.success('Task order updated');
    } catch {
      toast.error('Failed to reorder task');
    } finally {
      setContextMenu((prev) => ({ ...prev, visible: false }));
    }
  };

  const handleTableRowDragStart = (task: Task) => (e: React.DragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';
    dragTaskIdRef.current = task.id;
    setDragTaskId(task.id);
  };

  const handleTableRowDragEnd = () => {
    dragTaskIdRef.current = null;
    setDragTaskId(null);
    setDropTarget(null);
  };

  const handleTableRowDragOver = (targetTask: Task) => (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = dragTaskIdRef.current || dragTaskId || e.dataTransfer.getData('text/plain');
    if (!draggedId || draggedId === targetTask.id) {
      setDropTarget(null);
      return;
    }

    const draggedTask = projectTasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;
    if ((draggedTask.parentId || '') !== (targetTask.parentId || '')) {
      setDropTarget(null);
      return;
    }

    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const position: 'before' | 'after' = (e.clientY - rect.top) < (rect.height / 2) ? 'before' : 'after';
    setDropTarget({ id: targetTask.id, position });
    e.dataTransfer.dropEffect = 'move';
  };

  const handleTableRowDrop = (targetTask: Task) => async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const draggedId = dragTaskIdRef.current || dragTaskId || e.dataTransfer.getData('text/plain');
    const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const dropPosition: 'before' | 'after' = (e.clientY - rect.top) < (rect.height / 2) ? 'before' : 'after';
    setDropTarget(null);
    dragTaskIdRef.current = null;
    setDragTaskId(null);

    if (!draggedId || draggedId === targetTask.id) return;
    const draggedTask = projectTasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;
    if ((draggedTask.parentId || '') !== (targetTask.parentId || '')) {
      toast.error('Drag & drop is allowed only within the same group');
      return;
    }

    if (!activeProject) return;

    // Use the exact visual order (WBS-sorted) as the authoritative sequence.
    // Remove the dragged task then re-insert at the desired drop position.
    const siblingsInViewOrder = visible
      .filter((t) => (t.parentId || '') === (targetTask.parentId || ''));

    const withoutDragged = siblingsInViewOrder.filter((t) => t.id !== draggedTask.id);
    const targetIdx = withoutDragged.findIndex((t) => t.id === targetTask.id);
    if (targetIdx < 0) return;

    const insertAt = dropPosition === 'before' ? targetIdx : targetIdx + 1;
    const newOrder = [...withoutDragged];
    newOrder.splice(insertAt, 0, draggedTask);

    try {
      await reorderTasks(activeProject.id, newOrder.map((t) => t.id));
      toast.success('Task moved');
    } catch {
      toast.error('Failed to move task');
    }
  };

  const cancelNewTask = () => setNewTaskInsert(null);

  const saveNewTask = async () => {
    if (!newTaskInsert) return;
    if (!newTaskInsert.taskName.trim()) {
      toast.error('Task Name is required');
      return;
    }
    const normalized = normalizeTaskDateRange(newTaskInsert.startDate, newTaskInsert.endDate);
    const normalizedActualFinish = normalizeDateInputToIso(newTaskInsert.actualFinish);
    try {
      await createTask({
        projectId,
        parentId: newTaskInsert.parentId,
        sortOrder: newTaskInsert.sortOrder,
        taskName: newTaskInsert.taskName,
        effortManday: roundEffortManday(newTaskInsert.effortManday),
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        actualFinish: normalizedActualFinish,
        duration: calcDuration(normalized.startDate, normalized.endDate) || newTaskInsert.duration,
        resource: newTaskInsert.resource,
        phase: newTaskInsert.phase,
        percentComplete: newTaskInsert.percentComplete,
        relatedTask: newTaskInsert.relatedTask,
        relatedTaskType: newTaskInsert.relatedTaskType,
        relatedTaskLagDays: newTaskInsert.relatedTaskLagDays,
      });
      if (normalized.adjusted) {
        toast.success('End date was moved so it is not before the start date');
      }
      toast.success('Task created');
      setNewTaskInsert(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to create';
      toast.error(msg || 'Failed to create');
    }
  };

  useEffect(() => {
    if (!contextMenu.visible) return;
    const handleClick = () => setContextMenu((prev) => ({ ...prev, visible: false }));
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [contextMenu.visible]);

  useEffect(() => {
    if (!contextMenu.visible) return;
    const menuEl = contextMenuRef.current;
    if (!menuEl) return;

    const margin = 12;
    const rect = menuEl.getBoundingClientRect();
    let nextX = contextMenu.x;
    let nextY = contextMenu.y;

    if (rect.right > window.innerWidth - margin) {
      nextX -= rect.right - (window.innerWidth - margin);
    }
    if (rect.bottom > window.innerHeight - margin) {
      nextY -= rect.bottom - (window.innerHeight - margin);
    }
    if (rect.left < margin) nextX = margin;
    if (rect.top < margin) nextY = margin;

    if (nextX !== contextMenu.x || nextY !== contextMenu.y) {
      setContextMenu((prev) => ({ ...prev, x: Math.round(nextX), y: Math.round(nextY) }));
    }
  }, [contextMenu.visible, contextMenu.x, contextMenu.y, contextMenu.taskLevel]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem('task-suggestion-locked', String(isSuggestionLocked));
  }, [isSuggestionLocked]);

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

  const handleUpdate = useCallback(async (id: string, updates: Partial<Task>) => {
    try { await updateTask(id, updates); }
    catch { toast.error('Failed to save'); }
  }, [updateTask]);

  const handleCardDragStart = useCallback((task: Task) => (e: React.DragEvent<HTMLDivElement>) => {
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleColumnDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const handleColumnDrop = useCallback(async (status: TaskStatus, e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain');
    if (!taskId) return;
    const task = projectTasks.find((t) => t.id === taskId);
    if (!task) return;
    const currentStatus = getTaskStatus(task);
    if (currentStatus === status) return;
    await handleUpdate(task.id, { status });
  }, [projectTasks, handleUpdate]);

  const handleUpdateDate = useCallback(async (id: string, field: 'startDate' | 'endDate' | 'actualFinish', value: string) => {
    const raw = String(value || '').trim();
    const currentTask = projectTasks.find((task) => task.id === id);
    if (!raw) {
      const updates: Partial<Task> = { [field]: '' };
      if (currentTask && (field === 'startDate' || field === 'endDate')) {
        const nextStart = field === 'startDate' ? '' : String(currentTask.startDate || '');
        const nextEnd = field === 'endDate' ? '' : String(currentTask.endDate || '');
        updates.duration = calcDuration(nextStart, nextEnd);
      }
      try { await updateTask(id, updates); }
      catch { toast.error('Failed to save'); }
      return;
    }
    const iso = normalizeDateInputToIso(raw);
    if (!iso) {
      toast.error('Dates must use the DD/MM/YYYY format');
      return;
    }
    const updates: Partial<Task> = { [field]: iso };
    if (field === 'actualFinish') updates.percentComplete = 100;
    if (currentTask && (field === 'startDate' || field === 'endDate')) {
      const nextStart = field === 'startDate' ? iso : String(currentTask.startDate || '');
      const nextEnd = field === 'endDate'
        ? iso
        : Number(currentTask.duration || 0) > 0
          ? calculateEndDateFromWorkingDays(iso, Number(currentTask.duration))
          : String(currentTask.endDate || '');
      const normalized = normalizeTaskDateRange(nextStart, nextEnd);
      updates.startDate = normalized.startDate;
      updates.endDate = normalized.endDate;
      updates.duration = calcDuration(normalized.startDate, normalized.endDate);
      if (normalized.adjusted) {
        toast.success('End date was moved so it is not before the start date');
      }
    }
    try { await updateTask(id, updates); }
    catch { toast.error('Failed to save'); }
  }, [projectTasks, updateTask]);

  const handleUpdateDuration = useCallback(async (id: string, value: string) => {
    const duration = Number(value);
    if (!Number.isInteger(duration) || duration < 0) {
      toast.error('Days must be a whole number greater than or equal to 0');
      return;
    }
    const currentTask = projectTasks.find((task) => task.id === id);
    if (!currentTask) return;
    const predecessor = currentTask.relatedTask ? projectTasks.find((task) => task.id === currentTask.relatedTask) : undefined;
    const dependencyDates = predecessor && duration > 0
      ? calculateDependencyDateRange(predecessor, toDependencyType(currentTask.relatedTaskType), Number(currentTask.relatedTaskLagDays || 0), duration)
      : null;
    const startDate = dependencyDates?.startDate || String(currentTask.startDate || '');
    const endDate = dependencyDates?.endDate || calculateEndDateFromWorkingDays(startDate, duration);
    try { await updateTask(id, { duration, startDate, endDate }); }
    catch { toast.error('Failed to save'); }
  }, [projectTasks, updateTask]);

  const handleUpdatePredecessor = useCallback(async (task: TaskRow, value: string) => {
    const raw = String(value || '').trim();
    const clearDependency = !raw;
    const parsed = clearDependency ? null : parsePredecessorInput(raw);
    if (!clearDependency && !parsed) {
      toast.error('Invalid predecessors format. Examples: 2, 1FS+2d, 3SS+1d');
      return;
    }

    if (clearDependency) {
      const updates = { relatedTask: '', relatedTaskType: 'FS' as const, relatedTaskLagDays: 0 };
      if (isNewTaskInsert(task)) {
        setNewTaskInsert((current) => current?.id === task.id ? { ...current, ...updates } : current);
      } else {
        try { await updateTask(task.id, updates); }
        catch { toast.error('Failed to save predecessor'); }
      }
      return;
    }

    const matches = projectTasks.filter((item) => String(item.wbs || '').trim() === parsed!.wbs);
    if (matches.length !== 1) {
      toast.error(matches.length ? `WBS ${parsed!.wbs} is not unique` : `Task WBS ${parsed!.wbs} not found`);
      return;
    }
    const predecessor = matches[0];
    if (predecessor.id === task.id) {
      toast.error('Task cannot depend on itself');
      return;
    }

    const taskById = new Map(projectTasks.map((item) => [item.id, item]));
    const visited = new Set<string>();
    let current: Task | undefined = predecessor;
    while (current) {
      if (current.id === task.id || visited.has(current.id)) {
        toast.error('Dependency would create a cycle');
        return;
      }
      visited.add(current.id);
      current = current.relatedTask ? taskById.get(current.relatedTask) : undefined;
    }

    const durationDays = Math.max(1, Math.trunc(Number(task.duration || 0)) || calcDuration(task.startDate, task.endDate) || 1);
    const dependencyDates = calculateDependencyDateRange(predecessor, parsed!.type, parsed!.lagDays, durationDays);
    if (!dependencyDates) {
      toast.error('Predecessor must have a valid Start and Finish date');
      return;
    }

    const updates = {
      relatedTask: predecessor.id,
      relatedTaskType: parsed!.type,
      relatedTaskLagDays: parsed!.lagDays,
      ...dependencyDates,
    };

    if (isNewTaskInsert(task)) {
      setNewTaskInsert((currentTask) => currentTask?.id === task.id ? { ...currentTask, ...updates } : currentTask);
    } else {
      try { await updateTask(task.id, updates); }
      catch { toast.error('Failed to save predecessor'); }
    }
  }, [projectTasks, updateTask]);

  const handlePct = useCallback(async (id: string, pct: number) => {
    try {
      const res = await taskApi.setComplete(id, pct);
      useStore.setState({ tasks: res.allTasks ?? useStore.getState().tasks });
    } catch { toast.error('Failed to save'); }
  }, []);

  const openSuggestionModal = () => {
    if (isSuggestionLocked) {
      toast.error('Suggestion is locked. Please unlock first.');
      return;
    }
    setSuggestModalOpen(true);
  };

  const toggleSuggestionLock = () => {
    if (!isSuggestionLocked) {
      setIsSuggestionLocked(true);
      setSuggestModalOpen(false);
      toast.success('Suggestion locked');
      return;
    }
    setUnlockPassword('');
    setUnlockModalOpen(true);
  };

  const confirmUnlockSuggestion = () => {
    if (unlockPassword.trim() !== getTodayPassword()) {
      toast.error('Invalid password.');
      return;
    }
    setIsSuggestionLocked(false);
    setUnlockModalOpen(false);
    setUnlockPassword('');
    toast.success('Suggestion unlocked');
  };

  const applySuggestedDates = async () => {
    if (!activeProject?.startDate || !activeProject?.endDate) {
      toast.error('Project start/end date is required');
      return;
    }
    if (suggestionPreview.workingDayCount <= 0) {
      toast.error('Project duration has no working days to suggest');
      return;
    }
    if (!suggestionPreview.assignments.length) {
      toast.error('No leaf tasks found to update');
      return;
    }

    try {
      setLoading(true);
      const result = await taskApi.bulkUpdateDates(projectId, suggestionPreview.assignments.map((assignment) => ({
        id: assignment.id,
        startDate: assignment.startDate,
        endDate: assignment.endDate,
      })));
      useStore.setState({ tasks: result.allTasks });
      toast.success(`Suggested dates applied to ${suggestionPreview.assignments.length} task(s)`);
      setSuggestModalOpen(false);
    } catch {
      toast.error('Failed to apply suggested dates');
    } finally {
      setLoading(false);
    }
  };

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
      useStore.setState({ tasks: result.data });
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
      useStore.setState({ tasks: result.data });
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
  const exportCtx = { projectId, projectTasks, tasks, phaseOptions: effectivePhaseOptions, activeProject, onDone: () => setShowExport(false) };
  const exportXLSX = () => exportTasksXlsx(exportCtx);

  const exportPlanVsBaselineXLSX = () => exportPlanVsBaselineXlsx(exportCtx);

  const openImportDialog = () => {
    setShowExport(false);
    importInputRef.current?.click();
  };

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
      useStore.setState({ tasks: result.data });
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

  const tableContent = (
    <div style={{ display:'flex', flex:1, flexDirection:'column', height:'100%', overflow:'hidden', minHeight:0 }}>
      {isMobile ? taskCardContent : (
        <>
          <div ref={tableViewportRef} style={{ flex:1, minWidth:0, minHeight:0, overflow:'hidden', display:'flex', flexDirection:'column' }}>
            <div style={{ overflowX:view === 'table' ? 'hidden' : 'auto', overflowY:'hidden', minWidth:0 }}>
              {/* Table header — same height as Gantt header (HDR_H) */}
              <div ref={tableHeaderRef} onScroll={onHeaderScroll} style={{ width:view === 'table' ? tableContentWidth : undefined, minWidth:view === 'table' ? 0 : 'max-content', display:'flex', background:C.bg, borderBottom:`1px solid ${C.border}`, flexShrink:0, height:HDR_H }}>
                {visibleHeaderColumns.map(({ col, index }) => (
                  <div key={col.id} style={{
                    position:'relative',
                    width: renderedColumnWidths[index],
                    minWidth: renderedColumnWidths[index],
                    padding:'0 8px', fontSize:11, fontWeight:700, color:C.text2, textTransform:'uppercase', letterSpacing:'0.05em', flexShrink:0, display:'flex', alignItems:'center'
                  }}>
                    {col.label}
                    <div onMouseDown={e => onColumnResizeStart(index, e)}
                      style={{ position:'absolute', right:0, top:0, width:8, height:'100%', cursor:'col-resize', zIndex:2 }} />
                  </div>
                ))}
              </div>
            </div>
            <div ref={tableBodyRef} onScroll={onTableScroll}
              style={{ height:`calc(100% - ${HDR_H}px)`, minHeight:0, overflowY:'scroll', overflowX:view === 'table' ? 'hidden' : 'auto', width:view === 'table' ? tableContentWidth : undefined, minWidth:view === 'table' ? 0 : 'max-content' }}>
              {loading && <div style={{ padding:40, textAlign:'center', color:C.text3 }}>Loading...</div>}
              {!loading && visibleWithInsert.map((task, i) => {
                const isNew = isNewTaskInsert(task);
                const isPar = !isNew && hasChildren(projectTasks, task.id);
                const isExp = !isNew && expanded.has(task.id);
                const isSel = selected === task.id;
                const rowTask = task as Task;
                const newRow = task as NewTaskInsert;
                const canEditEffort = isNew ? !!newRow.parentId : (!isPar && !!rowTask.parentId);
                const level = isNew ? newRow.level : rowTask.level ?? 0;
                const durationDays = isNew ? newRow.duration : rowTask.duration;
                const isDropBefore = !isNew && dropTarget?.id === rowTask.id && dropTarget.position === 'before';
                const isDropAfter = !isNew && dropTarget?.id === rowTask.id && dropTarget.position === 'after';
                return (
                  <div key={task.id}
                    draggable={!isNew}
                    onDragStart={!isNew ? handleTableRowDragStart(rowTask) : undefined}
                    onDragEnd={!isNew ? handleTableRowDragEnd : undefined}
                    onDragOver={!isNew ? handleTableRowDragOver(rowTask) : undefined}
                    onDrop={!isNew ? handleTableRowDrop(rowTask) : undefined}
                    onClick={() => setSelected(task.id)}
                    onContextMenu={!isNew ? openTaskContextMenu(rowTask) : undefined}
                    style={{
                      display:'flex', alignItems:'center', height:ROW_H, width:view === 'table' ? '100%' : undefined, minWidth:view === 'table' ? 0 : undefined,
                      borderTop: isDropBefore ? `2px solid ${C.primary}` : '1px solid transparent',
                      borderBottom: isDropAfter ? `2px solid ${C.primary}` : `1px solid ${C.border}`,
                      background: isNew ? C.primaryBg : isSel ? C.primaryBg : i % 2 === 0 ? C.white : C.bg,
                      borderLeft: isSel ? `3px solid ${C.primary}` : '3px solid transparent',
                      cursor: !isNew ? (dragTaskId === rowTask.id ? 'grabbing' : 'grab') : 'pointer',
                      flexShrink:0,
                    }}>
                    {isColumnVisible('wbs') && (
                      <div style={{ width:renderedColumnWidths[0], minWidth:renderedColumnWidths[0], padding:'0 8px', fontSize:11, color:C.text3, fontFamily:'Poppins, sans-serif', flexShrink:0 }}>{isNew ? '—' : rowTask!.wbs}</div>
                    )}
                    {isColumnVisible('taskName') && (
                      <div style={{
                        width: renderedColumnWidths[1],
                        minWidth: renderedColumnWidths[1],
                        padding:`0 4px 0 ${8 + level * 20}px`,
                        display:'flex', alignItems:'center', gap:4, flexShrink:0
                      }}>
                        {!isNew && (isPar ? (
                          <button onClick={e => { e.stopPropagation(); toggle(rowTask.id); }}
                            style={{ width:18, height:18, background:C.primaryBg, border:`1px solid ${C.primary}33`, borderRadius:4, cursor:'pointer', color:C.primary, padding:0, fontSize:11, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
                            {isExp ? '▾' : '▸'}
                          </button>
                        ) : (
                          <span style={{ width:18, flexShrink:0, display:'inline-flex', justifyContent:'center' }}>
                            {!isNew && !!rowTask.parentId && <span style={{ color:C.border2, fontSize:11 }}>└</span>}
                          </span>
                        ))}
                        {!isNew && isPar && <span style={{ color:C.primary, fontSize:11, flexShrink:0 }}>◆</span>}
                        <EditableCell
                          value={isNew ? newRow.taskName : rowTask.taskName}
                          onSave={(v) => {
                            if (isNew) setNewTaskInsert((prev) => prev ? { ...prev, taskName: v } : prev);
                            else handleUpdate(rowTask.id, { taskName: v });
                          }}
                        />
                        {!isNew && rowTask.visibility === 'internal' && (
                          <span title="Internal task: not shown to the customer (External Status, Weekly status, customer PDF)" style={{ flexShrink:0, fontSize:11, fontWeight:700, color:'#475569', background:'#E2E8F0', padding:'0 6px', borderRadius:999 }}>🔒 Internal</span>
                        )}
                        {!isNew && rowTask.isMilestone && <MilestoneMark />}
                        {!isNew && (deliverablesByTask[rowTask.id] || []).length > 0 && <DeliverablesMark list={deliverablesByTask[rowTask.id]} />}
                      </div>
                    )}
                    {isColumnVisible('duration') && (
                      <div style={{ width:renderedColumnWidths[2], minWidth:renderedColumnWidths[2], padding:'0 6px', flexShrink:0 }}>
                        <EditableCell
                          type="number"
                          value={String(durationDays)}
                          placeholder="0"
                          onSave={(value) => {
                            const duration = Number(value);
                            if (!Number.isInteger(duration) || duration < 0) {
                              toast.error('Days must be a whole number greater than or equal to 0');
                              return;
                            }
                            if (isNew) {
                              const predecessor = newRow.relatedTask ? projectTasks.find((task) => task.id === newRow.relatedTask) : undefined;
                              const dependencyDates = predecessor && duration > 0
                                ? calculateDependencyDateRange(predecessor, toDependencyType(newRow.relatedTaskType), Number(newRow.relatedTaskLagDays || 0), duration)
                                : null;
                              setNewTaskInsert((prev) => prev ? {
                                ...prev,
                                duration,
                                startDate: dependencyDates?.startDate || prev.startDate,
                                endDate: dependencyDates?.endDate || calculateEndDateFromWorkingDays(prev.startDate, duration),
                              } : prev);
                            } else {
                              handleUpdateDuration(rowTask.id, value);
                            }
                          }}
                        />
                      </div>
                    )}
                    {isColumnVisible('predecessors') && (
                      <div style={{ width:renderedColumnWidths[3], minWidth:renderedColumnWidths[3], padding:'0 6px', flexShrink:0 }}>
                        <EditableCell
                          value={formatPredecessorInput(task, projectTasks)}
                          placeholder="e.g. 1FS+2d"
                          onSave={(value) => handleUpdatePredecessor(task, value)}
                        />
                      </div>
                    )}
                    {isColumnVisible('startDate') && (
                      <div style={{ width:renderedColumnWidths[4], minWidth:renderedColumnWidths[4], padding:'0 6px', flexShrink:0 }}>
                        <EditableCell
                          type="date"
                          value={isNew ? toDisplayDmy(newRow.startDate) : isoToDmy(rowTask.startDate)}
                          placeholder="—"
                          onSave={(v) => {
                            if (isNew) setNewTaskInsert((prev) => {
                              if (!prev) return prev;
                              const normalized = normalizeTaskDateRange(v, calculateEndDateFromWorkingDays(normalizeDateInputToIso(v), prev.duration));
                              if (normalized.adjusted) {
                                toast.success('End date was moved so it is not before the start date');
                              }
                              return { ...prev, startDate: normalized.startDate, endDate: normalized.endDate };
                            });
                            else handleUpdateDate(rowTask.id, 'startDate', v);
                          }}
                          alwaysSave
                          style={{ color:isNew ? C.text : isPar ? C.text3 : C.text }}
                        />
                      </div>
                    )}
                    {isColumnVisible('endDate') && (
                      <div style={{ width:renderedColumnWidths[5], minWidth:renderedColumnWidths[5], padding:'0 6px', flexShrink:0 }}>
                        <EditableCell
                          type="date"
                          value={isNew ? toDisplayDmy(newRow.endDate) : isoToDmy(rowTask.endDate)}
                          placeholder="—"
                          onSave={(v) => {
                            if (isNew) setNewTaskInsert((prev) => {
                              if (!prev) return prev;
                              const normalized = normalizeTaskDateRange(prev.startDate, v);
                              if (normalized.adjusted) {
                                toast.success('End date was moved so it is not before the start date');
                              }
                              return { ...prev, startDate: normalized.startDate, endDate: normalized.endDate, duration: calcDuration(normalized.startDate, normalized.endDate) };
                            });
                            else handleUpdateDate(rowTask.id, 'endDate', v);
                          }}
                          alwaysSave
                          style={{ color:isNew ? C.text : isPar ? C.text3 : C.text }}
                        />
                      </div>
                    )}
                    {isColumnVisible('actualFinish') && (
                      <div style={{ width:renderedColumnWidths[6], minWidth:renderedColumnWidths[6], padding:'0 6px', flexShrink:0 }}>
                        <EditableCell
                          type="date"
                          value={isNew ? toDisplayDmy(newRow.actualFinish) : rowTask.actualFinish ? isoToDmy(rowTask.actualFinish) : ''}
                          placeholder="—"
                          onSave={(v) => {
                            if (isNew) setNewTaskInsert((prev) => prev ? { ...prev, actualFinish: normalizeDateInputToIso(v), percentComplete: v ? 100 : prev.percentComplete } : prev);
                            else handleUpdateDate(rowTask.id, 'actualFinish', v);
                          }}
                          alwaysSave
                          style={{ color:isNew ? C.text3 : rowTask.actualFinish ? C.green : C.text3 }}
                        />
                      </div>
                    )}
                    {isColumnVisible('percentComplete') && (
                      <div style={{ width:renderedColumnWidths[7], minWidth:renderedColumnWidths[7], padding:'0 6px', flexShrink:0 }}>
                        {isNew ? (
                          <PctCell value={newRow.percentComplete} isParent={false} onSave={(n) => setNewTaskInsert((prev) => prev ? { ...prev, percentComplete: n } : prev)} />
                        ) : (
                          <PctCell value={rowTask.percentComplete} isParent={isPar} onSave={(n) => handlePct(rowTask.id, n)} />
                        )}
                      </div>
                    )}
                    {isColumnVisible('scheduleStatus') && (
                      <div style={{ width:renderedColumnWidths[8], minWidth:renderedColumnWidths[8], padding:'0 6px', flexShrink:0 }}>
                        {isNew ? (
                          <span style={{ color:C.text3 }}>—</span>
                        ) : (() => {
                          const isDone = Number(rowTask.percentComplete) >= 100;
                          const status = isDone ? 'Done' : rowTask.endDate ? rowTask.endDate < todayIsoDate ? 'Delay' : 'Ontrack' : '';
                          const isDelayed = status === 'Delay';
                          return (
                            status
                              ? <span style={{ display:'inline-flex', alignItems:'center', padding:'3px 7px', borderRadius:5, background:isDelayed ? C.redBg : C.greenBg, color:isDelayed ? C.red : C.green, fontSize:11, fontWeight:700 }}>{status}</span>
                              : <span style={{ color:C.text3 }}>—</span>
                          );
                        })()}
                      </div>
                    )}
                    {isColumnVisible('effortManday') && (
                      <div style={{ width:renderedColumnWidths[9], minWidth:renderedColumnWidths[9], padding:'0 6px', fontSize:11, color:C.text2, fontFamily:'Poppins, sans-serif', flexShrink:0 }}>
                        {isNew ? (
                          <EditableCell
                            value={String(newRow.effortManday || 0)}
                            placeholder="0"
                            onSave={(v) => {
                              const next = roundEffortManday(Number(v) || 0);
                              setNewTaskInsert((prev) => prev ? { ...prev, effortManday: next } : prev);
                            }}
                            style={{ color: canEditEffort ? C.text : C.text3 }}
                          />
                        ) : (
                          canEditEffort ? (
                            <EditableCell
                              value={String(Number(rowTask.effortManday || 0))}
                              placeholder="0"
                              onSave={(v) => handleUpdate(rowTask.id, { effortManday: roundEffortManday(Number(v) || 0) })}
                            />
                          ) : (
                            <span title="Auto-calculated from child tasks" style={{ color: C.text3, fontWeight: 600 }}>
                              {Number(rowTask.effortManday || 0).toFixed(3)}
                            </span>
                          )
                        )}
                      </div>
                    )}
                    {isColumnVisible('resource') && (
                      <div style={{ width:renderedColumnWidths[10], minWidth:renderedColumnWidths[10], padding:'0 6px', display:'flex', alignItems:'center', gap:5, flexShrink:0 }}>
                        <EditableCell
                          value={isNew ? newRow.resource : rowTask.resource}
                          display={isNew ? undefined : resourceLabel(rowTask.resource, projectMembers)}
                          onSave={(v) => {
                            if (isNew) setNewTaskInsert((prev) => prev ? { ...prev, resource: v } : prev);
                            else handleUpdate(rowTask.id, { resource: v });
                          }}
                          placeholder="Assign..."
                        />
                      </div>
                    )}
                    {isColumnVisible('actions') && (
                      <div style={{ width:renderedColumnWidths[11], minWidth:renderedColumnWidths[11], padding:'0 5px', flexShrink:0, display:'flex', gap:4, justifyContent:'center' }}>
                        {isNew ? (
                          <>
                            <button onClick={e => { e.stopPropagation(); saveNewTask(); }}
                              title="Save"
                              style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.primaryBg, border:'none', borderRadius:5, cursor:'pointer', color:C.primary }}>
                              <Check size={12} />
                            </button>
                            <button onClick={e => { e.stopPropagation(); cancelNewTask(); }}
                              title="Cancel"
                              style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.border2, border:'none', borderRadius:5, cursor:'pointer', color:C.text2 }}>
                              <X size={12} />
                            </button>
                          </>
                        ) : (
                          <>
                            <button onClick={e => { e.stopPropagation(); setEditModal(rowTask); }}
                              title="Edit"
                              style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.primaryBg, border:'none', borderRadius:5, cursor:'pointer', color:C.primary }}>
                              <Pencil size={12} />
                            </button>
                            <button onClick={e => { e.stopPropagation(); requestDelete(rowTask); }}
                              title="Delete"
                              style={{ width:22, height:22, display:'inline-flex', alignItems:'center', justifyContent:'center', background:C.redBg, border:'none', borderRadius:5, cursor:'pointer', color:C.red }}>
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {!loading && visible.length === 0 && (
                <div style={{ padding:40, textAlign:'center', color:C.text3 }}>No tasks. Click "+ Add Task".</div>
              )}
              {/* Reserve extra space at the bottom so users can work with last rows comfortably. */}
              <div style={{ height: ROW_H * TABLE_BOTTOM_SPACER_ROWS, flexShrink: 0 }} />
            </div>
            <div style={{ flexShrink:0, padding:'5px 12px', borderTop:`1px solid ${C.border}`, display:'flex', gap:16, fontSize:11, color:C.text3 }}>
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
    <div style={{ display:'flex', flexDirection:'column', height:'100%' }}>
      {/* Sub-toolbar with zoom controls */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'8px 16px', borderBottom:`1px solid ${C.border}`, flexShrink:0, background:C.white }}>
        <div style={{ display:'flex', gap:8, alignItems:'center' }}>
          <div style={{ display:'flex', gap:3, background:C.bg, borderRadius:8, padding:3 }}>
            {viewModes.map(m => (
              <button key={m} onClick={()=>setView(m)}
                style={{ padding:'5px 12px', borderRadius:6, border:'none', cursor:'pointer', fontSize:13, fontWeight:600, fontFamily:'Poppins, sans-serif', background:view===m?C.white:C.bg, color:view===m?C.primary:C.text2, boxShadow:view===m?C.shadow:'none', transition:'all 0.15s' }}>
                {m==='table' ? '☰ Table' : m==='split' ? '⊟ Split' : m==='gantt' ? '▦ Gantt' : '▦ Kanban'}
              </button>
            ))}
          </div>
          <div style={{ display:'flex', gap:8, marginLeft:8, alignItems:'center' }}>
            <button onClick={expandAll} title="Expand All" onFocus={() => setButtonFocus('expand')} onBlur={() => setButtonFocus(null)}
              style={{ width:30, height:30, display:'inline-flex', alignItems:'center', justifyContent:'center', borderRadius:6, border:'1px solid transparent', background: buttonFocus === 'expand' ? C.primary : C.primaryBg, color: buttonFocus === 'expand' ? C.white : C.primary, cursor:'pointer', outline:'none' }}>
              <ChevronsDown size={15} />
            </button>
            <button onClick={collapseAll} title="Collapse All" onFocus={() => setButtonFocus('collapse')} onBlur={() => setButtonFocus(null)}
              style={{ width:30, height:30, display:'inline-flex', alignItems:'center', justifyContent:'center', borderRadius:6, border:'1px solid transparent', background: buttonFocus === 'collapse' ? C.text : C.bg, color: buttonFocus === 'collapse' ? C.white : C.text2, cursor:'pointer', outline:'none' }}>
              <ChevronsUp size={15} />
            </button>
          </div>
          {/* Zoom controls (visible when Gantt is showing) */}
          {(view==='split'||view==='gantt') && (
            <div style={{ display:'flex', gap:4, alignItems:'center', marginLeft:8 }}>
              <button onClick={()=>setZoomIndex(Math.max(0, zoomIndex-1))}
                disabled={zoomIndex===0}
                style={{ background:C.white, border:`1px solid ${C.border}`, borderRadius:6, padding:'4px 7px', cursor:zoomIndex===0?'not-allowed':'pointer', display:'flex', alignItems:'center', gap:3, fontSize:11, color:C.text2, fontFamily:'Poppins, sans-serif', opacity:zoomIndex===0?0.4:1 }}
                title="Zoom out">
                <ZoomOut size={13} />
              </button>
              <span style={{ fontSize:11, fontWeight:600, color:C.primary, minWidth:56, textAlign:'center', fontFamily:'Poppins, sans-serif' }}>
                {ZOOM_LEVELS[zoomIndex].name}
              </span>
              <button onClick={()=>setZoomIndex(Math.min(ZOOM_LEVELS.length-1, zoomIndex+1))}
                disabled={zoomIndex===ZOOM_LEVELS.length-1}
                style={{ background:C.white, border:`1px solid ${C.border}`, borderRadius:6, padding:'4px 7px', cursor:zoomIndex===ZOOM_LEVELS.length-1?'not-allowed':'pointer', display:'flex', alignItems:'center', gap:3, fontSize:11, color:C.text2, fontFamily:'Poppins, sans-serif', opacity:zoomIndex===ZOOM_LEVELS.length-1?0.4:1 }}
                title="Zoom in">
                <ZoomIn size={13} />
              </button>
            </div>
          )}
        </div>
        <div style={{ display:'flex', gap:8, position:'relative' }}>
          {extraActions}
          <input ref={importInputRef} type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={handleImportFileChange} />
          <Btn
            small
            variant="ghost"
            onClick={handleSaveBaseline}
            disabled={savingBaseline || projectTasks.length === 0}
            title={hasSavedBaseline ? 'Replace the baseline with the current plan dates' : 'Save the current plan as the baseline'}
          >
            {savingBaseline ? 'Saving…' : hasSavedBaseline ? 'Re-save Baseline' : 'Save Baseline'}
          </Btn>
          <Btn small variant="ghost" onClick={() => setSuggestingMilestones(true)} disabled={projectTasks.length === 0}
            title="Suggest which tasks are key milestones (External Status report)">◆ Suggest milestones</Btn>
          {suggestingMilestones && <SuggestMilestonesModal projectId={projectId} tasks={projectTasks} onClose={() => setSuggestingMilestones(false)} />}
          {confirmResave && (
            <Modal title="Re-save baseline" onClose={() => setConfirmResave(false)} width={440}>
              <p style={{ fontSize: 13, color: C.text2, margin: '0 0 20px', lineHeight: 1.6 }}>
                The baseline of every task is replaced with its current start and end dates. Plan-vs-baseline comparisons then start again from today's plan.
              </p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <Btn variant="ghost" onClick={() => setConfirmResave(false)}>Cancel</Btn>
                <Btn onClick={() => void handleResaveBaseline()}>Re-save baseline</Btn>
              </div>
            </Modal>
          )}
          <div style={{ position:'relative' }}>
            <Btn variant="ghost" small onClick={()=>setShowExport(v=>!v)} title="Export">
              <Download size={13} /> <ChevronDown size={11} />
            </Btn>
            {showExport && (
              <div style={{ position:'absolute', right:0, top:'110%', background:C.white, border:`1px solid ${C.border}`, borderRadius:10, boxShadow:C.shadow2, zIndex:50, minWidth:160, overflow:'hidden' }}>
                {[
                  ['📊 Excel Template (.xlsx)', exportXLSX],
                  ['📄 PDF + Gantt', () => exportPDF()],
                  ['📄 PDF + Gantt · Customer version (no internal tasks)', () => exportPDF({ customer: true, fileName: `tasks-customer-${projectId}.pdf`, successMessage: 'Exported customer PDF (internal tasks left out)' })],
                  ['📄 Export Plan vs Baseline', () => exportPDF({ includeBaselineColumns: true, fileName: `tasks-plan-vs-baseline-${projectId}.pdf`, successMessage: 'Exported Plan vs Baseline PDF' })],
                  ['📗 Export Plan vs Baseline (.xlsx)', exportPlanVsBaselineXLSX],
                  ['📥 Import Overwrite (.xlsx)', openImportDialog],
                ].map(([label, fn]) => (
                  <button key={label as string} onClick={fn as ()=>void}
                    style={{ display:'block', width:'100%', padding:'10px 16px', textAlign:'left', border:'none', background:'none', cursor:'pointer', fontSize:13, color:C.text, fontFamily:'Poppins, sans-serif' }}
                    onMouseEnter={e=>e.currentTarget.style.background=C.bg}
                    onMouseLeave={e=>e.currentTarget.style.background='none'}>
                    {label as string}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Btn small variant="ghost" onClick={() => setColumnModalOpen(true)} title="Show/Hide Columns">
            <SlidersHorizontal size={13} />
          </Btn>
          <Btn small onClick={openImportDialog} title={importing ? 'Importing' : 'Import Excel'} style={{ opacity: importing ? 0.7 : 1 }}><Upload size={13} /></Btn>
          <Btn small variant="ghost" onClick={toggleSuggestionLock} title={isSuggestionLocked ? 'Unlock Suggestion' : 'Lock Suggestion'}>
            {isSuggestionLocked ? <Lock size={13} /> : <Unlock size={13} />}
          </Btn>
          <Btn small onClick={openSuggestionModal} disabled={isSuggestionLocked} title="Suggest Dates"><Sparkles size={13} /></Btn>
          <Btn small onClick={openAddTaskDefault} title="Add Task"><Plus size={13} /></Btn>
        </div>
      </div>

      {/* Content */}
      <div style={{ flex:1, overflow:'hidden', display:'flex' }}>
        {((view==='table') || (!isMobile && view==='split')) && (
          <div style={{ width:view==='split'?splitW:undefined, flex:view==='table'?1:undefined, minWidth:300, minHeight:0, overflow:'hidden', display:'flex', flexDirection:'column', flexShrink:0 }}>
            {tableContent}
          </div>
        )}
        {(view === 'kanban') && (
          <div style={{ flex:1, minHeight:0, overflow:'hidden', display:'flex', flexDirection:'column' }}>
            {kanbanContent}
          </div>
        )}
        {/* Resizable divider */}
        {!isMobile && view==='split' && (
          <div onMouseDown={onResizeStart}
            style={{ width:6, cursor:'col-resize', background:'transparent', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center' }}
            onMouseEnter={e=>e.currentTarget.style.background=C.primaryBg}
            onMouseLeave={e=>e.currentTarget.style.background='transparent'}>
            <div style={{ width:2, height:40, background:C.border2, borderRadius:2 }} />
          </div>
        )}
        {!isMobile && (view==='gantt'||view==='split') && (
          <div style={{ flex:1, minHeight:0, overflow:'hidden', minWidth:200, display:'flex', flexDirection:'column' }}>
            <GanttChart tasks={projectTasks} visibleTasks={visible} selectedId={selected}
              onSelect={setSelected} ganttBodyRef={ganttBodyRef} onGanttScroll={onGanttScroll}
              zoomIndex={zoomIndex} onZoomChange={setZoomIndex}
              bottomSpacerRows={TABLE_BOTTOM_SPACER_ROWS}
              onUpdate={async(id,field,value)=>handleUpdate(id,{[field]:value})} />
          </div>
        )}
      </div>

      {contextMenu.visible && contextMenu.task && typeof document !== 'undefined' && createPortal(
        <div ref={contextMenuRef} style={{ position:'fixed', top: contextMenu.y, left: contextMenu.x, zIndex: 3000, background: C.white, border: `1px solid ${C.border}`, borderRadius: 12, boxShadow: C.shadow2, minWidth: 220, maxWidth: 'calc(100vw - 24px)', maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', overflowX: 'hidden' }}>
          <button type="button" onClick={() => handleReorderTask('top')}
            style={{ display:'flex', alignItems:'center', gap:8, width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13, whiteSpace:'nowrap' }}>
            <ChevronsUp size={13} />
            <span>Move Top</span>
          </button>
          <button type="button" onClick={() => handleReorderTask('up')}
            style={{ display:'flex', alignItems:'center', gap:8, width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13, whiteSpace:'nowrap' }}>
            <ArrowUp size={13} />
            <span>Move Up</span>
          </button>
          <button type="button" onClick={() => handleReorderTask('down')}
            style={{ display:'flex', alignItems:'center', gap:8, width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13, whiteSpace:'nowrap' }}>
            <ArrowDown size={13} />
            <span>Move Down</span>
          </button>
          <button type="button" onClick={() => handleReorderTask('bottom')}
            style={{ display:'flex', alignItems:'center', gap:8, width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13, whiteSpace:'nowrap' }}>
            <ChevronsDown size={13} />
            <span>Move Bottom</span>
          </button>
          <div style={{ borderTop: `1px solid ${C.border}` }} />
          {contextMenu.taskLevel === 0 ? (
            <>
              <button type="button" onClick={() => handleContextMenuSelect('main-before')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Maintask Before
              </button>
              <button type="button" onClick={() => handleContextMenuSelect('main-after')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Maintask After
              </button>
              <button type="button" onClick={() => handleContextMenuSelect('sub-after')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Subtask After
              </button>
              <button type="button" onClick={handleMoveToSubTask}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Move to Sub Task Level 1
              </button>
            </>
          ) : contextMenu.taskLevel === 1 ? (
            <>
              <button type="button" onClick={() => handleContextMenuSelect('sub-before')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Subtask Before
              </button>
              <button type="button" onClick={() => handleContextMenuSelect('sub-after')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Subtask After
              </button>
              <button type="button" onClick={() => handleContextMenuSelect('child-under')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Childtask
              </button>
              <button type="button" onClick={handleMoveToMainTask}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Move to Main Task
              </button>
              <button type="button" onClick={handleMoveToSubTask}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Move to Sub Task Level 2
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => handleContextMenuSelect('child-before')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Childtask Before
              </button>
              <button type="button" onClick={() => handleContextMenuSelect('child-after')}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Add Childtask After
              </button>
              <button type="button" onClick={handleMoveToSubTask}
                style={{ display:'block', width:'100%', textAlign:'left', padding:'10px 14px', border:'none', background:'none', color:C.text, cursor:'pointer', fontSize:13 }}>
                Move to Sub Task Level 1
              </button>
            </>
          )}
        </div>,
        document.body,
      )}

      {columnModalOpen && (
        <Modal title="Task Columns" onClose={() => setColumnModalOpen(false)} width={560}>
          <div style={{ display:'grid', gap:14 }}>
            <div style={{ fontSize:13, color:C.text2 }}>
              Save by project and user. WBS and Task Name are always visible.
            </div>
            <div style={{ display:'grid', gap:8, maxHeight:420, overflowY:'auto', paddingRight:4 }}>
              {COLS.map((col) => {
                const checked = isColumnVisible(col.id);
                return (
                  <div key={col.id} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', border:`1px solid ${C.border}`, borderRadius:10, padding:'10px 12px', background:C.white }}>
                    <div style={{ fontSize:13, color:C.text, fontWeight:600 }}>{col.label || 'Actions'}</div>
                    <button
                      type="button"
                      onClick={() => handleToggleColumnVisibility(col.id)}
                      disabled={!col.canHide}
                      style={{
                        width:48,
                        height:26,
                        border:'none',
                        borderRadius:999,
                        cursor: col.canHide ? 'pointer' : 'not-allowed',
                        background: checked ? C.primary : C.border2,
                        opacity: col.canHide ? 1 : 0.55,
                        position:'relative',
                        transition:'all 0.2s ease',
                      }}
                      title={col.canHide ? (checked ? 'Hide column' : 'Show column') : 'Required column'}
                    >
                      <span
                        style={{
                          position:'absolute',
                          top:3,
                          left: checked ? 25 : 3,
                          width:20,
                          height:20,
                          borderRadius:'50%',
                          background:C.white,
                          transition:'all 0.2s ease',
                          boxShadow:'0 1px 3px rgba(0,0,0,0.2)',
                        }}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
            <div style={{ display:'flex', justifyContent:'space-between', gap:10 }}>
              <Btn variant="ghost" onClick={handleResetColumnVisibility}>Reset All</Btn>
              <div style={{ display:'flex', gap:10 }}>
                <Btn variant="ghost" onClick={() => setColumnModalOpen(false)}>Close</Btn>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {moveToSubModal && (
        <Modal title={`Move to Sub Task Level ${moveToSubModal.targetLevel}`} onClose={() => setMoveToSubModal(null)} width={560}>
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ fontSize: 13, color: C.text2 }}>
              Choose target {moveToSubModal.targetLevel === 1 ? 'Main Task' : 'Sub Task Level 1'} for: <span style={{ color: C.text, fontWeight: 700 }}>{moveToSubModal.task.taskName}</span>
            </div>
            <FormRow label={moveToSubModal.targetLevel === 1 ? 'Target Main Task' : 'Target Sub Task Level 1'}>
              <Select
                value={moveToSubModal.targetParentId}
                onChange={(v) => setMoveToSubModal((prev) => prev ? ({ ...prev, targetParentId: v }) : prev)}
                options={availableMoveToSubParents.map((t) => ({ value: t.id, label: `${t.wbs || ''} ${t.taskName}`.trim() }))}
              />
            </FormRow>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Btn variant="ghost" onClick={() => setMoveToSubModal(null)}>Cancel</Btn>
              <Btn onClick={confirmMoveToSubTask} disabled={!moveToSubModal.targetParentId}>Move to Sub Task Level {moveToSubModal.targetLevel}</Btn>
            </div>
          </div>
        </Modal>
      )}

      {moveToMainModal && (
        <Modal title="Move to Main Task" onClose={() => setMoveToMainModal(null)} width={620}>
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ fontSize: 13, color: C.text2 }}>
              Select target position for: <span style={{ color: C.text, fontWeight: 700 }}>{moveToMainModal.task.taskName}</span>
            </div>
            <FormRow label="Target Row / Main WBS">
              <Select
                value={String(moveToMainModal.targetIndex)}
                onChange={(v) => setMoveToMainModal((prev) => prev ? ({ ...prev, targetIndex: Number(v) || 1 }) : prev)}
                options={availableMoveToMainPositions}
              />
            </FormRow>
            <div style={{ fontSize: 13, color: C.text2 }}>
              This task will become main task at row <strong>{moveToMainModal.targetIndex}</strong> (WBS <strong>{moveToMainModal.targetIndex}</strong>).
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Btn variant="ghost" onClick={() => setMoveToMainModal(null)}>Cancel</Btn>
              <Btn onClick={confirmMoveToMainTask}>Move to Main Task</Btn>
            </div>
          </div>
        </Modal>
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
        <Modal title="Preview Task Import" onClose={() => !importing && setImportPreview(null)} width={920}>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(4, minmax(0, 1fr))', gap: 12, marginBottom: 18 }}>
            <Card style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: C.text2, marginBottom: 6 }}>FILE</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.text, wordBreak: 'break-word' }}>{importPreview.fileName}</div>
            </Card>
            <Card style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: C.text2, marginBottom: 6 }}>ROWS</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: C.primary }}>{importPreview.rows.length}</div>
            </Card>
            <Card style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: C.text2, marginBottom: 6 }}>ROOT TASKS</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{importPreview.rows.filter((row) => !row.parentWbs).length}</div>
            </Card>
            <Card style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: C.text2, marginBottom: 6 }}>WITH PREDECESSOR</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{importPreview.rows.filter((row) => !!row.predecessorWbs).length}</div>
            </Card>
          </div>

          <div style={{ padding: '12px 14px', borderRadius: 12, background: C.redBg, color: C.red, fontSize: 13, fontWeight: 600, marginBottom: 16 }}>
            This import deletes every existing task in this project and recreates them all from this file.
          </div>

          <div style={{ border: `1px solid ${C.border}`, borderRadius: 12, overflow: 'hidden', marginBottom: 18 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '90px 1.4fr 110px 110px 110px 120px', gap: 0, background: C.bg2, borderBottom: `1px solid ${C.border}` }}>
              {['WBS', 'Task Name', 'Parent', 'Status', '%', 'Owner'].map((label) => (
                <div key={label} style={{ padding: '10px 12px', fontSize: 11, fontWeight: 700, color: C.text2 }}>{label}</div>
              ))}
            </div>
            <div style={{ maxHeight: 320, overflowY: 'auto' }}>
              {importPreview.rows.slice(0, 15).map((row, index) => (
                <div key={`${row.wbs}-${index}`} style={{ display: 'grid', gridTemplateColumns: '90px 1.4fr 110px 110px 110px 120px', gap: 0, borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ padding: '10px 12px', fontSize: 13, color: C.text }}>{row.wbs}</div>
                  <div style={{ padding: '10px 12px', fontSize: 13, color: C.text }}>{row.taskName}</div>
                  <div style={{ padding: '10px 12px', fontSize: 13, color: C.text2 }}>{row.parentWbs || '-'}</div>
                  <div style={{ padding: '10px 12px', fontSize: 13, color: C.text2 }}>{row.status || '-'}</div>
                  <div style={{ padding: '10px 12px', fontSize: 13, color: C.text2 }}>{row.percentComplete}%</div>
                  <div style={{ padding: '10px 12px', fontSize: 13, color: C.text2 }}>{row.resource || '-'}</div>
                </div>
              ))}
            </div>
          </div>

          {importPreview.rows.length > 15 && (
            <div style={{ fontSize: 13, color: C.text2, marginBottom: 18 }}>
              Showing first 15 rows from {importPreview.rows.length} rows in the file.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <Btn variant="ghost" onClick={() => setImportPreview(null)} disabled={importing}>Cancel</Btn>
            <Btn variant="danger" onClick={confirmImportOverwrite} disabled={importing}>{importing ? 'Importing…' : 'Confirm Overwrite Import'}</Btn>
          </div>
        </Modal>
      )}

      {suggestModalOpen && (
        <Modal title="Suggest Task Dates" onClose={() => setSuggestModalOpen(false)} width={980}>
          <div style={{ display: 'grid', gap: 16 }}>
            <Card style={{ padding: '14px 16px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 11, color: C.text2 }}>PROJECT RANGE</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{fmtDate(suggestionPreview.projectStart)} - {fmtDate(suggestionPreview.projectEnd)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: C.text2 }}>DURATION</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: C.primary }}>{suggestionPreview.projectDurationDays} days</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: C.text2 }}>WORKING DAYS</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{suggestionPreview.workingDayCount}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: C.text2 }}>LEAF TASKS TO UPDATE</div>
                  <div style={{ fontSize: 16, fontWeight: 800, color: C.text }}>{suggestionPreview.assignments.length}</div>
                </div>
              </div>
              <div style={{ fontSize: 13, color: C.text2, marginTop: 12 }}>
                Dates are calculated from dependencies (FS/SS/FF/SF), lag/lead, duration and WBS order, skipping weekends. Only leaf tasks are updated; parent tasks then roll up from their children.
              </div>
              {suggestionPreview.unresolvedDependencyCount > 0 && (
                <div style={{ fontSize: 13, color: C.red, marginTop: 8 }}>
                  {suggestionPreview.unresolvedDependencyCount} task(s) have dependencies that cannot be resolved (for example a loop, or a predecessor without dates). These follow WBS order instead.
                </div>
              )}
            </Card>

            <Card style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 10 }}>Suggested Leaf Task Dates</div>
              <div style={{ maxHeight: 320, overflow: 'auto', border: `1px solid ${C.border}`, borderRadius: 10 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: C.bg }}>
                      {['Task', 'Level', 'Start Date', 'End Date'].map((label) => (
                        <th key={label} style={{ textAlign: 'left', padding: '10px 12px', fontSize: 11, color: C.text2, borderBottom: `1px solid ${C.border}` }}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {suggestionPreview.assignments.map((item) => (
                      <tr key={item.id}>
                        <td style={{ padding: '10px 12px', fontSize: 13, color: C.text, borderBottom: `1px solid ${C.border}` }}>{item.taskName}</td>
                        <td style={{ padding: '10px 12px', fontSize: 13, color: C.text2, borderBottom: `1px solid ${C.border}` }}>{item.level}</td>
                        <td style={{ padding: '10px 12px', fontSize: 13, color: C.text2, borderBottom: `1px solid ${C.border}` }}>{fmtDate(item.startDate)}</td>
                        <td style={{ padding: '10px 12px', fontSize: 13, color: C.text2, borderBottom: `1px solid ${C.border}` }}>{fmtDate(item.endDate)}</td>
                      </tr>
                    ))}
                    {!suggestionPreview.assignments.length && (
                      <tr>
                        <td colSpan={4} style={{ padding: '18px 12px', fontSize: 13, color: C.text3, textAlign: 'center' }}>No suggested dates available. Check project start/end date and task list.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Btn variant="ghost" onClick={() => setSuggestModalOpen(false)}>Cancel</Btn>
              <Btn onClick={applySuggestedDates} disabled={!suggestionPreview.assignments.length || loading}>{loading ? 'Applying…' : 'Apply Suggested Dates'}</Btn>
            </div>
          </div>
        </Modal>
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
        <Modal title="Unlock Suggestion" onClose={() => setUnlockModalOpen(false)} width={520}>
          <div style={{ display: 'grid', gap: 12 }}>
            <FormRow label="Password">
              <Input value={unlockPassword} onChange={setUnlockPassword} placeholder="*********" />
            </FormRow>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <Btn variant="ghost" onClick={() => setUnlockModalOpen(false)}>Cancel</Btn>
              <Btn onClick={confirmUnlockSuggestion}>Unlock</Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
