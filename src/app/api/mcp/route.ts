import { NextResponse } from 'next/server'
import { requireApiKey } from '@/lib/auth/api-context'
import { toApiErrorResponse } from '@/lib/api/v1/respond'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { executeMcpTool, MCP_TOOLS } from '@/lib/meta/mcp-tools'

/**
 * Remote Model Context Protocol (MCP) JSON-RPC 2.0 endpoint for
 * connecting FlyOnGo Meta CRM to Claude, ChatGPT, Cursor, Gemini CLI, etc.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request)
    const body = (await request.json().catch(() => null)) as {
      jsonrpc?: string
      id?: string | number | null
      method?: string
      params?: Record<string, unknown>
    } | null

    if (!body?.method) {
      return NextResponse.json(
        { jsonrpc: '2.0', id: body?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } },
        { status: 400 },
      )
    }

    if (body.method === 'initialize') {
      return NextResponse.json({
        jsonrpc: '2.0',
        id: body.id ?? 1,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'flyongo-meta-crm', version: '1.0.0' },
          capabilities: { tools: {} },
        },
      })
    }

    if (body.method === 'tools/list') {
      return NextResponse.json({
        jsonrpc: '2.0',
        id: body.id ?? 1,
        result: { tools: MCP_TOOLS },
      })
    }

    if (body.method === 'tools/call') {
      const toolName = String(body.params?.name || '')
      const args = (body.params?.arguments as Record<string, unknown>) ?? {}
      const admin = supabaseAdmin()
      const { data: acct } = await admin
        .from('accounts')
        .select('owner_user_id')
        .eq('id', ctx.accountId)
        .single()

      const output = await executeMcpTool({
        admin,
        accountId: ctx.accountId,
        userId: acct?.owner_user_id || '',
        toolName,
        args,
      })

      return NextResponse.json({
        jsonrpc: '2.0',
        id: body.id ?? 1,
        result: {
          content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
        },
      })
    }

    return NextResponse.json({
      jsonrpc: '2.0',
      id: body.id ?? null,
      error: { code: -32601, message: `Method not found: ${body.method}` },
    })
  } catch (err) {
    return toApiErrorResponse(err)
  }
}
