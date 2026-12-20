import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { call } from '../bridge.js';
import plugin, { gateway } from '../plugin/index.js';

test('only native plugin options collect the URL and secret', async () => {
  const { openchamber: { contributes } } = JSON.parse(await readFile('package.json', 'utf8'));
  const fields = contributes.opencodePlugin.options;
  assert.deepEqual(fields.map(field => field.id), ['gatewayURL', 'apiKey']);
  assert.equal(fields[1].secret, true);
  assert.equal(fields[1].default, undefined);
  assert.deepEqual(contributes.quota.providers, [plugin.id]);
  assert.doesNotMatch(await readFile(contributes.page.entry, 'utf8'), /<form|type="password"/i);
});

test('accepts HTTP and HTTPS on any host and rejects embedded credentials and unsupported schemes', () => {
  assert.equal(gateway('https://example.org/proxy/'), 'https://example.org/proxy/v1');
  assert.equal(gateway('http://127.0.0.1:3425/v1/'), 'http://127.0.0.1:3425/v1');
  assert.equal(gateway('http://example.org'), 'http://example.org/v1');
  assert.equal(gateway('http://192.0.2.10:3425/proxy/'), 'http://192.0.2.10:3425/proxy/v1');
  for (const url of ['ftp://example.org', 'http://user@example.org', 'https://example.org?token=x', 'http://example.org#fragment']) {
    assert.throws(() => gateway(url));
  }
});

