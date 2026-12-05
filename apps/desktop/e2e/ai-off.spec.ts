import { answerExercise, completeOnboarding, expect, finishFirstSession, playSession, t, test, todayStart, type RendererWindow } from './fixtures'

test('AI off: the full session completes through every fallback', async ({ launchApp }) => {
  const { page } = await launchApp()
  const main = page.getByRole('main')
  const button = (key: string) => main.getByRole('button', { name: t('en', key), exact: true })

  await completeOnboarding(page, 'en', 'Offline')
  const status = await page.evaluate(() => (window as unknown as RendererWindow).allemni.getAiStatus())
  expect(status).toMatchObject({ ok: true, data: { mode: 'none', state: 'not_configured' } })

  await finishFirstSession(page, 'en')
  await todayStart(page, 'en').click()
  let practiced = false
  let talked = false
  await playSession(page, 'en', {
    async practice() {
      // Exercises made from the topic's own items, every answer checked by code.
      practiced = true
      let answered = await answerExercise(page, 'en')
      while (answered.more) answered = await answerExercise(page, 'en')
    },
    async talk() {
      // Talk needs AI: a calm notice with a way to Settings, and the session goes on without it.
      talked = true
      await expect(main.getByText(t('en', 'session.talk.notice.not_configured'))).toBeVisible()
      await expect(button('session.talk.openSettings')).toBeVisible()
      await button('session.talk.skip').click()
    },
  })
  expect(practiced).toBe(true)
  expect(talked).toBe(true)
  await expect(main.getByRole('heading', { name: t('en', 'session.done.title') })).toBeVisible()
  await button('session.done.home').click()
  await expect(todayStart(page, 'en')).toBeVisible()
})
