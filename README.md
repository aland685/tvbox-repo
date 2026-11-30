# tvbox-repo

一个自托管的 **TVBox 仓库服务**，给 [MoonTVPlus](https://github.com/mtvpls/MoonTVPlus) 的 TVBox 桥接提供稳定入口。

它不生产片源，只做三件事：

1. 把别人给的配置 / 导航页拉下来，做容错解析；
2. 把多个源合并成一个 **单仓** 配置（`/all`），MoonTV 只填一个地址；
3. 把 jar / js / py 资源缓存到本地，上游被墙、被删、限流时仍然可用。

> 仅建议个人内网自用。请遵守当地法律，不要公开对外提供服务。

## 功能

- 支持单仓 JSON、2423 加密配置、`<pre>`、base64、带注释 / 裸换行 / 尾逗号 / 尾部广告的“脏 JSON”
- 支持 HTML 导航页：自动提取复制按钮、链接、脚本里的配置地址
- 支持多仓：展开子仓，默认不启用，手动勾选
- 合并输出 `/all`：站点 key 加源前缀、每个站点自带 jar、解析/直播去重
- 资源代理缓存：jar / js / py 首次请求时下载并缓存，之后本地直出
- 管理页：加源、同步、启停、子仓勾选、看状态
- 可选管理页密码、自动同步

## 快速开始

```bash
docker compose up -d --build
```

打开：

- 管理页：`http://NAS_IP:20250/admin`
- 合并入口：`http://NAS_IP:20250/all`

> Linux 上如果 `./data` 由 root 创建，容器内的 `node` 用户（uid 1000）可能无法写入：
>
> ```bash
> mkdir -p data && sudo chown -R 1000:1000 data
> ```

## 添加源

管理页点“添加源”，填一个地址即可。支持三种形态：

| 你填的地址 | 行为 |
|---|---|
| 单仓 JSON（`{ "sites": [...] }`） | 直接导入，默认启用 |
| 多仓（`{ "urls": [...] }`） | 展开子仓，默认不启用，手动勾选 |
| HTML 导航页 | 提取页面里的配置链接，逐个校验，默认不启用 |

多仓 / 导航页的子仓会显示站点数和失败原因；失败的子仓不会进入 `/all`。

### 关于“脏 JSON”

真实世界的配置经常不是严格 JSON，本项目会自动处理：

- 开头/中间的 `//`、`/* */` 注释
- 字符串里的裸换行（`"优\n酷"`）
- 尾部多余逗号
- JSON 后面被插入的 HTML 广告
- 2423 加密配置（解密后再剥注释）
- `<pre>` 包裹、base64 标记

解析失败时会在管理页显示原因，不会静默丢源。

## 接入 MoonTVPlus

1. 先按 MoonTVPlus 文档部署 `tvbox-bridge`；
2. 管理页「TVBox 桥接」→ 连接设置：
   - 桥接地址：`http://NAS_IP:8787`
   - Token：与 `BRIDGE_TOKEN` 一致
3. 「配置地址」填：

```
http://NAS_IP:20250/all
```

4. 点「加载/更新配置」，站点列表会出现所有已启用子仓的站点。

> 如果桥接和本服务在同一个 compose 网络，也可以填 `http://tvbox-repo:20250/all`。
> 但 `/all` 里的资源地址是按请求 Host 生成的，用服务名时只有容器网络内能访问；
> 想让手机 / TVBox 客户端也能用，建议统一填 NAS 的局域网 IP。

## API

| 路径 | 说明 |
|---|---|
| `GET /all` | 合并后的单仓配置（MoonTV 入口） |
| `GET /multiple` | 多仓列表，给 TVBox 客户端 |
| `GET /r/:sourceId/:childId/config.json` | 单个子仓配置 |
| `GET /files/proxy?u=<base64url>&md5=&s=` | 资源代理 + 缓存 |
| `GET /health` | 运行状态 |
| `GET /admin` | 管理页 |

## 数据目录

```
/data
  settings.json                 # 全局设置
  sources/<sourceId>/
    meta.json                   # 源信息 + 子仓状态
    children/<childId>.json     # 归一化后的子仓配置
  cache/assets/<hash>           # 资源缓存（jar/js/py）
```

备份整个 `/data` 即可迁移。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `20250` | 监听端口 |
| `DATA_DIR` | `/data` | 数据目录 |
| `ADMIN_PASSWORD` | 空 | 管理页密码；留空不校验 |
| `PUBLIC_BASE_URL` | 空 | 对外地址；留空按请求 Host 生成 |
| `AUTO_SYNC_HOURS` | `0` | 自动同步间隔，0 关闭 |
| `MAX_TOTAL_SITES` | `2000` | `/all` 总站点上限 |
| `MAX_CHILDREN` | `30` | 单源最多展开的子仓数 |
| `FETCH_TIMEOUT_MS` | `20000` | 拉取超时 |

## 使用建议

- 先只启用 2–3 个质量好的源，确认能播，再逐步加。
- 站点太多会让 MoonTV 的聚合搜索变慢；`/all` 默认上限 2000，建议实际控制在 300–500。
- 多仓 / 导航页的子仓默认不启用，是有意为之：很多子仓已经失效，全量展开只会拖慢加载。
- jar 采用“首次请求时缓存”，不会在同步阶段一次性下载几百个 jar。

## 常见问题

**管理页能打开，但加载配置后 0 个站点**
检查子仓是否勾选、状态是否 `ok`；失败的子仓会在卡片里显示原因。

**某个源一直 403 / 522 / DNS 不存在**
源本身不可用，或者需要请求头。添加源时可以填 `headers`（JSON），例如 `Referer` / `User-Agent` / `Cookie`。

**导航页提示“没有发现可用的配置链接”**
这类页面是 JS 渲染的，静态抓取拿不到。请手动填真实的配置地址。

**jar 下载失败**
管理页看子仓状态；资源代理会保留最后一次成功的缓存。上游返回 HTML 时不会把错误页当 jar 缓存。

## 开发

```bash
npm install
npm test
npm start
```

本地默认数据目录是 `./data`，可用 `DATA_DIR` 指定。

## License

MIT
