import { isDeepStrictEqual } from 'node:util';
import { isAbsolute, join } from 'node:path';
import { watch } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { listen, load, save } from '../bridge.js';
import { readOverview, readUsage } from '../usage.js';
import { readActivity } from '../activity.js';
import { id, inventory } from './models.js';

export function gateway(value) {
  const url = new URL(value.trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw Error();
  if (url.username || url.password || url.search || url.hash) throw Error();
  const base = url.href.replace(/\/+$/, '');
  return base.endsWith('/v1') ? base : `${base}/v1`;
}

const info = { id, name: 'Magpie Connector', activation: 'auto', integrationID: id,
  package: '@opencode/ai/providers/openai/responses' };

export default {
  id,
  async setup(ctx) {
    const root = process.env.OPENCHAMBER_PLUGIN_SECRETS_DIR;
    if (!root || !isAbsolute(root)) return;
    const dir = join(root, 'guest-data', id);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const controller = new AbortController();
    const { signal } = controller;
    const options = ctx.options ?? {};
    const key = typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
    let url, warning;
    try { url = gateway(options.gatewayURL ?? 'http://127.0.0.1:3425/v1'); }
    catch { warning = '请在 Plugin options 中填写完整的 HTTP 或 HTTPS 网关地址，不要包含凭据、查询参数或片段。'; }
    if (!key || /[\s\x00-\x1f]/.test(key)) warning = '请前往 Settings → Extensions → Magpie Connector → Plugin options 设置 Gateway URL 和 API Key。';
    const previous = await load(dir, 'gateway.json');
    const binding = target => createHmac('sha256', key).update(target).digest('hex');
    if (!warning && previous?.url && previous.url !== url && previous.binding === binding(previous.url)) {
      warning = '网关已更换，请先清除旧 API Key，再填写新网关的 Key。';
    }
    if (!key && previous) await save(dir, 'gateway.json', {});
    const configured = !warning;
    if (configured) await save(dir, 'gateway.json', { url, binding: binding(url) });
    let prefs = {};
    let current = { info, models: [] };
    let routes = new Set(), models = [], sourceConnection;
    await ctx.integration.transform(editor => {
      editor.method.update({ integrationID: id, method: { type: 'key', label: 'Magpie gateway key' } });
      editor.update(id, item => { item.name = info.name; });
    });
    await ctx.provider.transform(editor => editor.add(current));

    async function matchingConnection() {
      const connection = await ctx.integration.connection.active(id);
      const credential = connection && await ctx.integration.connection.resolve(connection);
      if (credential?.type === 'key' && credential.key === key) return connection;
    }

    async function publish() {
      const catalog = routes.size ? (await ctx.model.list()).data : [];
      models = inventory(routes, catalog);
      const enabled = [];
      for (const model of models) {
        const override = prefs[model.id];
        if (override?.hidden) continue;
        const limit = { ...model.limit };
        if (override?.context && override.context <= limit.context && override.context >= limit.output) {
          limit.context = override.context;
          if (limit.input) limit.input = Math.min(limit.input, limit.context);
        }
        enabled.push({ ...model, name: override?.name || model.name, limit });
      }
      const next = sourceConnection
        ? { info: { ...info, settings: { baseURL: url } }, models: enabled, sourceConnection }
        : { info, models: [] };
      if (signal.aborted || isDeepStrictEqual(current, next)) return;
      current = next;
      await ctx.provider.reload();
    }

    async function clear(message) {
      routes.clear();
      sourceConnection = undefined;
      warning = message;
      await publish();
    }

    async function refresh() {
      if (!configured) return;
      let next;
      try {
        const response = await fetch(`${url}/models`, {
          headers: { authorization: `Bearer ${key}` }, redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        });
        if ([401, 403].includes(response.status)) {
          const error = `网关拒绝访问（${response.status}），请检查 Key 和模型权限。`;
          return clear(error);
        }
        if (!response.ok) throw Error();
        const { data } = await response.json();
        next = new Set(data.map(m => m.id).filter(s => typeof s === 'string' &&
          /^codex\/[\w.-]+$/.test(s) && !s.includes(key)));
      } catch {
        warning = sourceConnection ? '刷新失败，保留上次获取的模型。' : '无法获取模型，请检查网关地址和网络。';
        return;
      }
      if (signal.aborted) return;
      let connection = await matchingConnection();
      if (!connection) {
        await ctx.integration.connect.key({ integrationID: id, key });
        connection = await matchingConnection();
        if (!connection) return clear('请在 Providers 选择与 Plugin options 一致的凭据后刷新。');
      }
      if (signal.aborted) return;
      routes = next;
      sourceConnection = connection;
      warning = '';
      await publish();
    }

    async function edit(input) {
      const targets = models.filter(m => input.id === '*' || m.id === input.id);
      const next = { ...prefs };
      for (const model of targets) {
        const value = { ...next[model.id] };
        if (typeof input.hidden === 'boolean') value.hidden = input.hidden;
        else {
          const { name, context } = input;
          if (typeof name !== 'string' || name.length > 64 || (context != null &&
            (!Number.isSafeInteger(context) || context < model.limit.output || context > model.limit.context))) {
            return { error: '请检查名称和上下文上限。' };
          }
          value.name = name.trim();
          value.context = context;
        }
        next[model.id] = value;
      }
      await save(dir, 'models.json', next);
      prefs = next;
      await publish();
    }

    async function handle(path, input) {
      if (path === '/preferences' || path === '/refresh' || path === '/edit') {
        const saved = await load(dir, 'models.json') ?? {};
        if (!isDeepStrictEqual(saved, prefs)) {
          prefs = saved;
          await publish();
        }
        if (path === '/preferences') return;
      }
      if (path === '/catalog') return publish();
      if (path === '/credential') {
        if (sourceConnection && !await matchingConnection()) await clear('凭据已变更，请检查 Plugin options 后刷新。');
        return;
      }
      const result = path === '/refresh' ? await refresh() : path === '/edit' ? await edit(input) : null;
      if (result?.error) return result;
      return { connected: Boolean(sourceConnection), warning,
        models: sourceConnection ? models.map(({ id, name, limit }) => ({ id, name, limit,
          alias: prefs[id]?.name, context: prefs[id]?.context, hidden: prefs[id]?.hidden,
        })) : [] };
    }

    let queue = Promise.resolve();
    function run(path, input) {
      if (path === '/usage') return readUsage(url, configured ? key : null);
      if (path === '/overview') return readOverview(url, configured ? key : null);
      if (path === '/activity') return readActivity(url, configured ? key : null);
      const task = queue.then(() => !signal.aborted && handle(path, input));
      queue = task.catch(() => { if (!signal.aborted) console.warn('Magpie sync failed'); });
      return task;
    }
    const close = await listen(dir, run);
    // Each OpenCode location owns a catalog. Atomic saves replace the file, so watch its directory.
    const watcher = watch(dir, { signal }, (_, name) => {
      if (!name || name === 'models.json') void run('/preferences');
    });
    watcher.on('error', () => console.warn('Magpie model preferences will sync on refresh'));
    void (async () => {
      for await (const event of ctx.event.subscribe({ signal })) {
        if (event.type === 'model.updated' && routes.size) void run('/catalog');
        if (event.type.startsWith('credential.') && event.data?.integrationID === id) void run('/credential');
      }
    })().catch(() => {});
    void run('/refresh');
    return () => { controller.abort(); close(); };
  },
};
