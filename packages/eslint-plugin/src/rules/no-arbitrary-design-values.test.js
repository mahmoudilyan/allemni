import { describe, it } from 'node:test'
import { RuleTester } from 'eslint'
import parser from '@typescript-eslint/parser'
import rule from './no-arbitrary-design-values.js'

RuleTester.describe = describe
RuleTester.it = it

const tester = new RuleTester({
  languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
})

tester.run('no-arbitrary-design-values', rule, {
  valid: [
    { code: '<div className="ms-4 text-start rounded-s-md" />' },
    { code: '<div style={{ opacity: 0.5 }} />' },
  ],
  invalid: [
    { code: '<div className="ml-4" />', errors: [{ message: /ms-4/ }] },
    { code: '<div className="w-[13px]" />', errors: [{ messageId: 'arbitrary' }] },
    { code: "<div className={cn('bg-[#fff]')} />", errors: [{ messageId: 'arbitrary' }] },
    { code: '<div className="md:text-left" />', errors: [{ message: /text-start/ }] },
    { code: "<div style={{ color: '#fff' }} />", errors: [{ messageId: 'style' }] },
    { code: '<div style={{ marginInlineStart: 12 }} />', errors: [{ messageId: 'style' }] },
  ],
})
