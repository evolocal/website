---
name: "EvoLocal Lab"
description: "一份干净的目录：一张近白纸，靠留白和字号分区，唯一的强调色是长春花蓝"
# 颜色键沿用 src/app/globals.css 里的变量名：浅色主题（:root）用原名，深色主题（.dark）带 dark- 前缀。
# 角色对应：Primary = seal 一族，Neutral = paper / ink / rule 一族，状态 = amber / red。
colors:
  paper: "#f5f4f6"
  ink: "#16181a"
  ink-2: "#5c5e61"
  ink-3: "#6a6c6e"
  seal: "#5053a8"
  seal-pale: "#9a9cd9"
  seal-tint: "#dcddf3"
  bar: "#f5f4f6"
  bar-fg: "#16181a"
  bar-muted: "#6a6c6e"
  rule: "#d8d6d4"
  rule-strong: "#c9c7c4"
  amber: "#8a5a12"
  red: "#a32b22"
  red-tint: "#f5ddd9"
  selection: "#dcddf3"
  dark-paper: "#121214"
  dark-ink: "#ecebef"
  dark-ink-2: "#b7b6bf"
  dark-ink-3: "#a3a2ad"
  dark-seal: "#b9bbf0"
  dark-seal-pale: "#7d80c4"
  dark-seal-tint: "#26284d"
  dark-bar: "#121214"
  dark-bar-fg: "#ecebef"
  dark-bar-muted: "#a3a2ad"
  dark-rule: "#2c2c31"
  dark-rule-strong: "#41414a"
  dark-amber: "#e2b15c"
  dark-red: "#f0968c"
  dark-red-tint: "#3c211e"
  dark-selection: "#33356b"
typography:
  display:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "clamp(28px, 8.2vw, 44px)"
    fontWeight: 400
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: "28px"
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Schibsted Grotesk, -apple-system, BlinkMacSystemFont, Segoe UI, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: "20px"
# 全站只有一档：直角。
rounded:
  none: "0"
# 严格 4px 倍数标尺（真相源见 src/app/spacing.css，Tailwind 档位为 0.25rem 的倍数；严禁 0.5/1.5/2.5/3.5 等非 4px 档）。
spacing:
  "0": "0px"
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "7": "28px"
  "8": "32px"
  "9": "36px"
  "10": "40px"
  "11": "44px"
  "12": "48px"
  "14": "56px"
  "16": "64px"
  "18": "72px"
  "20": "80px"
  "24": "96px"
  "30": "120px"
  "40": "160px"
components:
  button-solid:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.none}"
    height: "40px"
    padding: "0 16px"
  button-solid-hover:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "40px"
    padding: "0 16px"
  button-outline-hover:
    textColor: "{colors.ink}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "40px"
    padding: "0 16px"
  button-ghost-hover:
    textColor: "{colors.seal}"
  button-danger:
    textColor: "{colors.red}"
    rounded: "{rounded.none}"
    height: "40px"
    padding: "0 16px"
  button-danger-hover:
    backgroundColor: "{colors.red}"
    textColor: "{colors.paper}"
  input-search:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "36px"
    padding: "0 12px 0 36px"
  input-text:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    height: "40px"
    padding: "0 12px"
  tag-neutral:
    textColor: "{colors.ink-3}"
  tag-seal:
    textColor: "{colors.seal}"
  tag-amber:
    textColor: "{colors.amber}"
  tag-red:
    textColor: "{colors.red}"
  tag-solid:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    padding: "0 8px"
  chip-active:
    backgroundColor: "{colors.seal-tint}"
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    padding: "4px 8px"
  pagination-current:
    textColor: "{colors.seal}"
    rounded: "{rounded.none}"
    height: "36px"
    padding: "0 8px"
  pagination-arrow:
    textColor: "{colors.ink}"
    rounded: "{rounded.none}"
    size: "44px"
---

# 设计系统：EvoLocal Lab

> 本文记录的是已经建成的系统，每个数值都来自 `src/app/globals.css`、`src/app/spacing.css` 和 `src/components/` 里的实际代码。范围是公开站（首页、目录、条目详情、实测榜单、博客、动态、搜索、关于、404 与出错页）。后台 `/admin` 用的是同一套变量和基础控件，只在它有独有做法的地方提到。站名 EvoLocal Lab 集中在 `src/lib/site.ts` 一处。

## Overview

**Creative North Star: "一份干净的目录"**

一张近白纸，只有墨、灰和一种强调色：长春花蓝。层次先靠留白，再靠字号和墨色深浅，最后才用线。一条线只有在重复的行之间才有存在的理由：列表行、表格行、问答行。区块之间、标题下面、卡片四周都不画线。

