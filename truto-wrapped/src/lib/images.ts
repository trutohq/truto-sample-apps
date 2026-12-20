// Small pictures from Slack's, GitHub's and GitLab's public image hosts: custom emoji, and profile photos. Returned as data: URIs so the
// share page never calls Slack. Only these hosts are fetched, whatever URL comes back from the API.
const HOSTS = new Set(['emoji.slack-edge.com', 'avatars.slack-edge.com', 'avatars.githubusercontent.com', 'gitlab.com', 'secure.gravatar.com']);
const MAX = 256 * 1024; // Slack caps custom emoji at 128 KB

export async function picture(url: unknown, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || (u.hostname === 'gitlab.com' && !u.pathname.startsWith('/uploads/'))) return null; // on gitlab.com, only uploaded avatars
    const r = await fetchImpl(u, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(png|gif|jpeg|webp)$/.test(type)) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length > MAX) return null;
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    return `data:${type};base64,${btoa(s)}`;
  } catch { return null; } // a missing picture never fails a build
}

// Slack's emoji list maps a name to a URL, or to "alias:<other name>".
export function emojiUrl(list: Record<string, string>, name: string) {
  let v: string | undefined = list[name];
  for (let i = 0; i < 5 && v?.startsWith('alias:'); i++) v = list[v.slice(6)];
  return v && !v.startsWith('alias:') ? v : null;
}
