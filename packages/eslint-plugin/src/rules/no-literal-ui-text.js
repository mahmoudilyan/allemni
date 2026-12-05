const TEXT_ATTRIBUTES = new Set([
  'aria-label',
  'aria-description',
  'aria-placeholder',
  'title',
  'alt',
  'placeholder',
  'label',
])

const hasLetter = (text) => /\p{L}/u.test(text)

function literalText(value) {
  if (!value) return null
  if (value.type === 'Literal' && typeof value.value === 'string') return value.value
  if (value.type !== 'JSXExpressionContainer') return null
  const expression = value.expression
  if (expression.type === 'Literal' && typeof expression.value === 'string') return expression.value
  if (expression.type === 'TemplateLiteral') return expression.quasis.map((q) => q.value.cooked ?? '').join('')
  return null
}

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Require user-visible text to go through useTranslations' },
    schema: [],
    messages: {
      text: 'Literal UI text. Use a message from useTranslations.',
      attribute: 'Literal text in "{{name}}". Use a message from useTranslations.',
    },
  },
  create(context) {
    return {
      JSXText(node) {
        if (hasLetter(node.value)) context.report({ node, messageId: 'text' })
      },
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier' || !TEXT_ATTRIBUTES.has(node.name.name)) return
        const text = literalText(node.value)
        if (text !== null && hasLetter(text)) {
          context.report({ node, messageId: 'attribute', data: { name: node.name.name } })
        }
      },
    }
  },
}
