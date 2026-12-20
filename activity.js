import { getJSON } from './usage.js';

const DAY = 86_400_000;
const iso = time => new Date(time).toISOString().slice(0, 10);
function pointDate(point) {
  const date = typeof point?.time === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(point.time)
    ? point.time.slice(0, 10) : '';
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(time) && iso(time) === date ? date : null;
}

export async function readActivity(url, key, fetchImpl = fetch) {
  if (!key) return { days: null };
  const deadline = Date.now() + 16_000;
  async function read(period) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    const { data } = await getJSON(url, `/magpie/usage/requests?period=${period}&limit=1`,
      key, fetchImpl, Math.min(remaining, 9_000));
    if (data?.period !== period || data.bucket !== 'day' || !Array.isArray(data.series)) return null;
    return data.series;
  }

  // Anchor the calendar to the gateway's date, independent of the browser's zone.
  const recent = await read('30d');
  const last = pointDate(recent?.at(-1));
  if (!last) return { days: null };
  const end = Date.parse(`${last}T00:00:00Z`);
  const start = end - (52 * 7 + new Date(end).getUTCDay()) * DAY;
  // Magpie groups ranges over 60 days by week and single-day ranges by hour.
  const historyDays = (end - start) / DAY + 1 - 30;
  const segments = Math.ceil(historyDays / 60);
  const ranges = [];
  let from = start;
  for (let i = 0; i < segments; i++) {
    const length = Math.floor(historyDays / segments) + (i < historyDays % segments ? 1 : 0);
    const to = from + (length - 1) * DAY;
    ranges.push({ from, to, period: `${iso(from)}..${iso(to)}` });
    from = to + DAY;
  }
  const days = Array.from({ length: (end - start) / DAY + 1 }, (_, index) => ({
    date: iso(start + index * DAY), value: 0, known: false,
  }));
  const seen = new Set();
  function apply(points, first, last) {
    for (const point of points ?? []) {
      const date = pointDate(point);
      if (!date) continue;
      const time = Date.parse(`${date}T00:00:00Z`);
      if (time < first || time > last) continue;
      const day = days[(time - start) / DAY];
      if (seen.has(date)) {
        day.value = 0;
        day.known = false;
        delete day.tokens;
      } else if (Number.isSafeInteger(point.calls) && point.calls >= 0) {
        day.value = point.calls;
        day.known = true;
        if ([point.input, point.output].every(n => Number.isSafeInteger(n) && n >= 0)
          && Number.isSafeInteger(point.input + point.output)) {
          day.tokens = point.input + point.output;
        }
      }
      seen.add(date);
    }
  }
  apply(recent, end - 29 * DAY, end);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, ranges.length) }, async () => {
    while (next < ranges.length) {
      const range = ranges[next++];
      apply(await read(range.period), range.from, range.to);
    }
  }));
  return { days };
}
