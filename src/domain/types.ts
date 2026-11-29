export const PRIORITIES = ['critica', 'alta', 'media', 'baja'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ['backlog', 'en_progreso', 'revision', 'completada'] as const;
export type TaskStatus = (typeof STATUSES)[number];

export const FIBONACCI = [1, 2, 3, 5, 8, 13] as const;

export const CAPABILITIES = [
  'can_claim_tasks',
  'can_submit_evidence',
  'can_review_tasks',
  'can_approve_dod',
  'can_record_adr',
  'can_facilitate_sprint',
  'can_forge_agents',
  'can_audit_compliance',
  'can_orchestrate',
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export interface HandoffContract {
  from_role: string;
  to_role: string | null;
  completed: string;
  remaining: string;
  files_touched: string[];
  contracts_changed: string[];
  commands_verified: string[];
  open_risks: string[];
  handed_off_at: string;
}

export interface TaskPlan {
  status: 'pending' | 'approved' | 'changes_requested';
  submitted_by: string;
  submitted_at: string;
  summary: string;
  steps: string[];
  files_to_touch: string[];
  risks: string[];
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
}

export interface GitMeta {
  branch?: string;
  worktree_path?: string;
  pr_url?: string;
  issue_url?: string;
  issue_number?: number;
  commit_sha?: string;
  updated_at?: string;
}

export interface FileLease {
  task_id: string;
  role_key: string;
  file_path: string;
  branch: string | null;
  worktree_path: string | null;
  expires_at: string;
}

export interface StandardSummary {
  id: string;
  title: string;
  frameworks: string[];
  roles: string[];
  when_to_use: string;
  when_not_to_use: string;
}

export interface StandardDetail extends StandardSummary {
  content: string;
}

export class DomainError extends Error {
  constructor(message: string, public readonly statusCode: number = 400, public readonly extra?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainError';
  }
}
