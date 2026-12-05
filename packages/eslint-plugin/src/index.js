import noArbitraryDesignValues from './rules/no-arbitrary-design-values.js'
import noLiteralUiText from './rules/no-literal-ui-text.js'

export default {
  meta: { name: '@allemni/eslint-plugin', version: '0.0.0' },
  rules: {
    'no-arbitrary-design-values': noArbitraryDesignValues,
    'no-literal-ui-text': noLiteralUiText,
  },
}
