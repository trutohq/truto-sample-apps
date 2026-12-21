// Reads a year of records from every connected account through Truto, then reduces them
// to card numbers. Raw records only live in memory for the length of one build.
import { aggregate } from './aggregate.ts';
import { pixelFace } from './face.ts';
import type { Look } from './look.ts';
import { emojiUrl, picture } from './images.ts';
import { CODE, githubPulls, readChannel, readTickets, whoAmI } from './sources.ts';
import { toolFor } from './tools.ts';

// Truto also has Google's and Microsoft's whole suites as one integration each; their calendars read the same way.
export const slotOf = (integration: string) => toolFor(integration)?.slot || (['google', 'microsoft'].includes(integration) ? 'calendar' : null);

const old = (iso, before) => !iso || new Date(iso) < before;
// Personal mode: is this author/assignee the person who connected the account? Ids are compared as strings (GitHub's are numbers).
const same = (me, x) => !!(me && x) && ((me.id != null && String(x.id) === String(me.id)) || (!!me.username && x.username === me.username));
// shortcut: a hard cap per account keeps one huge Jira from running for hours; raise it once builds run as a queue job.
// A Slack channel past it is counted from evenly spaced weeks instead (readChannel), and its numbers say "about".
const CAP = 20000;
// Slack lists joins, deleted posts and bots as messages too. Only what a person wrote counts as one; in personal mode
// the author is already known to be them, so a post they made through an app stays.
// A bot's PRs (Dependabot, Renovate, GitHub Actions) aren't the team's work.
export const isBot = (a: any) => /\[bot\]$|^dependabot|^github-actions|^renovate/i.test(a?.username || a?.login || '');
const wrote = (m, personal) => [undefined, null, '', 'thread_broadcast', 'file_share', 'me_message'].includes(m.remote_data?.subtype) && (personal || !m.remote_data?.bot_id);
const REVIEW_BUDGET = 3000; // a build, only where reviews can't be read together with their pull requests; GitHub allows about 5,000 calls an hour, and the rest are read an hour later (build.ts)
const FACES = 18; // two full rows in the opening
// A teammate in the story: their photo as pixels, or a drawn look. While an assistant still has to draw them, only the photo's
// address is kept, never the photo. n is the number the assistant knows them by.
export type Face = { id: string; img?: string; look?: Look; url?: string; n?: number };
// shortcut: Slack allows about 50 thread reads a minute, so past 300 of a person's threads their replies are undercounted; raise it with CAP.
const THREAD_BUDGET = 300;

// Dropped as each page arrives: text is never used, and a big repo's raw records would fill the Worker's 128 MB.
const lean = (page, remote = false) => {
  for (const x of page) { for (const k of ['title', 'body', 'description', 'attachments']) delete x[k]; if (!remote) delete x.remote_data; else for (const k of ['text', 'blocks', 'attachments', 'files']) delete x.remote_data?.[k]; }
};

async function pool(items, n, fn) {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); }));
}

