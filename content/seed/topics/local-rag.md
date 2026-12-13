---
slug: local-rag
name: 本地知识库与 RAG 方案怎么选
kicker: 技术方案
summary: 拆解本地 RAG 从文档解析、切分、嵌入到重排生成的七个环节，对比个人桌面问答、团队知识库平台与开发框架三类方案，并给出回答失准时的四步排查顺序。
updatedAt: "2026-12-13"
---

## 这篇解决什么问题

想让大模型基于私有资料作答——比如一份产品手册或几十篇会议纪要——直接把全文粘贴进对话框很快就会撞上上下文窗口上限，而且每次新开会话都要重复粘贴。

RAG（检索增强生成）专门解决这一问题：先从文档库中检索出与提问最相关的几个片段，再连同问题一起交给模型组织答案。[[topic:getting-started]] 解决的是“把本地模型跑起来”，本文解决的是“怎样把本地资料稳妥地接进去”。

市面上的本地 RAG 工具面向三类完全不同的使用者：**个人桌面问答工具**、**团队知识库与工作流平台**、**底层开发框架**，选型前需先分清边界。

## 先弄清几个概念

### RAG 的七个步骤

一次完整的检索增强生成由七个串联环节组成，任一环节失准都会拖累最终回答：

1. **文档解析**：将 PDF、Word 或扫描件提取为纯文本；多栏排版、跨页表格与图片内文字最容易在这一步丢失。
2. **切分（Chunking）**：将长文本拆分为固定或按结构划分的短段落（chunk），作为后续检索的最小单元。
3. **嵌入（Embedding）**：用嵌入模型将每个文本块映射为数值向量，语义相近的段落对应的向量距离也更近。
4. **向量库存储**：保存全部文本块向量与元数据，提供高维相似度检索。
5. **召回检索**：将用户提问同样转为向量，从向量库取回最相关的若干候选段落（常配合关键词全文检索组成混合检索）。
6. **重排（Rerank）**：用交叉编码重排模型对候选段落做精细打分排序，把真正切题的片段排到最前面。
7. **生成作答**：将排在前列的参考段落与原始提问拼入提示词，交由生成模型得出回答。

### 三个模型组件与三类工具形态

搭建全本地 RAG 需要独立核对三项组件：**嵌入模型**、**向量数据库**与**生成模型**。以 [[tool:anythingllm]] 为例，向量库默认使用内置 LanceDB，嵌入模型可在内置模型、[[tool:ollama]] 与 [[tool:lm-studio]] 间切换，生成模型再单独指定——三者不必运行在同一进程中（本地推理服务部署见 [[topic:inference-engines]]）。

按封装程度，常见方案分为三层：

- **个人桌面文档问答**：[[tool:anythingllm]]、[[tool:surfsense]]，以及带知识库模块的 [[tool:open-webui]]。
- **团队与工作流平台**：[[tool:dify]]、[[tool:ragflow]]、[[tool:fastgpt]]、[[tool:maxkb]]、[[tool:onyx]]，通常以 Docker 容器组部署为内网服务。
- **代码开发库**：[[tool:txtai]]、[[tool:lightrag]] 等面向本地嵌入与图谱检索的开源库，七个环节均可由开发者通过代码自由拼装与调优。

## 方案对比

### 九款本地知识库与开发库对照

