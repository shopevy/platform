import { buildSchema, parse, specifiedRules, validate } from 'graphql'
import { describe, expect, it } from 'vitest'
import { queryLimitsRule } from './limits'

const schema = buildSchema('type Node { id: ID, next: Node } type Query { node: Node }')
const codes = (source: string, limits = { maxDepth: 3, maxAliases: 2, maxFields: 20 }) =>
  validate(schema, parse(source), [...specifiedRules, queryLimitsRule(limits)]).map((e) => e.extensions['code'] ?? e.message)

describe('the public API’s query limits', () => {
  it('lets a document within every limit through', () => {
    expect(codes('{ node { next { id } } }')).toEqual([])
  })

  it('refuses one nested too deep, counting the fragments it spreads', () => {
    expect(codes('{ node { next { next { id } } } }')).toEqual(['QUERY_TOO_LARGE'])
    expect(codes('{ node { ...Deep } } fragment Deep on Node { next { next { id } } }')).toEqual(['QUERY_TOO_LARGE'])
  })

  it('refuses too many aliases or fields', () => {
    expect(codes('{ a: node { id } b: node { id } c: node { id } }')).toEqual(['QUERY_TOO_LARGE'])
    const wide = Array.from({ length: 12 }, () => '...F').join(' ')
    expect(codes(`{ node { ${wide} } } fragment F on Node { id next { id } }`)).toEqual(['QUERY_TOO_LARGE'])
  })
})
