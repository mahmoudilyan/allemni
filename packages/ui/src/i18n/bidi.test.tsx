import { render } from '@testing-library/react'
import { expect, test } from 'vitest'
import { GlossText, LocalizedText, TargetText } from './bidi'

test('TargetText inline renders bdi with lang tr', () => {
  const { container } = render(<TargetText text="merhaba" lang="tr" />)
  const bdi = container.querySelector('bdi')
  expect(bdi).toHaveAttribute('lang', 'tr')
  expect(bdi).toHaveTextContent('merhaba')
})

// The paragraph keeps the UI's direction (it lines up with the page in Arabic); the text inside is
// an isolate in its own language and reading order.
test('TargetText block renders a paragraph in the UI direction around an isolated, tagged run', () => {
  const { container } = render(<TargetText text="merhaba" lang="tr" block />)
  const p = container.querySelector('p')
  expect(p).not.toHaveAttribute('dir')
  const bdi = p?.querySelector('bdi')
  expect(bdi).toHaveAttribute('lang', 'tr')
  expect(bdi).toHaveTextContent('merhaba')
})

test('LocalizedText falls back to en with lang="en" and data-fallback when ar missing', () => {
  const { container } = render(<LocalizedText value={{ en: 'Alphabet' }} locale="ar" />)
  const el = container.firstElementChild
  expect(el).toHaveAttribute('lang', 'en')
  expect(el).toHaveAttribute('dir', 'auto')
  expect(el).toHaveAttribute('data-fallback', 'true')
  expect(el).toHaveTextContent('Alphabet')
})

test('LocalizedText never renders empty when only en exists', () => {
  const { container } = render(<LocalizedText value={{ en: 'Alphabet', ar: '' }} locale="ar" block />)
  expect(container.querySelector('p')).toHaveTextContent('Alphabet')
})

test('LocalizedText uses the requested locale without fallback marker', () => {
  const { container } = render(<LocalizedText value={{ en: 'Alphabet', ar: 'الأبجدية' }} locale="ar" />)
  const el = container.firstElementChild
  expect(el).toHaveAttribute('lang', 'ar')
  expect(el).not.toHaveAttribute('data-fallback')
})

test('GlossText uses gloss[locale] when present', () => {
  const { container } = render(
    <GlossText text={{ target: 'merhaba', gloss: { en: 'hello', ar: 'مرحبا' } }} locale="ar" />,
  )
  const el = container.firstElementChild
  expect(el).toHaveTextContent('مرحبا')
  expect(el).toHaveAttribute('lang', 'ar')
})
