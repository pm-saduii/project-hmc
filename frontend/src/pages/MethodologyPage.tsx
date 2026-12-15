import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckSquare, FileDown, Lock, PenLine, Repeat } from 'lucide-react';
import { Btn, C } from '../components/Common';
import { FormModal } from '../components/Admin/AdminUi';
import { useStore } from '../store';
import { currentPhase, hasGate, methodologyApi, type MethodStep, type Methodology, type Owner, type PhaseGate } from '../services/methodology';
import { isClosedStatus, isHyperCareStatus } from '../utils/projectHealth';
import { projectPath } from '../utils/projectRoutes';
import MethodBoard, { OWNER_COLOR } from '../components/Methodology/MethodBoard';

const F = 'Poppins, sans-serif';
const CADENCE: { when: string; what: string; note: string; hot?: boolean }[] = [
  { when: 'Every Friday', what: 'External Status', note: 'To the customer · PowerPoint' },
  { when: 'Weekly', what: 'Internal Status', note: 'Team only · with billing' },
  { when: '≤ 2 working days', what: 'Minutes of Meeting', note: 'After each meeting' },
  { when: 'Monthly · by the 5th', what: 'Budget Control', note: 'PM → Project Advisor', hot: true },
  { when: 'Ongoing', what: 'RAIDD log', note: 'Risks · actions · issues · decisions' },
  { when: 'When scope changes', what: 'Change Request', note: 'CR form v1.4' },
  { when: 'Monthly', what: 'Steering Committee', note: 'Status · decisions · risks' },
];

