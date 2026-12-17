export interface Project {
  id: string;
  name: string;
  code: string;
  client: string;
  customerAbbreviation: string;
  customerId: string;
  softwareVersion: '' | 'Humatrix' | 'Workplaze';
  status: string;
  startDate: string;
  endDate: string;
  description: string;
  color: string;
  emailNotificationEnabled: boolean;
  emailNotificationMode: 'task' | 'custom';
  emailNotificationRecipients: string;
  emailNotificationTime: string;
  emailNotificationLastSentAt?: string;
  /** Customer logo as a PNG data URL ('' = none). */
  logo?: string;
  /** Main team (access) and sub-team (reference / filter). */
  teamId?: string | null;
  subTeamId?: string | null;
  /** What the customer bought (New Project). */
  purchase?: ProjectPurchase;
  /** Type of project: SaaS · Outsource · Hybrid (lookup "project_type"). */
  projectType?: string;
  /** Task template the project started from. */
  templateId?: string | null;
}

/** What the customer bought: modules (Work Systems lookup codes), services (Purchased Services lookup codes), scope. */
export interface ProjectPurchase {
  modules?: string[];
  services?: string[];
  /** Number of companies (legal entities) in scope. */
  companies?: number | null;
  employees?: number | null;
  users?: number | null;
  notes?: string;
}

