import { fetchChecklistTopics } from '../../queries';
import React, { useEffect, useState } from 'react';
import { Download, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { C, Btn, Input } from '../Common';
import { exportChecklistPdf as exportChecklistPdfFile } from './checklistPdf';
import type { Project } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { projectChecklistApi } from '../../services/api';
import {
  PROJECT_CHECKLIST_CATEGORIES,
  PROJECT_CHECKLIST_STAGES,
  type ProjectChecklistProgress,
  type ProjectChecklistProgressEntry,
  type ProjectChecklistCategoryId,
  type ProjectChecklistStageId,
  type ProjectChecklistTopic,
} from '../../utils/projectChecklist';

/** Checklist tabs of a project (Project / Setup / Migrate Data). */
export const CHECKLIST_TABS = [
  { id: 'project', label: 'Project', icon: '📋' },
  { id: 'setup', label: 'Setup', icon: '⚙️' },
  { id: 'migrate-data', label: 'Migrate Data', icon: '🔄' },
];

function getLocalDateInputValue(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export default function ProjectChecklistTable({ project, category, workSystemOrder }: { project: Project; category: ProjectChecklistCategoryId; workSystemOrder: string[] }) {
  const projectId = project.id;
  const { profile } = useAuth();
  const [topics, setTopics] = useState<ProjectChecklistTopic[] | null>(null);
  const [progress, setProgress] = useState<ProjectChecklistProgress>({});
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [loadedProjectId, setLoadedProjectId] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    setLoadedProjectId('');
    setLoadError('');
    Promise.all([
      fetchChecklistTopics(),
      projectChecklistApi.getProgress(projectId).catch((error) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Unable to load checklist progress');
        return {};
      }),
    ])
      .then(([loadedTopics, loadedProgress]) => {
        if (!active) return;
        setTopics(loadedTopics);
        setProgress(loadedProgress);
        setSavedSnapshot(JSON.stringify(loadedProgress));
      })
      .catch((error) => {
        if (!active) return;
        setTopics([]);
        setProgress({});
        setSavedSnapshot('{}');
        setLoadError(error instanceof Error ? error.message : 'Unable to load checklist data');
      })
      .finally(() => { if (active) setLoadedProjectId(projectId); });
    return () => { active = false; };
  }, [projectId]);

  useEffect(() => {
    let active = true;
    const refreshTopics = async () => {
      try {
        const loadedTopics = await fetchChecklistTopics();
        if (active) setTopics(loadedTopics);
      } catch (error) {
        if (active) toast.error(error instanceof Error ? error.message : 'Unable to refresh checklist topics');
      }
    };
    window.addEventListener('checklist-topics-updated', refreshTopics);
    return () => {
      active = false;
      window.removeEventListener('checklist-topics-updated', refreshTopics);
    };
  }, []);

  const isLoaded = loadedProjectId === projectId;
  const stageOrder = new Map<ProjectChecklistStageId, number>(PROJECT_CHECKLIST_STAGES.map((stage, index) => [stage.id, index]));
  const requiresWorkSystem = category !== 'project';
  const workSystemOrderMap = new Map(workSystemOrder.map((system, index) => [system.trim().toLocaleLowerCase(), index]));
  const getWorkSystemOrder = (system?: string) => workSystemOrderMap.get(String(system || '').trim().toLocaleLowerCase()) ?? Number.MAX_SAFE_INTEGER;
  const matchingTopics = (topics || []).filter((topic) =>
    topic.category === category
  );
  const currentTopics = !isLoaded ? [] : category === 'project'
    ? matchingTopics.filter((topic) => topic.stage).slice().sort((left, right) => (stageOrder.get(left.stage!)! - stageOrder.get(right.stage!)!) || left.orderNo - right.orderNo || left.title.localeCompare(right.title))
    : matchingTopics.slice().sort((left, right) => getWorkSystemOrder(left.workSystem) - getWorkSystemOrder(right.workSystem) || Number(left.orderNo) - Number(right.orderNo) || left.title.localeCompare(right.title));
  const moduleNames = [...new Set(currentTopics.map((topic) => topic.workSystem || ''))]
    .sort((left, right) => getWorkSystemOrder(left) - getWorkSystemOrder(right) || left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }));
  const checklistColumnCount = category === 'migrate-data' ? 13 : requiresWorkSystem ? 7 : 8;
  const categoryLabel = PROJECT_CHECKLIST_CATEGORIES.find((item) => item.id === category)?.label || 'Project';
  const hasUnsavedChanges = isLoaded && JSON.stringify(progress) !== savedSnapshot;

  const exportChecklistPdf = () => exportChecklistPdfFile({ project, projectId, category, requiresWorkSystem, currentTopics, moduleNames, progress });

  const updateProgress = (topicId: string, updates: Partial<ProjectChecklistProgressEntry>) => {
    setProgress((currentProgress) => {
      const existing = currentProgress[topicId];
      return {
        ...currentProgress,
        [topicId]: {
          notRequired: updates.notRequired ?? existing?.notRequired ?? false,
          done: updates.done ?? existing?.done ?? Boolean(existing?.completionDate),
          completionDate: updates.completionDate ?? existing?.completionDate ?? '',
          completedBy: updates.completedBy ?? existing?.completedBy ?? '',
          jiraId: updates.jiraId ?? existing?.jiraId ?? '',
          notes: updates.notes ?? existing?.notes ?? '',
          uatCustomer: updates.uatCustomer ?? existing?.uatCustomer ?? '',
          uatHmc: updates.uatHmc ?? existing?.uatHmc ?? '',
          productionCustomer: updates.productionCustomer ?? existing?.productionCustomer ?? '',
          productionHmc: updates.productionHmc ?? existing?.productionHmc ?? '',
        },
      };
    });
  };

  const saveItems = async () => {
    try {
      const topicIds = new Set((topics || []).map((topic) => topic.id));
      const savedProgress = Object.fromEntries(
        Object.entries(progress).filter(([topicId]) => topicIds.has(topicId))
      );
      const serializedItems = JSON.stringify(savedProgress);
      await projectChecklistApi.saveProgress(projectId, savedProgress);
      setProgress(savedProgress);
      setSavedSnapshot(serializedItems);
      toast.success('Progress saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save progress');
    }
  };

  const headerStyle: React.CSSProperties = {
    padding: category === 'migrate-data' ? '7px 5px' : '10px 12px',
    background: C.bg2,
    borderBottom: `1px solid ${C.border}`,
    color: C.text2,
    fontSize: 11,
    fontWeight: 700,
    textAlign: 'left',
    whiteSpace: 'nowrap',
  };
  const cellStyle: React.CSSProperties = {
    padding: category === 'migrate-data' ? '3px 4px' : '4px 8px',
    borderBottom: `1px solid ${C.border}`,
    color: C.text,
    fontSize: 11,
    verticalAlign: 'middle',
  };
  const inputStyle: React.CSSProperties = {
    height: 28,
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    padding: '4px 8px',
    border: `1px solid ${C.border}`,
    borderRadius: 6,
    background: C.white,
    color: C.text,
    fontFamily: 'Poppins, sans-serif',
    fontSize: 11,
  };
  const disabledInputStyle: React.CSSProperties = {
    background: C.bg2,
    borderColor: C.border,
    color: C.text3,
    cursor: 'not-allowed',
  };
  const renderTopicRow = (topic: ProjectChecklistTopic, _index: number, rowNumber = topic.orderNo) => {
    const itemProgress = progress[topic.id] || { notRequired: false, done: false, completionDate: '', completedBy: '', jiraId: '', notes: '' };
    const isNotRequired = Boolean(itemProgress.notRequired);
    const isDone = !isNotRequired && Boolean(itemProgress.done || itemProgress.completionDate);
    const progressFieldStyle = isNotRequired ? { ...inputStyle, ...disabledInputStyle } : inputStyle;
    const diffValue = (customer?: string, hmc?: string) => {
      if (!customer && !hmc) return '—';
      const difference = (Number(hmc) || 0) - (Number(customer) || 0);
      return String(Math.round(difference * 100) / 100);
    };
    return (
      <tr key={topic.id}>
        <td className="text-ink-3" style={{ ...cellStyle, fontVariantNumeric: 'tabular-nums' }}>{String(rowNumber).padStart(2, '0')}</td>
        <td className="font-semibold" style={{ ...cellStyle }}>{topic.title}</td>
        <td className="text-center" style={{ ...cellStyle }}>
          <input
            type="checkbox"
            aria-label={`Mark ${topic.title} not required`}
            checked={isNotRequired}
            onChange={(event) => {
              const notRequired = event.currentTarget.checked;
              updateProgress(topic.id, {
                notRequired,
                ...(notRequired ? { done: false, completionDate: '', completedBy: '' } : {}),
              });
            }}
            className="w-4 h-4 accent-ink-2 cursor-pointer"
          />
        </td>
        <td className="text-center" style={{ ...cellStyle }}>
          <input
            type="checkbox"
            aria-label={`Mark ${topic.title} done`}
            checked={isDone}
            disabled={isNotRequired}
            onChange={(event) => {
              const done = event.currentTarget.checked;
              updateProgress(topic.id, {
                done,
                completionDate: done ? getLocalDateInputValue() : '',
                completedBy: done ? (profile?.fullName?.trim() || profile?.email || '') : '',
              });
            }}
            className="w-[17px] h-[17px] accent-emerald-500" style={{ cursor: isNotRequired ? 'not-allowed' : 'pointer' }}
          />
        </td>
        <td style={cellStyle}><Input aria-label={`${topic.title} completion date`} type="date" value={itemProgress.completionDate} placeholder="dd/mm/yyyy" disabled={isNotRequired} onChange={(value) => updateProgress(topic.id, { completionDate: value })} style={{ width: 142, maxWidth: '100%' }} /></td>
        <td style={cellStyle}><input aria-label={`${topic.title} completed by`} value={itemProgress.completedBy} placeholder="Name" disabled={isNotRequired} onChange={(event) => updateProgress(topic.id, { completedBy: event.target.value })} style={progressFieldStyle} /></td>
        {category === 'migrate-data' && <>
          <td style={cellStyle}><input aria-label={`${topic.title} UAT Customer`} type="number" step="any" value={itemProgress.uatCustomer || ''} disabled={isNotRequired} onChange={(event) => updateProgress(topic.id, { uatCustomer: event.target.value })} className="text-right" style={{ ...progressFieldStyle }} /></td>
          <td style={cellStyle}><input aria-label={`${topic.title} UAT HMC`} type="number" step="any" value={itemProgress.uatHmc || ''} disabled={isNotRequired} onChange={(event) => updateProgress(topic.id, { uatHmc: event.target.value })} className="text-right" style={{ ...progressFieldStyle }} /></td>
          <td className="text-right font-bold" style={{ ...cellStyle, color: Number(itemProgress.uatHmc || 0) - Number(itemProgress.uatCustomer || 0) < 0 ? C.red : C.text }}>{diffValue(itemProgress.uatCustomer, itemProgress.uatHmc)}</td>
          <td style={cellStyle}><input aria-label={`${topic.title} Production Customer`} type="number" step="any" value={itemProgress.productionCustomer || ''} disabled={isNotRequired} onChange={(event) => updateProgress(topic.id, { productionCustomer: event.target.value })} className="text-right" style={{ ...progressFieldStyle }} /></td>
          <td style={cellStyle}><input aria-label={`${topic.title} Production HMC`} type="number" step="any" value={itemProgress.productionHmc || ''} disabled={isNotRequired} onChange={(event) => updateProgress(topic.id, { productionHmc: event.target.value })} className="text-right" style={{ ...progressFieldStyle }} /></td>
          <td className="text-right font-bold" style={{ ...cellStyle, color: Number(itemProgress.productionHmc || 0) - Number(itemProgress.productionCustomer || 0) < 0 ? C.red : C.text }}>{diffValue(itemProgress.productionCustomer, itemProgress.productionHmc)}</td>
        </>}
        {!requiresWorkSystem && <td style={cellStyle}><input aria-label={`${topic.title} JIRA ID`} value={itemProgress.jiraId} placeholder="HMC-123" disabled={isNotRequired} onChange={(event) => updateProgress(topic.id, { jiraId: event.target.value })} style={progressFieldStyle} /></td>}
        <td style={cellStyle}><input aria-label={`${topic.title} notes`} value={itemProgress.notes} placeholder="Notes" disabled={isNotRequired} onChange={(event) => updateProgress(topic.id, { notes: event.target.value })} style={progressFieldStyle} /></td>
      </tr>
    );
  };

  return (
    <div className="h-full overflow-y-auto p-6 box-border">
      <div className="max-w-[1400px] my-0 mx-auto">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3.5">
          <div>
            <h3 className="m-0 text-[16px] font-bold text-ink">{categoryLabel} Checklist</h3>
            <span className="block mt-1 text-ink-3 text-[11px]">
              Topics are managed in Setup. Progress is stored in the project database.
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {hasUnsavedChanges && <span className="text-amber-500 text-[13px] font-semibold">Unsaved changes</span>}
            <Btn onClick={exportChecklistPdf} disabled={!isLoaded || !currentTopics.length} small><Download size={14} /> Export PDF</Btn>
            <Btn onClick={saveItems} disabled={!isLoaded || !hasUnsavedChanges || !currentTopics.length} small>
              <Save size={14} /> Save Progress
            </Btn>
          </div>
        </div>
        {loadError && (
          <div className="mb-3 py-[9px] px-3 border border-red-500 bg-red-100 text-red-500 text-[13px]">
            Unable to load checklist data. Apply the project checklist database migration and verify project access. {loadError}
          </div>
        )}
        <div className="overflow-x-hidden border border-line rounded-xl bg-white w-full min-w-0">
          <table className="w-full min-w-0 text-[11px]" style={{ borderCollapse: 'collapse', tableLayout: 'fixed' }}>
            <colgroup>
              {category === 'migrate-data' ? <>
                <col className="w-[4%]" /><col className="w-[13%]" />
                <col className="w-[7%]" /><col className="w-[4%]" />
                <col className="w-[11%]" /><col className="w-[11%]" />
                <col className="w-[7%]" /><col className="w-[6%]" /><col className="w-[8%]" />
                <col className="w-[7%]" /><col className="w-[6%]" /><col className="w-[8%]" />
                <col className="w-[8%]" />
              </> : <>
                <col className="w-16" />
                <col className="w-[400px]" />
                <col className="w-[88px]" />
                <col className="w-[72px]" />
                <col className="w-[160px]" />
                <col className="w-[160px]" />
                {!requiresWorkSystem && <col className="w-[130px]" />}
                <col />
              </>}
            </colgroup>
            <thead>
              {category === 'migrate-data' ? <>
                <tr>
                  <th rowSpan={2} style={headerStyle}>No.</th>
                  <th rowSpan={2} style={headerStyle}>Checklist Topic</th>
                  <th rowSpan={2} className="text-center" style={{ ...headerStyle }}>Not Required</th>
                  <th rowSpan={2} className="text-center" style={{ ...headerStyle }}>Done</th>
                  <th rowSpan={2} style={headerStyle}>Completion Date</th>
                  <th rowSpan={2} style={headerStyle}>Completed By</th>
                  <th colSpan={3} className="text-center" style={{ ...headerStyle }}>UAT Stage</th>
                  <th colSpan={3} className="text-center" style={{ ...headerStyle }}>Production Stage</th>
                  <th rowSpan={2} style={headerStyle}>Notes</th>
                </tr>
                <tr>
                  {['Customer', 'HMC', 'Diff', 'Customer', 'HMC', 'Diff'].map((label, index) => <th key={`${label}-${index}`} style={{ ...headerStyle, textAlign: index % 3 === 2 ? 'right' : 'left' }}>{label}</th>)}
                </tr>
              </> : <tr>
                <th style={headerStyle}>No.</th>
                <th style={headerStyle}>Checklist Topic</th>
                <th className="text-center" style={{ ...headerStyle }}>Not Required</th>
                <th className="text-center" style={{ ...headerStyle }}>Done</th>
                <th style={headerStyle}>Completion Date</th>
                <th style={headerStyle}>Completed By</th>
                {!requiresWorkSystem && <th style={headerStyle}>JIRA ID</th>}
                <th style={headerStyle}>Notes</th>
              </tr>}
            </thead>
            {category === 'project' ? PROJECT_CHECKLIST_STAGES.map((stage) => {
              const stageTopics = currentTopics.filter((topic) => topic.stage === stage.id);
              return (
                <tbody key={stage.id}>
                  <tr>
                    <td colSpan={checklistColumnCount} className="py-2.5 px-3 bg-page-2 border-b border-b-line text-ink text-[11px] font-bold text-left">
                      Stage: {stage.label}
                    </td>
                  </tr>
                  {stageTopics.map((topic, index) => renderTopicRow(topic, index))}
                  {stageTopics.length === 0 && (
                    <tr><td colSpan={checklistColumnCount} className="py-2.5 px-3 text-ink-3 text-[11px]">No topics configured for this stage.</td></tr>
                  )}
                </tbody>
              );
            }) : (
              <>
                {moduleNames.map((moduleName) => {
                  const moduleTopics = currentTopics.filter((topic) => (topic.workSystem || '') === moduleName);
                  return (
                    <tbody key={moduleName}>
                      <tr>
                        <td colSpan={checklistColumnCount} className="py-2.5 px-3 bg-page-2 border-b border-b-line text-ink text-[11px] font-bold text-left">
                          Module: {moduleName || '—'}
                        </td>
                      </tr>
                      {moduleTopics.map((topic, index) => renderTopicRow(topic, index, index + 1))}
                    </tbody>
                  );
                })}
                {currentTopics.length === 0 && (
                  <tbody><tr><td colSpan={checklistColumnCount} className="py-2.5 px-3 text-ink-3 text-[11px]">{`No ${categoryLabel.toLowerCase()} topics configured in Setup.`}</td></tr></tbody>
                )}
              </>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