/** /methodology — the company implementation protocol on one board: phases → steps → deliverables → gates. */
export default function MethodologyPage() {
  const navigate = useNavigate();
  const projects = useStore((s) => s.projects);
  const masterCodes = useStore((s) => s.masterCodes);
  const [method, setMethod] = React.useState<Methodology | null>(null);
  const [gates, setGates] = React.useState<PhaseGate[]>([]);
  const [error, setError] = React.useState('');
  const [step, setStep] = React.useState<MethodStep | null>(null);

  React.useEffect(() => {
    methodologyApi.load().then(setMethod).catch((e) => setError(e instanceof Error ? e.message : 'Unable to load'));
    methodologyApi.allGates().then(setGates).catch(() => undefined);
  }, []);

  if (error) {
    return <div className="p-8 text-[13px] text-red-500 font-sans">{/relation|schema cache/i.test(error) ? 'The methodology is not set up yet: run the migration 2026-11-27-methodology-and-budget-control.sql.' : error}</div>;
  }
  if (!method) return <div className="p-8 text-[13px] text-ink-2 font-sans">Loading…</div>;

  const phases = method.phases.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const stepsOf = (phaseId: string) => method.steps.filter((s) => s.phaseId === phaseId).sort((a, b) => a.sortOrder - b.sortOrder);
  const delsOf = (stepId: string) => method.deliverables.filter((d) => d.active && d.stepId === stepId).sort((a, b) => a.sortOrder - b.sortOrder);
  // Which running projects are in which phase (first phase whose gate is not passed).
  const label = (status: string) => masterCodes.find((c) => c.codeType === 'project_status' && c.codeValue === status)?.label || '';
  const running = projects.filter((p) => !isClosedStatus(p.status, label(p.status)) && !isHyperCareStatus(p.status, label(p.status)));
  const projectsIn = (phaseId: string) => running.filter((p) => currentPhase(phases, gates.filter((g) => g.projectId === p.id))?.id === phaseId);

  return (
    <div className="h-full overflow-y-auto py-6 px-8 box-border flex flex-col gap-[18px] font-sans text-ink">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="mt-0 mx-0 mb-1 text-[20px] font-extrabold">Methodology</h1>
          <p className="m-0 text-[13px] text-ink-2">Project management methodology for every project. Click a step for its checklist and templates.</p>
        </div>
        <div className="flex gap-3.5 flex-wrap text-[11px] text-ink-2">
          {(Object.keys(OWNER_COLOR) as Owner[]).map((o) => (
            <span key={o} className="inline-flex items-center gap-[5px]"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: OWNER_COLOR[o] }} />{o === 'HMC' ? 'HMC leads' : o === 'Client' ? 'Client leads' : 'Joint'}</span>
          ))}
          <span className="inline-flex items-center gap-[5px]"><PenLine size={11} />Sign-off</span>
        </div>
      </div>

      <section className="bg-white border border-line rounded-2xl pt-1.5 px-1.5 pb-1">
        <MethodBoard
          phases={phases}
          stepsOf={stepsOf}
          deliverablesOf={(phaseId) => method.deliverables.filter((d) => d.active && d.phaseId === phaseId).sort((a, b) => a.sortOrder - b.sortOrder)}
          onStep={setStep}
          onDeliverable={(d) => { const st = method.steps.find((x) => x.id === d.stepId); if (st) setStep(st); }}
          deliverableTone={(d) => ({ bg: d.requiresSignoff ? '#ECFDF5' : C.bg, fg: d.requiresSignoff ? '#047857' : C.text2, title: `${d.name}${d.format ? ` · ${d.format}` : ''}`,
            after: d.requiresSignoff ? <PenLine size={10} /> : null })}
          phaseExtra={(p) => {
            const inPhase = projectsIn(p.id);
            return inPhase.length ? (
              <div className="flex flex-wrap justify-center gap-1">
                {inPhase.map((x) => (
                  <button key={x.id} type="button" title={`${x.name} — open its methodology`} onClick={() => navigate(projectPath(x.id, 'checklists'))}
                    className="border-0 cursor-pointer font-sans text-[11px] font-bold py-0.5 px-2 rounded-full bg-[#FFEDD5] text-[#9A3412]">
                    {x.customerAbbreviation || x.code}
                  </button>
                ))}
              </div>
            ) : <span className="text-[11px] text-ink-3 min-h-5">{p.description}</span>;
          }}
          phaseFooter={(p) => hasGate(p) ? (
            <div className="flex gap-2 items-start py-2 px-2.5 rounded-[10px] bg-[#FFFBEB] border border-[#FCD34D] border-dashed">
              <span aria-hidden="true" className="w-[9px] h-[9px] mt-[3px] bg-[#D97706] shrink-0" style={{ transform: 'rotate(45deg)' }} />
              <span className="text-[11px] text-[#78350F] leading-normal"><strong>Gate</strong> · {p.gate}</span>
            </div>
          ) : null}
        />
      </section>

      <section className="bg-white border border-line rounded-2xl overflow-hidden">
        <div className="flex items-center gap-2 py-2.5 px-4 bg-[#1E1B4B] text-[#FFFFFF] text-[13px] font-bold">
          <Repeat size={15} aria-hidden="true" />Reporting & governance — through every phase
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,_minmax(150px,_1fr))]">
          {CADENCE.map((c) => (
            <div key={c.what} className="py-3 px-3.5 border-r border-r-line border-t border-t-line" style={{ background: c.hot ? '#FFFBEB' : C.white }}>
              <div className="text-[13px] font-bold text-ink">{c.what}</div>
              <div className="text-[11px] text-ink-2 mt-0.5 mx-0 mb-1.5">{c.note}</div>
              <span className="text-[11px] font-bold py-px px-2 rounded-full text-[#FFFFFF]" style={{ background: c.hot ? '#DC2626' : '#0A3F68' }}>{c.when}</span>
            </div>
          ))}
        </div>
      </section>

      {step && (() => {
        const phase = phases.find((p) => p.id === step.phaseId);
        const dels = delsOf(step.id);
        return (
          <FormModal title={step.name} subtitle={`${phase?.name || ''} · led by ${step.owner === 'Joint' ? 'HMC and the client' : step.owner}`} onClose={() => setStep(null)} width={640}
            footer={<><span className="ml-auto" /><Btn variant="ghost" onClick={() => setStep(null)}>Close</Btn></>}>
            <div className="text-[13px] text-ink py-2.5 px-3 rounded-[10px] bg-page">{step.objective}</div>
            {step.activities.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="text-[11px] font-bold text-ink-2">CHECKLIST</div>
                {step.activities.map((a, k) => (
                  <div key={k} className="flex gap-2 items-start text-[13px]"><CheckSquare size={15} color={C.primary} className="mt-0.5 shrink-0" />{a}</div>
                ))}
              </div>
            )}
            {dels.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="text-[11px] font-bold text-ink-2">DELIVERABLES</div>
                {dels.map((d) => (
                  <div key={d.id} className="flex items-center gap-2 py-2 px-2.5 rounded-[10px] border border-line">
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-semibold">{d.name}</span>
                      <span className="flex gap-2 text-[11px] text-ink-3 flex-wrap">
                        {d.format}
                        {d.requiresSignoff && <span className="inline-flex items-center gap-[3px] text-[#047857] font-semibold"><PenLine size={10} />Sign-off</span>}
                        {d.internalOnly && <span className="inline-flex items-center gap-[3px] font-semibold"><Lock size={10} />Internal</span>}
                      </span>
                    </span>
                    {d.templateUrl
                      ? <a href={d.templateUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-semibold text-brand no-underline"><FileDown size={14} />Template</a>
                      : <span className="text-[11px] text-ink-3">No template yet</span>}
                  </div>
                ))}
              </div>
            )}
            {phase && hasGate(phase) && (
              <div className="flex gap-2 items-start py-2.5 px-3 rounded-[10px] bg-[#FFFBEB] border border-[#FCD34D] border-dashed text-[13px] text-[#78350F]">
                <span aria-hidden="true" className="w-2.5 h-2.5 mt-1 bg-[#D97706] shrink-0" style={{ transform: 'rotate(45deg)' }} />
                <span><strong>Phase gate</strong> · {phase.gate}</span>
              </div>
            )}
          </FormModal>
        );
      })()}
    </div>
  );
}
