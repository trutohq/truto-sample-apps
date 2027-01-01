// A stand-in for Truto when TRUTO_MOCK=1, so the whole flow runs locally without an API token.
// Same interface as trutoClient; data is generated from a fixed seed.
import { wrappedYear } from './year.ts';

const PEOPLE = ['milo', 'theo', 'felix', 'clara', 'oscar', 'hugo', 'jonas', 'silas', 'ezra', 'nora', 'iris', 'marcus', 'simon', 'robin', 'juno', 'stella', 'arlo', 'otis'];
const CHANNELS = [['C1', 'truto-alerts', 15], ['C2', 'random', 22], ['C3', 'pr-reviews', 18], ['C4', 'general', 24], ['C5', 'fitness-challenge', 12], ['C6', 'truto', 27]];

const KNOWN = ['user-directory/me', 'ci-cd/repos', 'ci-cd/pull-requests', 'ci-cd/reviews', 'ticketing/tickets', 'instant-messaging/channels', 'instant-messaging/messages', 'calendar/events'];

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function fake(resource, year, rnd) {
  const t = (fn = () => rnd()) => {
    const d = new Date(Date.UTC(year, 0, 1) + Math.floor(fn() * 330) * 864e5);
    d.setUTCHours([0, 3, 4, 5, 6, 8, 10, 13][Math.floor(rnd() * 8)], Math.floor(rnd() * 60)); // IST-ish working hours plus early mornings
    return d.toISOString();
  };
  const after = (iso, maxDays) => new Date(+new Date(iso) + rnd() * maxDays * 864e5).toISOString();
  const n = { 'user-directory/me': 1, 'ci-cd/repos': 3, 'ci-cd/pull-requests': 600, 'ci-cd/reviews': 2, 'ticketing/tickets': 1400, 'instant-messaging/messages': 1400, 'calendar/events': 700, 'instant-messaging/channels': CHANNELS.length }[resource] || 0;
  return Array.from({ length: n }, (_, i) => {
    switch (resource) {
      case 'user-directory/me': return { id: 'U014', username: 'robin', name: 'Robin' };
      case 'ci-cd/repos': return { id: 'r' + i, name: ['truto', 'truto-app', 'kyoto2'][i], owner: { login: 'trutohq' } };
      case 'ci-cd/pull-requests': { const c = t(); return { id: 'p' + i, number: 100 + i, created_at: c, merged_at: rnd() < .8 ? after(c, i === 7 ? 220 : 6) : null, author: { id: 'G' + (i % 18), username: PEOPLE[i % 18] } }; }
      case 'ci-cd/reviews': return { author: { username: rnd() < .35 ? 'robin' : PEOPLE[Math.floor(rnd() * 18)] }, submitted_at: t() };
      case 'ticketing/tickets': { const c = t(); return { id: 'T' + i, created_at: c, completed_at: rnd() < .85 ? after(c, 9) : null, assignees: [{ id: 'U' + String(i % 18).padStart(3, '0') }] }; }
      case 'instant-messaging/channels': { const [id, name, m] = CHANNELS[i]; return { id, name, type: 'public', remote_data: { num_members: m } }; }
      case 'instant-messaging/messages': return { id: 'm' + i, created_at: t(), author: { id: 'U' + String(i % 18).padStart(3, '0') }, remote_data: rnd() < .4 ? { reactions: [{ name: ['pray', 'pray', 'fire', 'eyes', 'white_check_mark', 'joy'][Math.floor(rnd() * 6)], count: 1 + Math.floor(rnd() * 4) }] } : {} };
      case 'calendar/events': { const s = t(); return { id: 'e' + i, start_time: s, end_time: new Date(+new Date(s) + [15, 30, 30, 45, 60][Math.floor(rnd() * 5)] * 6e4).toISOString(), attendees: [{}, {}, {}], status: 'confirmed' }; }
    }
  });
}

export function mockTruto({ year = wrappedYear() } = {}) {
  return {
    // Refuses what real Truto refuses: a link token without a tenant (400), an account that isn't there (404), a resource it doesn't have (404).
    linkToken: async tenant_id => { if (!tenant_id) throw Object.assign(new Error('tenant_id required'), { status: 400 }); return { link_token: `mock_${tenant_id}` }; },
    // Mock account ids look like mock.<integration>.<tenant>, made by the page's mock connect step.
    account: async id => { const [, integration, tenant_id] = /^mock\.([a-z]+)\.(.+)$/.exec(id) || []; if (!integration) throw Object.assign(new Error('not found'), { status: 404 }); return { id, integration, tenant_id }; },
    deleteAccount: async id => { if (!/^mock\.[a-z]+\..+$/.test(id)) throw Object.assign(new Error('not found'), { status: 404 }); return null; },
    // GitLab is read through Truto's proxy (merge requests across every project): the same made-up year, in GitLab's shape.
    async raw(_id: string, path: string, query: any = {}) {
      const page = (rows: any[]) => rows.slice((query.page - 1) * 100, query.page * 100);
      if (path === 'api/v4/groups') return page([{ id: 1 }]);
      if (/^api\/v4\/(groups\/\d+\/)?merge_requests$/.test(path))
        return page(fake('ci-cd/pull-requests', year, rng(19 * 7919)).map((p: any) => ({ iid: p.number, project_id: 1, created_at: p.created_at, merged_at: p.merged_at })));
      if (path === 'api/v4/events') return page(fake('ci-cd/reviews', year, rng(23 * 7919)).map((r: any, i: number) => ({ created_at: r.submitted_at, project_id: 2, target_iid: i })));
      throw Object.assign(new Error('not found'), { status: 404 });
    },
    async list(resource: string, accountId: string, query: any = {}) {
      const key = resource === 'instant-messaging/messages' ? query.channel.id.charCodeAt(1) : resource === 'ci-cd/reviews' ? 1000 + query.pull_request.number : resource.length;
      if (['ticketing/workspaces', 'ticketing/collections', 'ci-cd/workspaces'].includes(resource)) return [{ id: 'W1' }];
      if (!KNOWN.includes(resource)) throw Object.assign(new Error('not found'), { status: 404 });
      const rows = fake(resource, year, rng(key * 7919));
      if (resource === 'instant-messaging/messages') return rows.slice(0, [1400, 900, 700, 420, 60, 500][+query.channel.id.slice(1) - 1] || 100);
      return rows;
    },
  };
}
