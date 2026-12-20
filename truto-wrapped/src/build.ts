// Builds run as a Cloudflare Workflow, not inside a request: a big team takes ten minutes, and nobody should have to keep a tab open.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { server, type Env } from './lib/env.ts';
import * as W from './lib/teams.ts';

type Params = { id: string; run: string };
export class BuildWorkflow extends WorkflowEntrypoint<Env, Params> {
  async run({ payload: { id, run } }: WorkflowEvent<Params>, step: WorkflowStep) {
    for (let n = 1; n <= 24; n++) {
      // Never retried by itself after an error: that would spend the tools' rate limits again. The person decides.
      const more = await step.do(`build ${n}`, { retries: { limit: 0, delay: 0 }, timeout: '1 hour' }, async () => {
        const { store, truto } = server(this.env);
        const t = n === 1 ? await W.startedBuild(store, id, run) : await W.resumeBuild(store, id, run);
        if (!t) return false;
        const x = await W.build(store, truto, t);
        return x.build?.state === 'done' && !!x.resume;
      });
      if (!more) return;
      await step.sleep(`GitHub's hourly limit ${n}`, '1 hour');
    }
  }
}

export async function queueBuild(env: Env, store: W.Store, id: string) {
  const t = await W.startBuild(store, id), run = t.build!.run!;
  try { await env.BUILD.create({ id: run, params: { id, run } }); }
  catch (e) { await W.stopBuild(store, id); throw e; }
  return t;
}
