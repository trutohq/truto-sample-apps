// One Durable Object per Wrapped holds team:<id>. Unlike KV it is the same everywhere at once, and a write says whether
// someone else wrote first (teams.ts update() then tries again), so connects, edits and builds that land together all count.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env.ts';

const WEEK = 7 * 864e5;
export class TeamStore extends DurableObject<Env> {
  async read() {
    return { value: (await this.ctx.storage.get('t')) ?? null, version: (await this.ctx.storage.get<number>('n')) ?? 0 };
  }
  async write(value: any, version: number) {
    const n = (await this.ctx.storage.get<number>('n')) ?? 0;
    if (n !== version) return false;
    await this.ctx.storage.put({ t: value, n: n + 1 });
    if (n === 0) await this.ctx.storage.setAlarm(Date.now() + WEEK); // a Wrapped nobody builds is removed after a week
    return true;
  }
  async remove() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  async alarm() {
    const t: any = await this.ctx.storage.get('t');
    if (typeof t === 'string') return this.ctx.storage.deleteAll(); // a connect link's team id: the link stopped working days ago
    if (!t || t.build) return; // built once: it stays until its owner deletes it
    await this.env.WRAPPED.delete(`share:${t.share}`);
    await this.env.WRAPPED.delete(`team:${t.id}`); // a copy from before the move to Durable Objects, so it can't come back
    if (t.connect) await this.env.WRAPPED.delete(`connect:${t.connect}`);
    await this.ctx.storage.deleteAll(); // its connections, if any, go with the hourly sweep
  }
}
