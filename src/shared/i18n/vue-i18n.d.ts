import type { MessageSchema } from './index'

// Types `t()` from the English language file, so editors suggest its keys. It
// doesn't reject an unknown key (t() also takes any string); catching those is the
// job of a lint rule.
declare module 'vue-i18n' {
  export interface DefineLocaleMessage extends MessageSchema {}
}
