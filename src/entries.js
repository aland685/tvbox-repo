import { listSources, readChildConfig } from './store.js';

/** 收集所有启用且已成功同步（含缓存可用）的子仓配置。 */
export function collectEntries() {
  const entries = [];
  for (const source of listSources()) {
    if (!source.enabled) continue;
    for (const child of source.children || []) {
      if (!child.enabled) continue;
      if (child.status !== 'ok' && child.status !== 'stale') continue;
      const config = readChildConfig(source.id, child.id);
      if (config) entries.push({ source, child, config });
    }
  }
  return entries;
}