| 工具 | 定位 | 部署方式 | 全本地离线能力 | 适用规模与权限 | 上手门槛 | 许可证 |
|---|---|---|---|---|---|---|
| [[tool:anythingllm]] | 按工作区隔离的桌面文档问答 | 桌面安装包、Docker | 支持：自带本地推理、本地嵌入与内置向量库 | 个人为主；多用户管理仅限 Docker 版 | 低，桌面版安装即用 | MIT |
| [[tool:surfsense]] | 桌面文档研究工作台，内置本地模型 | 桌面安装包（Windows / macOS / Linux）、Docker | 支持：内置 `llama.cpp`，模型与索引均驻留本机 | 个人 | 低，安装包直接启动 | Apache-2.0 |
| [[tool:open-webui]] | 带知识库模块的本地对话前端 | `pip`、Docker、桌面版 | 支持：可完全离线部署 | 个人或团队，支持按知识库分配权限 | 低，`pip` 或单容器启动 | 自定义许可（含品牌保留条款） |
| [[tool:dify]] | 工作流、知识库与 Agent 应用平台 | Docker Compose | 支持：通过 OpenAI 兼容接口或 [[tool:ollama]] 插件接入 | 团队；SSO 与 RBAC 仅限企业版 | 需维护 Docker Compose | Apache-2.0 附加商业限制 |
| [[tool:ragflow]] | 主打深度文档解析与切片可视化的引擎 | Docker Compose | 支持：可接入 [[tool:ollama]] 或 [[tool:vllm]] | 多用户细粒度权限未核实 | 需 Docker，官方建议 4 核 16 GB | Apache-2.0 |
| [[tool:fastgpt]] | 知识库问答与可视化工作流平台 | Docker Compose | 支持：经 AI Proxy 接入 [[tool:ollama]] | 团队权限细节未核实 | 需维护 Docker Compose | Apache-2.0 附加商业限制 |
| [[tool:maxkb]] | 企业知识库与 Agent 平台 | 单 Docker 容器 | 支持：可接入本地大模型服务 | 团队；社区版不含细粒度角色管理 | 较低，单容器启动 | GPL-3.0 |
| [[tool:onyx]] | 连接多种内部系统的团队检索问答平台 | Docker、Kubernetes、Helm | 支持：可接 [[tool:ollama]] / [[tool:vllm]] 与本地嵌入 | 团队，支持同步上游系统文档权限 | 标准版最低 4 核 10 GB | MIT（社区版） |
| [[tool:txtai]] | 内置嵌入数据库的轻量检索开发库 | Python 库（可启动 API 服务） | 支持：可在本地独立运行 | 开发者自建应用 | 需编写代码 | Apache-2.0 |

补充说明：

- **商业附加条款**：[[tool:dify]] 与 [[tool:fastgpt]] 在 Apache-2.0 基础上附加限制——未经官方商业授权不得对外提供多租户 SaaS 服务，且不得移除界面 LOGO 与版权标识。
- **项目变动**：Khoj 官方云服务已于 2026 年 4 月 15 日停服且团队转向新项目，开源仓库维护停滞；[[tool:gpt4all]] 版本停留在 2025 年 2 月未再更新，均未列入上表。

### 隐私链路、重排缺口与团队权限

- **确认全链路模型均在本地**：仅将生成模型切到本地并不代表文档不出本机。一旦嵌入模型或重排模型仍指向云端 API，原始文档切片就会在建库和提问时发往外部服务器，三类模型必须逐一核查。
- **留意本地重排接口缺口**：[[tool:ollama]] 官方 API 仅提供对话生成与嵌入接口，不包含原生 `rerank` 端点。若重排环节也要求离线运行，需额外部署支持 rerank 接口的本地推理服务（如 Xinference）。此外，[[tool:anythingllm]] 默认开启匿名使用遥测（可在设置中关闭），其余工具的遥测策略未逐一核实，上线前应核对各自隐私配置。
- **团队共享需区分“登录认证”与“检索权限”**：向量检索本身不理解业务权限——只要文档混入同一知识库，有提问入口的成员都可能检索出敏感片段。需要权限隔离时，[[tool:onyx]] 支持随文档同步上游业务系统的访问控制，[[tool:open-webui]] 则支持按知识库划分可见范围。

## 怎么选

### 按使用场景选工具

- **个人使用、不想碰命令行**：从 [[tool:anythingllm]] 桌面版起步，安装后即可直接拖入本地文档并在本机完成向量嵌入；偏爱类似 NotebookLM 的多资料研读界面，可选模型与索引均留在本机的 [[tool:surfsense]]。
- **已在运行 [[tool:ollama]] 或 [[tool:lm-studio]]，只想顺带挂载文档库**：选 [[tool:open-webui]]，在工作区的 Knowledge 页面导入资料即可开启“关键词 + 向量”混合检索。
- **在一台内网机器上给非技术同事共用**：无需复杂角色管控时选单容器部署的 [[tool:maxkb]]；需要串联多步业务工作流时看 [[tool:fastgpt]] 或 [[tool:dify]]；要求检索结果严格继承原系统部门权限（如仅销售组可搜出销售合同）时选 [[tool:onyx]]。
- **文档包含大量复杂表格、财报、合同或扫描件**：若服务器内存充裕（官方建议 16 GB 起步），优先选 [[tool:ragflow]]，其核心优势在于版面分析、模板化切分与切片可视化校对。
- **将知识检索嵌入自有业务系统**：使用 [[tool:txtai]] 或 [[tool:lightrag]] 编写代码定制，自行把控切分、召回与重排逻辑。

### 回答不准时的四步排查法

回答质量不佳时，不要急着更换更大的生成模型。先准备 5 个你明确知道答案所在段落的测试问题，观察召回列表里是否包含目标段落——**召回了却答错，问题在生成或提示词；根本没召回，问题在解析与检索**。按以下顺序逐项排查：

