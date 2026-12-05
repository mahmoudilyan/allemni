import { LOCALES, type Locale } from '@allemni/core'
import { useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { LanguageSwitch } from '../../app/Sidebar'
import { isLocale, LOCALE_ENDONYMS } from '../../i18n/locale'
import { Field, Select, Stack } from '../../primitives'
import { SaveStatus, useSaveUser, useUser } from './Settings'

type Scope = 'ui' | 'explanation'

export function LanguageSection() {
  const t = useTranslations('settings')
  const api = useApi()
  const user = useUser()
  const { save, state } = useSaveUser()
  // Open from the start when the two languages already differ, so the split is never hidden.
  const [open, setOpen] = useState(user.uiLocale !== user.explanationLocale)

  function choose(scope: Scope, value: string) {
    if (isLocale(value)) void save(() => api.setLocale({ locale: value, scope }))
  }

  const selects: { scope: Scope; label: string; description?: string; value: Locale }[] = [
    { scope: 'ui', label: t('language.interface'), value: user.uiLocale },
    {
      scope: 'explanation',
      label: t('language.explanations'),
      description: t('language.explanationsHint'),
      value: user.explanationLocale,
    },
  ]

  return (
    <Stack gap="md">
      {/* A flex column stretches its children; the switch keeps its own width. */}
      <div className="self-start">
        <LanguageSwitch />
      </div>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer py-2 text-sm font-medium text-accent">{t('language.advanced')}</summary>
        <Stack gap="md" className="pt-2">
          {selects.map((s) => (
            <Field key={s.scope} label={s.label} description={s.description}>
              {(control) => (
                <Select {...control} value={s.value} onChange={(e) => choose(s.scope, e.currentTarget.value)}>
                  {LOCALES.map((l) => (
                    <option key={l} value={l} lang={l}>
                      {LOCALE_ENDONYMS[l]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ))}
          <SaveStatus state={state} />
        </Stack>
      </details>
    </Stack>
  )
}
