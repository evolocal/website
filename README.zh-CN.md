<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/images/brand/evolocal-mark-dark.svg" />
    <img src="public/images/brand/evolocal-mark-light.svg" alt="EvoLocal Lab" width="112" height="112" />
  </picture>
  <h1>EvoLocal Lab</h1>
  <p>
    <strong>把 AI 跑在自己的设备上。</strong><br/>
    中英双语本地 AI 社区：收录核实工具、对比硬件实测榜单，跟进开源动态。
  </p>
  <p>
    <a href="https://evolocal.ai/zh"><strong>访问 evolocal.ai</strong></a>
    &nbsp;·&nbsp;
    <a href="https://evolocal.ai/zh/directory">工具目录</a>
    &nbsp;·&nbsp;
    <a href="https://evolocal.ai/zh/benchmarks">实测榜单</a>
    &nbsp;·&nbsp;
    <a href="https://github.com/evolocal/inferyard">InferYard</a>
    &nbsp;·&nbsp;
    <a href="README.md">English</a>
  </p>
</div>

中英双语 Local AI（在本地设备上运行 AI 模型）垂直网站，在线访问：[evolocal.ai](https://evolocal.ai)（默认英文 `/`；中文版 [`/zh`](https://evolocal.ai/zh)）。站内提供工具导览、原创技术文章、本地模型实测榜单与行业动态，原文与项目信息始终保留在官方出处。

## 网站内容

- **工具目录（`/directory`、`/zh/directory`）**：内置 88 个本地 AI 工具条目，覆盖推理引擎与运行时、聊天客户端、知识库与 RAG、Agent 与编程助手、图像生成、音频与视频、开源模型、资源与工具 8 个分类。支持按分类、运行平台、算力门槛、收费模式与是否开源筛选，每个条目均对照官网、仓库和文档核实并标注核实日期。
- **实测榜单与 Pelican 展厅（`/benchmarks`、`/benchmarks/pelican`）**：汇总 [InferYard](https://github.com/evolocal/inferyard) 官方基线（R2 目录分发）与社区实测结果（经 `public-benchmarks` Supabase Edge Function 缓存），并展示 `zh-svg-pelican` 视觉绘图作品。首页的 [InferYard 介绍](https://evolocal.ai/zh#inferyard)（英文：[evolocal.ai/#inferyard](https://evolocal.ai/#inferyard)）展示按硬件推荐模型、多引擎推理和 Magpie 插件接入，并按访问者系统提供内置同版本 CLI 的 Studio 下载入口，优先读取 R2 清单并自动回退 GitHub Releases。
- **技术博客（`/blog`、`/zh/blog`）**：原创中英双语本地 AI 选型与调优文章（内置 5 篇），支持目录导航与 RSS 订阅（`/blog/feed.xml`、`/zh/blog/feed.xml`）。
- **最新动态（`/feed`、`/zh/feed`）**：来自 31 个白名单来源（官方博客、版本发布、论文与社区讨论）的精选动态，经白名单规则或审核后发布，支持按来源、类型筛选，并提供双语 RSS 订阅（`/feed.xml`、`/zh/feed.xml`）。
- **全站搜索与站点说明（`/search`、`/about`）**：支持跨工具、博客与动态实时检索。`/about` 说明收录标准、核实口径与合作伙伴社区。
- **社区账号与反馈（`/me`、`/u`、`/feedback`）**：支持通过 Supabase GitHub OAuth 登录，在 `/me` 管理个人 InferYard 实测提交与反馈进度，在 `/u` 展示公开贡献者主页，在 `/feedback` 提交附带截图的问题报告或需求。
- **内容后台（`/admin`）**：基于 Supabase GitHub OAuth 与 `admin_github_accounts` 白名单鉴权，经 `admin-api` Edge Function 审核待审动态与社区测评、处理反馈工单（`/admin/feedback`）、查看抓取记录（`/admin/runs`），并维护工具目录与抓取来源。

## Agent 与机器可读接口

网站在动态模式与 Cloudflare 静态部署（`worker/index.ts`）下均支持 AgentReady 协议：

- **Markdown 内容协商**：公开页面支持通过 `Accept: text/markdown` 请求头或 `.md` 路径后缀返回精简 Markdown。
- **Streamable HTTP MCP（`POST /mcp`）与 WebMCP**：提供只读 MCP 工具（站点检索、工具目录筛选、详情查询、榜单与动态读取）及浏览器侧 WebMCP 工具注册，服务卡片见 `/mcp/server-card`。
- **发现文档与数据快照**：提供 `/llms.txt`、`/llms-full.txt`、`/openapi.json`、`/.well-known/*`（含 Agent 检索、目录与技能清单）及 `/data/*.json` 公开快照。

## 收录与呈现原则

- **只聚焦本地 AI**：只收录在本地或自托管环境运行的工具与内容，不收纯云端服务。
- **质量优先于数量**：只收仍在维护、事实可核实的项目，不为了数量凑条目。
- **导览而非搬运**：站内只提供双语说明与对比，始终链接回官网、仓库和原文。
- **明确核实边界**：“已核实”仅表示对照官方渠道核对过事实并标明日期，不代表逐条人工签审。
- 用户可在 **InferYard** 中选择分享测评摘要，完整报告留在本机。
- **动态** 来自白名单来源，AI 初审并补全双语导读，维护者可以在后台复核或下架。
- 网站支持中英双语、浅色与深色模式，兼顾桌面端与移动端。

## 本地运行与构建

需要 Node.js 24（无需 Docker，内置本地 Postgres）：

```bash
npm install
cp .env.example .env.local
npm run db:start        # 终端 1：启动内置本地 Postgres
npm run db:migrate      # 终端 2：建表
npm run db:seed         # 导入内置的工具与来源
npm run dev             # 访问 http://localhost:3000
```

常用构建与校验命令：

```bash
npm run build:static    # 静态导出并打包 Cloudflare Edge Worker（.cloudflare/output/v1/）
npm run typecheck && npm run lint && npm run lint:arch && npm run test
```

登录 `/admin` 或启用社区账号与反馈功能需在 `.env.local` 配置 `NEXT_PUBLIC_SUPABASE_URL` 与 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`（GitHub OAuth）；触发抓取、部署或其余环境变量请参考 [.env.example](.env.example) 与 [package.json](package.json)。

## 相关文档

| 主题 | 链接 |
| --- | --- |
| 百年维护宪章 | [MAINTENANCE.md](MAINTENANCE.md) |
| 网络与部署拓扑清单 | [topology/topology.json](topology/topology.json) |
| 视觉设计哲学与美学原则 | [DESIGN.md](DESIGN.md) |
| 参与贡献与 AI 规范 | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Agent 协作宪章与安全边界 | [AGENTS.md](AGENTS.md) |
