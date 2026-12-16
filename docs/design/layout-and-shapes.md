# 版面、层次与几何形态

> 返回总览：[DESIGN.md](../../DESIGN.md)

## Layout

**版心。** 全站主版心统一收口至 `src/app/spacing.css` 定义的 `--layout-container: 1440px`（对齐顶栏、页脚、Landing、关于、文档与 `.page-container`），博客详情阅读壳（`.blog-shell`）使用 `--layout-container-reading: 72rem`（1152px）并共享同一页边。页边（`--space-inset-page-x`）为 16px（`< 40rem / 640px`）、24px（`40rem` 起）、64px（`60rem / 960px` 起）；顶栏高 `--layout-nav-height: 72px`，吸顶偏移 `--layout-sticky-top: 96px`（`72px + 24px`），窄屏文档底栏 `--layout-bottom-bar-height: 56px`。没有固定的十二栏网格，栏是按需分的：

- 两栏对分：首页的"技术方案 | 最新动态"、专题页正文之后的"涉及的工具 | 相关动态"。窄屏上下叠放、间距 48px；1024px 起并排、间距 40px，中间一条 1px 的竖向重发丝线。
- 17rem 的侧栏加弹性主栏：目录页的筛选面板。栏距 40px，竖线在 17rem 之外 20px 处；窄屏时面板排在结果的上方。
- 弹性主栏加 20rem 的侧栏：条目详情的"关键事实"和"相关专题"。栏距 40px，中间没有竖线。
- 等分网格：分类索引窄屏两列、640px 起四列；精选图版 640px 起两列、1280px 起四列；条目详情的图注窄屏两列成三行、640px 起一行五格；同类工具 640px 起两列；页脚 640px 起按 2fr、1fr、1fr 分三栏。

**节奏与格式塔间距体系（`src/app/spacing.css`）。** 全站间距严格采用 **4px 倍数标尺**（`--space-0` 0px 至 `--space-40` 160px），并拆成两套语义 Token 同时在 CSS 变量与 Tailwind v4 `@theme inline`（`gap-rel-*`、`p-inset-*` 等）暴露，由 `tests/design/spacing.test.ts` 自动化守卫：

1. **亲近度（Gestalt Proximity，严格单调递增，内紧外松）**

| CSS 变量 | Tailwind 后缀 | 数值 | 适用关系 |
|---|---|---|---|
| `--space-rel-atomic` | `rel-atomic` | 4px | 不可分单元内部：图标+文字、标题+副标、标签+提示、面包屑分隔 |
| `--space-rel-tight` | `rel-tight` | 8px | 同一逻辑组内紧邻兄弟：标签片、工具栏控件、元信息项、紧凑标题→正文 |
| `--space-rel-group` | `rel-group` | 12px | 单容器内子块：卡片头/体/脚、表单行、列表行内列距、标题→内容 |
| `--space-rel-cluster` | `rel-cluster` | 16px | 同级卡片网格、控制条、区分明显的子组 |
| `--space-rel-block` | `rel-block` | 24px | 页面/面板内大块之间、工具栏→结果区、Hero 文案堆叠 |
| `--space-rel-section` | `rel-section` | 32px | 独立功能区块之间 |
| `--space-rel-split` | `rel-split` | 40px | 多栏/侧栏与主栏分栏间距 |
| `--space-rel-chapter` | `rel-chapter` | 48px | 章节级强分隔 |
| `--space-rel-band` | `rel-band` | 64px | 页面级大带分隔 |

2. **嵌套包围（Gestalt Common Region，随层级收紧：`L0 >= L1 >= L2 >= L3 >= L4`）**

