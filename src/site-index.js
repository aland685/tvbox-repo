export function sanitizeKey(value) {
  // 只处理会破坏 URL/路径的字符，保留中文、emoji 等原始 key
  return (
    String(value ?? '')
      .replace(/[/\\\u0000-\u001f]/g, '_')
      .trim() || 'site'
  );
}

/**
 * 把多个子仓配置展开成稳定的站点索引。
 * fullKey 与 /all 里的 site.key 完全一致，健康记录、发布快照都按它对齐。
 */
export function buildSiteIndex(entries) {
  const seen = new Set();
  const sites = [];
  const byFullKey = new Map();

  for (const entry of entries) {
    const { source, child, config } = entry;
    const prefix = sanitizeKey(`${source.id}_${child.id}`);
    for (const site of config.sites || []) {
      if (!site || typeof site !== 'object') continue;
      const baseKey = `${prefix}__${sanitizeKey(site.key)}`;
      let fullKey = baseKey;
      let suffix = 2;
      while (seen.has(fullKey)) fullKey = `${baseKey}__${suffix++}`;
      seen.add(fullKey);
      const item = {
        sourceId: source.id,
        sourceName: source.name,
        childId: child.id,
        childName: child.name,
        source,
        child,
        site,
        fullKey,
      };
      sites.push(item);
      byFullKey.set(fullKey, item);
    }
  }

  return { sites, byFullKey };
}
