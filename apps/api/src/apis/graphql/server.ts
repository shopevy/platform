import type { GraphQLSchema } from 'graphql'
import { createYoga } from 'graphql-yoga'
import { queryLimitsRule, type QueryLimits } from './limits'

/**
 * `context` receives whatever `fetch(request, extra)` is given, which is how the resolved
 * caller reaches a resolver without a side channel. `limits` caps a public API's documents.
 */
export const createServer = <Context extends Record<string, unknown>>(
  schema: GraphQLSchema,
  endpoint: string,
  limits?: QueryLimits,
) => {
  const rule = limits ? queryLimitsRule(limits) : null
  return createYoga<Context>({
    schema,
    graphqlEndpoint: endpoint,
    graphiql: false,
    landingPage: false,
    plugins: rule ? [{ onValidate: ({ addValidationRule }) => addValidationRule(rule) }] : [],
  })
}
