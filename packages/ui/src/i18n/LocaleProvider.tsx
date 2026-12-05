import type { Locale } from '@allemni/core'
import { useLayoutEffect, useMemo, type ReactNode } from 'react'
import { IntlProvider } from 'use-intl'
import { dirFor, intlTag } from './locale'
import { loadMessages } from './messages'

export function LocaleProvider(props: { locale: Locale; timeZone?: string; children: ReactNode }) {
  const { locale } = props
  const messages = useMemo(() => loadMessages(locale), [locale])
  const timeZone = props.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone

  useLayoutEffect(() => {
    document.documentElement.lang = locale
    document.documentElement.dir = dirFor(locale)
  }, [locale])

  // Children are not keyed on locale: switching language must not remount screens.
  return (
    <IntlProvider locale={intlTag(locale)} messages={messages} timeZone={timeZone}>
      {props.children}
    </IntlProvider>
  )
}
