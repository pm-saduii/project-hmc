import type { ProjectChecklistCategoryId } from '../../../utils/projectChecklist';

export interface LookupSection {
  kind: 'lookup'; path: string; label: string; codeType: string; noun: string; description: string;
  /** Where the stored value is used, for "Used by" and delete protection. */
  usage: { table: string; column: string; label: string }[];
}
export interface ChecklistSection { kind: 'checklist'; path: string; label: string; category: ProjectChecklistCategoryId; description: string }
export interface TemplatesSection { kind: 'templates'; path: string; label: string; description: string }
export interface NotificationsSection { kind: 'notifications'; path: string; label: string; description: string }
export interface MethodologySection { kind: 'methodology'; path: string; label: string; mode: 'phases' | 'steps' | 'deliverables'; description: string }
export interface EffortItemsSection { kind: 'effort-items'; path: string; label: string; description: string }
export interface TeamsSection { kind: 'teams'; path: string; label: string; description: string }
export interface GoLiveSection { kind: 'golive'; path: string; label: string; description: string }
export type SettingsSection = LookupSection | ChecklistSection | TemplatesSection | MethodologySection | NotificationsSection | EffortItemsSection | TeamsSection | GoLiveSection;

export const SETTINGS_GROUPS: { title: string; sections: SettingsSection[] }[] = [
  {
    title: 'Organization',
    sections: [
      { kind: 'teams', path: 'teams', label: 'Teams',
        description: 'Main teams, their sub-teams and Team Leads. A project belongs to a team and a sub-team; a Team Lead creates and runs the projects of their team.' },
    ],
  },
  {
    title: 'Project setup',
    sections: [
      { kind: 'lookup', path: 'project-status', label: 'Project Status', codeType: 'project_status', noun: 'status',
        description: 'Stages a project moves through. The order here is the order used on the Projects page and in lists.',
        usage: [{ table: 'projects', column: 'status', label: 'project' }] },
      { kind: 'lookup', path: 'task-phases', label: 'Task Phases', codeType: 'task_phase', noun: 'phase',
        description: 'Phases a task or an effort line can belong to.',
        usage: [{ table: 'tasks', column: 'phase', label: 'task' }, { table: 'efforts', column: 'phase', label: 'effort line' }] },
      { kind: 'lookup', path: 'activity-types', label: 'Activity Types', codeType: 'activity_type', noun: 'activity type',
        description: 'Kinds of project activity recorded on the Activities page.',
        usage: [{ table: 'activities', column: 'activity_type', label: 'activity' }] },
      { kind: 'lookup', path: 'work-systems', label: 'Work Systems', codeType: 'work_system', noun: 'work system',
        description: 'Systems or modules that group the Setup and Data Migration checklists.',
        usage: [{ table: 'project_checklist_topics', column: 'work_system', label: 'checklist topic' }] },
      { kind: 'lookup', path: 'project-types', label: 'Project Types', codeType: 'project_type', noun: 'project type',
        description: 'Type of project chosen on New Project (SaaS, Outsource, Hybrid).',
        usage: [{ table: 'projects', column: 'project_type', label: 'project' }] },
      { kind: 'lookup', path: 'purchased-services', label: 'Purchased Services', codeType: 'purchased_service', noun: 'service',
        description: 'Services a customer can buy, ticked on New Project under "What the customer bought" (modules come from Work Systems).',
        usage: [] },
      { kind: 'effort-items', path: 'effort-items', label: 'Effort Items',
        description: 'Main headings and their items for the Effort tab (Budget Control lines) and the monthly Budget Control report.' },
    ],
  },
  {
    title: 'Methodology',
    sections: [
      { kind: 'methodology', path: 'methodology/phases', label: 'Phases & Gates', mode: 'phases', description: 'The phases of the implementation methodology and their gates.' },
      { kind: 'methodology', path: 'methodology/steps', label: 'Steps', mode: 'steps', description: 'The steps (activities) of each phase, with their checklist.' },
      { kind: 'methodology', path: 'methodology/deliverables', label: 'Deliverables', mode: 'deliverables', description: 'Documents each phase delivers, with their templates.' },
    ],
  },
  {
    title: 'Checklists',
    sections: [
      { kind: 'checklist', path: 'checklists/project', label: 'Project Checklist', category: 'project',
        description: 'Topics every project checks at each stage, from planning to hyper care.' },
      { kind: 'checklist', path: 'checklists/setup', label: 'Setup Checklist', category: 'setup',
        description: 'Topics checked during system setup, grouped by work system.' },
      { kind: 'checklist', path: 'checklists/data-migration', label: 'Data Migration Checklist', category: 'migrate-data',
        description: 'Topics checked when migrating customer data, grouped by work system.' },
      { kind: 'golive', path: 'checklists/go-live', label: 'Go-live Checklist',
        description: 'Checks that the system works correctly and completely before go-live. A project gets the topics for every project plus those of the modules and services the customer bought.' },
    ],
  },
  {
    title: 'Notifications',
    sections: [
      { kind: 'notifications', path: 'notifications', label: 'Notification rules', description: 'Rules, channels and the default Teams channel.' },
    ],
  },
  {
    title: 'Templates',
    sections: [
      { kind: 'templates', path: 'task-templates', label: 'Task Templates',
        description: 'Ready-made task plans a project can start from (Plan › Tasks › Replace tasks).' },
    ],
  },
];

export const ALL_SECTIONS = SETTINGS_GROUPS.flatMap((g) => g.sections.map((s) => ({ ...s, group: g.title })));
export const findSection = (path: string) => ALL_SECTIONS.find((s) => s.path === path) || null;
