const TIMEOUT_MS = 9_000;
const FIVE_HOURS = 5 * 60 * 60;
const WEEK = 7 * 24 * 60 * 60;

export async function getJSON(baseURL, path, key, fetchImpl, timeout = TIMEOUT_MS) {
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

function speedOf(data) {
  const positive = n => Number.isFinite(n) && n > 0;
  const ttftMs = Number.isSafeInteger(data?.timed) && data.timed > 0 && positive(data?.ttft_ms)
    ? Math.trunc(data.ttft_ms / data.timed) : null;
  let tps = null;
  if (data?.decode_n === 1 && positive(data.decode_out) && positive(data.decode_ms)) {
    tps = data.decode_out * 1000 / data.decode_ms;
  } else if (Number.isSafeInteger(data?.decode_n) && data.decode_n > 0
    && data.rates?.s && typeof data.rates.s === 'object' && !Array.isArray(data.rates.s)) {
    const bins = Object.entries(data.rates.s).map(([bin, count]) => [Number(bin), count])
      .filter(([bin, count]) => Number.isInteger(bin) && bin >= 0 && bin <= 65535
        && Number.isSafeInteger(count) && count > 0)
      .sort((a, b) => a[0] - b[0]);
    if (bins.reduce((sum, [, count]) => sum + count, 0) === data.decode_n) {
      const lo = Math.floor((data.decode_n - 1) / 2), hi = Math.floor(data.decode_n / 2);
      let seen = 0, total = 0;
      for (const [bin, count] of bins) {
        const value = Math.exp((bin - 400 + 0.5) * Math.log(1.02));
        if (lo >= seen && lo < seen + count) total += value;
        if (hi >= seen && hi < seen + count) total += value;
        seen += count;
      }
      if (positive(total)) tps = total / 2;
    }
  }
  return { tps: positive(tps) ? tps : null, ttftMs: Number.isFinite(ttftMs) ? ttftMs : null };
}

export async function readOverview(baseURL, key, fetchImpl = fetch) {
  if (!key) return {
    quota: { ok: false, configured: false, error: 'Not configured', usage: null },
    speed: { tps: null, ttftMs: null },
  };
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
    return { quota: { ok: false, configured: true, error: notices.join('; ') || 'No usage data available', usage: null },
      speed: speedOf(today.data) };
  }
  const plan = typeof card?.plan === 'string' && !card.error && !card.plan.includes(key)
    ? ['Free', 'Go', 'Plus', 'Pro', 'Pro Lite', 'Team', 'Business', 'Enterprise', 'Edu']
      .find(label => label.toLowerCase().replace(' ', '') === card.plan.trim().toLowerCase().replace(/^pro[ _-]lite$/, 'prolite'))
    : null;
  const result = {
    ok: true,
    configured: true,
    planLabel: [plan, ...notices].filter(Boolean).join(' · ').slice(0, 128) || null,
    usage: { windows },
  };
  return { quota: result, speed: speedOf(today.data) };
}

export async function readUsage(baseURL, key, fetchImpl = fetch) {
  return (await readOverview(baseURL, key, fetchImpl)).quota;
}