// resume: { reviewed: [keys], reviews: [...] } from an earlier build that GitHub cut short. collect fills it in
// again; the caller keeps it only while data.reviewsPartial is set. It holds timestamps and logins, never text.
export async function collect(truto: any, team: any, progress: (label: string, n: number) => void = () => {}, resume: any = {}, onStory: (cards: any) => Promise<unknown> = async () => {}) {
  const year = team.year, start = new Date(Date.UTC(year, 0, 1)), end = new Date(Date.UTC(year + 1, 0, 1));
  const data: any = { prs: [], reviews: [], tickets: [], messages: [], events: [], channelNames: {} };
  let bundled = !!truto.graphql, reviewCalls = 0, threadReads = 0, messages = 0, slack: string | null = null;
  const done = new Set(resume.reviewed || []);
  const toReview: (() => Promise<void>)[] = [], posts = new Map<string, number>(); // who wrote how much, only to pick whose photo to use
  let faces: Face[] = [];
  const photos: Record<string, string | null> = {};
  data.reviews.push(...(resume.reviews || []));
  const count = (label, n) => progress(label, n);
  const personal = team.kind === 'me';

  // Different services, so they are read side by side; each keeps to its own limits inside.
  await Promise.all(team.accounts.map(acc => readAccount(acc).catch((e: any) => {
    e.tool ??= toolFor(acc.integration)?.name || acc.integration; // so the error can say which tool refused
    if (e.missing && !e.say) e.say = `${e.tool} wasn't given every permission it asks for. Disconnect it, connect again and allow them all.`;
    // A calendar that refuses (Google can turn down a sign-in a minute after it was made) only loses the meetings card, when there is more to count.
    if (acc.slot === 'calendar' && team.accounts.some((a: any) => a.id && a !== acc)) {
      console.error('calendar left out:', e.status ?? e);
      resume.note = [resume.note, e.missing ? `${e.say} Until then the meetings card is left out.` : `${e.tool} turned down the sign-in, so the meetings card is left out.`].filter(Boolean).join(' ');
      return;
    }
    throw e;
  })));
  async function readAccount(acc: any) {
    const id = acc.id;
    if (!id) return;
    // Personal mode reads only the person's own records, found through Truto's unified "me".
    let me: any = null;
    if (personal && acc.slot !== 'calendar') {
      me = await whoAmI(truto, acc.integration, id);
      if (!me) throw Object.assign(new Error('Could not tell who you are in ' + acc.integration), { status: 404 });
      if (team.usePhoto) photos[acc.integration] = await portrait(acc.integration, me);
    }
    const mine = x => !personal || same(me, x);
    if (CODE[acc.integration]) {
      const r = await CODE[acc.integration](truto, id, year, me, mine, lean);
      data.prs.push(...r.prs); count('Pull requests', data.prs.length);
      data.reviews.push(...r.reviews.map(at => ({ author: { username: 'you' }, submitted_at: at, created_at: at })));
      if (r.reviews.length) count('Reviews', data.reviews.length);
    } else if (acc.slot === 'code') {
      // Answering comments on your own PR arrives as a review; it isn't one.
      // One per person per PR: each reply in a review thread is a review to GitHub, so one PR could count ten times.
      const addReviews = (rv, prAuthor) => { const seen = new Set(); for (const x of rv) if (mine(x.author) && !same(prAuthor, x.author) && !seen.has(x.author?.username) && seen.add(x.author?.username)) data.reviews.push({ author: personal ? { username: 'you' } : { username: x.author?.username }, submitted_at: x.submitted_at, created_at: x.created_at }); count('Reviews', data.reviews.length); };
      const mergedInYear = p => p.merged_at && new Date(p.merged_at) >= start && new Date(p.merged_at) < end && !(personal && same(me, p.author)); // you can't review your own PR
      // The slow way, for when githubPulls is refused: one reviews call per PR, so big repos can use up GitHub's hourly limit (~5,000 calls). Past REVIEW_BUDGET calls,
      // or once GitHub says no (403/429), reviews stop and the build carries on. PRs already read are kept in `resume`,
      // so the next build only reads the rest.
      const reviewsFor = async (owner, repo, number, prId, prAuthor: any = null) => {
        const key = `${owner}/${repo}#${number}`;
        if (done.has(key)) return;
        if (reviewCalls >= REVIEW_BUDGET) { data.reviewsPartial = true; return; }
        reviewCalls++;
        let rv;
        try { rv = await truto.list('ci-cd/reviews', id, { owner, repo, pull_request: { number, id: prId } }); }
        catch (e: any) {
          // A refusal (a permission, or an organization's SAML sign-in) won't pass on retry: skip that PR like a 404.
          if (e.status === 403 && (e.missing || e.saml)) { done.add(key); return; }
          if (e.status === 403 || e.status === 429) { reviewCalls = REVIEW_BUDGET; data.reviewsPartial = true; return; }
          if (e.status === 404) { done.add(key); return; } // a PR in a repo this account can no longer see: skip it
          if (e.status >= 500) { data.reviewsPartial = true; return; } // still failing after the client's retries: one PR's reviews aren't worth the whole build
          throw e;
        }
        addReviews(rv, prAuthor);
        done.add(key);
      };
      // Personal: GitHub search, scoped to this person and this year, instead of paging every PR in every repo.
      let searched = false;
      if (personal && truto.search && me.username) {
        try {
          const who = me.username, span = `${year}-01-01..${year}-12-31`, byUrl = new Map();
          // GitHub search stops at 1,000 results per query, so a busier year is searched month by month.
          // A month still at 1,000 is left as is (splitting further costs minutes of search limit); the count then says "1,000+".
          let capped = false;
          const find = async (q: string, field: string, last = '') => {
            const r = await truto.search('search-issues', id, `${q} ${field}:${last ? `>=${year}-01-01` : span}`);
            if (r.length < 1000) return r;
            const out: any[] = [], day = (m: number, d: number) => new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
            for (let m = 0; m < 12; m++) {
              const r = await truto.search('search-issues', id, `${q} ${field}:${m === 11 && last ? `>=${day(11, 1)}` : `${day(m, 1)}..${day(m + 1, 0)}`}`);
              if (r.length >= 1000) capped = true;
              out.push(...r);
            }
            return out;
          };
          for (const f of ['created', 'merged']) for (const it of await find(`is:pr author:${who}`, f)) byUrl.set(it.html_url || it.id, it);
          data.prsCapped = capped;
          // Repo names go on a shareable card, so only public repos are named.
          const pub = new Set();
          for (const f of ['created', 'merged']) for (const it of await find(`is:pr is:public author:${who}`, f)) pub.add(it.html_url || it.id);
          for (const it of byUrl.values()) data.prs.push({ number: it.number, created_at: it.created_at, merged_at: it.pull_request?.merged_at ?? null, repo: pub.has(it.html_url || it.id) ? (it.repository_url || '').split('/').pop() || undefined : undefined });
          count('Pull requests', data.prs.length);
          const reviewed = await find(`is:pr reviewed-by:${who} -author:${who}`, 'updated', 'open'); // reviews of this year can sit on PRs updated since
          searched = true;
          // Truto's GitHub PR id is the PR number.
          for (const it of reviewed) { const [owner, repo] = (it.repository_url || '').split('/').slice(-2); if (owner && repo) toReview.push(() => reviewsFor(owner, repo, it.number, String(it.number))); }
        } catch (e: any) {
          if (searched) throw e;
          console.error('GitHub search failed, reading repo by repo instead:', e.status ?? e);
          data.prs = [];
        }
      }
      let seen = 0;
      const repos = searched ? [] : await truto.list('ci-cd/repos', id);
      // Merging is a push, so a repo nobody pushed to this year has nothing to count.
      await pool(repos.filter(r => !r.remote_data?.pushed_at || !old(r.remote_data.pushed_at, start)), 6, async r => {
        const owner = typeof r.owner === 'object' ? (r.owner?.login || r.owner?.username || r.owner?.name) : r.owner || r.remote_data?.owner?.login;
        const repo = r.name, named = (r.remote_data?.private ?? r.private) === false || r.visibility === 'public' ? repo : undefined;
        if (!owner || !repo) return;
        if (bundled) try {
          let mark = 0;
          const pulls = await githubPulls(truto, id, owner, repo, start, n => { seen += n - mark; mark = n; count('Pull requests', seen); });
          for (const p of pulls) {
            if (mine(p.author) && !isBot(p.author)) data.prs.push({ number: p.number, created_at: p.created_at, merged_at: p.merged_at, repo: named });
            const key = `${owner}/${repo}#${p.number}`;
            if (mergedInYear(p) && !done.has(key)) { addReviews(p.reviews, p.author); done.add(key); }
          }
          return;
        } catch (e: any) { console.error('reading reviews one by one instead:', e.status ?? e); if (e.refused) bundled = false; }
        // Newest first; a PR opened over a year before January can't have merged this year in a way worth a card.
        const cutoff = new Date(+start - 365 * 864e5);
        const prs = await truto.list('ci-cd/pull-requests', id, { owner, repo, status: 'all' },
          page => { lean(page); return !(page.length && page.every(p => old(p.created_at, cutoff))); });
        for (const p of prs) if (mine(p.author) && !isBot(p.author)) data.prs.push({ number: p.number, created_at: p.created_at, merged_at: p.merged_at, repo: named });
        count('Pull requests', data.prs.length);
        for (const p of prs.filter(mergedInYear)) toReview.push(() => reviewsFor(owner, repo, p.number, p.id, p.author));
      });
      count('Pull requests', data.prs.length);
    }
    if (acc.slot === 'tickets') {
      data.tickets.push(...await readTickets(truto, acc.integration, id, year, me, mine, lean, CAP));
      count('Tickets', data.tickets.length);
    }
    if (acc.slot === 'chat') {
      slack = id;
      // Re-check at build time: only channels that are public right now are read, whatever was saved.
      const ok = new Map<string, { name: string; member?: boolean }>((await listChannels(truto, id)).map(c => [c.id, c]));
      let slow = false;
      const unjoined: string[] = [];
      await pool((team.channels || []).filter(c => ok.has(c.id)), 4, async ch => {
        if (slow) return;
        if (ok.get(ch.id)?.member === false && truto.join) {
          try { await truto.join(id, ch.id); } catch (e: any) { console.error('could not join a channel:', e.status ?? e); unjoined.push('#' + ok.get(ch.id)!.name.replace(/^#/, '')); return; }
        }
        data.channelNames[ch.id] = '#' + ok.get(ch.id)!.name.replace(/^#/, ''); // Slack's own name, not what was saved
        const unified = async () => [{ weight: 1, rows: await truto.list('instant-messaging/messages', id, { channel: { id: ch.id, type: 'channel' } },
          (page, all) => { lean(page, true); return all.length < CAP && !(page.length && page.every(m => old(m.created_at, start))); }) }];
        const parts = truto.history ? await readChannel(truto, id, ch.id, start, end, CAP).catch(e => {
          if (e.slow) { slow = true; return []; }
          if (e.status >= 400 && e.status < 500 && e.status !== 429) return unified();
          throw e;
        }) : await unified();
        for (const { rows: msgs, weight } of parts) {
          const add = (m, replies = 0) => {
            const written = wrote(m, personal);
            // A reply also sent to the channel is already in its thread's reply count.
            const n = replies + (written && !(!personal && m.remote_data?.subtype === 'thread_broadcast') ? 1 : 0);
            data.messages.push({ created_at: m.created_at, channel: { id: ch.id }, written, n, weight, remote_data: { reactions: (m.remote_data?.reactions || []).map(r => ({ name: r.name, count: r.count })) } });
            messages += n * weight;
            if (written && m.author?.id) posts.set(m.author.id, (posts.get(m.author.id) || 0) + weight);
          };
          // Slack's channel history leaves thread replies out. A team only needs each thread's reply count (bots' replies included).
          for (const m of msgs) if (mine(m.author)) add(m, personal || old(m.created_at, start) ? 0 : m.remote_data?.reply_count || 0);
          count('Slack messages', Math.round(messages));
          // A person's own replies have to be read, but only in threads they replied in (or where Slack cut the list of repliers short).
          const threads = personal ? msgs.filter(m => { const r = m.remote_data || {}; return r.reply_count && !old(m.created_at, start) && (r.reply_users?.includes(me.id) || r.reply_users_count > (r.reply_users?.length || 0)); }) : [];
          await pool(threads, 3, async m => {
            if (threadReads >= THREAD_BUDGET) return;
            threadReads++;
            try { for (const x of await truto.list('instant-messaging/messages', id, { channel: { id: ch.id, type: 'channel' }, parent: { id: m.remote_data.ts } })) if (mine(x.author) && x.remote_data?.subtype !== 'thread_broadcast') add(x); }
            catch (e: any) {
              if (e.status === 429) threadReads = THREAD_BUDGET; // Slack's limit: keep what was read
              else if (e.status !== 404) throw e; // 404: the thread was deleted meanwhile
            }
            count('Slack messages', Math.round(messages));
          });
        }
      });
      if (unjoined.length && !slow) {
        const why = `Truto's app could not join ${unjoined.join(', ')} to read ${unjoined.length > 1 ? 'them' : 'it'}`;
        // Nothing read at all: say so instead of a story with the Slack cards silently missing.
        if (unjoined.length === (team.channels || []).filter(c => ok.has(c.id)).length && !team.accounts.some(a => a.id && a !== acc))
          throw Object.assign(new Error(why), { say: why + '. Reconnect Slack and try again.' });
        resume.note = why + (unjoined.length === (team.channels || []).length ? ', so the Slack cards are left out.' : ', so ' + (unjoined.length > 1 ? 'they are' : 'it is') + ' left out.');
      }
      if (slow) {
        const why = "Slack lets Truto's app read only 15 messages a minute in your workspace, too few to count a year";
        if (!team.accounts.some(a => a.id && a !== acc)) throw Object.assign(new Error(why), { say: why + '. Connect another tool as well.' });
        resume.note = why + ', so the Slack cards are left out.'; data.messages = []; messages = 0; count('Slack messages', 0);
      }
      if (!personal && team.usePhoto) faces = await teamFaces(truto, id, posts, team.noFaces || [], team.draw);
    }
    if (acc.slot === 'calendar') {
      const q: any = { start_time: start.toISOString(), end_time: end.toISOString(), expand_recurring: true };
      if (['googlecalendar', 'google'].includes(acc.integration)) q.calendar = { id: 'primary' };
      const ev = await truto.list('calendar/events', id, q, (page, all) => { lean(page); return all.length < CAP; });
      for (const e of ev) data.events.push({ id: e.id, start_time: e.start_time, end_time: e.end_time, status: e.status, attendees: (e.attendees || []).map(() => 1), identifiers: { ical_uid: e.identifiers?.ical_uid } });
      count('Calendar events', data.events.length);
    }
  }
  const sum = () => aggregate({ year, tz: team.tz, personal, ...data });
  // Everything but the reviews is in: a team can play its story while they are read, which takes far longer.
  const story = sum();
  // Custom emoji that made the card become pictures. Needs Slack's emoji:read permission; without it they keep their name.
  const custom = (story.reactions || []).filter(r => r[0].startsWith(':'));
  if (custom.length && slack && truto.emoji) {
    const list = await truto.emoji(slack).catch((e: any) => { console.error('custom emoji unavailable:', e.status ?? e); return {}; });
    await Promise.all(custom.map(async r => { const src = await picture(emojiUrl(list, r[0].slice(1, -1))); if (src) r.push(src); }));
  }
  // At work, Slack is where people show their face; GitHub's is often a logo or a cat.
  const avatar = photos.slack || photos.github || photos.gitlab;
  if (avatar) story.avatar = avatar;
  if (faces.length) story.faces = faces;
  if (!personal && toReview.length) await onStory({ ...story, reviewer: undefined });

  await pool(toReview, 6, f => f());
  resume.reviewed = [...done]; resume.reviews = data.reviews; resume.partial = !!data.reviewsPartial;
  const cards = { ...sum(), ...(story.reactions && { reactions: story.reactions }), ...(story.avatar && { avatar: story.avatar }), ...(faces.length && { faces }) };
  // With reviews still missing, the top reviewer could be the wrong person: no card until all are read.
  if (!personal && resume.partial) delete cards.reviewer;
  return cards;
}

// Where each tool keeps the photo of the person who connected it. Only photos they added themselves.
const PHOTO: Record<string, (me: any, big?: boolean) => string | null> = {
  slack: (me, big) => { const p = me.remote_data?.profile; return p?.is_custom_image ? (big && p.image_512) || p.image_192 : null; },
  github: (me, big) => { const u = me.remote_data?.avatar_url; return u ? `${u}${u.includes('?') ? '&' : '?'}s=${big ? 400 : 200}` : null; },
  gitlab: me => me.avatar || null,
};
// The photo itself, for Claude to draw them from: read when asked for, handed over and never stored.
export async function ownPhoto(truto: any, accounts: { id: string | null; integration: string }[]): Promise<string | null> {
  for (const tool of ['slack', 'github', 'gitlab']) {
    const acc = accounts.find(a => a.id && a.integration === tool);
    const me = acc && await whoAmI(truto, tool, acc.id!).catch(() => null), photo = me && (await picture(PHOTO[tool](me, true)) || await picture(PHOTO[tool](me)));
    if (photo) return photo;
  }
  return null;
}
// Their own photo as pixels. The photo itself is never stored, and one we can't read never fails a build.
async function portrait(integration: string, me: any) {
  const url = PHOTO[integration]?.(me), photo = url && await picture(url);
  try { return (photo && pixelFace(photo)?.img) || null; } catch (e) { console.error('no portrait:', (e as Error).message); return null; }
}

// The people who wrote most in the chosen channels, after whoever connected Slack: it is their story too. Bots, guests from other companies, people who
// left and anyone taken out before are skipped. A photo that can't be read is skipped too, and never fails a build.
async function teamFaces(truto: any, id: string, posts: Map<string, number>, skip: string[], draw?: boolean): Promise<Face[]> {
  const clean: Face[] = [], busy: Face[] = [];
  try {
    const maker = (await whoAmI(truto, 'slack', id).catch(() => null))?.id, rank = (u: any) => (u.id === maker ? Infinity : posts.get(u.id)!);
    const no = new Set(skip), ok = (u: any) => { const r = u.remote_data || {}; return r.profile?.is_custom_image && !r.is_bot && !r.deleted && !r.is_restricted && !r.is_ultra_restricted && (posts.has(u.id) || u.id === maker) && !no.has(u.id); };
    const people = (await truto.list('user-directory/users', id)).filter(ok).sort((a, b) => rank(b) - rank(a));
    if (draw) return people.slice(0, FACES).map((u, i) => ({ id: u.id, n: i + 1, url: u.remote_data.profile.image_192 }));
    // A face on a plain wall reads best at this size, so look a little further for those; busy photos fill what is left.
    for (const u of people.slice(0, FACES * 3)) {
      if (clean.length === FACES) break;
      const photo = await picture(u.remote_data.profile.image_192);
      try { const p = photo && pixelFace(photo); if (p) (p.clean ? clean : busy).push({ id: u.id, img: p.img }); } catch (e) { console.error('no portrait:', (e as Error).message); }
    }
  } catch (e) { console.error('team photos unavailable:', (e as any).status ?? e); }
  return [...clean, ...busy].slice(0, FACES);
}

// Allowlist, not blocklist: only ordinary public channels. Truto's unified types are channel,
// private_channel, dm, group_dm and shared_channel; Slack Connect (shared) channels are left out too.
export const isPublic = c => (c.type === 'channel' || c.type === 'public') && c.status !== 'archived'
  && !['is_private', 'is_im', 'is_mpim', 'is_ext_shared', 'is_archived'].some(k => c.remote_data?.[k] === true);

// Public channels the Slack account can see, for the channel picker.
export async function listChannels(truto, accountId) {
  const ch = await truto.list('instant-messaging/channels', accountId, { exclude_archived: true });
  return ch.filter(isPublic)
    .map(c => ({ id: c.id, name: c.name, members: c.remote_data?.num_members ?? null, member: c.remote_data?.is_member }))
    .sort((a, b) => (b.members || 0) - (a.members || 0));
}
