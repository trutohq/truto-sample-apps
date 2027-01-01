import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TOOLS } from '../src/lib/tools.ts';

// The link in SETUP.md makes the person's own Slack app. Its permissions must be the ones the sign-in asks for.
test('the Slack app link in SETUP.md asks for the same permissions as the sign-in', () => {
  const link = readFileSync(new URL('../SETUP.md', import.meta.url), 'utf8').match(/https:\/\/api\.slack\.com\/apps\?new_app=1&manifest_json=[^)\s]+/)![0];
  const manifest = JSON.parse(new URL(link).searchParams.get('manifest_json')!);
  assert.deepEqual(manifest.oauth_config.scopes, { bot: TOOLS.find(t => t.id === 'slack')!.scopes });
  assert.deepEqual(manifest.oauth_config.redirect_urls, ['https://api.truto.one/connect/slack/callback']);
});
