import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const url = new URL(request.url)
    const formId = url.searchParams.get('form_id')

    if (formId) {
      const { data: subs, error } = await supabase
        .from('wa_form_submissions')
        .select('*, contact:contacts(id, name, phone)')
        .eq('account_id', accountId)
        .eq('form_id', formId)
        .order('submitted_at', { ascending: false })
        .limit(300)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ submissions: subs ?? [] })
    }

    const [formsRes, listsRes] = await Promise.all([
      supabase
        .from('wa_forms')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('interaktive_lists')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
    ])

    if (formsRes.error) return NextResponse.json({ error: formsRes.error.message }, { status: 500 })
    if (listsRes.error) return NextResponse.json({ error: listsRes.error.message }, { status: 500 })

    return NextResponse.json({
      forms: formsRes.data ?? [],
      lists: listsRes.data ?? [],
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    if (body.kind === 'interaktive_list') {
      const name = typeof body.name === 'string' ? body.name.trim() : ''
      if (!name) return NextResponse.json({ error: 'List name is required' }, { status: 400 })

      const items = Array.isArray(body.items) ? body.items.slice(0, 10) : []
      const payload = {
        account_id: accountId,
        created_by: userId,
        name,
        header_text: typeof body.header_text === 'string' ? body.header_text.trim() : 'Quick Menu',
        body_text: typeof body.body_text === 'string' ? body.body_text.trim() : 'Choose an option below:',
        footer_text: typeof body.footer_text === 'string' ? body.footer_text.trim() : 'Powered by FLYONGO',
        button_label: typeof body.button_label === 'string' ? body.button_label.trim() || 'View Options' : 'View Options',
        items,
        is_active: body.is_active !== false,
      }

      if (body.id) {
        const { data, error } = await supabase
          .from('interaktive_lists')
          .update(payload)
          .eq('id', String(body.id))
          .eq('account_id', accountId)
          .select('*')
          .single()
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        return NextResponse.json({ list: data })
      }

      const { data, error } = await supabase
        .from('interaktive_lists')
        .insert(payload)
        .select('*')
        .single()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ list: data }, { status: 201 })
    }

    // Default: WhatsApp Form
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name) return NextResponse.json({ error: 'Form name is required' }, { status: 400 })

    const formPayload = {
      account_id: accountId,
      created_by: userId,
      name,
      template_type: body.template_type || 'default',
      meta_flow_id: typeof body.meta_flow_id === 'string' ? body.meta_flow_id.trim() || null : null,
      status: body.status || 'active',
      intro_text: typeof body.intro_text === 'string' ? body.intro_text.trim() : 'Please complete this quick form:',
      submit_label: typeof body.submit_label === 'string' ? body.submit_label.trim() || 'Submit' : 'Submit',
      confirmation_message:
        typeof body.confirmation_message === 'string'
          ? body.confirmation_message.trim()
          : 'Thank you! We received your details.',
      schema: body.schema || { screens: [{ id: 'SCREEN_1', title: name, fields: [] }] },
    }

    if (body.id) {
      const { data, error } = await supabase
        .from('wa_forms')
        .update(formPayload)
        .eq('id', String(body.id))
        .eq('account_id', accountId)
        .select('*')
        .single()
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      return NextResponse.json({ form: data })
    }

    const { data, error } = await supabase
      .from('wa_forms')
      .insert(formPayload)
      .select('*')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ form: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const url = new URL(request.url)
    const id = url.searchParams.get('id')
    const kind = url.searchParams.get('kind')
    if (!id) return NextResponse.json({ error: 'id query param required' }, { status: 400 })

    const table = kind === 'interaktive_list' ? 'interaktive_lists' : 'wa_forms'
    const { error } = await supabase.from(table).delete().eq('id', id).eq('account_id', accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
