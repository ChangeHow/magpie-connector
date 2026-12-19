import assert from 'node:assert/strict';
import test from 'node:test';
import { inventory } from '../plugin/models.js';

const base = {
  id: 'astra', providerID: 'openai', modelID: 'astra', enabled: true, name: 'Astra',
  limit: { context: 400000, input: 272000, output: 128000 },
  headers: { account: 'private' }, settings: { baseURL: 'https://example.org' },
  variants: [{ id: 'high', settings: { reasoningEffort: 'high', apiKey: 'private' } }],
};

test('mirrors available routes and service tiers without copying account overrides', () => {
  const models = inventory(new Set(['codex/astra']), [
    base, { ...base, id: 'astra-fast', body: { service_tier: 'priority', other: 'private' } },
    { ...base, id: 'sol', modelID: 'sol' },
    { ...base, id: 'astra-ultrafast', enabled: false, body: { service_tier: 'ultrafast' } },
  ]);
  assert.deepEqual(models.map(m => m.id), ['codex/astra', 'codex/astra-fast']);
  const fast = models[1];
  assert.equal(fast.modelID, 'codex/astra');
  assert.deepEqual(fast.body, { service_tier: 'priority' });
  assert.deepEqual(fast.limit, base.limit);
  assert.equal(fast.variants[0].settings.reasoningEffort, 'high');
  assert.doesNotMatch(JSON.stringify(models), /private|example.org/);
});

test('keeps new gateway routes selectable without inventing priority support', () => {
  const routes = new Set(['codex/new']);
  assert.deepEqual(inventory(routes, []).map(m => m.id), ['codex/new']);
  assert.equal(inventory(routes, [{ ...base, id: 'new', modelID: 'new' }])[0].limit.context, 400000);
});
