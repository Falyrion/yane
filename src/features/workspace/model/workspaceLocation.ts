import { i18n } from '@/shared/i18n'

// Why a folder is a risky place for a workspace (see src-tauri/src/location.rs): a cloud
// service syncs it, or it's on a network drive. Either can damage the workspace's
// database while the app uses it, so the app warns, but doesn't refuse.
export type LocationRisk =
  | { kind: 'cloud'; service: string }
  | { kind: 'network' }

// The warning's title: what's wrong with the folder.
export function locationRiskTitle(risk: LocationRisk): string {
  const { t } = i18n.global
  return risk.kind === 'cloud'
    ? t('workspace.location.cloudTitle', { service: risk.service })
    : t('workspace.location.networkTitle')
}

// The short form, for a toast about the workspace `name`.
export function locationRiskToast(risk: LocationRisk, name: string): string {
  const { t } = i18n.global
  return risk.kind === 'cloud'
    ? t('workspace.location.toastCloud', { name, service: risk.service })
    : t('workspace.location.toastNetwork', { name })
}
