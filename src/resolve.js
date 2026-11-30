import { fetchText } from './fetch.js';
import { isConfigObject, looseJson, scrapeNav } from './parse.js';

/**
 * 拉取一个源地址并判断它是什么：
 * - single: 单仓配置（有 sites）
 * - multi: 多仓（有 urls）
 * - nav: HTML 导航页（提取候选地址）
 */
export async function analyzeSource(source, settings) {
  const response = await fetchText(source.url, {
    headers: source.headers || {},
    timeoutMs: settings.fetchTimeoutMs,
    userAgent: settings.userAgent,
  });

  if (response.status >= 400) {
    throw new Error(`HTTP ${response.status} ${response.finalUrl}`);
  }
  if (response.kind) {
    throw new Error(`返回的是 ${response.kind} 文件，不是 TVBox 配置`);
  }

  const text = response.text;
  const config = looseJson(text);
  if (isConfigObject(config)) {
    if (Array.isArray(config.urls)) {
      return { kind: 'multi', config, finalUrl: response.finalUrl };
    }
    return { kind: 'single', config, finalUrl: response.finalUrl };
  }

  if (/^\s*</.test(text)) {
    const candidates = scrapeNav(text, response.finalUrl, settings.maxChildren);
    if (!candidates.length) {
      throw new Error('页面里没有发现可用的配置链接（可能是 JS 渲染页，需要手动提供真实配置地址）');
    }
    return { kind: 'nav', candidates, finalUrl: response.finalUrl };
  }

  throw new Error('无法解析为 TVBox 配置（既没有 sites/urls，也不是导航页）');
}
