import type { SupabaseClient } from '@supabase/supabase-js'
import type { ChatMessage } from './types'
import { aiContextMessageLimit } from './defaults'

interface DbMessage {
  sender_type: 'customer' | 'agent' | 'bot'
  content_type: string
  content_text: string | null
  media_url: string | null
  media_type: string | null
}

/**
 * Fetch the last N conversation messages (text, images, and document
 * attachments) and map them to the provider-neutral chat shape so
 * multimodal LLMs can read screenshots, flyers, and text in any language.
 */
export async function buildConversationContext(
  db: SupabaseClient,
  conversationId: string,
  limit: number = aiContextMessageLimit(),
): Promise<ChatMessage[]> {
  const { data, error } = await db
    .from('messages')
    .select('sender_type, content_type, content_text, media_url, media_type')
    .eq('conversation_id', conversationId)
    .in('content_type', ['text', 'image', 'document'])
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) throw error

  const rows = ((data ?? []) as DbMessage[]).reverse()
  const out: ChatMessage[] = []
  for (const m of rows) {
    const role: 'user' | 'assistant' =
      m.sender_type === 'customer' ? 'user' : 'assistant'
    const text = m.content_text?.trim() ?? ''
    if (m.content_type === 'image' && m.media_url) {
      out.push({
        role,
        content: text || '[Customer sent an image]',
        mediaUrl: m.media_url,
        mediaType: m.media_type,
      })
    } else if (m.content_type === 'document') {
      const docText = text
        ? `[Document attachment: ${text}]`
        : '[Customer sent a document]'
      out.push({ role, content: docText })
    } else if (text) {
      out.push({ role, content: text })
    }
  }
  return out
}
