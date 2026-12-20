// The work types: which one a year makes you, the line it comes with, and what that person wears (see player/outfits.js).
export const TYPES: Record<string, string> = {
  'The 5 am Shipper': 'Done before anyone else logs in.',
  'The Early Bird': 'First in. Suspiciously awake.',
  'The Night Owl': 'Your best ideas have a bedtime problem.',
  'The Last One Out': 'Five o\'clock is more of a suggestion.',
  'The Weekend Warrior': 'Saturday is just Monday with snacks.',
  'The Friday Closer': 'You deploy on Fridays. We salute you.',
  'The Shipping Machine': 'Someone check if this one has an off switch.',
  'The Ticket Slayer': 'The backlog fears you.',
  'The Eagle Eye': 'Nothing gets merged without a second look.',
  'The Long Hauler': 'You don\'t give up on a pull request. Ever.',
  'The Town Crier': 'If it happened, you posted about it.',
  'The Emoji Diplomat': 'Why write a reply when there\'s a reaction for it?',
  'The Meeting Marathoner': 'You\'re on mute. You\'ve been on mute since March.',
  'The Nine to Fiver': 'In on time, out on time. Teach us.',
};

// Each habit is measured against what would already be a lot; the one furthest past that wins. With none past it, the
// busiest hour decides. A team does everything more, so its totals need to be higher.
export function workType(o: { personal: boolean; hour?: number; closed?: { total: number; prs: number; tickets: number; perDay: number; weekend: number }; fridayPct?: number; longest?: number; reviews: number; messages: number; reactions: number; meetingHours?: number }) {
  const c = o.closed, some = (c?.total || 0) >= 20, h = o.hour;
  const score: [string, number][] = [
    ['The Shipping Machine', c ? c.perDay / (o.personal ? 4 : 20) : 0],
    ['The Weekend Warrior', some ? c!.weekend / c!.total / .25 : 0],
    ['The Friday Closer', some ? (o.fridayPct || 0) / 40 : 0],
    ['The Ticket Slayer', c && c.tickets >= (o.personal ? 150 : 1500) && c.tickets > 3 * c.prs ? 1.2 : 0],
    ['The Eagle Eye', o.personal && o.reviews >= 30 ? o.reviews / (1.5 * Math.max(c?.prs || 0, 20)) : 0], // a team's reviews may still be arriving
    ['The Long Hauler', (o.longest || 0) / (o.personal ? 90 : 240)],
    ['The Town Crier', o.messages / (o.personal ? 2500 : 60000)],
    ['The Emoji Diplomat', o.reactions >= 50 ? o.reactions / Math.max(o.messages, 1) / .6 : 0],
    ['The Meeting Marathoner', (o.meetingHours || 0) / 600],
    ['The Night Owl', h !== undefined && (h >= 21 || h < 4) ? 1.3 : 0],
    ['The 5 am Shipper', h !== undefined && h >= 4 && h < 7 ? 1.3 : 0],
  ];
  const best = score.reduce((a, b) => (b[1] > a[1] ? b : a));
  if (best[1] >= 1) return best[0];
  return h === undefined ? null : h < 9 ? 'The Early Bird' : h >= 17 ? 'The Last One Out' : 'The Nine to Fiver';
}
