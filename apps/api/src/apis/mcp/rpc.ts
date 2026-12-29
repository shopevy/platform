import { z } from 'zod'
import type { ToolAnnotations, ToolResult } from './tools'

// One MCP message over Streamable HTTP, stateless with JSON answers (MCP 2025-06-18 "Transports"): what every MCP server
// here answers alike, the store's, its UCP binding and the cross-store one.

const protocolVersions = ['2025-11-25', '2025-06-18', '2025-03-26'] as const
const rpcMessage = z.object({ jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number()]).optional(), method: z.string().max(100), params: z.record(z.string(), z.unknown()).optional() })
type RpcId = string | number | null

export const rpc = (id: RpcId, body: { result: unknown } | { error: { code: number; message: string } }, status = 200) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', id, ...body }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export interface RpcTool {
  name: string
  description: string
  annotations: ToolAnnotations
  input: z.ZodObject
  run: (input: Record<string, unknown>) => Promise<ToolResult>
}

export interface RpcServer {
  name: string
  title: string
  instructions: string
  tools: readonly RpcTool[]
}

export const answerRpc = async (request: Request, server: RpcServer): Promise<Response> => {
  const body: unknown = await request.json().catch(() => undefined)
  const message = rpcMessage.safeParse(body)
  if (!message.success) return rpc(null, { error: { code: -32600, message: 'Send one JSON-RPC 2.0 message.' } }, 400)
  const { id, method, params } = message.data
  // A notification has no answer (Streamable HTTP: 202).
  if (id === undefined) return new Response(null, { status: 202 })
  switch (method) {
    case 'initialize': {
      const asked = typeof params?.['protocolVersion'] === 'string' ? params['protocolVersion'] : ''
      const protocolVersion = (protocolVersions as readonly string[]).includes(asked) ? asked : protocolVersions[0]
      return rpc(id, { result: { protocolVersion, capabilities: { tools: { listChanged: false } }, serverInfo: { name: server.name, title: server.title, version: '1.0.0' }, instructions: server.instructions } })
    }
    case 'ping':
      return rpc(id, { result: {} })
    case 'tools/list':
      return rpc(id, { result: { tools: server.tools.map((t) => ({ name: t.name, title: t.annotations.title, description: t.description, inputSchema: z.toJSONSchema(t.input, { target: 'draft-2020-12' }), annotations: t.annotations })) } })
    case 'tools/call': {
      const name = typeof params?.['name'] === 'string' ? params['name'] : ''
      const tool = server.tools.find((t) => t.name === name)
      if (!tool) return rpc(id, { error: { code: -32602, message: `Unknown tool: ${name.slice(0, 60)}. Call tools/list.` } })
      const parsed = tool.input.safeParse(params?.['arguments'] ?? {})
      // Bad arguments are the tool's answer, so the model can fix them (MCP: tool execution errors).
      if (!parsed.success) {
        const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`)
        return rpc(id, { result: { content: [{ type: 'text', text: JSON.stringify({ error: 'INVALID_INPUT', issues }) }], structuredContent: { error: 'INVALID_INPUT', issues }, isError: true } })
      }
      const out = await tool.run(parsed.data as Record<string, unknown>)
      return rpc(id, { result: { content: [{ type: 'text', text: JSON.stringify(out.structured) }], structuredContent: out.structured, isError: out.isError } })
    }
    default:
      return rpc(id, { error: { code: -32601, message: `Method not found: ${method}` } })
  }
}
