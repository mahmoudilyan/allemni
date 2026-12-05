import type { Locale } from '@allemni/core'

export const NAMESPACES = ['common', 'welcome', 'onboarding', 'today', 'learning', 'session', 'roadmap', 'progress', 'settings', 'phone', 'library', 'talk', 'watch', 'gurus'] as const
export type Namespace = (typeof NAMESPACES)[number]
export type Messages = Record<Namespace, Record<string, unknown>>

const files = import.meta.glob<Record<string, unknown>>('../../messages/*/*.json', {
  eager: true,
  import: 'default',
})

// A namespace whose file does not exist yet loads as empty; check:locales keeps locales in parity.
export function loadMessages(locale: Locale): Messages {
  const messages = {} as Messages
  for (const ns of NAMESPACES) {
    messages[ns] = files[`../../messages/${locale}/${ns}.json`] ?? {}
  }
  return messages
}
