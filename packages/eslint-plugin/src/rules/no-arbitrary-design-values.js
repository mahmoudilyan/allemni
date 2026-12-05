const PHYSICAL = /^-?(m[lr]|p[lr]|left|right|border-[lr]|rounded-(?:[lr]|tl|tr|bl|br)|text-(?:left|right)|float-(?:left|right)|scroll-[mp][lr])(?=-|$)/

const LOGICAL = {
  ml: 'ms', mr: 'me', pl: 'ps', pr: 'pe',
  left: 'start', right: 'end',
  'border-l': 'border-s', 'border-r': 'border-e',
  'rounded-l': 'rounded-s', 'rounded-r': 'rounded-e',
  'rounded-tl': 'rounded-ss', 'rounded-tr': 'rounded-se',
  'rounded-bl': 'rounded-es', 'rounded-br': 'rounded-ee',
  'text-left': 'text-start', 'text-right': 'text-end',
  'float-left': 'float-start', 'float-right': 'float-end',
  'scroll-ml': 'scroll-ms', 'scroll-mr': 'scroll-me',
  'scroll-pl': 'scroll-ps', 'scroll-pr': 'scroll-pe',
}

const ARBITRARY = /-\[[^\]]*(#|\d(?:px|r?em|%|d?v[hw]|ch|pt|deg|m?s)\b)[^\]]*\]/
const RAW_STYLE_STRING = /#[0-9a-f]{3,8}\b|\d+(px|rem)\b/i
const UNITLESS_STYLE_KEYS = new Set(['opacity', 'zIndex', 'flex', 'flexGrow', 'flexShrink', 'order'])
const CLASS_HELPERS = new Set(['cn', 'clsx'])

function classLiterals(node) {
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' ? [[node, node.value]] : []
    case 'TemplateLiteral':
      return node.quasis.map((quasi) => [quasi, quasi.value.cooked ?? ''])
    case 'LogicalExpression':
      return classLiterals(node.right)
    case 'ConditionalExpression':
      return [...classLiterals(node.consequent), ...classLiterals(node.alternate)]
    case 'ArrayExpression':
      return node.elements.flatMap((element) => (element ? classLiterals(element) : []))
    case 'ObjectExpression':
      return node.properties.flatMap((property) =>
        property.type === 'Property' && !property.computed ? classLiterals(property.key) : [],
      )
    default:
      return []
  }
}

function propertyName(property) {
  if (property.computed) return null
  if (property.key.type === 'Identifier') return property.key.name
  if (property.key.type === 'Literal') return String(property.key.value)
  return null
}

function isNumber(node) {
  if (node.type === 'Literal') return typeof node.value === 'number'
  return node.type === 'UnaryExpression' && node.argument.type === 'Literal' && typeof node.argument.value === 'number'
}

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Require design tokens and logical directions in class names and inline styles' },
    schema: [],
    messages: {
      arbitrary: 'Arbitrary design value "{{token}}". Use a design token utility.',
      physical: 'Physical direction "{{token}}". Use "{{replacement}}" so the layout mirrors in RTL.',
      style: 'Raw value for style "{{key}}". Use a design token (var(--…)).',
    },
  },
  create(context) {
    function checkClasses(node, text) {
      for (const token of text.split(/\s+/)) {
        if (!token) continue
        if (ARBITRARY.test(token)) {
          context.report({ node, messageId: 'arbitrary', data: { token } })
          continue
        }
        const utility = token.slice(token.lastIndexOf(':') + 1)
        const match = PHYSICAL.exec(utility)
        if (!match) continue
        const physical = match[1]
        const replacement = token.slice(0, token.length - utility.length) + utility.replace(physical, LOGICAL[physical])
        context.report({ node, messageId: 'physical', data: { token, replacement } })
      }
    }

    function checkStyle(object) {
      for (const property of object.properties) {
        if (property.type !== 'Property') continue
        const key = propertyName(property)
        if (key === null) continue
        const value = property.value
        const raw =
          (value.type === 'Literal' && typeof value.value === 'string' && RAW_STYLE_STRING.test(value.value)) ||
          (value.type === 'TemplateLiteral' && value.quasis.some((q) => RAW_STYLE_STRING.test(q.value.cooked ?? ''))) ||
          (isNumber(value) && !UNITLESS_STYLE_KEYS.has(key))
        if (raw) context.report({ node: property, messageId: 'style', data: { key } })
      }
    }

    return {
      JSXAttribute(node) {
        if (node.name.type !== 'JSXIdentifier' || !node.value) return
        const value = node.value.type === 'JSXExpressionContainer' ? node.value.expression : node.value
        if (node.name.name === 'className' && value.type !== 'CallExpression') {
          for (const [literal, text] of classLiterals(value)) checkClasses(literal, text)
        }
        if (node.name.name === 'style' && value.type === 'ObjectExpression') checkStyle(value)
      },
      CallExpression(node) {
        if (node.callee.type !== 'Identifier' || !CLASS_HELPERS.has(node.callee.name)) return
        for (const argument of node.arguments) {
          for (const [literal, text] of classLiterals(argument)) checkClasses(literal, text)
        }
      },
    }
  },
}
