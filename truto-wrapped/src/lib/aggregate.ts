// Turns a year of unified records into the numbers the cards show. Pure: no I/O.
// Every input record is in Truto's unified shape; only timestamps, counts, logins and
// channel names are read. Message text, event titles and ticket names are never touched.

import { EMOJI } from './emoji.ts';
import { workType } from './types.ts';

const DAY = 864e5;

// Local weekday (0 = Monday) and hour for a timestamp in the team's time zone.
export function localParts(iso: string, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday), hour: +p.hour };
}

const inYear = (iso, year) => !!iso && new Date(iso).getUTCFullYear() === year;
const login = a => a?.username || a?.login || a?.name || a?.id || null;
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
const bump = (m, k, by = 1) => m.set(k, (m.get(k) || 0) + by);

type Rows = any[];
export type AggregateInput = { year: number; tz: string; personal?: boolean; prs?: Rows; reviews?: Rows; tickets?: Rows; messages?: Rows; events?: Rows; channelNames?: Record<string, string>; reviewsPartial?: boolean; prsCapped?: boolean };
export function aggregate({ year, tz, personal = false, prs = [], reviews = [], tickets = [], messages = [], events = [], channelNames = {}, prsCapped = false }: AggregateInput) {
  const out: any = { year };
  const stamps: (string | [string, number])[] = []; // every activity timestamp, for the peak-hour heatmap; with a number, it stands for that many
  const closes: string[] = []; // merged PRs and completed tickets

  // Pull requests: merged this year count as closed; the longest-lived one gets its own card.
  let longest: any = null;
  const byRepo = new Map<string, number>(); // public repos only: collect leaves out the names of private ones
  for (const p of prs) {
    if (p.repo && (inYear(p.created_at, year) || inYear(p.merged_at, year))) byRepo.set(p.repo, (byRepo.get(p.repo) || 0) + 1);
    if (inYear(p.created_at, year)) stamps.push(p.created_at);
    if (!inYear(p.merged_at, year)) continue;
    stamps.push(p.merged_at); closes.push(p.merged_at);
    const days = Math.round((+new Date(p.merged_at) - +new Date(p.created_at)) / DAY);
    if (!longest || days > longest.days) longest = { number: p.number, days, opened: p.created_at, merged: p.merged_at };
  }
  const prCount = closes.length;

  for (const t of tickets) {
    if (inYear(t.created_at, year)) stamps.push(t.created_at);
    if (inYear(t.completed_at, year)) { stamps.push(t.completed_at); closes.push(t.completed_at); }
  }

  if (closes.length) {
    const yearDays = (Math.min(Date.now(), Date.UTC(year + 1, 0, 1)) - Date.UTC(year, 0, 1)) / DAY;
    let weekend = 0, fri = 0, friLate = 0;
    for (const c of closes) {
      const { day, hour } = localParts(c, tz);
      if (day >= 5) weekend++;
      if (day === 4) { fri++; if (hour >= 18) friLate++; }
    }
    out.closed = { total: closes.length, prs: prCount, tickets: closes.length - prCount, perDay: Math.max(1, Math.round(closes.length / yearDays)), weekend, ...(prsCapped && prCount && { more: true }) }; // more: GitHub cut a month short, so it's at least this many
    if (fri) out.friday = { pct: Math.round(100 * friLate / fri), late: friLate };
  }
  if (longest && longest.days >= 7) out.longestPr = longest;
  if (byRepo.size) out.repos = top(byRepo, 5);

  // Reviews: the most generous reviewer, by login. Shown only with that person's OK.
  const byReviewer = new Map<string, number>();
  for (const r of reviews) {
    const at = r.submitted_at || r.created_at;
    if (!inYear(at, year)) continue;
    stamps.push(at);
    const who = login(r.author);
    if (who && !/\[bot\]$|^dependabot|^github-actions/i.test(who)) bump(byReviewer, who);
  }
  // Personal mode only has the person's own reviews: the card is reviews they gave, with no one else named.
  if (personal) { const n = byReviewer.get('you'); if (n) out.reviewer = { self: true, count: n }; }
  else if (byReviewer.size) { const [[who, count]] = top(byReviewer, 1); out.reviewer = { login: who, count }; }

  // Slack: messages per channel and reaction counts (read from remote_data, never the text).
  const byChannel = new Map<string, number>(), byEmoji = new Map<string, number>();
  const about = new Set<string>(); // channels too big to read whole: their messages stand for more than themselves
  for (const m of messages) {
    if (!inYear(m.created_at, year)) continue;
    const w = m.weight || 1;
    for (const x of m.remote_data?.reactions || []) { const n = x.name.replace(/::skin-tone-\d.*$/, ''); bump(byEmoji, Object.hasOwn(EMOJI, n) ? EMOJI[n] : `:${n}:`, (x.count || 1) * w); }
    if (m.written !== false) stamps.push([m.created_at, w]); // a bot or a notice isn't activity, but reactions and replies to it are the team's
    const ch = channelNames[m.channel?.id] || m.channel?.name;
    if (ch && m.n !== 0) bump(byChannel, ch, (m.n ?? 1) * w);
    if (ch && w > 1) about.add(ch);
  }
  // Two digits are as much as an estimate knows.
  const round = (n: number) => +n.toPrecision(2);
  for (const ch of about) if (byChannel.has(ch)) byChannel.set(ch, round(byChannel.get(ch)!));
  if (about.size) { for (const [k, n] of byEmoji) byEmoji.set(k, round(n)); out.about = [...about]; }
  if (byChannel.size) out.channels = top(byChannel, 5);
  if (byEmoji.size) out.reactions = top(byEmoji, 5);

  // Calendar: hours in meetings with at least one other attendee, and how many were "quick" (30 min or less).
  let ms = 0, quick = 0, n = 0;
  const seen = new Set<string>();
  for (const e of events) {
    if (!inYear(e.start_time, year) || e.status === 'cancelled' || !e.end_time) continue;
    if ((e.attendees?.length || 0) < 2) continue;
    const key = e.identifiers?.ical_uid ? e.identifiers.ical_uid + e.start_time : e.id; // the same meeting on two calendars counts once
    if (seen.has(key)) continue; seen.add(key);
    const d = +new Date(e.end_time) - +new Date(e.start_time);
    if (d <= 0 || d > DAY) continue;
    ms += d; n++; if (d <= 30 * 6e4) quick++;
  }
  const hours = Math.round(ms / 36e5);
  if (hours && personal) out.meetings = { hours, quick, count: n }; // under half an hour is no card; a team's would be one person's calendar

  // Peak hour: busiest local weekday and hour across everything above.
  if (stamps.length >= 20) {
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const s of stamps) { const [at, n] = typeof s === 'string' ? [s, 1] as const : s, { day, hour } = localParts(at, tz); grid[day][hour] += n; }
    let best: [number, number] = [0, 0];
    grid.forEach((r, d) => r.forEach((v, h) => { if (v > grid[best[0]][best[1]]) best = [d, h]; }));
    const max = grid[best[0]][best[1]];
    out.peak = { day: best[0], hour: best[1], grid: grid.map(r => r.map(v => +(v / max).toFixed(2))) };
  }

  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  // Saved as "genre", the name this card had first, so older Wrappeds keep playing.
  out.genre = workType({ personal, hour: out.peak?.hour, closed: out.closed, fridayPct: out.friday?.pct, longest: out.longestPr?.days, reviews: sum(byReviewer), messages: sum(byChannel), reactions: sum(byEmoji), meetingHours: out.meetings?.hours });
  return out;
}
