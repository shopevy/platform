// Which AI agent a request comes from, for order tagging, the activity log and rate limits (docs/api/AGENTS.md §7). A label
// only: a User-Agent can be anything, so it never grants or widens access.

export const agentLabels = ['Claude', 'ChatGPT', 'Gemini', 'Perplexity', 'Other agent'] as const
export type AgentLabel = (typeof agentLabels)[number]

const known: readonly [RegExp, AgentLabel][] = [
  [/claude|anthropic/i, 'Claude'],
  [/chatgpt|openai|gptbot|oai-searchbot/i, 'ChatGPT'],
  [/gemini|google-extended|googleother/i, 'Gemini'],
  [/perplexity/i, 'Perplexity'],
]

export const agentLabelOf = (userAgent: string | null): AgentLabel => known.find(([pattern]) => pattern.test(userAgent ?? ''))?.[1] ?? 'Other agent'
