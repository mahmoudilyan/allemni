import { cleanup, render, screen } from '@testing-library/react'
import type { Locale } from '@allemni/core'
import { afterEach, describe, expect, test } from 'vitest'
import { LocaleProvider } from '../i18n/LocaleProvider'
import { StatusIcon, type Status } from './StatusIcon'

afterEach(cleanup)

const NAMES: Record<Locale, Record<Status, string>> = {
  en: { mastered: 'Mastered', learning: 'Learning', next: 'Up next', assumed: 'Known (placement)', locked: 'Later' },
  ar: { mastered: 'متقن', learning: 'قيد التعلّم', next: 'التالي', assumed: 'معروف (تحديد المستوى)', locked: 'لاحقًا' },
}

describe.each(Object.entries(NAMES) as [Locale, Record<Status, string>][])('%s', (locale, names) => {
  test.each(Object.entries(names) as [Status, string][])('%s is an image named "%s"', (status, name) => {
    render(
      <LocaleProvider locale={locale}>
        <StatusIcon status={status} />
      </LocaleProvider>,
    )
    expect(screen.getByRole('img', { name })).toBeInTheDocument()
  })
})
