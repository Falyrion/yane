// Where workspace data is kept: the WorkspaceStore interface, its in-memory and desktop
// versions, the store of the open workspace, and the sort keys that order siblings. See
// workspaceStore.ts.
export { MEDIA_KINDS, PAGE_TYPES } from './workspaceStore'
export type {
  ContentSave,
  JsonValue,
  LoadedBoard,
  MediaKind,
  NewBoard,
  NewMedia,
  NewPage,
  PageLoad,
  PageMetaPatch,
  PageRow,
  PageType,
  StoredBanner,
  StoredBoard,
  UnusedMedia,
  WorkspaceStore,
} from './workspaceStore'
export { MemoryWorkspaceStore, type MemoryWorkspaceStoreOptions } from './memoryWorkspaceStore'
export { TauriWorkspaceStore, WorkspaceStoreError } from './tauriWorkspaceStore'
export { activeWorkspaceStore, setActiveWorkspaceStore } from './activeStore'
export { compareSortKeys, isSortKey, sortKeyBetween } from './sortKey'
