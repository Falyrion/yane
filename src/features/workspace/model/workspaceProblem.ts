import { i18n } from '@/shared/i18n'

// Why a workspace that is there couldn't be opened:
//  - 'locked':  another app instance has it open (another window, or another computer
//               on a shared folder);
//  - 'too-new': it was saved by a newer version of the app;
//  - 'damaged': its database is damaged, with the newest backup that can take its place,
//               if there is one;
//  - 'failed':  its files couldn't be read, with the error.
export type WorkspaceProblem =
  | { code: 'locked' }
  | { code: 'too-new' }
  | { code: 'damaged'; backup: WorkspaceBackup | null }
  | { code: 'failed'; message: string }

// One of the copies of a workspace's database the app makes each day, in .yane/backups.
// `createdAt`: when it was made, Unix milliseconds.
export interface WorkspaceBackup {
  name: string
  createdAt: number
}

// The backup in a command's error, or null when there is none or it isn't one.
export function parseBackup(value: unknown): WorkspaceBackup | null {
  const backup = value as { name?: unknown; createdAt?: unknown } | null
  if (typeof backup?.name !== 'string' || typeof backup.createdAt !== 'number') return null
  return { name: backup.name, createdAt: backup.createdAt }
}

// When `backup` was made, as the user's language writes a date and time.
export function backupDate(backup: WorkspaceBackup): string {
  return new Date(backup.createdAt).toLocaleString(i18n.global.locale.value, { dateStyle: 'medium', timeStyle: 'short' })
}

// What to tell the user about `problem`, below a title naming the workspace.
export function problemMessage(problem: WorkspaceProblem): string {
  const { t } = i18n.global
  switch (problem.code) {
    case 'locked': return t('workspace.problem.locked')
    case 'too-new': return t('workspace.problem.tooNew')
    case 'damaged': return problem.backup
      ? t('workspace.problem.damaged', { date: backupDate(problem.backup) })
      : t('workspace.problem.damagedNoBackup')
    case 'failed': return t('workspace.problem.failed', { error: problem.message })
  }
}
