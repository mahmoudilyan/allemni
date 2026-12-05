import { describe, it } from 'node:test'
import { RuleTester } from 'eslint'
import parser from '@typescript-eslint/parser'
import rule from './no-literal-ui-text.js'

RuleTester.describe = describe
RuleTester.it = it

const tester = new RuleTester({
  languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
})

tester.run('no-literal-ui-text', rule, {
  valid: [
    { code: "<p>{t('home.start')}</p>" },
    { code: '<span>·</span>' },
    { code: '<div className="flex" lang="tr" />' },
  ],
  invalid: [
    { code: '<p>Start</p>', errors: [{ messageId: 'text' }] },
    { code: '<button aria-label="Close" />', errors: [{ messageId: 'attribute' }] },
    { code: '<img alt={`Logo`} />', errors: [{ messageId: 'attribute' }] },
    { code: '<p>مرحبا</p>', errors: [{ messageId: 'text' }] },
  ],
})
