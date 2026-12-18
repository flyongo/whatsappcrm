import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';

interface BulkDeleteBody {
  mode: 'by_date' | 'by_tag';
  date?: string; // YYYY-MM-DD
  tagId?: string;
  preview?: boolean;
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as BulkDeleteBody | null;

    if (!body || (body.mode !== 'by_date' && body.mode !== 'by_tag')) {
      return NextResponse.json({ error: 'Invalid bulk delete mode' }, { status: 400 });
    }

    if (body.mode === 'by_date') {
      if (!body.date || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
        return NextResponse.json({ error: 'Valid date (YYYY-MM-DD) is required' }, { status: 400 });
      }
      const startIso = `${body.date}T00:00:00.000Z`;
      const nextDay = new Date(`${body.date}T00:00:00.000Z`);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const endIso = nextDay.toISOString();

      if (body.preview) {
        const { count, error } = await supabase
          .from('contacts')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', accountId)
          .gte('created_at', startIso)
          .lt('created_at', endIso);

        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ count: count ?? 0 });
      }

      const { data: deleted, error } = await supabase
        .from('contacts')
        .delete()
        .eq('account_id', accountId)
        .gte('created_at', startIso)
        .lt('created_at', endIso)
        .select('id');

      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ deletedCount: deleted?.length ?? 0 });
    }

    // mode === 'by_tag'
    if (!body.tagId) {
      return NextResponse.json({ error: 'tagId is required' }, { status: 400 });
    }

    const { data: tagLinks, error: linkErr } = await supabase
      .from('contact_tags')
      .select('contact_id')
      .eq('tag_id', body.tagId);

    if (linkErr) return NextResponse.json({ error: linkErr.message }, { status: 500 });

    const contactIds = (tagLinks ?? []).map((r: { contact_id: string }) => r.contact_id);
    if (contactIds.length === 0) {
      return NextResponse.json(body.preview ? { count: 0 } : { deletedCount: 0 });
    }

    if (body.preview) {
      const { count, error } = await supabase
        .from('contacts')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId)
        .in('id', contactIds);

      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ count: count ?? 0 });
    }

    // Delete in chunks of 500 to stay well under PostgREST URL limits
    let deletedCount = 0;
    for (let i = 0; i < contactIds.length; i += 500) {
      const chunk = contactIds.slice(i, i + 500);
      const { data: deleted, error } = await supabase
        .from('contacts')
        .delete()
        .eq('account_id', accountId)
        .in('id', chunk)
        .select('id');

      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      deletedCount += deleted?.length ?? 0;
    }

    return NextResponse.json({ deletedCount });
  } catch (err) {
    return toErrorResponse(err);
  }
}
