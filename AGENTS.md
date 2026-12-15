# Dayrk-CJKBold —— 开发说明（面向 DSH / DeepSeek 工作流）

Obsidian 插件：修复**实时编辑模式**（Live Preview）下中日韩（CJK）文字加粗与斜体渲染失效的问题。

> fork 自 [ebibibi/obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)（MIT），由 Dayrk 改造维护。
> 本文件是给后续 AI 协作者（DeepSeek / DSH）看的施工指南，中文书写，术语保留英文原文。

## 架构

- **机制**：ViewPlugin + Decoration（不猴补丁、不碰内部 API）
- **入口**：`src/main.ts` → `this.registerEditorExtension(cjkEmphasisExtension())`
- **核心**：`src/extension.ts` → 四阶段装饰构建 `buildDecorations()`
- **字符识别**：`src/cjk.ts` → Unicode 区块判断 `isCJKCharacter()`

## 四阶段

1. **Phase 1** 在**可见区间**内遍历语法树，收集解析器已判定的加粗／斜体区间
2. **Phase 2** 按行正则找出「本应成立」的强调（内容须含 CJK 相关字符）
3. **Phase 3** 对解析器误判的区间加 `cm-cjk-fix-override`，**完整还原正文外观**
   （`font-weight` / `font-style` / `color` / `-webkit-text-fill-color` / `font-family`）
4. **Phase 4** 给正确内容补样式；光标**不在**该行时用 `font-size: 0` 隐藏 `**` / `*` 定界符

## 本项目与上游最关键的不同：颜色也必须一起覆盖

上游只压 `font-weight`。实测发现主题的"加粗外观"是一组属性，例如 Blue Topaz：

```css
span.cm-strong { color: var(--accent-strong) !important;
                 font-family: var(--font-family-strong) !important; }
```

只改字重会导致"不再是粗体，但颜色还是加粗色"的怪异效果。**改这块时不要退回只写 font-weight。**

- `cm-cjk-fix-override` → 还原成正文：`--text-normal` + `--font-text`
- `cm-cjk-strong` / `cm-cjk-strong-em` → 对齐原生加粗：`--bold-color`/`--accent-strong` + `--font-family-strong`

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

## 根因（CommonMark issue #650）

定界符内侧若是标点，右侧可闭合要求外侧是空白或标点。中文标点在内、汉字在外 → `canClose = false` → 不渲染。阅读模式走 Obsidian 自己的管线，不受影响。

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

## 改动守则

1. **改渲染逻辑必须做前后对比**：同一份测试笔记、同一滚动位置截图比对，有可见差异就回退。
2. 只做**等价重构 + 性能优化**时，不得顺手改进功能；行为改进单独立项。
3. 每次改动后跑 `npx tsc -noEmit -skipLibCheck`。
4. 已知待办（勿在重构里顺手修）：
   - 多光标只认 `selection.main.head`
   - 跨行 `**a\nb**` 不处理
   - `__加粗__` / `_斜体_` / `==高亮==` 不支持

   已完成：代码块 / 行内代码 / 公式 / frontmatter 的排除（见上文「排除区间」）。

## 禁止事项

- **禁止任何联网行为**：不得引入 `fetch` / `XMLHttpRequest` / `requestUrl` / `electron` / `child_process`。本插件的功能是纯本地渲染，任何网络调用都是缺陷。
- **禁止在 Obsidian 里使用「重新加载插件」（Reload plugins）来验证效果**：那会连带重载用户的其他全部插件。验证方式是单独开关本插件的开关。
- 禁止手改 vault 的 `community-plugins.json` 来「伪造」启用状态。
- 禁止把 `node_modules`、`main.js`、`data.json` 提交进仓库。
