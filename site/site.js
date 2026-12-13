// Allemni site: nav border on scroll, reveal on scroll, tabs, and the closing prompt's typing.
document.documentElement.classList.add('js')
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches

const nav = document.querySelector('.nav')
const onScroll = () => nav?.classList.toggle('scrolled', scrollY > 8)
addEventListener('scroll', onScroll, { passive: true })
onScroll()

const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
}, { rootMargin: '0px 0px -8% 0px' })
document.querySelectorAll('.reveal').forEach((el) => io.observe(el))

// Tabs: [role=tablist] holds [role=tab] buttons with aria-controls pointing at panels.
for (const list of document.querySelectorAll('[role="tablist"]')) {
  const tabs = [...list.querySelectorAll('[role="tab"]')]
  const select = (tab, focus) => {
    for (const t of tabs) {
      const on = t === tab
      t.setAttribute('aria-selected', String(on))
      t.tabIndex = on ? 0 : -1
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on
    }
    if (focus) tab.focus()
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab, false))
    tab.addEventListener('keydown', (e) => {
      const rtl = getComputedStyle(list).direction === 'rtl'
      const next = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (next) { e.preventDefault(); select(tabs[(i + next + tabs.length) % tabs.length], true) }
      if (e.key === 'Home') { e.preventDefault(); select(tabs[0], true) }
      if (e.key === 'End') { e.preventDefault(); select(tabs[tabs.length - 1], true) }
    })
  })
}

// Closing prompt: types each goal, pauses, erases, moves on.
const prompt = document.querySelector('[data-goals]')
if (prompt) {
  const goals = JSON.parse(prompt.dataset.goals)
  const out = prompt.querySelector('.typed')
  if (reduce) out.textContent = goals[0]
  else {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    ;(async () => {
      for (let i = 0; ; i = (i + 1) % goals.length) {
        const g = [...goals[i]]
        for (let n = 1; n <= g.length; n++) { out.textContent = g.slice(0, n).join(''); await wait(45 + Math.random() * 50) }
        await wait(1800)
        for (let n = g.length; n >= 0; n--) { out.textContent = g.slice(0, n).join(''); await wait(18) }
        await wait(300)
      }
    })()
  }
}

// Blank-break orbs count down 12 seconds, in step with the breathing animation.
for (const c of document.querySelectorAll('.orb-count')) {
  if (reduce) continue
  let s = 12
  setInterval(() => { s = s === 1 ? 12 : s - 1; c.textContent = String(s) }, 1000)
}

// Copy buttons for the Terminal install line.
for (const button of document.querySelectorAll('[data-copy]')) {
  const label = button.textContent
  button.addEventListener('click', async () => {
    const text = document.getElementById(button.dataset.copy)?.textContent ?? ''
    try {
      await window.navigator.clipboard.writeText(text)
      button.textContent = button.dataset.done
      setTimeout(() => (button.textContent = label), 1600)
    } catch {
      // No clipboard access: the command stays selectable.
    }
  })
}
