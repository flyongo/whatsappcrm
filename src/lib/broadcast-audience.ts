import type { SupabaseClient } from '@supabase/supabase-js';

import { fetchAllInChunks, fetchAllPages } from '@/lib/supabase/paged-query';
import type { Contact } from '@/types';

export type CustomFieldOperator = 'is' | 'is_not' | 'contains';

export interface CustomFieldFilter {
  fieldId: string;
  operator: CustomFieldOperator;
  value: string;
}

export type AudienceType = 'all' | 'tags' | 'list' | 'custom_field' | 'csv' | 'retarget';

export type RetargetSegment = 'delivered_not_replied' | 'read' | 'not_read' | 'failed';

export interface CsvAudienceRow {
  phone: string;
  name?: string;
}

export interface AudienceConfig {
  type: AudienceType;
  tagIds?: string[];
  listIds?: string[];
  customField?: CustomFieldFilter;
  csvContacts?: CsvAudienceRow[];
  /** Save uploaded file contacts into a named Contacts group/tag (default true). */
  saveCsvToContacts?: boolean;
  /** Group/tag name when saving uploaded broadcast contacts (defaults to Broadcast YYYY-MM-DD). */
  csvGroupName?: string;
  excludeTagIds?: string[];
  /** Exclude contacts who replied STOP / opted_out = true (default true). */
  skipOptedOut?: boolean;
  /** Frequency cap: skip contacts messaged by a broadcast in the last N hours. */
  skipRecentHours?: number;
  /** Retarget a segment from an earlier broadcast campaign. */
  retarget?: {
    broadcastId: string;
    segment: RetargetSegment;
  };
}

