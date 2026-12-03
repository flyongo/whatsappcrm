import type { SupabaseClient } from '@supabase/supabase-js'
import { trackCustomEvent } from '@/lib/events/engine'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'

export interface McpToolSpec {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export const MCP_TOOLS: readonly McpToolSpec[] = [
  {
    name: 'search_contacts',
    description: 'Search contacts in FlyOnGo Meta CRM by name, phone, or lead stage.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'list_conversations',
    description: 'List recent omnichannel conversations across WhatsApp, Instagram, and Messenger.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string' },
        status: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'send_whatsapp_message',
    description: 'Send a text message to an existing CRM conversation.',
    inputSchema: {
      type: 'object',
      required: ['conversation_id', 'text'],
      properties: {
        conversation_id: { type: 'string' },
        text: { type: 'string' },
      },
    },
  },
  {
    name: 'create_crm_task',
    description: 'Create a follow-up task in FlyOnGo Meta CRM.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string' },
        priority: { type: 'string' },
        contact_id: { type: 'string' },
      },
    },
  },
  {
    name: 'track_custom_event',
    description: 'Log a custom conversion/lifecycle event for a contact.',
    inputSchema: {
      type: 'object',
      required: ['event_key'],
      properties: {
        event_key: { type: 'string' },
        contact_id: { type: 'string' },
        payload: { type: 'object' },
      },
    },
  },
  {
    name: 'list_commerce_orders',
    description: 'List recent WhatsApp Commerce orders and CoD/Prepaid status.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number' } },
    },
  },
]

export async function executeMcpTool(params: {
  admin: SupabaseClient
  accountId: string
  userId: string
  toolName: string
  args: Record<string, unknown>
}): Promise<unknown> {
  const { admin, accountId, userId, toolName, args } = params
  const limit = Math.min(50, Math.max(1, Number(args.limit) || 15))

  switch (toolName) {
    case 'search_contacts': {
      const q = typeof args.query === 'string' ? args.query.trim() : ''
      let query = admin
        .from('contacts')
        .select('id, name, phone, email, lead_stage, lead_score, opted_out, created_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(limit)
      if (q) {
        query = query.or(`name.ilike.%${q}%,phone.ilike.%${q}%`)
      }
      const { data } = await query
      return { contacts: data ?? [] }
    }

    case 'list_conversations': {
      let query = admin
        .from('conversations')
        .select('id, channel, status, last_message_text, last_message_at, unread_count, contact:contacts(id, name, phone)')
        .eq('account_id', accountId)
        .order('last_message_at', { ascending: false })
        .limit(limit)
      if (typeof args.channel === 'string' && args.channel) query = query.eq('channel', args.channel)
      if (typeof args.status === 'string' && args.status) query = query.eq('status', args.status)
      const { data } = await query
      return { conversations: data ?? [] }
    }

    case 'send_whatsapp_message': {
      const conversationId = String(args.conversation_id || '')
      const text = String(args.text || '')
      if (!conversationId || !text) throw new Error('conversation_id and text are required')
      return await sendMessageToConversation(admin, accountId, {
        conversationId,
        messageType: 'text',
        contentText: text,
        senderId: userId,
      })
    }

    case 'create_crm_task': {
      const title = String(args.title || '').trim()
      if (!title) throw new Error('title is required')
      const { data } = await admin
        .from('crm_tasks')
        .insert({
          account_id: accountId,
          created_by: userId,
          assigned_to: userId,
          contact_id: args.contact_id ? String(args.contact_id) : null,
          title,
          priority: args.priority || 'medium',
          status: 'todo',
        })
        .select('*')
        .single()
      return { task: data }
    }

    case 'track_custom_event': {
      const eventKey = String(args.event_key || '').trim()
      if (!eventKey) throw new Error('event_key is required')
      return await trackCustomEvent({
        admin,
        accountId,
        contactId: args.contact_id ? String(args.contact_id) : null,
        eventKey,
        payload: (args.payload as Record<string, unknown>) ?? {},
        source: 'mcp',
      })
    }

    case 'list_commerce_orders': {
      const { data } = await admin
        .from('commerce_orders')
        .select('id, order_number, total_inr, payment_method, payment_status, order_status, shipping_city, created_at')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(limit)
      return { orders: data ?? [] }
    }

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`)
  }
}
