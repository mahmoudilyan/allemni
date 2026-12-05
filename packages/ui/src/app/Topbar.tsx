import { useTranslations } from 'use-intl'
import { Button, cn, Icon, IconButton, type IconName } from '../primitives'
import { useGuru } from '../screens/gurus/useGurus'
import { SCREEN_ICON } from './nav'
import { LanguageSwitch, usePlanName } from './Sidebar'
import { useAppState, useNav } from './useAppState'

// 'bare' covers loading, errors and first run: no sidebar, only the app name and the language switch.
// 'session' is focus mode: no sidebar, and the way out instead of New plan.
export type ShellMode = 'bare' | 'nav' | 'session'

export type TopbarProps = {
  mode: ShellMode
  menu: { id: string; open: boolean; controls: string; onToggle(): void }
}

export function Topbar({ mode, menu }: TopbarProps) {
  const t = useTranslations('common')
  const { go, newPlan } = useNav()

  return (
    <header className="app-titlebar sticky top-0 z-5 flex items-center gap-2 bg-bg/88 px-4 py-2.5 backdrop-blur-sm">
      {mode === 'bare' ? (
        <>
          <p className="font-semibold">{t('appName')}</p>
          <div className="ms-auto">
            <LanguageSwitch />
          </div>
        </>
      ) : (
        <>
          {mode === 'nav' && (
            <IconButton
              id={menu.id}
              icon="menu"
              label={t('nav.menu')}
              aria-expanded={menu.open}
              aria-controls={menu.controls}
              onClick={menu.onToggle}
              className="desk:hidden"
            />
          )}
          <Crumb />
          <div className="flex-1" />
          {mode === 'session' ? (
            <Button variant="ghost" onClick={() => go('today')}>
              {t('leaveSession')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => newPlan()}>
              <Icon name="plus" />
              {t('newPlan')}
            </Button>
          )}
        </>
      )}
    </header>
  )
}

// Where the learner is: the section, or for a plan its name (and the session inside it).
function Crumb() {
  const t = useTranslations('common')
  const { screen, guruId } = useNav()
  const { data: appState } = useAppState()
  const guru = useGuru(screen === 'guru' ? guruId : null).data
  const planName = usePlanName()
  const plan = appState?.plans.find((p) => p.active)
  const icon: IconName = SCREEN_ICON[screen]
  let labels = [t(`nav.${screen}`)]
  if (plan && screen === 'plan') labels = [planName(plan)]
  if (plan && screen === 'session') labels = [planName(plan), t('nav.session')]
  if (screen === 'guru') labels = [t('nav.gurus'), ...(guru ? [guru.name] : [])]

  return (
    <div className="inline-flex min-w-0 items-center gap-1.75 rounded-sm px-2 py-1 font-medium">
      <Icon name={icon} />
      {labels.map((label, i) => (
        // On a phone a Guru's crumb is its name alone; "Gurus /" would leave too little room for it.
        <span key={i} className={cn('inline-flex min-w-0 items-center gap-1.75', screen === 'guru' && i === 0 && labels.length > 1 && 'max-desk:hidden')}>
          {i > 0 && (
            <span aria-hidden="true" className={cn('text-faint', screen === 'guru' && 'max-desk:hidden')}>
              /
            </span>
          )}
          <bdi className="truncate">{label}</bdi>
        </span>
      ))}
    </div>
  )
}
