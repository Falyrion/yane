// Where workspace data is kept: the WorkspaceStore interface, its in-memory and desktop
// versions, the store of the open workspace, writes that don't hold anyone up, and the sort
// keys that order siblings. See workspaceStore.ts.
export { MEDIA_KINDS, PAGE_TYPES } from './workspaceStore'
export type {
  ContentSave,
  Favourite,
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
  SearchHit,
  StoredBanner,
  StoredBoard,
  TextPart,
  WorkspaceStore,
} from './workspaceStore'
export { MemoryWorkspaceStore, type MemoryWorkspaceStoreOptions } from './memoryWorkspaceStore'
export { TauriWorkspaceStore, WorkspaceStoreError } from './tauriWorkspaceStore'
export { activeWorkspaceStore, setActiveWorkspaceStore } from './activeStore'
export { splitMediaName } from './mediaName'
export { settleBackgroundWrites, writeInBackground } from './backgroundWrites'
export { compareSortKeys, sortKeyBetween } from './sortKey'
