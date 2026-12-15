# Dayrk-CJKBold —— 开发说明

Obsidian 插件：修复**实时编辑模式**（Live Preview）下，中日韩（CJK）标点符号作为加粗边界时，边界外文字被误判为加粗样式的问题。

> fork 自 [ebibibi/obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)（MIT），由 Dayrk 改造维护。
> 本文件是给后续维护者的施工指南，中文书写，术语保留英文原文。

## 一句话说清这个插件在修什么

**只有 CJK 标点作加粗边界时才会出问题**，普通中文加粗由 Obsidian 原生渲染，插件完全不干预。

触发条件：`**` 内侧紧邻标点（`。`、`”`、`、`、`」` 等）、外侧紧邻汉字。此时 CommonMark 的 right-flanking 判定失败，`**` 退化为普通字符，余下文字被吸收进加粗区间，样式一路溢出。

## 架构

- **机制**：ViewPlugin + Decoration（不猴补丁、不碰内部 API）
- **入口**：`src/main.ts` → `this.registerEditorExtension(cjkEmphasisExtension())`
- **核心**：`src/extension.ts` → 四阶段装饰构建 `buildDecorations()`
- **字符识别**：`src/cjk.ts` → Unicode 区块判断 `isCJKCharacter()`

## 四阶段流水线

1. **Phase 1** 在**可见区间**内遍历语法树，收集解析器已判定的加粗／斜体区间，同时收集排除区间
2. **Phase 2** 按行正则找出「本应成立」的强调（内容须含 CJK 相关字符），落在排除区间则跳过
3. **Phase 3** 对解析器误判的区间加 `cm-cjk-fix-override`，**完整还原正文外观**
   （`font-weight` / `font-style` / `color` / `-webkit-text-fill-color` / `font-family`）
4. **Phase 4** 给正确内容补样式；光标**不在**该行时用 `font-size: 0` 隐藏 `**` / `*` 定界符，光标在该行时保留

## 最重要的一条：颜色必须一起覆盖

**不要退回到只写 `font-weight`。**

主题里的「加粗外观」是一组属性，例如 Blue Topaz：

```css
span.cm-strong { color: var(--accent-strong) !important;
                 font-family: var(--font-family-strong) !important; }
```

只改字重会导致「不再是粗体，但颜色还是加粗色」的怪异效果——这正是上游版本被反馈的核心缺陷。

对应关系：

| 装饰类 | 目标外观 | 使用的变量 |
|---|---|---|
| `cm-cjk-fix-override` | 还原成正文 | `--text-normal` + `--font-text` |
| `cm-cjk-strong` / `cm-cjk-strong-em` | 对齐原生加粗 | `--bold-color` / `--accent-strong` + `--font-family-strong` |

## 排除区间（代码/公式不该被加粗）

Phase 1 顺带收集 `code` / `math` / `frontmatter` / `comment` / `url` 节点作为 `excluded`，
Phase 2 的正则匹配若落在其中则跳过。新增语法支持时记得同步 `isNonEmphasisNode()`。

## 必须知道的坑：Obsidian 用 HyperMD 节点名

标准 `@lezer/markdown` 是 `StrongEmphasis` / `Emphasis`，Obsidian 是：

| 语义 | 节点名 |
|---|---|
| 加粗内容 | `strong` |
| 斜体内容 | `em` |
| `**` 定界符 | `formatting_formatting-strong_strong` |
| 加粗+斜体内容 | `em_strong` |

代码里用 `name.includes("strong")` / `name.includes("em")` 做宽松匹配，就是为了同时兼容两套命名。**不要**改成精确相等。

## 构建

```bash
npm install --legacy-peer-deps --ignore-scripts
# esbuild 的 postinstall 在部分环境会被安全策略拦截（EPERM spawn），
# 而 @esbuild/win32-x64/esbuild.exe 已随依赖包解出，故跳过 scripts 即可。
npm run build     # tsc -noEmit -skipLibCheck + esbuild production
npm run dev       # 监听构建
```

产物 `main.js` 被 `.gitignore` 忽略，**不进仓库**（与上游一致）。

## 命名约定

- 插件 id：`dayrk-cjkbold`（小写、连字符；Obsidian 只允许这种）
- 显示名：`Dayrk-CJKBold`
- 作者：`Dayrk`
- 自研插件统一用 `Dayrk-` 前缀标注；fork 的上游归属写在 README 的 Credits 与 LICENSE 里
- CSS 类前缀 `cm-cjk-*` **保持不动**：改前缀要牵动全部主题选择器，收益为零

## 文档分工

- `README.md`：面向使用者。总—分—总结构，只写现象与结论，技术细节一律外链
- `docs/technical-details.md`：面向改代码的人。四阶段、区间运算、装饰类与 CSS 优先级、性能取舍
- `docs/root-cause-cjk-punctuation.md`：成因专文，讲 CommonMark flanking 与两种渲染管线差异
- `docs/README.en.md`：英文版 README
- 截图统一放 `docs/images/`，**必须裁切到编辑器正文区**，不得带标签栏、文件树

## Commit 规范

- 前缀用 Conventional Commits：`feat` / `fix` / `docs` / `refactor` / `perf` / `chore`
- 标题行：`<type>: <中文简述>`，一行说清改了什么
- 正文：中文，说明改动原因、影响范围、验证方式
- 一次提交只做一类事；改名、重构、功能不要混在一条里

## 改动守则

1. **改渲染逻辑必须做前后对比**：同一份测试笔记、同一滚动位置截图比对，有可见差异就回退。
2. 只做**等价重构 + 性能优化**时，不得顺手改进功能；行为改进单独立项。
3. 每次改动后跑 `npx tsc -noEmit -skipLibCheck`。
4. 已知待办：
   - 标点边界加粗的左右定界符颜色不一致（左侧白、右侧加粗色）
   - Ctrl+B 在边界外加粗会取消既有的标点边界加粗，而非新增一段
   - 多光标只认 `selection.main.head`
   - 跨行 `**a<换行>b**` 不处理
   - `__加粗__` / `_斜体_` / `==高亮==` 不支持

   已完成：代码块 / 行内代码 / 公式 / frontmatter 的排除（见上文「排除区间」）。

## 禁止事项

- **禁止联网行为**：不得引入 `fetch` / `XMLHttpRequest` / `requestUrl` / `electron` / `child_process`。本插件是纯本地渲染，任何网络调用都是缺陷。
- **禁止提交隐私信息**：不得出现本机绝对路径（用户目录、库目录等）、API 密钥、token。截图只放自建测试样例，不要放真实笔记内容。
- **禁止在 Obsidian 里使用「重新加载插件」（Reload plugins）来验证效果**：那会连带重载用户的其他全部插件。验证方式是单独开关本插件的开关。
- 禁止手改 vault 的 `community-plugins.json` 来「伪造」启用状态。
- 禁止把 `node_modules`、`main.js`、`data.json` 提交进仓库。
