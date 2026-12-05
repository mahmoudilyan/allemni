import type { PracticeDTO, SessionDTO } from '@allemni/contract'
import type { Page } from '@playwright/test'
import { answerExercise, completeOnboarding, expect, finishFirstSession, playSession, t, test, todayStart, type RendererWindow } from './fixtures'

/** What e2e/fixtures/fake-ai.json extracts from a talk turn that writes "cay". */
const TALK_MISTAKE = { nodeId: 'tr.a1.pronunciation.alphabet-letters', utterance: 'cay', correction: 'çay' }

/** Today's session as main composes it. Composing persists nothing, so the spec may peek. */
async function peekSession(page: Page): Promise<SessionDTO> {
  const r = await page.evaluate(() => (window as unknown as RendererWindow).allemni.startSession())
  if (!r.ok) throw new Error(`startSession failed: ${JSON.stringify(r.error)}`)
  return r.data as SessionDTO
}

function reviewCards(session: SessionDTO): { cardId: string; nodeId: string }[] {
  return session.steps.flatMap((s) => (s.kind === 'reviews' ? s.cards : []))
}

test('practice and talk: a wrong answer comes back in reviews, a talk mistake is saved', async ({ launchApp }) => {
  const { page } = await launchApp({ fakeAi: true })
  const main = page.getByRole('main')

  await completeOnboarding(page, 'en', 'Talker')
  await finishFirstSession(page, 'en')

  // The second session practices and talks about the topics just introduced.
  const second = await peekSession(page)
  const practice = second.steps.find((s) => s.kind === 'practice')
  expect(practice?.kind).toBe('practice')
  expect(second.steps.some((s) => s.kind === 'talk')).toBe(true)
  const practiceIds = practice?.kind === 'practice' ? practice.nodes.map((n) => n.nodeId) : []
  // The exercises in the order the step shows them, to know which topic a wrong answer belongs to.
  const listed = await page.evaluate((nodeIds) => (window as unknown as RendererWindow).allemni.getPractice({ nodeIds }), practiceIds)
  if (!listed.ok) throw new Error('getPractice failed')
  const exercises = (listed.data as PracticeDTO).exercises
  const wrongNodeIds = new Set<string>()

  await todayStart(page, 'en').click()
  await playSession(page, 'en', {
    async practice() {
      // Every exercise gets its second option or a placeholder; some of those are wrong.
      for (let i = 0, more = true; more; i++) {
        const answered = await answerExercise(page, 'en')
        const nodeId = exercises[i]?.nodeId
        if (answered.incorrect && nodeId) wrongNodeIds.add(nodeId)
        more = answered.more
      }
    },
    async talk() {
      // The plan's Guru (Ahmet for a new plan) speaks, and the transcript names him.
      await expect(main.getByRole('log', { name: t('en', 'session.talk.transcript') })).toContainText(
        `${t('en', 'session.talk.tutor').replace('{guru}', 'Ahmet')} Merhaba!`,
      )
      await main.getByRole('textbox', { name: t('en', 'session.talk.message') }).fill('Bir cay lütfen.')
      await main.getByRole('button', { name: t('en', 'session.talk.send'), exact: true }).click()
      const saved = main.getByRole('log').getByRole('listitem')
      await expect(saved).toContainText(TALK_MISTAKE.utterance)
      await expect(saved).toContainText(TALK_MISTAKE.correction)
      await main.getByRole('button', { name: t('en', 'session.talk.finish'), exact: true }).click()
    },
  })
  await main.getByRole('button', { name: t('en', 'session.done.home') }).click()

  // Every card reviewed today was rated "I knew it", so only a mistake brings one back.
  expect(wrongNodeIds.size, 'no practice answer was wrong').toBeGreaterThan(0)
  const reviewedToday = new Set(reviewCards(second).map((c) => c.cardId))
  const back = new Set(reviewCards(await peekSession(page)).filter((c) => reviewedToday.has(c.cardId)).map((c) => c.nodeId))
  expect([...wrongNodeIds].filter((id) => !back.has(id))).toEqual([])
  expect(back).toContain(TALK_MISTAKE.nodeId)
  expect([...back].filter((id) => !wrongNodeIds.has(id) && id !== TALK_MISTAKE.nodeId)).toEqual([])
})
