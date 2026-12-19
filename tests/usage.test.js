import test from 'node:test';
import assert from 'node:assert/strict';
import { readUsage, readLimits } from '../usage.js';

const base = 'https://gateway.example/v1';
const today = { calls: 7, input: 123, output: 45, cost: 0.12345, unpriced: 2 };
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
function fixture(quotas, usage = today) {
  return async (url, options) => {
    assert.equal(options.headers.authorization, 'Bearer secret');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    if (url === `${base}/magpie/quotas`) return quotas;
    assert.equal(url, `${base}/magpie/usage/requests?period=today&limit=1`);
    return response(usage);
  };
}

test('maps the latest subscription quota and daily ledger without mixing key budgets', async () => {
  const quotas = { data: [
    { provider: 'codex', kind: 'subscription', plan: 'old', windows: [{ name: '5 hours', used: 99 }] },
    { provider: 'codex', kind: 'key', last: true, windows: [{ name: '5 hours', used: 98 }] },
    { provider: 'codex', kind: 'subscription', last: true, plan: 'Plus', balance: '$12.40', windows: [
      { name: '5 hours', used: 42, resetsAt: '2030-01-02T00:00:00Z' },
      { name: 'Weekly', used: 12, resetsAt: '2030-01-09T00:00:00Z' },
    ] },
  ] };
  const result = await readUsage(`${base}/`, 'secret', fixture(response(quotas)));
  assert.equal(result.ok, true);
  assert.equal(result.planLabel, 'Plus');
  assert.deepEqual(result.usage.windows['5h'], { usedPercent: 42, windowSeconds: 18000, resetAt: Date.parse('2030-01-02T00:00:00Z') });
  assert.deepEqual(result.usage.windows.weekly, { usedPercent: 12, windowSeconds: 604800, resetAt: Date.parse('2030-01-09T00:00:00Z') });
  assert.deepEqual(result.usage.windows.credits_balance, { usedPercent: null, valueLabel: '$12.40' });
  assert.equal(result.usage.windows.today.valueLabel, '~$0.12 · 7 calls · 2 unpriced');
  assert.equal(result.usage.windows.tokens.valueLabel, '↑ 123 · ↓ 45');
});

test('keeps today usage visible when quota access is denied', async () => {
  const result = await readUsage(base, 'secret', fixture(response({}, 403)));
  assert.equal(result.ok, true);
  assert.match(result.planLabel, /Quota access denied/);
  assert.deepEqual(Object.keys(result.usage.windows), ['today', 'tokens']);
  assert.equal(result.usage.windows.today.usedPercent, null);
});

test('uses cached quotas after timeout without inventing a 5h window', async () => {
  const cached = { data: [{
    provider: 'codex', kind: 'subscription', plan: 'prolite',
    windows: [{ name: '7 days', used: 20, resetsAt: '2030-01-09T00:00:00Z' }],
    last: true,
  }] };
  const urls = [];
  const result = await readUsage(base, 'secret', async (url) => {
    urls.push(url);
    if (url.endsWith('/quotas')) throw new DOMException('timeout', 'TimeoutError');
    if (url.endsWith('/quotas?kept=1')) return response(cached);
    return response(today);
  });
  assert.ok(urls.includes(`${base}/magpie/quotas?kept=1`));
  assert.match(result.planLabel, /Cached quota/);
  assert.equal(result.usage.windows.weekly.usedPercent, 20);
  assert.equal(result.usage.windows['5h'], undefined);
  assert.ok(result.usage.windows.today);
});

test('does not invent percentages for text, unlimited, stale or wallet windows', async () => {
  for (const extra of [{ text: true }, { unlimited: true }, { notReadSince: '2030-01-01T00:00:00Z' }, { balance: 10 }]) {
    const data = { data: [{ provider: 'codex', kind: 'subscription', windows: [{ name: '5 hours', used: 0, ...extra }] }] };
    const result = await readUsage(base, 'secret', fixture(response(data)));
    assert.equal(result.usage.windows['5h'].usedPercent, null);
  }
});

test('preserves quotas on ledger failure and never returns upstream identifiers or errors', async () => {
  const quota = { data: [{ provider: 'codex', kind: 'subscription', plan: 'person@example.com',
    balance: 'secret person@example.com', windows: [{ name: '7 days', used: 30, display: 'secret person@example.com' }] }] };
  const result = await readUsage(base, 'secret', async (url) => {
    if (url.endsWith('/quotas')) return response(quota);
    throw new Error('secret person@example.com');
  });
  assert.equal(result.ok, true);
  assert.match(result.planLabel, /Today usage unavailable/);
  assert.equal(result.usage.windows.weekly.usedPercent, 30);
  assert.doesNotMatch(JSON.stringify(result), /secret|person@example\.com/);
  const failed = await readUsage(base, 'secret', async () => { throw new Error('secret'); });
  assert.equal(failed.ok, false);
  assert.doesNotMatch(JSON.stringify(failed), /secret/);
  assert.equal((await readUsage(base, '')).configured, false);
});

test('reads explicit gateway limits without exposing other fields', async () => {
  const result = await readLimits(`${base}/`, 'secret', async (url, options) => {
    assert.equal(url, `${base}/magpie/limit`);
    assert.equal(options.headers.authorization, 'Bearer secret');
    assert.equal(options.redirect, 'error');
    return response({ heldTo: ['models', 'accounts'], models: ['codex/*'], limited: false,
      quotas: true, quotaProviders: ['codex'], account: 'person@example.com', key: 'secret' });
  });
  assert.deepEqual(result, { quotas: true, models: ['codex/*'], accountsRestricted: true, limited: false });
});

test('limits preserve unknown values and failures do not throw', async () => {
  const unknown = { quotas: null, models: [], accountsRestricted: null, limited: null };
  assert.deepEqual(await readLimits(base, '', () => { throw new Error('unexpected'); }), unknown);
  assert.deepEqual(await readLimits(base, 'secret', async () => { throw new Error('secret'); }), unknown);
  assert.deepEqual(await readLimits(base, 'secret', async () => response({}, 403)), unknown);
  assert.deepEqual(await readLimits(base, 'secret', async () => response({
    heldTo: [], models: ['codex/*', 'secret', 'person@example.com'], limited: 'false', quotas: 1,
  })), { ...unknown, models: ['codex/*'], accountsRestricted: false });
});