| 层级 | CSS 变量 | Tailwind 后缀 | 数值 | 适用容器 |
|---|---|---|---|---|
| L0 页面壳 | `--space-inset-page-x` | `inset-page-x` | 16 / 24 / 64px | 全站左右页边（`<40rem` / `40rem` / `60rem`） |
| L0 页面壳 | `--space-inset-page-y` | `inset-page-y` | 40 / 56px | 页面上下留白（`<64rem` / `64rem`） |
| L0 页面壳 | `--space-footer-gap` | — | 56 / 80 / 120px | 主内容到页脚顶距（`<40rem` / `40rem` / `60rem`） |
| L1 主面 | `--space-inset-plate` | `inset-plate` | 16 / 24 / 32px | 重点图版、特性展示面（`<40rem` / `40rem` / `60rem`，始终 `<= L0`） |
| L1 主面 | `--space-inset-surface` | `inset-surface` | 16 / 24 / 24px | 标准卡片、面板、对话框、帮助框（`<40rem` / `40rem` / `60rem`，始终 `<= L0`） |
| L1 主面 | `--space-inset-surface-sm` | `inset-surface-sm` | 16px | 窄屏/紧凑主面 |
| L2 嵌套区与行 | `--space-inset-nested` | `inset-nested` | 16px | 嵌套井、KPI 格、代码块、引文缩进、宽舒测评行 |
| L2 嵌套区与行 | `--space-inset-nested-sm` | `inset-nested-sm` | 12px | 紧凑嵌套格、表格单元格、画廊元信息区 |
| L2 嵌套区与行 | `--space-inset-row-y` | `inset-row-y` | 12px | 标准列表行/表格行上下内边距 |
| L2 嵌套区与行 | `--space-inset-row-compact-y` | `inset-row-compact-y` | 8px | 紧凑列表行/筛选选项上下内边距 |
| L3 交互控件 | `--space-inset-control-x` | `inset-control-x` | 16px | 主/次按钮左右内边距（横 > 纵） |
| L3 交互控件 | `--space-inset-control-compact-x` | `inset-control-compact-x` | 12px | 输入框、小按钮、标签页、排序项左右内边距 |
| L3 交互控件 | `--space-inset-control-y` | `inset-control-y` | 8px | 标准控件与切换项上下内边距 |
| L3 交互控件 | `--space-inset-control-compact-y` | `inset-control-compact-y` | 4px | 紧凑筛选按钮、内联芯片上下内边距 |
| L4 微标签 | `--space-inset-micro-x` | `inset-micro-x` | 8px | 标准徽章/标签/已选芯片左右内边距 |
| L4 微标签 | `--space-inset-micro-tight-x` | `inset-micro-tight-x` | 4px | 紧凑行内代码/快捷键/Logo 内边距 |
| L4 微标签 | `--space-inset-micro-y` | `inset-micro-y` | 4px | 带背景或描边微标签上下内边距 |

**阅读宽度。** 专题正文里每个块（段落、列表、引文、标题）最宽 612px，即 17px 正文下 36 个汉字；对比表不受这个限制。首页导读最宽 42rem；列表行的描述和条目说明最宽 64ch；空状态与出错页的说明最宽 48–52ch；技术方案列表最宽 48rem。标题与图版名称/定位语用 `text-wrap: balance`，导读、段落和列表描述用 `text-wrap: pretty`。

**视口断点。** 用到 Tailwind 默认断点里的三个：`sm` 640px、`lg` 1024px、`xl` 1280px。

| 位置 | 不到 640px | 640px 起 | 1024px 起 | 1280px 起 |
|---|---|---|---|---|
| 顶栏 | 两行：57px 的吸顶行（站名、搜索、主题切换），下面一行不吸顶的导航 | 同左 | 一行 72px：站名居左，导航居中，搜索与切换居右（合计 320px） | 同左 |
| 页边 | 16px | 24px（960px / `60rem` 起 64px） | 64px | 64px |
| 精选图版 | 横向滑动，每张 78vw，间距 24px，强制吸附 | 两列，间距 40px | 两列 | 四列 |
| 分类索引 | 两列 | 四列 | 四列 | 四列 |
| 区块标题行 | 标题与说明上下排 | 同一行，两端对齐 | 同左 | 同左 |
| 目录的筛选面板 | 默认收起，由"筛选条件"开关就地展开 | 同左 | 固定在左栏，开关不出现 | 同左 |
| 专题小目录 | 横向滑动，不吸顶，左右出血到页边 | 同左 | 吸在顶栏下面（`top: 73px`） | 同左 |
| 条目详情的主栏与侧栏 | 上下叠放，间距 48px | 同左 | 并排，间距 40px | 同左 |

**容器断点。** 两处看的是容器自己的宽度，不看视口：

- 列表行：行本身就是容器。容器到 28rem（448px）时数据栏在右侧（默认 `size="md"` 固定 256px 宽，`size="sm"` 单行自适应宽），左侧一条竖向发丝线；不到 28rem 时数据栏落到标题下方，单独一行，不加竖线。
- 对比表：表格的外层容器（`.table-wrap`）不到 52rem（832px）时，三列以上的表按行拆成"列名 | 取值"的条目。

**层叠顺序。** 纸面的色偏在最底下（z-index −1），往上依次是专题小目录（30）、吸顶栏（40）、阅读进度线（50）。

### Named Rules

**The Row-Follows-Its-Container Rule.** 行随容器：列表行的版式由行自己所在容器的宽度决定（分界 28rem），不看视口。同一个组件放进通栏的清单和 240px 左右的侧栏都不必改动，侧栏里的数据栏也不会把页面撑宽。给行加新的数据栏时沿用这套判断。

