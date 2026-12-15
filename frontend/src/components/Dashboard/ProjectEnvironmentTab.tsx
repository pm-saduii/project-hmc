import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, ExternalLink, Eye, EyeOff } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Project, ProjectEnvironment } from '../../types';
import { useProjectMutations } from '../../queries/projects';
import { Btn, C, Card, ConfirmModal, FormRow, Input, Modal, Select, TH, TD } from '../Common';
import { environments } from '../../queries/projectData';

interface Props { project: Project; }

const ENV_OPTIONS: Array<ProjectEnvironment['environment']> = [
  'DEV',
  'QA',
  'UAT',
  'Production',
];

const EMPTY: ProjectEnvironment[] = [];

export default function ProjectEnvironmentTab({ project }: Props) {
  const { updateProject } = useProjectMutations();
  const projectEnvironments = environments.useList(project.id).data ?? EMPTY;
  const { create: createProjectEnvironment, update: updateProjectEnvironment, remove: deleteProjectEnvironment } = environments.useMutations(project.id);

  const [modal, setModal] = useState<Partial<ProjectEnvironment> | null>(null);
  const [deleting, setDeleting] = useState<ProjectEnvironment | null>(null);
  const [version, setVersion] = useState<Project['softwareVersion']>(project.softwareVersion || '');
  const [windowWidth, setWindowWidth] = useState<number>(typeof window !== 'undefined' ? window.innerWidth : 1024);
  const isMobile = windowWidth < 768;
  const [passwordModal, setPasswordModal] = useState<ProjectEnvironment | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState('');
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setVersion(project.softwareVersion || '');
  }, [project.softwareVersion, project.id]);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const rows = useMemo(
    () => projectEnvironments
      .filter((e) => e.projectId === project.id)
      .sort((a, b) => ENV_OPTIONS.indexOf(a.environment) - ENV_OPTIONS.indexOf(b.environment)),
    [projectEnvironments, project.id]
  );

  const openUrl = (url: string) => {
    const trimmed = String(url || '').trim();
    const next = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    if (!next) {
      toast.error('URL is empty');
      return;
    }
    window.open(next, '_blank', 'noopener,noreferrer');
  };

  const todayKey = () => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = String(d.getFullYear());
    return `${dd}${mm}${yyyy}`;
  };

  const requestPasswordReveal = (row: ProjectEnvironment) => {
    setPasswordPrompt('');
    setPasswordModal(row);
  };

  const confirmPasswordReveal = () => {
    if (!passwordModal) return;
    if (passwordPrompt === todayKey()) {
      setRevealedPasswords((prev) => ({ ...prev, [passwordModal.id]: true }));
      setPasswordModal(null);
      toast.success('Password revealed');
    } else {
      toast.error('Incorrect identify password');
    }
  };

  const saveVersion = async () => {
    try {
      await updateProject(project.id, {
        softwareVersion: version,
      });
      toast.success('Version saved');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to save version';
      toast.error(msg || 'Failed to save version');
    }
  };

  const handleSaveEnvironment = async (form: Partial<ProjectEnvironment>) => {
    try {
      const payload: Partial<ProjectEnvironment> = {
        ...form,
        projectId: project.id,
      };
      if (form.id) {
        await updateProjectEnvironment(form.id, payload);
        toast.success('Environment updated');
      } else {
        await createProjectEnvironment(payload);
        toast.success('Environment created');
      }
      setModal(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to save environment';
      toast.error(msg || 'Failed to save environment');
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteProjectEnvironment(deleting.id);
      toast.success('Environment deleted');
      setDeleting(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to delete environment';
      toast.error(msg || 'Failed to delete environment');
    }
  };

  return (
    <div className="p-6 bg-page h-full overflow-y-auto">
      <Card style={{ padding: 14, marginBottom: 14 }}>
        <div className="flex items-center gap-3">
          <div className="min-w-[180px]">
            <FormRow label="Software Version">
              <Select
                value={version}
                onChange={(v) => setVersion(v as Project['softwareVersion'])}
                options={[
                  { value: '', label: '— Select Version —' },
                  { value: 'Humatrix', label: 'Humatrix' },
                  { value: 'Workplaze', label: 'Workplaze' },
                ]}
              />
            </FormRow>
          </div>
          <div className="mt-1.5">
            <Btn small onClick={saveVersion}>Save Version</Btn>
          </div>
        </div>
      </Card>

      <div className="flex justify-end mb-2.5">
        <Btn small onClick={() => setModal({ environment: 'DEV', url: '', username: '', password: '' })}>
          <Plus size={14} /> Add Environment
        </Btn>
      </div>

      <Card>
        {isMobile ? (
          <div className="grid gap-3">
            {rows.length > 0 ? rows.map((row) => {
              const revealed = Boolean(revealedPasswords[row.id]);
              return (
                <Card key={row.id} style={{ padding: 16 }}>
                  <div className="flex justify-between items-start gap-3 flex-wrap mb-3">
                    <div className="min-w-0 flex-[1_1_180px]">
                      <div className="text-[13px] font-bold text-ink mb-2">{row.environment}</div>
                      <div className="text-[13px] text-ink-2 mb-3 break-words [overflow-wrap:anywhere]">{row.url || '—'}</div>
                    </div>
                    <div className="flex gap-2 flex-wrap items-center">
                      {row.password ? (
                        <button
                          onClick={() => revealed ? setRevealedPasswords((prev) => ({ ...prev, [row.id]: false })) : requestPasswordReveal(row)}
                          className="w-[38px] h-[38px] inline-flex items-center justify-center rounded-[10px] bg-white cursor-pointer text-ink-2" style={{ border: '1px solid '+C.border }}
                          aria-label={revealed ? 'Hide password' : 'Reveal password'}>
                          {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      ) : null}
                      <button
                        onClick={() => openUrl(row.url)}
                        className="inline-flex items-center gap-1.5 py-2 px-3 rounded-[10px] border border-line bg-brand-light text-brand" style={{ cursor: row.url?.trim() ? 'pointer' : 'not-allowed', opacity: row.url?.trim() ? 1 : 0.6 }}
                        disabled={!row.url?.trim()}>
                        <ExternalLink size={14} /> Open
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-[1fr_1fr] gap-3 mb-3.5 text-ink-2 text-[13px]">
                    <div>
                      <div className="font-bold mb-1.5">User</div>
                      <div>{row.username || '—'}</div>
                    </div>
                    <div>
                      <div className="font-bold mb-1.5">Password</div>
                      <div>{row.password ? (revealed ? row.password : '••••••••') : '—'}</div>
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end flex-wrap">
                    <button
                      onClick={() => setModal(row)}
                      className="w-10 h-10 inline-flex items-center justify-center rounded-[10px] bg-brand-light text-brand cursor-pointer" style={{ border: '1px solid '+C.primary }}
                      aria-label="Edit environment">
                      <Pencil size={16} />
                    </button>
                    <button
                      onClick={() => setDeleting(row)}
                      className="w-10 h-10 inline-flex items-center justify-center rounded-[10px] bg-red-100 text-red-500 cursor-pointer" style={{ border: '1px solid '+C.red }}
                      aria-label="Delete environment">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </Card>
              );
            }) : (
              <div className="p-7 text-center text-ink-3">No environment URLs yet.</div>
            )}
          </div>
        ) : (
          <table className="w-full" style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr className="bg-page">
                {['Env', 'URL', 'User', 'Password', 'Open', ''].map((h) => (
                  <th key={h} style={TH}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const revealed = Boolean(revealedPasswords[row.id]);
                return (
                  <tr key={row.id} style={{ background: i % 2 === 0 ? C.white : C.bg }}>
                    <td className="font-bold" style={{ ...TD }}>{row.environment}</td>
                    <td className="text-ink-2 max-w-[280px] overflow-hidden text-ellipsis whitespace-nowrap" style={{ ...TD }}>{row.url || '—'}</td>
                    <td style={TD}>{row.username || '—'}</td>
                    <td className="flex items-center gap-2" style={{ ...TD }}>
                      <span>{row.password ? (revealed ? row.password : '••••••••') : '—'}</span>
                      {row.password ? (
                        <button
                          onClick={() => revealed ? setRevealedPasswords((prev) => ({ ...prev, [row.id]: false })) : requestPasswordReveal(row)}
                          className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white text-ink-2 cursor-pointer" style={{ border: '1px solid '+C.border }}>
                          {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      ) : null}
                    </td>
                    <td style={TD}>
                      <Btn variant="outline" small onClick={() => openUrl(row.url)} disabled={!row.url?.trim()}>
                        <ExternalLink size={12} /> Open URL
                      </Btn>
                    </td>
                    <td style={TD}>
                      <div className="flex gap-1.5">
                        <button onClick={() => setModal(row)} className="bg-brand-light border-0 rounded-md py-1 px-2.5 text-brand cursor-pointer"><Pencil size={11} /></button>
                        <button onClick={() => setDeleting(row)} className="bg-red-100 border-0 rounded-md py-1 px-2.5 text-red-500 cursor-pointer"><Trash2 size={11} /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      {modal !== null && (
        <EnvironmentModal data={modal} onClose={() => setModal(null)} onSave={handleSaveEnvironment} />
      )}
      {deleting && (
        <ConfirmModal
          message={`Delete ${deleting.environment} environment?`}
          onConfirm={handleDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
      {passwordModal && (
        <Modal title="Reveal Environment Password" onClose={() => setPasswordModal(null)} width={520}>
          <div className="grid gap-3">
            <div className="text-ink-2 leading-normal">
              Enter the verification code to reveal the stored environment password.
            </div>
            <FormRow label="Verification Code" required>
              <Input
                type="password"
                value={passwordPrompt}
                onChange={(v) => setPasswordPrompt(v)}
                placeholder="Verification code"
              />
            </FormRow>
            <div className="flex gap-2.5 justify-end">
              <Btn variant="ghost" onClick={() => setPasswordModal(null)}>Cancel</Btn>
              <Btn onClick={confirmPasswordReveal}>Reveal Password</Btn>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function EnvironmentModal({ data, onClose, onSave }: {
  data: Partial<ProjectEnvironment>;
  onClose: () => void;
  onSave: (f: Partial<ProjectEnvironment>) => void;
}) {
  const [form, setForm] = useState<Partial<ProjectEnvironment>>({
    environment: 'DEV',
    url: '',
    username: '',
    password: '',
    ...data,
  });

  const up = (k: keyof ProjectEnvironment, v: string) => setForm((p) => ({ ...p, [k]: v }));

  return (
    <Modal title={form.id ? 'Edit Environment URL' : 'Add Environment URL'} onClose={onClose} width={520}>
      <div className="grid grid-cols-[1fr] gap-2">
        <FormRow label="Environment" required>
          <Select
            value={form.environment ?? 'DEV'}
            onChange={(v) => up('environment', v)}
            options={ENV_OPTIONS.map((e) => ({ value: e, label: e }))}
          />
        </FormRow>
        <FormRow label="URL" required>
          <Input value={form.url ?? ''} onChange={(v) => up('url', v)} placeholder="https://example.com" />
        </FormRow>
        <div className="grid grid-cols-[1fr_1fr] gap-3">
          <FormRow label="User"><Input value={form.username ?? ''} onChange={(v) => up('username', v)} placeholder="Username" /></FormRow>
          <FormRow label="Password"><Input value={form.password ?? ''} onChange={(v) => up('password', v)} placeholder="Password" /></FormRow>
        </div>
      </div>
      <div className="flex gap-2.5 justify-end mt-2">
        <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        <Btn onClick={() => {
          if (!form.url?.trim()) {
            toast.error('URL is required');
            return;
          }
          onSave(form);
        }}>Save</Btn>
      </div>
    </Modal>
  );
}
