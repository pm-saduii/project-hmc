import React, { useState } from 'react';
import { ChevronDown, ChevronsDown, ChevronsUp, Download, Lock, Plus, SlidersHorizontal, Sparkles, Unlock, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { Btn, C, Modal } from '../Common';
import { ZOOM_LEVELS } from '../Gantt/GanttChart';
import type { Task, ViewMode } from '../../types';
import SuggestMilestonesModal from './SuggestMilestonesModal';
import type { TaskPdfOptions } from './taskExports';

/** Toolbar of the Tasks tab: view switch, expand / collapse, Gantt zoom, baseline, export / import, columns, suggest dates, add. */
export default function TasksToolbar({
  projectId, projectTasks, view, viewModes, onViewChange, onExpandAll, onCollapseAll, zoomIndex, onZoomChange, extraActions,
  importInputRef, onImportFile, importing, onImport, savingBaseline, hasSavedBaseline, onSaveBaseline, confirmResave, onCancelResave, onConfirmResave,
  onExportXlsx, onExportPdf, onExportPlanVsBaselineXlsx, onOpenColumns, isSuggestionLocked, onToggleSuggestionLock, onSuggestDates, onAddTask,
}: {
  projectId: string; projectTasks: Task[];
  view: ViewMode; viewModes: ViewMode[]; onViewChange: (view: ViewMode) => void;
  onExpandAll: () => void; onCollapseAll: () => void;
  zoomIndex: number; onZoomChange: (index: number) => void;
  extraActions?: React.ReactNode;
  importInputRef: React.RefObject<HTMLInputElement>; onImportFile: (e: React.ChangeEvent<HTMLInputElement>) => void; importing: boolean; onImport: () => void;
  savingBaseline: boolean; hasSavedBaseline: boolean; onSaveBaseline: () => void;
  confirmResave: boolean; onCancelResave: () => void; onConfirmResave: () => void;
  onExportXlsx: () => void; onExportPdf: (opts?: TaskPdfOptions) => void; onExportPlanVsBaselineXlsx: () => void;
  onOpenColumns: () => void;
  isSuggestionLocked: boolean; onToggleSuggestionLock: () => void; onSuggestDates: () => void;
  onAddTask: () => void;
}) {
  const [buttonFocus, setButtonFocus] = useState<'expand' | 'collapse' | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [suggestingMilestones, setSuggestingMilestones] = useState(false);
  return (
      <div className="flex items-center justify-between py-2 px-4 border-b border-b-line shrink-0 bg-white">
        <div className="flex gap-2 items-center">
          <div className="flex gap-[3px] bg-page rounded-lg p-[3px]">
            {viewModes.map(m => (
              <button key={m} onClick={()=>onViewChange(m)}
                className="py-[5px] px-3 rounded-md border-0 cursor-pointer text-[13px] font-semibold font-sans" style={{ background:view===m?C.white:C.bg, color:view===m?C.primary:C.text2, boxShadow:view===m?C.shadow:'none', transition:'all 0.15s' }}>
                {m==='table' ? '☰ Table' : m==='split' ? '⊟ Split' : m==='gantt' ? '▦ Gantt' : '▦ Kanban'}
              </button>
            ))}
          </div>
          <div className="flex gap-2 ml-2 items-center">
            <button onClick={onExpandAll} title="Expand All" onFocus={() => setButtonFocus('expand')} onBlur={() => setButtonFocus(null)}
              className="w-[30px] h-[30px] inline-flex items-center justify-center rounded-md cursor-pointer outline-none" style={{ border:'1px solid transparent', background: buttonFocus === 'expand' ? C.primary : C.primaryBg, color: buttonFocus === 'expand' ? C.white : C.primary }}>
              <ChevronsDown size={15} />
            </button>
            <button onClick={onCollapseAll} title="Collapse All" onFocus={() => setButtonFocus('collapse')} onBlur={() => setButtonFocus(null)}
              className="w-[30px] h-[30px] inline-flex items-center justify-center rounded-md cursor-pointer outline-none" style={{ border:'1px solid transparent', background: buttonFocus === 'collapse' ? C.text : C.bg, color: buttonFocus === 'collapse' ? C.white : C.text2 }}>
              <ChevronsUp size={15} />
            </button>
          </div>
          {/* Zoom controls (visible when Gantt is showing) */}
          {(view==='split'||view==='gantt') && (
            <div className="flex gap-1 items-center ml-2">
              <button onClick={()=>onZoomChange(Math.max(0, zoomIndex-1))}
                disabled={zoomIndex===0}
                className="bg-white border border-line rounded-md py-1 px-[7px] flex items-center gap-[3px] text-[11px] text-ink-2 font-sans" style={{ cursor:zoomIndex===0?'not-allowed':'pointer', opacity:zoomIndex===0?0.4:1 }}
                title="Zoom out">
                <ZoomOut size={13} />
              </button>
              <span className="text-[11px] font-semibold text-brand min-w-14 text-center font-sans">
                {ZOOM_LEVELS[zoomIndex].name}
              </span>
              <button onClick={()=>onZoomChange(Math.min(ZOOM_LEVELS.length-1, zoomIndex+1))}
                disabled={zoomIndex===ZOOM_LEVELS.length-1}
                className="bg-white border border-line rounded-md py-1 px-[7px] flex items-center gap-[3px] text-[11px] text-ink-2 font-sans" style={{ cursor:zoomIndex===ZOOM_LEVELS.length-1?'not-allowed':'pointer', opacity:zoomIndex===ZOOM_LEVELS.length-1?0.4:1 }}
                title="Zoom in">
                <ZoomIn size={13} />
              </button>
            </div>
          )}
        </div>
        <div className="flex gap-2 relative">
          {extraActions}
          <input ref={importInputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={onImportFile} />
          <Btn
            small
            variant="ghost"
            onClick={onSaveBaseline}
            disabled={savingBaseline || !projectTasks.length}
            title={hasSavedBaseline ? 'Replace the baseline with the current plan dates' : 'Save the current plan as the baseline'}
          >
            {savingBaseline ? 'Saving…' : hasSavedBaseline ? 'Re-save Baseline' : 'Save Baseline'}
          </Btn>
          <Btn small variant="ghost" onClick={() => setSuggestingMilestones(true)} disabled={!projectTasks.length}
            title="Suggest which tasks are key milestones (External Status report)">◆ Suggest milestones</Btn>
          {suggestingMilestones && <SuggestMilestonesModal projectId={projectId} tasks={projectTasks} onClose={() => setSuggestingMilestones(false)} />}
          {confirmResave && (
            <Modal title="Re-save baseline" onClose={onCancelResave} width={440}>
              <p className="text-[13px] text-ink-2 mt-0 mx-0 mb-5 leading-[1.6]">
                The baseline of every task is replaced with its current start and end dates. Plan-vs-baseline comparisons then start again from today's plan.
              </p>
              <div className="flex gap-2.5 justify-end">
                <Btn variant="ghost" onClick={onCancelResave}>Cancel</Btn>
                <Btn onClick={onConfirmResave}>Re-save baseline</Btn>
              </div>
            </Modal>
          )}
          <div className="relative">
            <Btn variant="ghost" small onClick={()=>setShowExport(v=>!v)} title="Export">
              <Download size={13} /> <ChevronDown size={11} />
            </Btn>
            {showExport && (
              <div className="absolute right-0 top-[110%] bg-white border border-line rounded-[10px] shadow-[0_4px_16px_rgba(0,0,0,0.10)] z-[50] min-w-[160px] overflow-hidden">
                {[
                  ['📊 Excel Template (.xlsx)', onExportXlsx],
                  ['📄 PDF + Gantt', () => onExportPdf()],
                  ['📄 PDF + Gantt · Customer version (no internal tasks)', () => onExportPdf({ customer: true, fileName: `tasks-customer-${projectId}.pdf`, successMessage: 'Exported customer PDF (internal tasks left out)' })],
                  ['📄 Export Plan vs Baseline', () => onExportPdf({ includeBaselineColumns: true, fileName: `tasks-plan-vs-baseline-${projectId}.pdf`, successMessage: 'Exported Plan vs Baseline PDF' })],
                  ['📗 Export Plan vs Baseline (.xlsx)', onExportPlanVsBaselineXlsx],
                  ['📥 Import Overwrite (.xlsx)', onImport],
                ].map(([label, fn]) => (
                  <button key={label as string} onClick={() => { setShowExport(false); (fn as () => void)(); }}
                    className="block w-full py-2.5 px-4 text-left border-0 cursor-pointer text-[13px] text-ink font-sans" style={{ background:'none' }}
                    onMouseEnter={e=>e.currentTarget.style.background=C.bg}
                    onMouseLeave={e=>e.currentTarget.style.background='none'}>
                    {label as string}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Btn small variant="ghost" onClick={onOpenColumns} title="Show/Hide Columns">
            <SlidersHorizontal size={13} />
          </Btn>
          <Btn small onClick={onImport} title={importing ? 'Importing' : 'Import Excel'} style={{ opacity: importing ? 0.7 : 1 }}><Upload size={13} /></Btn>
          <Btn small variant="ghost" onClick={onToggleSuggestionLock} title={isSuggestionLocked ? 'Unlock Suggestion' : 'Lock Suggestion'}>
            {isSuggestionLocked ? <Lock size={13} /> : <Unlock size={13} />}
          </Btn>
          <Btn small onClick={onSuggestDates} disabled={isSuggestionLocked} title="Suggest Dates"><Sparkles size={13} /></Btn>
          <Btn small onClick={onAddTask} title="Add Task"><Plus size={13} /></Btn>
        </div>
      </div>
  );
}
