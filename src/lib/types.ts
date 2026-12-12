export const FIXED_WORKSPACE_NAME = 'Vance Studio';

export type WorkspaceMode = 'company' | 'freelancer';
export type ProjectStatus = 'active' | 'draft' | 'archived';

export type SourceType = 'text' | 'file' | 'audio' | 'video' | 'transcript';
export type SourceStatus = 'uploaded' | 'processing' | 'ready' | 'failed';

/**
 * Strictly separated requirement state fields — never merge these four concepts:
 * 1. category: extraction category ("confirmed" | "unclear" | "missing") — never implies client approval
 * 2. reviewed: human verified the extraction
 * 3. completed: work done (checkbox disabled until reviewed === true)
 * 4. clientConfirmed: client sign-off status (only "not_sent" is displayed in this build)
 */
export type RequirementCategory = 'confirmed' | 'unclear' | 'missing';
export type ClientConfirmationStatus = 'not_sent' | 'awaiting' | 'confirmed';
export type RequirementOrigin = 'ai' | 'manual';

export type ProjectStep = 'sources' | 'analysis' | 'sections' | 'document';
export type AppRoute = 'dashboard' | 'project' | 'team' | 'settings';
export type SectionsSubView = 'board' | 'checklist';

export type AnalysisStatus = 'idle' | 'analyzing' | 'completed' | 'needs_attention' | 'failed';

export interface AnalysisRunState {
  status: AnalysisStatus;
  attentionCount: number;
  errorMessage: string | null;
  lastAnalyzedAt: string | null;
  analyzedSourceIds: string[];
}

export interface SourceMeta {
  fileName?: string | null;
  fileSize?: string | null;
  duration?: string | null;
  pages?: string | null;
  channel?: string | null;
  sourceLabel?: string | null;
  errorMessage?: string | null;
}

export interface Source {
  id: string;
  projectId: string;
  type: SourceType;
  name: string;
  status: SourceStatus;
  text: string;
  meta: SourceMeta;
  createdAt: string;
  updatedAt: string;
}