1. **检查切分粒度**：查看实际切出的 chunk 是否把关键结论拦腰截断，或塞入过多无关上下文。块太大容易混入噪声，块太小则丢失语境。注意修改切分参数只对新导入文档生效，存量文档需重新构建索引。
2. **核对嵌入模型的中文能力**：部分工具内置的默认嵌入模型以英文语料为主（如 [[tool:anythingllm]] 默认的 `all-MiniLM-L6-v2`）。处理中文资料建议切换为多语言嵌入模型（如 `bge-m3`）或中文专用模型（如 `bge-large-zh-v1.5`），更换后须全量重新嵌入。
3. **开启混合检索与重排**：提问中带有产品型号、人名、条款编号等精确字面词时，纯向量检索容易漏召回，应叠加关键词全文检索；当增大召回条数后，再接入重排模型（如 `bge-reranker-v2-m3`）筛除干扰段。
4. **收紧系统提示词**：明确要求模型仅依据给定参考段落作答，资料未提及时直接说明“未找到依据”，防止模型用预训练记忆强行编造。但提示词只能约束输出边界，无法补救漏召回的内容。

## 常见误区

**回答不准就盲目换更大参数的生成模型**：RAG 失准大半出在解析丢字或检索漏召回。参考段落没送进上下文，再大的模型也只能凭空猜测。

**以为连上本地大模型，文档数据就绝对不出本机**：生成、嵌入、重排是三套独立配置，不少平台默认将嵌入或重排指向云端接口，工具自身还可能带有默认开启的遥测上报。

**打算直接拿 [[tool:ollama]] 跑重排模型**：Ollama 目前提供对话与嵌入 API，不提供 `rerank` 端点，接入 Dify 等平台的重排节点时需改用支持 rerank 接口的本地服务。

**以为套一层账号登录就能做好团队知识隔离**：账号登录只能拦住外部访客；同一系统内的不同角色若共用同一知识库且无文档级权限过滤，任何登录成员都能通过提问套出受限文档内容。

## 延伸阅读

- [Ollama API 文档](https://docs.ollama.com/api)：官方端点列表，包含生成与嵌入接口说明（不含 rerank 端点）。
- [Dify 的 Ollama 插件](https://marketplace.dify.ai/plugin/langgenius/ollama)：说明插件支持的模型类别及无 rerank 支持的限制。
- [AnythingLLM：文本切分](https://docs.anythingllm.com/setup/embedder-configuration/text-splitting)：切分长度与重叠窗口的取舍说明。
- [AnythingLLM：默认嵌入模型](https://docs.anythingllm.com/setup/embedder-configuration/local/built-in)：内置默认嵌入模型的语种倾向说明。
- [AnythingLLM：隐私](https://docs.anythingllm.com/features/privacy-and-data-handling)：本地数据处理边界与匿名遥测开关位置。
- [SurfSense 仓库](https://github.com/MODSetter/SurfSense)：桌面端本地运行架构与开源许可证。
- [Khoj Cloud 停服公告](https://app.khoj.dev/)：2026 年 4 月 15 日云端停服通知及自托管迁移说明。
- [GPT4All 发布记录](https://github.com/nomic-ai/gpt4all/releases)：项目历史版本记录（停更于 2025 年 2 月）。
- [Open WebUI：知识库](https://docs.openwebui.com/features/workspace/knowledge)：工作区知识库权限配置与混合检索开关。
- [Open WebUI：许可证](https://docs.openwebui.com/license)：自定义开源许可中的品牌标识保留条款。
- [Dify 许可证](https://github.com/langgenius/dify/blob/main/LICENSE) 与 [FastGPT 许可证](https://github.com/labring/FastGPT/blob/main/LICENSE)：多租户商用与版权标识附加条款原文。
- [RAGFlow 仓库](https://github.com/infiniflow/ragflow) 与 [部署本地模型指南](https://ragflow.io/docs/deploy_local_llm)：硬件资源建议及接入本地推理引擎步骤。
- [FastGPT：接入 Ollama](https://doc.fastgpt.io/self-host/custom-models/ollama)：通过 AI Proxy 接入本地 Ollama 模型的配置流程。
- [Onyx 资源配置](https://docs.onyx.app/deployment/getting_started/resourcing.md)：自托管部署的最低 CPU 与内存要求。
- [MaxKB：版本对比](https://www.maxkb.cn/price)：社区版与专业版的权限及功能差异。
- [bge-m3](https://huggingface.co/BAAI/bge-m3) 与 [bge-reranker-v2-m3](https://huggingface.co/BAAI/bge-reranker-v2-m3)：常用多语言嵌入模型与重排模型卡。