访客把这张纸当作一份可用的目录来读：吸顶栏里是站名、导航、搜索和主题切换，往下是标题、筛选和清单。编号、日期、许可证和测量值用等宽字，说明、标签和按钮用正文字体。每一屏只有一个实心按钮，其余动作是浅描边或纯文字。

深色主题只换 `:root` 变量在 `.dark` 下的取值。运动只用来反馈状态：颜色过渡 150ms、按钮 100ms；带装饰性的只有骑缝章的外圈文字，25 秒转一圈。

**Key Characteristics:**
- 单一纸色，没有渐变、光晕和投影
- 留白分区块，细线只分重复的行
- 强调色只给链接、当前项、首页主按钮和骑缝章
- 所有矩形都是直角，卡片不套卡片
- 一种拉丁字（Schibsted Grotesk，仅 400 一档）；中文用系统黑体；数据用 JetBrains Mono
- 列表行按自己所在容器的宽度决定数据栏放在右边还是标题下方
- 博客正文常规块最宽 612px（博客双栏阅读模式下与配图、表格齐宽），只有对比表用满整栏

## 规范目录

- [色彩与排版（Colors & Typography）](docs/design/foundations.md)
- [版面、层次与几何形态（Layout, Elevation & Shapes）](docs/design/layout-and-shapes.md)
- [基础控件与导航（Buttons, Chips, Cards, Inputs & Navigation）](docs/design/components-core.md)
- [站点模式与细节（Lists, Filters, Tables, Stamp & Prose）](docs/design/components-patterns.md)

## Do's and Don'ts

### Do:

- **Do** 先用留白分区：`--rule` 只分重复的行，`--rule-strong` 只给控件描边和表头下沿，`--ink` 只给主搜索框和键盘焦点。
- **Do** 让每个条目详情带上核实证据：骑缝章放在标题右侧，信息栏里写“核实 + 日期”。
- **Do** 只把编号、日期、许可证和测量值交给等宽字；字段名、说明、按钮和标签用正文字体，不加宽字距、不强制大写。
- **Do** 让列表行随容器：数据栏放在右边还是标题下方，由行所在容器的宽度（28rem）决定，放进侧栏也不改组件。
- **Do** 把说明放在标题的同一行：排序依据、数量、“全部”一类的出口用 13px、灰墨，和区块标题组成一行。
- **Do** 标题和定位语用 `text-wrap: balance`，导读、正文段落和列表描述用 `text-wrap: pretty`；中文标题里不能拆开的短语包进不换行的跨度。
- **Do** 给每个交互元素两种状态：悬停变色（150ms）或变章色加下划线；键盘焦点是 2px 墨色外框（偏移 3px），文本输入是 2px 章色焦点环。
- **Do** 图标只用 lucide 线性图标，描边 1.5，14–20px，对读屏软件隐藏；只给动作和方向用，不放在每个标题或列表项前面做装饰。
- **Do** 加载时用点阵占位，形状和要替换的内容一致；空状态用一段话讲清情况并给出下一步。
- **Do** 深色主题只改变量的取值；新组件里只引用变量名，不写字面颜色。
- **Do** 间距一律遵守 4px 倍数与格式塔语义 Token（`src/app/spacing.css`）：元素关系用 `rel-*`（内紧外松），容器内边距按嵌套深度用 `inset-*`（`L0 >= L1 >= L2 >= L3 >= L4`），禁止新增 `0.5`/`1.5`/`2.5`/`3.5` 或非 4px 像素/分数 `rem` 间距。

### Don't:

- **Don't** 给任何矩形加圆角。圆只属于骑缝章、表达状态的 7px 指示点和主题切换按钮的命中区。
- **Don't** 用投影、发光、渐变、网格底纹或角标制造层次。
- **Don't** 引入第二种强调色，或把长春花蓝铺成大面积底色；琥珀与朱红只表达状态。
- **Don't** 用 #000 或 #fff：墨是 `--ink`，纸是 `--paper`。
- **Don't** 用线框包住内容，也不在色块里再套卡片；彩色竖边、彩色顶边和标题底线都不用。
- **Don't** 在同一屏放两个同样重的按钮；主要动作之外的都退成浅描边或文字。
- **Don't** 用斜体，也不要给拉丁字换更粗的字重——字体只自托管了 400 一档，`strong` 里的仿粗是唯一的例外。
- **Don't** 在标题的上方另起一行小标签；等宽字的小标签只作为一组或一栏的标题出现（筛选组、页脚栏目、"本文小节"）。
- **Don't** 在骑缝章或公开文案里写"人工""签字""审核人"；只写"核实"和日期。