export interface Section {
  id: string;
  projectId: string;
  name: string;
  order: number;
  assigneeId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Requirement {
  id: string;
  projectId: string;
  title: string;
  description: string;
  category: RequirementCategory;
  sourceId: string | null;
  location: string | null;
  quote: string | null;
  quoteVerified: boolean;
  decisionNeeded: string | null;
  questionForClient: string | null;
  sectionId: string | null; // null = Unassigned
  assigneeId: string | null;
  origin: RequirementOrigin;
  reviewed: boolean;
  completed: boolean;
  clientConfirmed: ClientConfirmationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDocument {
  id: string;
  projectId: string;
  overview: string;
  scope: string;
  timeline: string;
  budget: string;
  customNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  workspaceName: string;
  workspaceMode: WorkspaceMode;
  name: string;
  clientName: string;
  description: string;
  status: ProjectStatus;
  sourceCount: number;
  confirmedCount: number;
  unclearCount: number;
  missingCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectBundle {
  project: Project;
  sources: Source[];
  sections: Section[];
  requirements: Requirement[];
  document: ProjectDocument;
}

export interface StudioMember {
  id: string;
  name: string;
  initials: string;
  role: string;
  email: string;
  avatarBg: string;
  avatarText: string;
  isCollector: boolean;
  status: 'active' | 'invited';
  projectCount: number;
}

export const DEFAULT_STUDIO_ROLES: string[] = [
  'Owner',
  'Designer',
  'UI/UX designer',
  'Frontend developer',
  'Backend developer',
  'Full-stack developer',
  'Project manager',
];

export const VANCE_STUDIO_MEMBERS: StudioMember[] = [
  {
    id: 'mem_elena',
    name: 'Elena Vance',
    initials: 'EV',
    role: 'Owner',
    email: 'elena@vancestudio.co',
    avatarBg: '#E9F1FF',
    avatarText: '#12324E',
    isCollector: true,
    status: 'active',
    projectCount: 3,
  },
  {
    id: 'mem_priya',
    name: 'Priya Nair',
    initials: 'PN',
    role: 'Designer',
    email: 'priya@vancestudio.co',
    avatarBg: '#EBF3EE',
    avatarText: '#193625',
    isCollector: false,
    status: 'active',
    projectCount: 3,
  },
  {
    id: 'mem_daniel',
    name: 'Daniel Okoye',
    initials: 'DO',
    role: 'Frontend developer',
    email: 'daniel@vancestudio.co',
    avatarBg: '#FDF5E7',
    avatarText: '#432C00',
    isCollector: false,
    status: 'active',
    projectCount: 2,
  },
  {
    id: 'mem_samira',
    name: 'Samira Haddad',
    initials: 'SH',
    role: 'Backend developer',
    email: 'samira@vancestudio.co',
    avatarBg: '#FCEEEB',
    avatarText: '#581D0D',
    isCollector: false,
    status: 'active',
    projectCount: 2,
  },
  {
    id: 'mem_tomas',
    name: 'Tomas Reyes',
    initials: 'TR',
    role: 'Project manager',
    email: 'tomas@vancestudio.co',
    avatarBg: '#F0EEE7',
    avatarText: '#292A27',
    isCollector: false,
    status: 'invited',
    projectCount: 0,
  },
];

const LEGACY_MEMBER_ALIASES: Record<string, string> = {
  mem_maya: 'mem_priya',
  mem_david: 'mem_daniel',
  mem_sam: 'mem_samira',
};

export function getMemberById(
  memberId: string | null,
  members: StudioMember[] = VANCE_STUDIO_MEMBERS
): StudioMember | null {
  if (!memberId) return null;
  const resolvedId = LEGACY_MEMBER_ALIASES[memberId] ?? memberId;
  return members.find((m) => m.id === resolvedId) ?? null;
}

export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'CAD';
export type DateFormatOption = 'MMM D, YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';

export interface WorkspaceSettings {
  workspaceName: string;
  currency: CurrencyCode;
  dateFormat: DateFormatOption;
  defaultSections: string[];
  companyName: string;
  unresolvedLabel: string;
  footerText: string;
}

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  workspaceName: FIXED_WORKSPACE_NAME,
  currency: 'USD',
  dateFormat: 'MMM D, YYYY',
  defaultSections: ['Designer', 'Frontend', 'Backend', 'Other'],
  companyName: FIXED_WORKSPACE_NAME,
  unresolvedLabel: 'To be confirmed',
  footerText: `Prepared by ${FIXED_WORKSPACE_NAME} · Requirements specification`,
};

export interface CreateProjectInput {
  name: string;
  clientName: string;
  description: string;
  workspaceMode: WorkspaceMode;
  defaultSections?: string[];
}

export interface CreateSourceInput {
  type: SourceType;
  name: string;
  status: SourceStatus;
  text: string;
  meta: SourceMeta;
}

export interface CreateRequirementInput {
  title: string;
  description: string;
  category: RequirementCategory;
  sourceId: string | null;
  location: string | null;
  quote: string | null;
  quoteVerified: boolean;
  decisionNeeded: string | null;
  questionForClient: string | null;
  sectionId: string | null;
  assigneeId: string | null;
  origin: RequirementOrigin;
  reviewed: boolean;
  completed: boolean;
  clientConfirmed: ClientConfirmationStatus;
}

export type UpdateRequirementInput = Partial<
  Pick<
    Requirement,
    | 'title'
    | 'description'
    | 'category'
    | 'sourceId'
    | 'location'
    | 'quote'
    | 'quoteVerified'
    | 'decisionNeeded'
    | 'questionForClient'
    | 'sectionId'
    | 'assigneeId'
    | 'reviewed'
    | 'completed'
  >
>;