test('plugin options bind credentials to a gateway and retain model preferences across reloads', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const root = await mkdtemp(join(tmpdir(), 'magpie-test-'));
  const dir = join(root, 'guest-data', 'magpie-connector');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  t.after(() => rm(root, { recursive: true, force: true }));
  const listen = async server => {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    return `http://127.0.0.1:${server.address().port}`;
  };
  const previousRoot = process.env.OPENCHAMBER_PLUGIN_SECRETS_DIR;
  process.env.OPENCHAMBER_PLUGIN_SECRETS_DIR = root;
  t.after(() => {
    if (previousRoot === undefined) delete process.env.OPENCHAMBER_PLUGIN_SECRETS_DIR;
    else process.env.OPENCHAMBER_PLUGIN_SECRETS_DIR = previousRoot;
  });
  let status = 200, hits = [], key, current;
  const keyValue = 'synthetic-credential';
  const url = await listen(createServer(async (req, res) => {
    const send = data => res.end(JSON.stringify(data));
    hits.push(req.url);
    if (req.headers.authorization !== `Bearer ${keyValue}`) res.statusCode = 401;
    else if (req.url === '/v1/models') res.statusCode = status;
    else if (req.url === '/v1/magpie/quotas') res.statusCode = 403;
    else if (req.url === '/v1/magpie/usage/requests?period=today&limit=1') {
      return send({ calls: 3, cost: 1, timed: 2, ttft_ms: 800, account: keyValue });
    } else res.statusCode = 403;
    send({ data: [{ id: 'codex/demo' }] });
  }));
  const reserve = createServer().listen(0, '127.0.0.1');
  await once(reserve, 'listening');
  const port = reserve.address().port;
  reserve.close();
  const proc = spawn(process.execPath, ['service.js'], { env: {
    ...process.env, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: 'fixture',
    OPENCHAMBER_SERVICE_DATA_DIR: dir,
  } });
  t.after(() => proc.kill());
  const post = async (path, data = {}, token = 'fixture') => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST', body: JSON.stringify(data), headers: { authorization: `Bearer ${token}` },
    });
    return res.status === 200 ? res.json() : res.status;
  };
  for (let i = 0; i < 80; i++) {
    if (await post('/health').then(r => r.ok).catch(() => false)) break;
    await delay(25);
  }
  assert.equal(await post('/status', {}, 'wrong'), 401);
  assert.match((await post('/status')).error, /Plugin options/);
  const ctx = {
    options: { gatewayURL: url },
    integration: { transform() {}, connect: { key: input => { key = input.key; } },
      connection: { active: () => key && { type: 'credential', id: 'demo' }, resolve: () => ({ type: 'key', key }) } },
    model: { list: () => ({ data: [] }) },
    provider: { transform(fn) { current = () => fn({ add: item => item }); }, reload() {} },
    event: { subscribe: () => [] },
  };
  let close = await plugin.setup(ctx);
  t.after(() => close());
  assert.match((await post('/status')).warning, /Plugin options/);
  assert.ok((await post('/connect', { url, key: keyValue })).error);
  assert.deepEqual(hits, []);
  close();
  ctx.options.apiKey = keyValue;
  close = await plugin.setup(ctx);
  const state = await post('/status');
  assert.equal(state.connected, true);
  assert.deepEqual(hits, ['/v1/models']);
  t.mock.timers.tick(600000);
  await post('/status');
  assert.deepEqual(hits, ['/v1/models']);
  assert.equal((await post('/refresh')).models.length, 1);
  assert.deepEqual(hits, ['/v1/models', '/v1/models']);
  assert.ok(!JSON.stringify(current()).includes(keyValue));
  assert.ok(!JSON.stringify(state).includes(keyValue));
  assert.ok(!(await readFile(join(dir, 'gateway.json'), 'utf8')).includes(keyValue));
  assert.equal(key, keyValue);
  assert.ok((await post('/usage')).error);
  const quota = () => post('/quota', { v: 1, method: 'usage.read', input: { credentials: {} } });
  const native = (await quota()).data;
  assert.match(native.usage.windows.today.valueLabel, /3 calls/);
  const overview = await post('/overview');
  assert.deepEqual(overview.quota, native);
  assert.equal(overview.speed.ttftMs, 400);
  assert.ok(!JSON.stringify(overview).includes(keyValue));
  assert.deepEqual(await post('/activity'), { days: null });
  assert.equal(hits.at(-1), '/v1/magpie/usage/requests?period=30d&limit=1');
  await post('/edit', { id: 'codex/demo', name: 'Custom', context: 100000 });
  await post('/edit', { id: '*', hidden: true });
  assert.equal(current().models.length, 0);
  close();
  close = await plugin.setup(ctx);
  assert.equal((await call(dir, '/status', {})).models[0].hidden, true);
  await post('/edit', { id: '*', hidden: false });
  assert.equal(current().models[0].name, 'Custom');
  assert.equal(current().models[0].limit.context, 100000);
  // The service sends edits to the most recently opened location only.
  const first = current;
  const closeFirst = close;
  t.after(closeFirst);
  close = await plugin.setup(ctx);
  assert.equal((await post('/status')).models.length, 1);
  async function expectBoth(count) {
    for (let i = 0; i < 100 && first().models.length !== count; i++) await delay(20);
    assert.equal(first().models.length, count);
    assert.equal(current().models.length, count);
  }
  const beforeEdits = hits.length;
  await post('/edit', { id: 'codex/demo', hidden: true });
  await expectBoth(0);
  await post('/edit', { id: 'codex/demo', hidden: false });
  await expectBoth(1);
  assert.equal(first().models[0].name, 'Custom');
  assert.equal(hits.length, beforeEdits);
  status = 503;
  assert.equal((await post('/refresh')).models.length, 1);
  status = 401;
  assert.equal((await post('/refresh')).connected, false);
  assert.equal(current().models.length, 0);
  close();
  const before = hits.length;
  ctx.options.gatewayURL = `${url}/different`;
  close = await plugin.setup(ctx);
  assert.match((await post('/status')).warning, /网关已更换/);
  assert.equal((await quota()).data.configured, false);
  close();
  delete ctx.options.apiKey;
  close = await plugin.setup(ctx);
  assert.equal((await post('/status')).connected, false);
  assert.equal((await quota()).data.configured, false);
  assert.equal(hits.length, before);
});
