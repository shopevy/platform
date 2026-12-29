import { GraphQLError, Kind, type FragmentDefinitionNode, type SelectionSetNode, type ValidationRule } from 'graphql'

export interface QueryLimits {
  maxDepth: number
  maxAliases: number
  maxFields: number
}

interface Measured {
  depth: number
  aliases: number
  fields: number
}

/** A public API's ceiling on one document (docs/agentic-commerce-audit.md §6 problem 7): fragments counted where they are spread. */
export const queryLimitsRule = (limits: QueryLimits): ValidationRule => (context) => {
  const fragments = new Map<string, FragmentDefinitionNode>()
  for (const d of context.getDocument().definitions) if (d.kind === Kind.FRAGMENT_DEFINITION) fragments.set(d.name.value, d)

  const measure = (set: SelectionSetNode | undefined, seen: ReadonlySet<string>): Measured => {
    const total: Measured = { depth: 0, aliases: 0, fields: 0 }
    for (const s of set?.selections ?? []) {
      let inner: Measured
      if (s.kind === Kind.FIELD) {
        const below = measure(s.selectionSet, seen)
        inner = { depth: s.selectionSet ? below.depth + 1 : 1, aliases: below.aliases + (s.alias ? 1 : 0), fields: below.fields + 1 }
      } else if (s.kind === Kind.INLINE_FRAGMENT) {
        const below = measure(s.selectionSet, seen)
        inner = { ...below, fields: below.fields + 1 }
      } else {
        const fragment = fragments.get(s.name.value)
        // A cycle or an unknown fragment is refused by graphql's own rules; it adds nothing here.
        if (!fragment || seen.has(s.name.value)) continue
        // Each spread counts, so fragments spreading each other many times can't make the count itself expensive.
        const below = measure(fragment.selectionSet, new Set([...seen, s.name.value]))
        inner = { ...below, fields: below.fields + 1 }
      }
      total.depth = Math.max(total.depth, inner.depth)
      total.aliases += inner.aliases
      total.fields += inner.fields
      if (total.fields > limits.maxFields) return total
    }
    return total
  }

  return {
    OperationDefinition: (operation) => {
      const m = measure(operation.selectionSet, new Set())
      if (m.depth > limits.maxDepth || m.aliases > limits.maxAliases || m.fields > limits.maxFields) {
        context.reportError(new GraphQLError('This request asks for too much at once. Ask for less, or split it.', { nodes: [operation], extensions: { code: 'QUERY_TOO_LARGE' } }))
      }
    },
  }
}
