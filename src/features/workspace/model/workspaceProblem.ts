import { i18n } from '@/shared/i18n'

// Why a workspace that is there couldn't be opened:
//  - 'locked':  another app instance has it open (another window, or another computer
//               on a shared folder);
//  - 'too-new': it was saved by a newer version of the app;
//  - 'failed':  its files couldn't be read, with the error.
export type WorkspaceProblem =
  | { code: 'locked' }
  | { code: 'too-new' }
  | { code: 'failed'; message: string }

// What to tell the user about `problem`, below a title naming the workspace.
export function problemMessage(problem: WorkspaceProblem): string {
  const { t } = i18n.global
  switch (problem.code) {
    case 'locked': return t('workspace.problem.locked')
    case 'too-new': return t('workspace.problem.tooNew')
    case 'failed': return t('workspace.problem.failed', { error: problem.message })
  }
}
