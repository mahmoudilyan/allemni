import { useQueryClient } from '@tanstack/react-query'
import type { QuickCheckDTO, QuickCheckResultDTO } from '@allemni/contract'
import type { Locale, Localized } from '@allemni/core'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { LocalizedText } from '../../i18n/bidi'
import { Button, Dialog } from '../../primitives'
import { CheckItems } from '../onboarding/Placement'

type Phase =
  | { kind: 'loading' }
  | { kind: 'loadError' }
  | { kind: 'items'; check: QuickCheckDTO; answers: Record<string, string> | null; saving: boolean; saveFailed: boolean }
  | { kind: 'result'; result: QuickCheckResultDTO }

/** "I know this": a short modal check on one node. All right moves it to review. */
export function QuickCheck(p: { nodeId: string; title: Localized; locale: Locale; onClose(): void }) {
  const t = useTranslations('roadmap')
  const common = useTranslations('common')
  const api = useApi()
  const queryClient = useQueryClient()
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const inFlight = useRef(false)

  async function load() {
    setPhase({ kind: 'loading' })
    try {
      const check = await api.startQuickCheck({ nodeId: p.nodeId })
      setPhase({ kind: 'items', check, answers: null, saving: false, saveFailed: false })
    } catch {
      setPhase({ kind: 'loadError' })
    }
  }

  useEffect(() => {
    void load()
    // Runs once per opened dialog; the parent mounts a new one for each node.
  }, [])

  async function submit(check: QuickCheckDTO, answers: Record<string, string>) {
    if (inFlight.current) return
    inFlight.current = true
    setPhase({ kind: 'items', check, answers, saving: true, saveFailed: false })
    try {
      const result = await api.answerQuickCheck({ checkId: check.checkId, answers })
      setPhase({ kind: 'result', result })
      if (result.assumed) void queryClient.invalidateQueries({ queryKey: ['roadmap'] })
    } catch {
      setPhase({ kind: 'items', check, answers, saving: false, saveFailed: true })
    } finally {
      inFlight.current = false
    }
  }

  const failed = phase.kind === 'loadError' || (phase.kind === 'items' && phase.saveFailed)
  let retry: (() => void) | null = null
  if (phase.kind === 'loadError') retry = () => void load()
  if (phase.kind === 'items' && phase.saveFailed && phase.answers) {
    const { check, answers } = phase
    retry = () => void submit(check, answers)
  }

  // Back/close sits on the start side and the one primary action on the end side, as in every dialog.
  const footer =
    phase.kind === 'result' ? (
      <>
        <span />
        <Button variant="primary" onClick={p.onClose}>
          {t('quickCheck.done')}
        </Button>
      </>
    ) : (
      <>
        <Button variant="ghost" onClick={p.onClose}>
          {t('quickCheck.close')}
        </Button>
        {retry && (
          <Button variant="primary" onClick={retry}>
            {common('action.retry')}
          </Button>
        )}
      </>
    )

  return (
    <Dialog title={t('quickCheck.title')} onClose={p.onClose} footer={footer}>
      <p className="text-lg font-medium text-pretty">
        <LocalizedText value={p.title} locale={p.locale} />
      </p>

      {phase.kind === 'loading' && <div aria-busy="true" className="min-h-48" />}

      {phase.kind === 'items' &&
        (phase.check.items.length === 0 ? (
          <p className="text-muted text-pretty">{t('quickCheck.empty')}</p>
        ) : (
          <>
            <p className="text-muted text-pretty">{t('quickCheck.intro')}</p>
            <CheckItems
              items={phase.check.items}
              pending={phase.saving}
              progress={(current, total) => t('quickCheck.progress', { current, total })}
              onComplete={(answers) => void submit(phase.check, answers)}
            />
          </>
        ))}

      {phase.kind === 'result' && <QuickCheckResult result={phase.result} />}

      <div role="alert">
        {failed && (
          <p className="text-sm font-medium text-warn text-pretty">
            {phase.kind === 'loadError' ? t('quickCheck.loadError') : t('quickCheck.saveError')}
          </p>
        )}
      </div>
    </Dialog>
  )
}

// Never "mastered": a passed quick check assumes the topic and sends it to review.
// It takes focus when it appears, so a screen reader reads the outcome first.
function QuickCheckResult({ result }: { result: QuickCheckResultDTO }) {
  const t = useTranslations('roadmap')
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    root.current?.focus()
  }, [])
  return (
    <div ref={root} tabIndex={-1} className="flex flex-col gap-2 focus:outline-none">
      {result.assumed ? (
        <p className="text-lg font-medium text-pretty">{t('quickCheck.assumed')}</p>
      ) : (
        <>
          <p className="text-lg font-medium text-pretty">{t('quickCheck.score', { correct: result.correct, total: result.total })}</p>
          <p className="text-muted text-pretty">{t('quickCheck.stays')}</p>
        </>
      )}
    </div>
  )
}
