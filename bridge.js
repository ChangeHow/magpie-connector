import { createServer, request } from 'node:http';
import { randomBytes, createHmac } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

// A changed credential must be explicitly paired with its gateway again.
export const binding = (url, key) => createHmac('sha256', key).update(url).digest('hex');

export async function save(dir, name, value) {
  const file = join(dir, name);
  const tmp = `${file}.${randomBytes(8).toString('hex')}`;
  await writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
  await rename(tmp, file);
}

export async function load(dir, name) {
  try {
    return JSON.parse(await readFile(join(dir, name), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export function server(authorize, handle) {
  return createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    try {
      const token = authorize();
      if (!token || req.headers.authorization !== `Bearer ${token}`) return send(401, {});
      if (req.url === '/health') return send(200, { ok: true });
      if (req.method !== 'POST') return send(405, {});
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) return send(413, {});
      }
      send(200, await handle(req.url, JSON.parse(body || '{}')));
    } catch {
      send(500, { error: 'Magpie Connector unavailable' });
    }
  });
}

// Keep the local socket name short enough for macOS even with a long data path.
function address(id) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw Error('Invalid socket');
  return process.platform === 'win32' ? `\\\\.\\pipe\\magpie-${id}` : join(homedir(), `.magpie-${id}`);
}

export async function listen(dir, handle) {
  const id = randomBytes(16).toString('hex');
  const token = randomBytes(32).toString('hex');
  const listener = server(() => token, handle);
  await new Promise((resolve, reject) => listener.once('error', reject).listen(address(id), resolve));
  try {
    await save(dir, 'bridge.json', { id, token });
    return () => listener.close();
  } catch (error) {
    listener.close();
    throw error;
  }
}

export async function call(dir, path, data) {
  const { id, token } = await load(dir, 'bridge.json');
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath: address(id), method: 'POST', path, headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(18000),
    }, async res => {
      try {
        let text = '';
        res.setEncoding('utf8');
        for await (const chunk of res) text += chunk;
        resolve(JSON.parse(text));
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(JSON.stringify(data));
  });
}
