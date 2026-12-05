import { defaultWeekStart, WEEK_STARTS, type WeekStart } from '@allemni/core'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Field, Select } from '../../primitives'
import { weekdayName } from '../today/weekdays'
import { SaveStatus, useSaveUser, useUser } from './Settings'

const TIME_ZONES = Intl.supportedValuesOf('timeZone')

// IANA ids read better with spaces: "America/New York".
const zoneLabel = (zone: string) => zone.replaceAll('_', ' ')

const FIRST_DAY = { mon: 0, sat: 5, sun: 6 } as const satisfies Record<WeekStart, number>
const AUTO = 'auto'
const isWeekStart = (value: string): value is WeekStart => WEEK_STARTS.some((s) => s === value)

export function TimeSection() {
  const t = useTranslations('settings')
  const api = useApi()
  const user = useUser()
  const { save, state } = useSaveUser()
  const zones = [user.timeZone, ...TIME_ZONES.filter((z) => z !== user.timeZone)]

  return (
    <>
      <Field label={t('time.timeZone')} description={t('time.timeZoneHint')}>
        {(control) => (
          <Select
            {...control}
            value={user.timeZone}
            onChange={(e) => {
              const timeZone = e.currentTarget.value
              void save(() => api.updateSettings({ timeZone }))
            }}
          >
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {zoneLabel(zone)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t('time.weekStart')} description={t('time.weekStartHint')}>
        {(control) => (
          <Select
            {...control}
            value={user.weekStartSetting ?? AUTO}
            onChange={(e) => {
              const value = e.currentTarget.value
              const weekStart = isWeekStart(value) ? value : null
              void save(() => api.updateSettings({ weekStart }))
            }}
          >
            <option value={AUTO}>{t('time.weekStartAuto', { day: weekdayName(user.uiLocale, FIRST_DAY[defaultWeekStart(user.uiLocale)], 'long') })}</option>
            {WEEK_STARTS.map((start) => (
              <option key={start} value={start}>
                {weekdayName(user.uiLocale, FIRST_DAY[start], 'long')}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <SaveStatus state={state} />
    </>
  )
}