async function withContext<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch ${label}: ${message}`);
  }
}

export function fetchTaggedContactIds(
  db: SupabaseClient,
  tagIds: readonly string[],
): Promise<Set<string>> {
  return withContext('contact tags', async () => {
    const rows = await fetchAllInChunks<{ contact_id: string }, string>(
      tagIds,
      (slice, from, to) =>
        db
          .from('contact_tags')
          .select('contact_id')
          .in('tag_id', slice)
          .order('id')
          .range(from, to),
    );
    return new Set(rows.map((row) => row.contact_id));
  });
}

export function fetchCustomFieldContactIds(
  db: SupabaseClient,
  filter: CustomFieldFilter,
): Promise<Set<string>> {
  return withContext('custom field matches', async () => {
    const { fieldId, operator, value } = filter;
    const rows = await fetchAllPages<{ contact_id: string }>((from, to) => {
      let query = db
        .from('contact_custom_values')
        .select('contact_id')
        .eq('custom_field_id', fieldId);
      if (operator === 'is') query = query.eq('value', value);
      else if (operator === 'is_not') query = query.neq('value', value);
      else query = query.ilike('value', `%${value}%`);
      return query.order('id').range(from, to);
    });
    return new Set(rows.map((row) => row.contact_id));
  });
}

export function fetchContactsByIds(
  db: SupabaseClient,
  ids: readonly string[],
): Promise<Contact[]> {
  return withContext('contacts', () =>
    fetchAllInChunks<Contact, string>(ids, (slice, from, to) =>
      db.from('contacts').select('*').in('id', slice).order('id').range(from, to),
    ),
  );
}

export function fetchAllContacts(db: SupabaseClient): Promise<Contact[]> {
  return withContext('contacts', () =>
    fetchAllPages<Contact>((from, to) =>
      db.from('contacts').select('*').order('id').range(from, to),
    ),
  );
}

async function fetchExcludedIds(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<Set<string>> {
  if (!audience.excludeTagIds || audience.excludeTagIds.length === 0) {
    return new Set();
  }
  return fetchTaggedContactIds(db, audience.excludeTagIds);
}

function hasCustomFieldFilter(
  audience: AudienceConfig,
): audience is AudienceConfig & { customField: CustomFieldFilter } {
  return Boolean(audience.customField?.fieldId);
}

async function fetchRetargetContactIds(
  db: SupabaseClient,
  broadcastId: string,
  segment: RetargetSegment,
): Promise<Set<string>> {
  return withContext('retarget recipients', async () => {
    const rows = await fetchAllPages<{ contact_id: string | null }>((from, to) => {
      let query = db
        .from('broadcast_recipients')
        .select('contact_id')
        .eq('broadcast_id', broadcastId)
        .not('contact_id', 'is', null);

      if (segment === 'delivered_not_replied') {
        query = query.in('status', ['delivered', 'read']).is('replied_at', null);
      } else if (segment === 'read') {
        query = query.eq('status', 'read');
      } else if (segment === 'not_read') {
        query = query.in('status', ['sent', 'delivered']).is('read_at', null);
      } else if (segment === 'failed') {
        query = query.eq('status', 'failed');
      }
      return query.order('id').range(from, to);
    });
    return new Set(rows.map((r) => r.contact_id).filter((id): id is string => Boolean(id)));
  });
}

async function fetchAudienceContactIds(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<Set<string> | null> {
  if (audience.type === 'tags' && audience.tagIds && audience.tagIds.length > 0) {
    return fetchTaggedContactIds(db, audience.tagIds);
  }
  if (audience.type === 'list' && audience.listIds && audience.listIds.length > 0) {
    const { data, error } = await db
      .from('contact_list_members')
      .select('contact_id')
      .in('list_id', audience.listIds);
    if (error) throw new Error(error.message);
    return Array.from(new Set((data ?? []).map((r: { contact_id: string }) => r.contact_id)));
  }
  if (audience.type === 'custom_field' && hasCustomFieldFilter(audience)) {
    return fetchCustomFieldContactIds(db, audience.customField);
  }
  if (audience.type === 'retarget' && audience.retarget?.broadcastId) {
    return fetchRetargetContactIds(db, audience.retarget.broadcastId, audience.retarget.segment);
  }
  return null;
}

export async function resolveAudienceContacts(
  db: SupabaseClient,
  audience: AudienceConfig,
  resolveCsv: (rows: CsvAudienceRow[]) => Promise<Contact[]>,
): Promise<Contact[]> {
  const excluded = await fetchExcludedIds(db, audience);
  const skipOptedOut = audience.skipOptedOut !== false;
  const freqCutoff =
    audience.skipRecentHours && audience.skipRecentHours > 0
      ? Date.now() - audience.skipRecentHours * 60 * 60 * 1000
      : null;

  const keep = (contact: Contact) => {
    if (excluded.has(contact.id)) return false;
    if (skipOptedOut && contact.opted_out) return false;
    if (freqCutoff && contact.last_broadcast_at) {
      const ts = new Date(contact.last_broadcast_at).getTime();
      if (Number.isFinite(ts) && ts >= freqCutoff) return false;
    }
    return true;
  };

  if (audience.type === 'all') {
    return (await fetchAllContacts(db)).filter(keep);
  }
  if (audience.type === 'csv') {
    if (!audience.csvContacts) return [];
    return (await resolveCsv(audience.csvContacts)).filter(keep);
  }

  const ids = await fetchAudienceContactIds(db, audience);
  if (!ids) return [];
  const wanted = [...ids].filter((id) => !excluded.has(id));
  if (wanted.length === 0) return [];
  return (await fetchContactsByIds(db, wanted)).filter(keep);
}

export async function countAudience(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<number | null> {
  if (audience.type === 'csv') {
    return audience.csvContacts && audience.csvContacts.length > 0
      ? audience.csvContacts.length
      : null;
  }

  const skipOptedOut = audience.skipOptedOut !== false;

  if (audience.type === 'all') {
    let query = db.from('contacts').select('id', { count: 'exact', head: true });
    if (skipOptedOut) query = query.eq('opted_out', false);
    const { count, error } = await query;
    if (error) throw new Error(`Failed to count contacts: ${error.message}`);
    const total = count ?? 0;
    const excluded = await fetchExcludedIds(db, audience);
    return Math.max(0, total - excluded.size);
  }

  if (audience.type === 'custom_field' && !audience.customField?.value) {
    return null;
  }

  const ids = await fetchAudienceContactIds(db, audience);
  if (!ids) return null;
  const excluded = await fetchExcludedIds(db, audience);
  let size = 0;
  for (const id of ids) if (!excluded.has(id)) size++;
  return size;
}
