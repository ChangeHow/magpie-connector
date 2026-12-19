export const id = 'magpie-connector';

export function inventory(routes, catalog) {
  const models = new Map();
  for (const source of catalog) {
    if (source.providerID !== 'openai' || !source.enabled || (source.type && source.type !== 'chat')) continue;
    const modelID = `codex/${source.modelID}`;
    if (!routes.has(modelID)) continue;
    const tier = source.body?.service_tier;
    if (source.id !== source.modelID && !['priority', 'ultrafast'].includes(tier)) continue;
    // Copy model metadata only. Never send account settings or headers to a gateway.
    const { name, family, time, limit, compatibility, capabilities } = source;
    const variants = (source.variants ?? []).map(({ id, settings = {} }) => {
      const { reasoningEffort, reasoningSummary, include } = settings;
      return { id, settings: { reasoningEffort, reasoningSummary, include } };
    });
    const alias = `codex/${source.id}`;
    models.set(alias, {
      id: alias, modelID, providerID: id, name, family, time, limit, variants, compatibility, capabilities,
      enabled: true, status: 'active', cost: [],
      ...(alias !== modelID && { body: { service_tier: tier } }),
    });
  }
  // A new route can appear before OpenAI publishes the matching catalog entry.
  for (const route of routes) {
    if (models.has(route)) continue;
    models.set(route, {
      id: route, modelID: route, providerID: id, name: route.slice('codex/'.length),
      enabled: true, status: 'active', cost: [], variants: [], time: { released: 0 },
      capabilities: { tools: true, input: ['text'], output: ['text'], temperature: false },
      limit: { context: 200000, output: 32000 },
    });
  }
  return [...models.values()];
}
