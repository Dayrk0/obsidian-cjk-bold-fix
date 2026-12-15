# Dayrk-CJKBold

一个 [Obsidian](https://obsidian.md) 插件，修复**实时编辑模式**（Live Preview）下中日韩（CJK）文字的**加粗**与*斜体*渲染失效问题。

> 本仓库 fork 自 [ebibibi/obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)（MIT），由 **Dayrk** 维护与改造。

## 问题成因

实时编辑模式基于 CodeMirror 6，其 Markdown 解析遵循 CommonMark 的「左侧可开启 / 右侧可闭合」（left-flanking / right-flanking）定界符规则。这套规则是为**以空格分词**的语言设计的：判定时要求定界符内侧若是标点，外侧必须是空白或标点才算可闭合。

中文标点（`。`、`、`、`」` 等）属于标点，而紧邻的汉字既不是空白也不是标点 → `canClose` 判定为 `false` → 整段加粗不生效。

阅读模式（Reading View）走 Obsidian 自己的渲染管线，**不受影响**。上游问题见 [CommonMark issue #650](https://github.com/commonmark/commonmark-spec/issues/650)（7 年未修）。

### 典型失效写法

```markdown
这是**重要的**文本          ← 不渲染为加粗
は、**知識があれば**です。   ← 不渲染为加粗（日文）
**テスト。**テスト           ← 不渲染为加粗（定界符紧贴句号）
```

## 工作原理（四阶段）

插件注册一个 CodeMirror 6 ViewPlugin，只在**可见区域**内工作，不改解析器、不做猴补丁（monkey-patching）：

1. **收集解析器结果** —— 读 HyperMD 语法树，找出解析器已经判定为加粗／斜体的区间。
2. **按行找「应有」的强调** —— 用正则逐行匹配 `**...**`、`*...*`、`***...***`，只保留内容含 CJK 字符的匹配。
3. **覆盖误判** —— 给解析器错判的区域加 `font-weight: normal !important` 把它压回常规字重。
4. **套用正确样式** —— 给「应有」的内容补上加粗／斜体，并在**非光标行**隐藏 `**` / `*` 定界符（光标所在行保留，便于继续编辑）。

## 本 fork 相对上游的两处关键改进

上游 `ebibibi/obsidian-cjk-bold-fix` 只解决了「**字重**被误判」这一半问题。实测发现：中文标点作为加粗边界时（例如 `**“abcd”**`），主题会把加粗区间**外**的文字一起套上整套加粗外观 —— 不只是粗体，还有主题定义的**加粗颜色**与**加粗字体**。上游只压 `font-weight`，于是出现"不再是粗体，但颜色还是加粗色"的怪异观感。

### 改进一：颜色与字体一并纳入覆盖（本轮核心修复）

主题里的"加粗外观"通常是一组属性，而不只是字重。以 Blue Topaz 为例：

```css
span.cm-strong {
  color: var(--accent-strong) !important;
  font-family: var(--font-family-strong) !important;
}
```

这类规则带 `!important`，单纯压 `font-weight` 只能改回粗细，颜色与字体依然生效。

因此插件的覆盖规则从"只改字重"扩展为**完整还原正文外观**：

```css
.cm-s-obsidian .cm-cjk-fix-override {
  font-weight: normal !important;
  font-style: normal !important;
  color: var(--text-normal) !important;
  -webkit-text-fill-color: var(--text-normal) !important;
  font-family: var(--font-text, inherit) !important;
}
```

同时，被插件**补上**的加粗区域（`cm-cjk-strong` / `cm-cjk-strong-em`）也要跟原生加粗长得一样，所以显式套用主题的加粗变量：

```css
color: var(--bold-color, var(--accent-strong, var(--text-normal))) !important;
font-family: var(--font-family-strong, var(--font-text, inherit)) !important;
```

这样"该加粗的"与"不该加粗的"在字重、颜色、字体三个维度上都与阅读模式一致。

### 改进二：排除代码块 / 行内代码 / 公式 / frontmatter

上游按行跑正则、不区分上下文，代码块与行内代码里的 `**这个**` 也会被当成强调补上加粗。本 fork 从语法树收集 `code` / `math` / `frontmatter` / `comment` / `url` 节点作为**排除区间**，落在其中的匹配一律跳过。

### 附带的性能改进

- 语法树遍历限制在**可见区间**内（上游遍历全文，长笔记每次击键都全量解析）
- 预计算解析器区间属性，避免内层循环里反复 `sliceString`（原为 O(n²) 次分配）
- 行内匹配只与同行已收集项比较重叠，去掉全局线性扫描
- 纯光标移动（未跨行）时跳过重建

### 一个必须知道的坑：Obsidian 用的是 HyperMD 节点名

标准 `@lezer/markdown` 用 `StrongEmphasis` / `Emphasis`，而 Obsidian 的 HyperMD 解析器用：

| 语义 | 节点名 |
|---|---|
| 加粗内容 | `strong` |
| 斜体内容 | `em` |
| `**` 定界符 | `formatting_formatting-strong_strong` |
| 加粗+斜体内容 | `em_strong` |

写 Obsidian 的 CodeMirror 扩展时，若按上游 lezer 的节点名去匹配，会静默地什么都匹配不到。

## 安装

### 手动安装（本机）

1. `npm install --legacy-peer-deps --ignore-scripts`
2. `npm run build` → 生成 `main.js`
3. 在插件目录建文件夹 `dayrk-cjkbold`：
   - Windows：`<你的库>\.obsidian\plugins\dayrk-cjkbold\`
4. 把 `main.js` 与 `manifest.json` 复制进去
5. Obsidian → 设置 → 第三方插件 → 刷新列表 → 打开 **Dayrk-CJKBold** 的开关

> 启用时只点这一个插件自己的开关；不需要、也不建议使用「重新加载插件」（Reload plugins），那会连带重载其余插件。

## 支持的语法与语言

- 语法：`**加粗**`、`*斜体*`、`***加粗斜体***`
- 语言：中文（简/繁）、日文（假名 + 汉字）、韩文（谚文）

## 已知限制

- 只处理 `*` 系定界符，不支持 `__加粗__`、`_斜体_`、`==高亮==`。
- 按行扫描，**跨行**的 `**a\nb**` 不处理。
- 样式通过 `!important` 覆盖，个别主题若有更强的 `!important` 规则可能反压。
- 光标判定只看主选区，多光标（副光标）所在行不会展开定界符。

> 代码块 / 行内代码 / 公式 / frontmatter 的排除已在改进二中实现。

## 开发

```bash
npm install --legacy-peer-deps --ignore-scripts   # esbuild 的 postinstall 在部分环境被拦截，用 --ignore-scripts
npm run dev      # 监听构建（输出内联 sourcemap）
npm run build    # 类型检查 + 生产构建（压缩）
```

- 入口 `src/main.ts` → `registerEditorExtension(cjkEmphasisExtension())`
- 核心 `src/extension.ts` → ViewPlugin + 四阶段装饰构建
- 字符识别 `src/cjk.ts` → Unicode 区块判断

## 许可与署名

MIT。原始版权归 **ebibibi**（见 [LICENSE](./LICENSE)）；本 fork 的解释、中文文档与性能改造由 **Dayrk** 完成。