**The Table-Escapes-The-Measure Rule.** 表格出栏：正文的每个块最宽 612px，只有对比表用满整栏，宽屏上才能逐列对照。表格所在的容器窄于 52rem 时，三列以上的表拆成条目，每格左边是列名、右边是取值；两列的表在手机上也放得下，不拆。

**The One-Sticky-Row Rule.** 窄屏只吸一行：视口不到 1024px 时，吸顶的只有站名、搜索和主题切换那一行（57px），导航另起一行、随页面滚走，免得一直挡住约七分之一的屏幕。1024px 起合成一条 72px 的栏。专题小目录是唯一的第二层，而且只在 1024px 起吸顶。

**The Strict 4px Gestalt Spacing Rule.** 严格 4px 格式塔间距：所有 `padding`、`margin`、`gap` 与 `scroll-margin` 必须解析为 4px 的精确倍数（仅 1px 发丝线分隔 `gap-px` 与边框重叠 `-mb-px`/`-1px` 例外），并按元素亲近度选用 `rel-*`、按容器嵌套深度选用 `inset-*`，保证内部间距始终严格小于外部间距。

## Elevation & Depth

全站没有投影：没有任何带模糊或偏移的阴影，也没有发光。深度由四样东西表达。其一是纸面本身：右上暖、左下绿的两处色偏固定在视口上，让纸有微弱的光。其二是线的分级：细线分行，重线分栏，墨线压住需要分量的边界。其三是实心墨块——主要按钮、当前页码、当前排序项、实心标签——它们是纸上最重的元素。其四是不透明的吸顶面：顶栏用 `--bar` 盖住滚过的内容，专题小目录条用 90% 的 `--bar` 加 8px 的背景模糊。

全站没有任何"抬起"：元素不因悬停而位移，也不叠在别的东西上面。连骑缝章都不响应鼠标——它是证据，不是控件。

键盘焦点有两套画法，都跟随元素的直角外形：

- 默认（链接、按钮、分类索引的格子）：2px 的墨色外框，偏移 3px。列表行的标题链接偏移 4px。
- 文本输入（搜索框、输入框、下拉框、多行框）：不画外框，改画 2px 的章色焦点环，同时描边变成墨色。

滚动条收进这套颜色：细、轨道透明、滑块是重发丝线色（`scrollbar-color: var(--rule-strong) transparent`）。

### Named Rules

**The No-Shadow Rule.** 零阴影：不用投影、发光或模糊制造层次。要分出前后，就用线（细线、重线、墨线）、实心墨块，或者一个不透明的吸顶面。

## Shapes

**角。** 所有矩形都是直角（0）。全站只有三种圆形：骑缝章（132px 的 SVG 圆）、7px 的指示点、主题切换按钮的 44px 圆形命中区（静止时边框透明，悬停时显出一圈重发丝线）。复选框用原生控件，只把强调色设为章色。

**线。** 一律 1px。三种线色各司其职：`--rule` 分行，`--rule-strong` 分栏和框住东西，`--ink` 压住需要分量的边界。

**套准十字**（`.crop-mark`）：14px 见方的十字，线宽 1px，中心正好落在图版的角上，向框外探出 7px。重发丝线色，不响应鼠标。用在首页的精选图版和条目详情的头部图版上，四角各一个。

**点阵**（`.dot-matrix`）：8px 网格上半径 1.2px 的点，重发丝线色，只用于加载占位。

**图版。** 1px 重发丝线边框的矩形，不填底色。首页精选图版的内边距是上 28、左右 24（窄屏 20）、下 12px；条目详情头部图版是上 40、左右 24、下 40px（640px 起上下 48、左右 40px，1024px 起右侧留 160px 给章）。

**条带。** 图注和分类索引是用竖向发丝线分格的条带，上下各压一条重发丝线。

**图标。** lucide 线性图标，描边 1.5，尺寸 14–20px（14：筛选条件上的叉、下箭头、RSS、星标；16：放大镜、输入框的下箭头、右上箭头、关于页 RSS、清除条件的叉；18：太阳与月亮；20：翻页箭头）。图标自带圆头圆角的笔画，与直角的容器形成对照。图标一律 `aria-hidden`，旁边总有可见的文字；没有可见文字的只有主题切换（有 `aria-label`）和翻页箭头（有读屏文字）。

### Named Rules

**The Square-Corner Rule.** 直角：按钮、输入框、标签、已选条件、图版、翻页箭头、表格全部是直角。圆只属于三样东西——章、指示点、主题切换的命中区——不要再给别的元素加圆角。
