import { describe, expect, it } from 'vitest'
import { agentLabelOf } from './agents'

describe('agentLabelOf', () => {
  it('names the agents it knows by their User-Agent, and every other one alike', () => {
    expect(agentLabelOf('Claude-User/1.0 (+https://www.anthropic.com)')).toBe('Claude')
    expect(agentLabelOf('Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0')).toBe('ChatGPT')
    expect(agentLabelOf('Google-Extended')).toBe('Gemini')
    expect(agentLabelOf('PerplexityBot/1.0')).toBe('Perplexity')
    expect(agentLabelOf('curl/8.0')).toBe('Other agent')
    expect(agentLabelOf(null)).toBe('Other agent')
  })
})
