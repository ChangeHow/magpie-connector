import { binding, call, load, server } from './bridge.js';
import { readUsage } from './usage.js';

const {
  OPENCHAMBER_SERVICE_DATA_DIR: dir, OPENCHAMBER_SERVICE_PORT: port,
  OPENCHAMBER_SERVICE_TOKEN: token, OPENCHAMBER_HOST_CALLBACK_URL: host,
} = process.env;
if (!dir || !token || !port || !host) throw Error('Launch through OpenChamber');

async function options(method, input) {
  const response = await fetch(`${host.replace(/\/+$/, '')}/service/call`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ method: `opencodePlugin.${method}`, input }),
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error('Host unavailable');
  return (await response.json()).result;
}

server(() => token, async (path, body) => {
  if (path === '/quota') {
    if (body.v !== 1 || body.method !== 'usage.read') return { ok: false, error: { message: 'Invalid request' } };
    const config = await load(dir, 'gateway.json');
    const credential = body.input?.credentials?.['magpie-connector'];
    const key = credential?.type === 'api' && credential.key;
    const verified = key && config?.url && binding(config.url, key) === config.binding;
    return { ok: true, data: await readUsage(config?.url, verified ? key : null) };
  }
  if (!['/status', '/connect', '/refresh', '/usage', '/edit'].includes(path)) return { error: 'Unknown command' };
  if (path === '/status' && (await options('getOptions', {})).options.dataDir !== dir) {
    await options('setOptions', { options: { dataDir: dir } });
    return { starting: true };
  }
  try { return await call(dir, path, body); }
  catch { return { error: 'OpenCode 插件尚未就绪，请确认已启用插件并重试。' }; }
}).listen(Number(port), '127.0.0.1');