export interface MasterCode {
  id: string;
  codeType: string;
  codeKey: string;
  codeValue: string;
  label: string;
  sortOrder: number;
  active: boolean;
  textColor: string;
  bgColor: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectEnvironment {
  id: string;
  projectId: string;
  environment: 'DEV' | 'QA' | 'UAT' | 'Production';
  url: string;
  username: string;
  password: string;
}

export interface ProjectProgressSnapshot {
  id: string;
  projectId: string;
  snapshotDate: string;
  baselinePercent: number;
  actualPercent: number;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface Note {
  id: string;
  title: string;
  details: string;
  startDate: string;
  endDate: string;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface TimesheetEntry {
  id: string;
  userId: string;
  workDate: string;
  projectKey: string;
  description: string;
  hours: number;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  projectId: string;
  wbs: string;
  taskName: string;
  effortManday: number;
  baselineStartDate?: string;
  baselineEndDate?: string;
  startDate: string;
  endDate: string;
  actualFinish: string;   // ← new: actual finish date
  phase?: string;
  duration: number;
  percentComplete: number;
  status: 'Todo' | 'In Progress' | 'Block/Delay' | 'Done';
  resource: string;
  relatedTask: string;
  relatedTaskType: 'FS' | 'SS' | 'FF' | 'SF';
  relatedTaskLagDays: number;
  parentId: string;
  level: number;
  sortOrder: number;
  /** Key milestone (External Status · Key Milestone Tracker). */
  isMilestone?: boolean;
  /** internal = HMC only: never shown to the customer (External Status, Weekly status, customer exports). */
  visibility?: TaskVisibility;
}
export type TaskVisibility = 'external' | 'internal';
/** Internal tasks and everything under an internal parent. */
export function internalTaskIds(tasks: Pick<Task, 'id' | 'parentId' | 'visibility'>[]): Set<string> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const out = new Set<string>();
  tasks.forEach((t) => {
    let cur: Pick<Task, 'id' | 'parentId' | 'visibility'> | undefined = t; const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) { if (cur.visibility === 'internal') { out.add(t.id); return; } seen.add(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined; }
  });
  return out;
}

export interface Member {
  id: string;
  projectId: string;
  name: string;
  thaiName: string;
  nickname: string;
  role: string;
  position: string;      // ← new
  email: string;
  tel: string;
  ext: string;
  type: 'internal' | 'client';
  notes: string;         // ← new
  signature?: string;    // PNG data URL; used for the Project Manager on reports
  /** Short code from the English first + last name (PS), unique in the project; set by the database. Task Resource stores these. */
  code?: string;
  /** Small photo (JPEG data URL) shown in the Resource cell instead of the initials. */
  photo?: string;
  /** Internal members: role in this project (access). */
  projectRole?: ProjectRole | null;
  canViewBudget?: boolean;
  canEditEffort?: boolean;
  /** Internal members picked from the team's employee list; edits there update this row. */
  employeeId?: string | null;
}

/** A person of the team's employee list (source for internal Members and user accounts). */
export interface Employee {
  id: string;
  teamId: string;
  fullName: string;
  thaiName: string;
  nickname: string;
  email: string;
  tel: string;
  position: string;
  status: 'Active' | 'Inactive';
  /** Has a sign-in account (a user with this email). */
  hasUser?: boolean;
  updatedAt?: string;
}

export interface Milestone {
  id: string;
  projectId: string;
  phase: string;
  name: string;
  percent: number;
  amount: number;
  phaseAmount: number;
  dueDate: string;
  billingDate: string;
  notes: string;
  status: 'pending' | 'billed' | 'paid';
  /** Task whose progress this milestone follows (External Status · Key Milestone Tracker). */
  taskId?: string | null;
}

export interface Effort {
  id: string;
  projectId: string;
  module: string;
  phase?: string;
  budgetAmount: number;
  budgetManday: number;
  monthly: Record<string, number>;
}

export interface TaskTemplate {
  id: string;
  templateNo: number;
  name: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskTemplateItem {
  id: string;
  templateId: string;
  wbs: string;
  parentWbs: string;
  level: number;
  sortOrder: number;
  taskName: string;
  duration: number;
  effortManday: number;
  createdAt: string;
  /** HMC · Customer · Joint (becomes the task's resource: Customer = the project's customer abbreviation). */
  resource?: string;
  isMilestone?: boolean;
  visibility?: TaskVisibility;
  /** Methodology phase this (top-level) task is — its phase gate links to the task. */
  methodologyPhaseId?: string | null;
  /** Methodology deliverable produced by this task — linked when the template is applied. */
  deliverableId?: string | null;
}

// ── Change Request ────────────────────────────────────────────────────────────
export interface ChangeRequest {
  id: string;
  projectId: string;
  crId: string;          // e.g. CR-001
  title: string;
  requestedBy: string;
  requestDate: string;
  approvedBy: string;
  approvalDate: string;
  totalManday: number;
  discount: number;
  status: 'Draft' | 'Submitted' | 'Under Review' | 'Approved' | 'Rejected' | 'Implemented' | 'Close';
  notes: string;
}

export interface CRItem {
  id: string;
  crId: string;          // FK → ChangeRequest.id
  detail: string;
  manday: number;
}

// ── Issue ─────────────────────────────────────────────────────────────────────
export interface Issue {
  id: string;
  projectId: string;
  issueDate: string;
  title: string;
  description: string;
  reportedBy: string;    // member name
  assignedTo: string;    // member name
  status: 'Open' | 'In Progress' | 'Resolved' | 'Blocked';
  resolvedDate: string;
  notes: string;
  // External Status Report
  dueDate?: string | null;
  /** S Scope · T Time · C Cost · Q Quality, e.g. "T,Q". */
  impactArea?: string;
  nextAction?: string;
  visibility?: 'External' | 'Internal';
  /** '' · Decision · Acknowledge – shown on "Items for Steering". */
  steering?: string;
  steeringAsk?: string;
}

// ── Risk ──────────────────────────────────────────────────────────────────────
export interface Risk {
  id: string;
  projectId: string;
  riskDate: string;
  title: string;
  description: string;
  probability: 'Low' | 'Medium' | 'High';
  impact: 'Low' | 'Medium' | 'High';
  mitigation: string;
  owner: string;
  status: 'Monitoring' | 'Mitigating' | 'Closed';
  dueDate?: string | null;
  impactArea?: string;
  visibility?: 'External' | 'Internal';
  steering?: string;
  steeringAsk?: string;
}

export interface Activity {
  id: string;
  projectId: string;
  activityDate: string;
  activityType: string;
  channel: 'Online' | 'Onsite' | 'Email' | 'MS Teams' | 'Line' | 'Other';
  title: string;
  description: string;
}

export interface ProjectLessonLearned {
  id: string;
  projectId: string;
  title: string;
  category: 'success' | 'challenge' | 'process' | 'technical' | 'communication' | 'vendor';
  phase: string;
  occurredAt: string;
  context: string;
  impact: string;
  rootCause: string;
  lesson: string;
  recommendation: string;
  followUp: string;
  owner: string;
  dueDate: string | null;
  status: 'Open' | 'In Progress' | 'Done';
  referenceUrl: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ViewMode = 'table' | 'split' | 'gantt' | 'kanban';
export type ProjectStatus = Project['status'];

// ── Auth ──────────────────────────────────────────────────────────────────────
/** The role a person is acting as (they may hold several and switch): Super Admin, Team Lead, Project Sponsor, Staff, Client. */
export type UserRole = 'admin' | 'team_lead' | 'sponsor' | 'member' | 'client';
/** Role in one project (internal members). */
export type ProjectRole = 'pm' | 'advisor' | 'lead' | 'member';
export interface Team { id: string; code: string; name: string; sortOrder: number; isActive: boolean }
export interface SubTeam { id: string; teamId: string; code: string; name: string; sortOrder: number; isActive: boolean }

export interface Profile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  /** Role acting as now. */
  role: UserRole;
  /** Roles held, lowest first (switch between them in the user menu). */
  roles: UserRole[];
  isSuperAdmin?: boolean;
  isSponsor?: boolean;
  /** Main team this person leads (Team Lead). */
  leadTeamId?: string | null;
  isActive?: boolean;
  /** Signed in with a password someone else set: choose a new one before using the app. */
  mustChangePassword?: boolean;
  createdAt: string;
  updatedAt: string;
}

// ── Monthly executive report (One Page) ──────────────────────────────────────
/** Same five statuses as the External Status report; off_track is shown as "Delayed". */
export type ReportStatus = 'completed' | 'on_track' | 'at_risk' | 'off_track' | 'not_started';

export interface MonthlyReport {
  id: string;
  projectId: string;
  period: string;              // 'YYYY-MM'
  state: 'draft' | 'published';
  summary: string;
  decisions: string;
  /** Customer version of the report: summary and the actions needed from the customer. */
  externalSummary?: string;
  clientActions?: string;
  overallStatus: ReportStatus | null;
  scheduleStatus: ReportStatus | null;
  budgetStatus: ReportStatus | null;
  scopeStatus: ReportStatus | null;
  paymentStatus: ReportStatus | null;
  /** Frozen report numbers and lists, set when published (MonthlyReportData). */
  snapshot: unknown | null;
  publishedAt: string | null;
  publishedBy: string | null;
  updatedAt: string;
}
