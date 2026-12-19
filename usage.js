const TIMEOUT_MS = 9_000;
const FIVE_HOURS = 5 * 60 * 60;
const WEEK = 7 * 24 * 60 * 60;

async function getJSON(baseURL, path, key, fetchImpl, timeout = TIMEOUT_MS) {
  const signal = AbortSignal.timeout(timeout);
  try {
    const response = await fetchImpl(`${baseURL.replace(/\/+$/, '')}${path}`, {
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      redirect: 'error',
      signal,
    });
    if (!response.ok) return { status: response.status };
    return { data: await response.json() };
  } catch (error) {
    return { status: 0, timedOut: signal.aborted || error?.name === 'TimeoutError' };
  }
}

function codexCard(cards) {
  const accounts = cards.filter((card) => card && card.provider === 'codex' && card.kind === 'subscription');
  return accounts.find((card) => card.last === true)
    ?? accounts.filter((card) => Number.isFinite(Date.parse(card.lastServedAt)))
      .sort((a, b) => Date.parse(b.lastServedAt) - Date.parse(a.lastServedAt))[0]
    ?? accounts[0];
}

function quotaWindows(card) {
  const windows = {};
  if (!card || card.error) return windows;
  for (const span of Array.isArray(card.windows) ? card.windows : []) {
    if (!span || typeof span.name !== 'string') continue;
    const name = span.name.trim().toLowerCase();
    const id = /^(5\s*(h|hours?))$/.test(name) ? '5h'
      : /^(weekly|week|7\s*(d|days?))$/.test(name) ? 'weekly' : null;
    if (!id || windows[id]) continue;
    const usedPercent = !span.text && !span.unlimited && span.balance == null
      && !span.notReadSince && Number.isFinite(span.used) && span.used >= 0 && span.used <= 100
      ? span.used : null;
    const reset = typeof span.resetsAt === 'string' ? Date.parse(span.resetsAt) : NaN;
    windows[id] = {
      usedPercent,
      windowSeconds: id === '5h' ? FIVE_HOURS : WEEK,
      resetAt: Number.isFinite(reset) && reset >= 0 ? reset : null,
    };
  }
  if (typeof card.balance === 'string' && /^\$\d+(?:\.\d{1,2})?$/.test(card.balance)) {
    windows.credits_balance = { usedPercent: null, valueLabel: card.balance };
  }
  return windows;
}

function todayWindows(data) {
  if (!data || !Number.isFinite(data.calls) || data.calls < 0
    || !Number.isFinite(data.cost) || data.cost < 0) return null;
  const windows = {
    today: { usedPercent: null, valueLabel: `~$${data.cost.toFixed(2)} · ${data.calls} calls` },
  };
  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 });
  if ([data.input, data.output].every((n) => Number.isFinite(n) && n >= 0)) {
    windows.tokens = { usedPercent: null, valueLabel: `↑ ${compact.format(data.input)} · ↓ ${compact.format(data.output)}` };
  }
  if (Number.isFinite(data.unpriced) && data.unpriced > 0) windows.today.valueLabel += ` · ${data.unpriced} unpriced`;
  return windows;
}

export async function readUsage(baseURL, key, fetchImpl = fetch) {
  if (!key) return { ok: false, configured: false, error: 'Not configured', usage: null };
  const quotaRead = async () => {
    const live = await getJSON(baseURL, '/magpie/quotas', key, fetchImpl);
    if (!live.timedOut) return live;
    const cached = await getJSON(baseURL, '/magpie/quotas?kept=1', key, fetchImpl, 4_000);
    return { ...cached, cached: true };
  };
  const [quota, today] = await Promise.all([
    quotaRead(),
    getJSON(baseURL, '/magpie/usage/requests?period=today&limit=1', key, fetchImpl),
  ]);
  const validQuotas = Array.isArray(quota.data?.data);
  const card = validQuotas ? codexCard(quota.data.data) : null;
  const windows = quotaWindows(card);
  const daily = todayWindows(today.data);
  if (daily) Object.assign(windows, daily);

  const notices = [];
  if (quota.cached && validQuotas) notices.push('Cached quota');
  if (quota.status === 403) notices.push('Quota access denied');
  else if (!validQuotas) notices.push('Quota unavailable');
  else if (card?.error) notices.push('Codex quota unavailable');
  else if (!card) notices.push('No Codex account');
  if (!daily) notices.push('Today usage unavailable');

  if (!Object.keys(windows).length) {
    return { ok: false, configured: true, error: notices.join('; ') || 'No usage data available', usage: null };
  }
  const plan = typeof card?.plan === 'string' && !card.error
    && /^(free|plus|pro|prolite|team|business|enterprise|edu)$/i.test(card.plan)
    && !card.plan.includes(key) ? card.plan : null;
  return {
    ok: true,
    configured: true,
    planLabel: [plan, ...notices].filter(Boolean).join(' · ').slice(0, 128) || null,
    usage: { windows },
  };
}

export async function readLimits(baseURL, key, fetchImpl = fetch) {
  const unknown = { quotas: null, models: [], accountsRestricted: null, limited: null };
  if (!key) return unknown;
  const { data } = await getJSON(baseURL, '/magpie/limit', key, fetchImpl);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return unknown;
  return {
    quotas: typeof data.quotas === 'boolean' ? data.quotas : null,
    models: Array.isArray(data.models)
      ? data.models.filter((model) => typeof model === 'string'
        && /^[a-z0-9][a-z0-9._*-]*(?:\/[a-z0-9][a-z0-9._*-]*|\/\*)?$/i.test(model)
        && !model.includes(key))
      : [],
    accountsRestricted: Array.isArray(data.heldTo) && data.heldTo.every((item) => typeof item === 'string')
      ? data.heldTo.includes('accounts') : null,
    limited: typeof data.limited === 'boolean' ? data.limited : null,
  };
}
