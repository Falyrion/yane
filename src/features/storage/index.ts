// Where workspace data is kept: the WorkspaceStore interface, its in-memory version and
// the store of the open workspace. See workspaceStore.ts.
export { MEDIA_KINDS, PAGE_TYPES } from './workspaceStore'
export type {
  ContentSave,
  JsonValue,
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
export { activeWorkspaceStore, setActiveWorkspaceStore } from './activeStore'
