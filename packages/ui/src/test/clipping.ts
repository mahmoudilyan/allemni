import { expect } from 'vitest'

// jsdom applies no CSS, so this reads the utility classes: no ellipsis, clamp or no-wrap, and no
// fixed or capped height that hides what overflows. A box that scrolls (overflow-y-auto) is fine.
const CLIPS = /(^|\s)(truncate|line-clamp-\S+|whitespace-nowrap|text-nowrap|text-ellipsis)(\s|$)/
const CAPPED = /(^|\s)(h-(?!full|auto|dvh|screen)\S+|max-h-\S+)(\s|$)/
const HIDES = /(^|\s)overflow(-y)?-(hidden|clip)(\s|$)/

/** Fails when `el`, or any box between it and `<main>`, would cut its text off. */
export function expectNotClipped(el: HTMLElement): void {
  for (let box: HTMLElement | null = el; box && box.tagName !== 'MAIN'; box = box.parentElement) {
    const classes = typeof box.className === 'string' ? box.className : ''
    expect(classes, `<${box.tagName.toLowerCase()}> clips its text`).not.toMatch(CLIPS)
    if (HIDES.test(classes)) expect(classes, `<${box.tagName.toLowerCase()}> hides what overflows a fixed height`).not.toMatch(CAPPED)
  }
}
