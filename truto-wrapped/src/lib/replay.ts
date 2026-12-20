// Dev only: record what Truto returns during one real build, then replay it while working on cards, type and pace,
// so GitHub's rate limit is only spent when the data itself is being tested. Set in .env:
//   TRUTO_RECORD=1   saves every list/search answer to the local KV, as rec:<key>
//   TRUTO_REPLAY=1   serves them back; connect works like mock mode
// Recordings are keyed by resource and query, not by account, so a replay build needs no live connection.
// Text fields (message text, PR titles and bodies) are dropped before saving: the cards never use them.
import { createHash } from 'node:crypto';

const TEXT = new Set(['text', 'body', 'title', 'description', 'blocks', 'attachments', 'files', 'subject', 'name_normalized', 'topic', 'purpose']);
export const strip = v => Array.isArray(v) ? v.map(strip)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !TEXT.has(k)).map(([k, x]) => [k, strip(x)])) : v;
// Channel names are needed for the picker and the channels card, so they stay; everything else named above goes.
// Of people, only what picking a photo needs: no names, emails or phone numbers.
const person = u => ({ id: u.id, remote_data: { ...Object.fromEntries(['is_bot', 'deleted', 'is_restricted', 'is_ultra_restricted'].map(k => [k, u.remote_data?.[k]])), profile: { is_custom_image: u.remote_data?.profile?.is_custom_image, image_192: u.remote_data?.profile?.image_192 } } });
const keep = (resource, rows) => resource === 'user-directory/users' ? rows.map(person) : resource === 'instant-messaging/channels' ? rows : strip(rows);
const key = (kind, resource, q) => createHash('sha1').update(JSON.stringify([kind, resource, q])).digest('hex').slice(0, 16);

export function recorder(truto, store) {
  const save = async (k, rows) => { await store.put('rec:' + k, rows).catch(e => console.error('not recorded:', e.message)); return rows; };
  return { ...truto,
    list: async (resource, id, query = {}, onPage) => save(key('list', resource, query), keep(resource, await truto.list(resource, id, query, onPage))),
    ...(truto.graphql && { graphql: async (id, q, vars) => save(key('graphql', q, vars), await truto.graphql(id, q, vars)) }),
    ...(truto.history && { history: async (id, q) => save(key('history', 'history', q), await truto.history(id, q)) }),
    ...(truto.emoji && { emoji: async id => save(key('emoji', 'emoji', {}), await truto.emoji(id)) }),
    ...(truto.search && { search: async (resource, id, q) => save(key('search', resource, q), strip(await truto.search(resource, id, q))) }) };
}

export function replayer(mock, store) {
  const load = async (k, what) => {
    const rows = await store.get('rec:' + k);
    if (!rows) throw Object.assign(new Error(`No recording for ${what}. Record a real build first (TRUTO_RECORD=1).`), { status: 404 });
    return rows;
  };
  return { ...mock,
    list: (resource, id, query = {}) => load(key('list', resource, query), resource),
    graphql: (id, q, vars) => load(key('graphql', q, vars), 'pull requests'),
    history: (id, q) => load(key('history', 'history', q), 'messages'),
    emoji: () => load(key('emoji', 'emoji', {}), 'custom emoji'),
    search: (resource, id, q) => load(key('search', resource, q), q) };
}
