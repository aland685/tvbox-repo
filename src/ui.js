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
    <h2>全局设置</h2>
    <div class="row">
      <label>总站点上限 <input id="maxTotalSites" type="number" style="width:110px"></label>
      <label>单源子仓上限 <input id="maxChildren" type="number" style="width:110px"></label>
      <label>自动同步（小时，0=关闭） <input id="autoSyncHours" type="number" style="width:110px"></label>
      <label class="grow">对外地址（可选） <input id="publicBaseUrl" placeholder="http://192.168.1.10:20250"></label>
      <button id="saveSettings">保存</button>
    </div>
    <div class="hint">对外地址留空时，按请求的 Host 自动生成，一般不需要填。</div>
  </section>
</main>
<div class="toast" id="toast"></div>
<script>
const $ = (s) => document.querySelector(s);
let timer = null;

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

  $('#maxTotalSites').value = state.settings.maxTotalSites || 2000;
  $('#maxChildren').value = state.settings.maxChildren || 30;
  $('#autoSyncHours').value = state.settings.autoSyncHours || 0;
  $('#publicBaseUrl').value = state.settings.publicBaseUrl || '';

  if (!sources.length) {
    $('#sources').innerHTML = '<section class="card"><div class="hint">还没有源。添加一个配置地址或导航页地址开始。</div></section>';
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
    publicBaseUrl: $('#publicBaseUrl').value.trim()
  })
}), '设置已保存');

load();
</script>
</body>
</html>`;
