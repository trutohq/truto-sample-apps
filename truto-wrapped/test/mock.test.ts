// The stand-in for Truto refuses what the real API refuses, so the demo can't hide a call that would fail for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockTruto } from '../src/lib/mock.ts';
import { wrappedYear } from '../src/lib/year.ts';

const status = (s: number) => (e: any) => e.status === s;
const m: any = mockTruto({ year: 2026 });

test('the stand-in refuses a link token without a tenant', () => assert.rejects(m.linkToken(''), status(400)));
test('the stand-in answers 404 for an account it never made', () => assert.rejects(m.account('github.123'), status(404)));
test('the stand-in answers 404 when deleting an account it never made', () => assert.rejects(m.deleteAccount('github.123'), status(404)));
test('the stand-in answers 404 for a resource it does not have', () => assert.rejects(m.list('crm/contacts', 'mock.github.wrapped-x'), status(404)));
test('the stand-in still answers what Wrapped reads', async () => {
  assert.equal((await m.account('mock.github.wrapped-x')).tenant_id, 'wrapped-x');
  assert.ok((await m.list('ci-cd/pull-requests', 'mock.github.wrapped-x')).length > 0);
});

test('the stand-in answers 404 for a proxy path it does not have', () => assert.rejects(m.raw('mock.gitlab.wrapped-x', 'api/v4/users', { page: 1 }), status(404)));

test('the made-up year is the one being wrapped, also in January', async () => {
  const [pr] = await (mockTruto() as any).list('ci-cd/pull-requests', 'x');
  assert.equal(new Date(pr.created_at).getUTCFullYear(), wrappedYear());
});
