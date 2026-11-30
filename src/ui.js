export const adminHtml = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TVBox 仓库</title>
<style>
  :root { color-scheme: dark; --bg:#0f1115; --card:#171a21; --line:#272c36; --text:#e7e9ee; --muted:#8b93a3; --accent:#4f8cff; --ok:#3fb950; --warn:#d29922; --err:#f85149; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif; }
  header { padding:20px 24px; border-bottom:1px solid var(--line); display:flex; gap:16px; align-items:baseline; flex-wrap:wrap; }
  header h1 { font-size:18px; margin:0; }
  header .muted { color:var(--muted); font-size:12px; }
  main { max-width:1100px; margin:0 auto; padding:20px 24px 60px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px; margin-bottom:16px; }
  .card h2 { font-size:14px; margin:0 0 12px; color:var(--muted); font-weight:600; letter-spacing:.04em; }
  .row { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
  input, textarea, button { font:inherit; color:var(--text); background:#0e1116; border:1px solid var(--line); border-radius:7px; padding:8px 10px; }
  input:focus, textarea:focus { outline:none; border-color:var(--accent); }
  textarea { width:100%; min-height:60px; resize:vertical; }
  button { cursor:pointer; background:#1c2230; }
  button:hover { border-color:var(--accent); }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  button.danger { color:var(--err); }
  button.small { padding:4px 8px; font-size:12px; }
  .grow { flex:1; min-width:220px; }
  .source { border:1px solid var(--line); border-radius:10px; padding:14px; margin-bottom:12px; background:#12151b; }
  .source-head { display:flex; gap:10px; align-items:flex-start; flex-wrap:wrap; }
  .source-title { font-weight:600; font-size:15px; }
  .source-url { color:var(--muted); font-size:12px; word-break:break-all; margin-top:2px; }
  .badge { font-size:11px; padding:2px 7px; border-radius:99px; border:1px solid var(--line); color:var(--muted); }
  .badge.ok { color:var(--ok); border-color:#1f4d2b; }
  .badge.error { color:var(--err); border-color:#5a2323; }
  .badge.partial, .badge.syncing { color:var(--warn); border-color:#5a4720; }
  .children { margin-top:12px; border-top:1px dashed var(--line); padding-top:10px; }
  .child { display:flex; gap:10px; align-items:center; padding:5px 0; }
  .child .name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .child .meta { color:var(--muted); font-size:12px; white-space:nowrap; }
  .child .err { color:var(--err); font-size:12px; flex-basis:100%; }
  .hint { color:var(--muted); font-size:12px; margin-top:8px; }
  .stats { display:flex; gap:14px; flex-wrap:wrap; color:var(--muted); font-size:12px; }
  .stats b { color:var(--text); font-weight:600; }
  table { width:100%; border-collapse:collapse; font-size:12px; }
  th, td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { color:var(--muted); font-weight:500; white-space:nowrap; }
  td.err { color:var(--err); max-width:280px; word-break:break-all; }
  .status-ok { color:var(--ok); }
  .status-fail { color:var(--err); }
  .status-unverified { color:var(--muted); }
  .pin-btn { padding:2px 6px; font-size:11px; }
  .toast { position:fixed; right:18px; bottom:18px; background:#1c2230; border:1px solid var(--line); padding:10px 14px; border-radius:8px; display:none; }
  .toast.show { display:block; }
  a { color:var(--accent); }
</style>
</head>
<body>
<header>
  <h1>TVBox 仓库</h1>
  <span class="muted">给 MoonTV 提供稳定入口</span>
  <span class="stats" id="stats"></span>
  <button class="small" id="syncAll">全部同步</button>
</header>
<main>
  <section class="card">
    <h2>添加源</h2>
    <div class="row">
      <input id="name" class="grow" placeholder="名称（可留空）">
      <input id="url" class="grow" placeholder="配置地址 / 导航页地址（http/https）">
      <button class="primary" id="addBtn">添加并同步</button>
    </div>
    <div class="hint">支持：单仓 JSON、2423 加密、带注释/尾逗号的 JSON、HTML 导航页。多仓和导航页的子项会列出来，默认不启用。</div>
    <div class="hint">请求头（可选，JSON）：</div>
    <textarea id="headers" placeholder='{"Referer":"https://example.com/","User-Agent":"..."}'></textarea>
  </section>

  <section id="sources"></section>

  <section class="card">
    <h2>健康与发布</h2>
    <div class="row" id="healthSummary"></div>
    <div class="row" style="margin-top:10px">
      <button class="primary" id="healthRun">立即检测并发布</button>
      <button id="healthCheck">仅检测 CMS</button>
      <button id="healthDeep">深度检测</button>
      <button id="publishBtn">仅发布</button>
      <button id="rollbackBtn">回滚</button>
    </div>
    <div class="hint" id="publishInfo"></div>
    <div class="row" style="margin-top:10px">
      <select id="healthStatus">
        <option value="all">全部</option>
        <option value="fail">失败</option>
        <option value="unverified">未检测</option>
        <option value="ok">正常</option>
      </select>
      <input id="healthSearch" class="grow" placeholder="搜索站点 / 源">
      <button id="healthRefresh">刷新</button>
    </div>
    <div id="healthTable"></div>
  </section>

  <section class="card">
    <h2>全局设置</h2>
    <div class="row">
      <label>总站点上限 <input id="maxTotalSites" type="number" style="width:110px"></label>
      <label>单源子仓上限 <input id="maxChildren" type="number" style="width:110px"></label>
      <label>自动同步（小时，0=关闭） <input id="autoSyncHours" type="number" style="width:110px"></label>
      <label class="grow">对外地址（可选） <input id="publicBaseUrl" placeholder="http://192.168.1.10:20250"></label>
    </div>
    <div class="row" style="margin-top:10px">
      <label class="grow">桥接地址 <input id="bridgeUrl" placeholder="http://192.168.1.10:8787"></label>
      <label>桥接 Token <input id="bridgeToken" type="password" placeholder="留空不修改"></label>
      <label><input type="checkbox" id="clearBridgeToken"> 清除 Token</label>
    </div>
    <div class="row" style="margin-top:10px">
      <label>发布上限 <input id="publishLimit" type="number" style="width:100px"></label>
      <label>每源上限 <input id="perSourceLimit" type="number" style="width:100px"></label>
      <label>失败阈值 <input id="failThreshold" type="number" style="width:90px"></label>
      <label>宽限天数 <input id="graceDays" type="number" style="width:90px"></label>
      <label>巡检小时 <input id="healthHour" type="number" style="width:80px"></label>
      <label>深度检测上限 <input id="deepProbeLimit" type="number" style="width:100px"></label>
      <label><input type="checkbox" id="includeUnverified"> 未检测站点先放行</label>
    </div>
    <div class="row" style="margin-top:10px">
      <button class="primary" id="saveSettings">保存设置</button>
    </div>
    <div class="hint">对外地址留空时，按请求的 Host 自动生成，一般不需要填。深度检测需要填桥接地址/Token，并且桥接当前已加载 /all。</div>
  </section>
</main>
<div class="toast" id="toast"></div>
<script>
const $ = (s) => document.querySelector(s);
let timer = null;
let settingsLoaded = false;
const STATUS_TEXT = { ok: '正常', fail: '失败', unverified: '未检测' };

function fmtTime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('zh-CN', { hour12: false });
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2600);
}
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
async function api(path, options) {
  const opts = Object.assign({}, options || {});
  const headers = Object.assign({}, opts.headers || {});
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  opts.headers = headers;
  const res = await fetch(path, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!res.ok) throw new Error((data && data.error) || ('HTTP ' + res.status));
  return data;
}

function badge(status) {
  const map = { ok: '正常', stale: '缓存可用', partial: '部分失败', error: '失败', syncing: '同步中', idle: '未同步' };
  return '<span class="badge ' + esc(status) + '">' + esc(map[status] || status || '未知') + '</span>';
}

function render(state) {
  const sources = state.sources || [];
  let sites = 0, enabledChildren = 0, children = 0;
  for (const s of sources) {
    for (const c of s.children || []) {
      children++;
      if (c.enabled) enabledChildren++;
      if (c.enabled && (c.status === 'ok' || c.status === 'stale')) sites += c.siteCount || 0;
    }
  }
  $('#stats').innerHTML = '<span>源 <b>' + sources.length + '</b></span><span>子仓 <b>' + children + '</b></span><span>已启用 <b>' + enabledChildren + '</b></span><span>站点 <b>' + sites + '</b></span>';

  $('#bridgeToken').placeholder = state.settings.bridgeTokenSet ? '已设置，留空不修改' : '留空不修改';
  if (!settingsLoaded) {
    $('#maxTotalSites').value = state.settings.maxTotalSites || 2000;
    $('#maxChildren').value = state.settings.maxChildren || 30;
    $('#autoSyncHours').value = state.settings.autoSyncHours || 0;
    $('#publicBaseUrl').value = state.settings.publicBaseUrl || '';
    $('#bridgeUrl').value = state.settings.bridgeUrl || '';
    $('#bridgeToken').value = '';
    $('#clearBridgeToken').checked = false;
    $('#publishLimit').value = state.settings.publishLimit ?? 200;
    $('#perSourceLimit').value = state.settings.perSourceLimit ?? 50;
    $('#failThreshold').value = state.settings.failThreshold ?? 3;
    $('#graceDays').value = state.settings.graceDays ?? 7;
    $('#healthHour').value = state.settings.healthHour ?? 3;
    $('#deepProbeLimit').value = state.settings.deepProbeLimit ?? 30;
    $('#includeUnverified').checked = state.settings.includeUnverified !== false;
    settingsLoaded = true;
  }

  const h = state.health || {};
  $('#healthSummary').innerHTML =
    '<span>站点 <b>' + (h.total || 0) + '</b></span>' +
    '<span>正常 <b>' + (h.ok || 0) + '</b></span>' +
    '<span>失败 <b>' + (h.fail || 0) + '</b></span>' +
    '<span>未检测 <b>' + (h.unverified || 0) + '</b></span>' +
    '<span>已发布 <b>' + (h.published || 0) + '</b></span>' +
    (h.running ? '<span>巡检中…</span>' : '');
  const p = state.publish;
  $('#publishInfo').textContent = p
    ? '当前发布 v' + p.version + '，' + (p.siteKeys ? p.siteKeys.length : 0) + ' 个站点，' + fmtTime(p.createdAt) + '。发布后请到 MoonTV 点一次「加载/更新配置」。'
    : '还没有发布快照，/all 当前输出全部启用站点。';

  if (!sources.length) {
    $('#sources').innerHTML = '<section class="card"><div class="hint">还没有源。添加一个配置地址或导航页地址开始。</div></section>';
    clearTimeout(timer);
    timer = setTimeout(load, 8000);
    return;
  }

  $('#sources').innerHTML = sources.map((s) => {
    const childRows = (s.children || []).map((c) => {
      const meta = (c.status === 'ok' || c.status === 'stale')
        ? (c.siteCount + ' 站点' + (c.status === 'stale' ? '（缓存）' : ''))
        : (c.error || '');
      return '<div class="child">' +
        '<input type="checkbox" data-child="' + esc(c.id) + '" data-source="' + esc(s.id) + '"' + (c.enabled ? ' checked' : '') + '>' +
        '<span class="name" title="' + esc(c.url) + '">' + esc(c.name) + '</span>' +
        '<span class="meta">' + esc(meta) + '</span>' +
        '</div>';
    }).join('');
    return '<section class="card source" data-source-card="' + esc(s.id) + '">' +
      '<div class="source-head">' +
        '<div class="grow"><div class="source-title">' + esc(s.name) + ' ' + badge(s.status) + '</div>' +
        '<div class="source-url">' + esc(s.url) + '</div></div>' +
        '<button class="small" data-sync="' + esc(s.id) + '">同步</button>' +
        '<button class="small" data-toggle="' + esc(s.id) + '">' + (s.enabled ? '停用' : '启用') + '</button>' +
        '<button class="small danger" data-delete="' + esc(s.id) + '">删除</button>' +
      '</div>' +
      (s.error ? '<div class="hint" style="color:var(--err)">' + esc(s.error) + '</div>' : '') +
      (childRows ? '<div class="children">' + childRows + '</div>' : '<div class="hint">没有子仓</div>') +
      '</section>';
  }).join('');

  document.querySelectorAll('[data-sync]').forEach((btn) => btn.onclick = () => run(() => api('/admin/api/sources/' + btn.dataset.sync + '/sync', { method: 'POST', body: '{}' }), '已开始同步'));
  document.querySelectorAll('[data-toggle]').forEach((btn) => btn.onclick = () => run(async () => {
    const s = sources.find((x) => x.id === btn.dataset.toggle);
    await api('/admin/api/sources/' + s.id, { method: 'PATCH', body: JSON.stringify({ enabled: !s.enabled }) });
  }, '已更新'));
  document.querySelectorAll('[data-delete]').forEach((btn) => btn.onclick = () => {
    if (!confirm('确定删除这个源？')) return;
    run(() => api('/admin/api/sources/' + btn.dataset.delete, { method: 'DELETE' }), '已删除');
  });
  document.querySelectorAll('[data-child]').forEach((box) => box.onchange = () => run(() => api(
    '/admin/api/sources/' + box.dataset.source + '/children/' + box.dataset.child,
    { method: 'PATCH', body: JSON.stringify({ enabled: box.checked }) }
  ), '已更新子仓'));

  const busy = sources.some((s) => s.status === 'syncing');
  clearTimeout(timer);
  timer = setTimeout(load, busy ? 2500 : 8000);
}

async function load() {
  try {
    const state = await api('/admin/api/state');
    render(state);
  } catch (e) {
    $('#stats').textContent = '读取失败: ' + e.message;
    clearTimeout(timer);
    timer = setTimeout(load, 5000);
  }
}

async function run(fn, msg) {
  try { await fn(); toast(msg || '完成'); await load(); return true; }
  catch (e) { toast('失败: ' + e.message); return false; }
}

async function loadHealth() {
  const status = $('#healthStatus').value;
  const q = $('#healthSearch').value.trim();
  try {
    const data = await api('/admin/api/health?limit=200&status=' + encodeURIComponent(status) + '&q=' + encodeURIComponent(q));
    renderHealth(data);
  } catch (e) {
    $('#healthTable').innerHTML = '<div class="hint" style="color:var(--err)">读取失败: ' + esc(e.message) + '</div>';
  }
}

function renderHealth(data) {
  const rows = data.rows || [];
  if (!rows.length) {
    $('#healthTable').innerHTML = '<div class="hint">没有匹配的站点。</div>';
    return;
  }
  const html = rows.map((row) => {
    const status = row.status || 'unverified';
    const pinButtons = row.pinned
      ? '<button class="small pin-btn" data-pin="" data-key="' + esc(row.fullKey) + '">取消</button>'
      : '<button class="small pin-btn" data-pin="include" data-key="' + esc(row.fullKey) + '">置顶</button>' +
        '<button class="small pin-btn" data-pin="exclude" data-key="' + esc(row.fullKey) + '">排除</button>';
    return '<tr>' +
      '<td class="status-' + esc(status) + '">' + esc(STATUS_TEXT[status] || status) + '</td>' +
      '<td><div>' + esc(row.name) + '</div><div class="source-url">' + esc(row.fullKey) + '</div></td>' +
      '<td>' + esc(row.sourceName) + '<div class="source-url">' + esc(row.childName) + '</div></td>' +
      '<td>' + (row.needsCompanion ? 'spider' : 'cms') + '</td>' +
      '<td>' + Number(row.score || 0).toFixed(2) + '</td>' +
      '<td>' + (row.latencyMs ? row.latencyMs + 'ms' : '-') + '</td>' +
      '<td>' + esc(fmtTime(row.checkedAt)) + '</td>' +
      '<td class="err">' + esc(row.error || '') + '</td>' +
      '<td>' + pinButtons + '</td>' +
      '</tr>';
  }).join('');
  $('#healthTable').innerHTML =
    '<div class="hint">共 ' + (data.total || 0) + ' 个，显示前 ' + rows.length + ' 个（最多 200）。</div>' +
    '<table><thead><tr><th>状态</th><th>站点</th><th>来源</th><th>类型</th><th>分数</th><th>延迟</th><th>最后检测</th><th>错误</th><th>操作</th></tr></thead><tbody>' + html + '</tbody></table>';
  document.querySelectorAll('[data-pin]').forEach((btn) => btn.onclick = () => run(async () => {
    await api('/admin/api/health/site', {
      method: 'PATCH',
      body: JSON.stringify({ fullKey: btn.dataset.key, pinned: btn.dataset.pin || null })
    });
    await loadHealth();
  }, '已更新置顶'));
}

$('#healthRun').onclick = () => run(
  () => api('/admin/api/health/run', { method: 'POST', body: JSON.stringify({ sync: true, deep: true, publish: true }) }),
  '已开始巡检'
).then(() => setTimeout(loadHealth, 1500));

$('#healthCheck').onclick = () => run(
  () => api('/admin/api/health/run', { method: 'POST', body: JSON.stringify({ sync: false, deep: false, publish: false }) }),
  '已开始 CMS 检测'
).then(() => setTimeout(loadHealth, 1500));

$('#healthDeep').onclick = () => run(
  () => api('/admin/api/health/run', { method: 'POST', body: JSON.stringify({ sync: false, deep: true, publish: false }) }),
  '已开始深度检测'
).then(() => setTimeout(loadHealth, 1500));

$('#publishBtn').onclick = () => run(
  () => api('/admin/api/publish', { method: 'POST', body: '{}' }),
  '已发布'
).then(() => loadHealth());

$('#rollbackBtn').onclick = () => {
  if (!confirm('回滚到上一个发布版本？')) return;
  run(() => api('/admin/api/publish/rollback', { method: 'POST', body: '{}' }), '已回滚').then(() => loadHealth());
};

$('#healthRefresh').onclick = () => loadHealth();
$('#healthStatus').onchange = () => loadHealth();
$('#healthSearch').onkeydown = (e) => { if (e.key === 'Enter') loadHealth(); };

$('#addBtn').onclick = () => {
  const url = $('#url').value.trim();
  if (!url) return toast('请填写地址');
  let headers = {};
  const raw = $('#headers').value.trim();
  if (raw) {
    try { headers = JSON.parse(raw); } catch { return toast('请求头不是有效 JSON'); }
  }
  run(() => api('/admin/api/sources', {
    method: 'POST',
    body: JSON.stringify({ name: $('#name').value.trim(), url, headers })
  }), '已添加，正在同步').then((ok) => {
    if (!ok) return;
    $('#name').value = ''; $('#url').value = ''; $('#headers').value = '';
  });
};

$('#syncAll').onclick = () => run(
  () => api('/admin/api/sync-all', { method: 'POST', body: '{}' }),
  '已开始全部同步'
);

$('#saveSettings').onclick = () => run(() => api('/admin/api/settings', {
  method: 'POST',
  body: JSON.stringify({
    maxTotalSites: Number($('#maxTotalSites').value) || 2000,
    maxChildren: Number($('#maxChildren').value) || 30,
    autoSyncHours: Number($('#autoSyncHours').value) || 0,
    publicBaseUrl: $('#publicBaseUrl').value.trim(),
    bridgeUrl: $('#bridgeUrl').value.trim(),
    bridgeToken: $('#bridgeToken').value.trim(),
    clearBridgeToken: $('#clearBridgeToken').checked,
    publishLimit: Number($('#publishLimit').value) || 0,
    perSourceLimit: Number($('#perSourceLimit').value) || 0,
    failThreshold: Number($('#failThreshold').value) || 3,
    graceDays: Number($('#graceDays').value) || 7,
    healthHour: Number($('#healthHour').value) || 0,
    deepProbeLimit: Number($('#deepProbeLimit').value) || 0,
    includeUnverified: $('#includeUnverified').checked
  })
}), '设置已保存').then((ok) => {
  if (!ok) return;
  $('#bridgeToken').value = '';
  $('#clearBridgeToken').checked = false;
});

load();
loadHealth();
</script>
</body>
</html>`;
