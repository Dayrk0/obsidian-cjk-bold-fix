# Dayrk-CJKBold

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Obsidian](https://img.shields.io/badge/Obsidian-%E2%89%A5%200.15.0-7C3AED)](https://obsidian.md)
[![Version](https://img.shields.io/badge/version-1.1.0-green)](./manifest.json)

一个 [Obsidian](https://obsidian.md) 插件，修复**实时编辑模式**（Live Preview）下，**中日韩标点符号作为加粗边界**时，边界之外的文字被误判为加粗样式的问题。

> 本仓库 fork 自 [ebibibi/obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)（MIT），由 **Dayrk** / **DS V4.1 flash 1214** 维护与改造。

---

## 效果一览

![改进效果总览](./docs/images/overview.png)

上面这段演示笔记里，四行中文分别代表四种典型情况：

1. `阿**萨的”**奥赛德即可` —— 引号收尾、汉字紧随其后，加粗**本该只覆盖**「萨的”」，实际却一路染到后面的「奥赛德即可」
2. `他说**“你好”**然后走了` —— 引号开头、句尾再接汉字，同样溢出
3. `**测试。**后面还有字` —— 句号紧贴定界符，溢出更明显
4. `这是**重要的**文本` —— **普通中文加粗**，不需要本插件，用作对照

本版解决了三件事：**边界外文字的颜色不再残留**、**定界符 `**` 的显示恢复正常**、**代码块与行内代码不再被当成加粗**。

---

## 问题是什么

**这是一个只发生在"标点作边界"时的 bug，普通中文加粗不受影响。**

实时编辑模式由 CodeMirror 6 驱动，其 Markdown 解析严格遵循 CommonMark 的「左侧可开启 / 右侧可闭合」（left-flanking / right-flanking）定界符规则。这套规则是为**以空格分词**的语言设计的：当定界符内侧是标点、外侧是汉字时，汉字既不算空白也不算标点，闭合判定直接失败。

解析器判定失败后，`**` 不再是定界符，整行余下的文字就被当成普通文本吸收进加粗区间——**加粗样式一直延伸到行尾或下一个边界**。

阅读模式（Reading View）走的是 Obsidian 自己的渲染管线，**不受影响**；问题仅出现在实时编辑模式。上游成因见 [CommonMark issue #650](https://github.com/commonmark/commonmark-spec/issues/650)。

> 底层成因的完整拆解（为什么 `canClose=false`、两种模式为何表现不同）见 [docs/root-cause-cjk-punctuation.md](./docs/root-cause-cjk-punctuation.md)。

---

## 本版做了哪三项改进

### 改进一：颜色与字体一并覆盖

![改进一：颜色不再残留](./docs/images/fix-1-color.png)

**现象**：安装插件后，边界外的文字确实不再加粗了，但**主题定义的加粗颜色仍在**——文字变成橙色/加粗色，看上去仍像加粗。

**原因**：主题里的「加粗外观」是一组属性，不止字重。以 Blue Topaz 为例：

```css
span.cm-strong {
  color: var(--accent-strong) !important;
  font-family: var(--font-family-strong) !important;
}
```

上游插件只压了 `font-weight`，颜色与字体因为带 `!important` 而完整保留。

**本版做法**：覆盖规则从「只改字重」扩展为**完整还原正文外观**——`font-weight`、`font-style`、`color`、`-webkit-text-fill-color`、`font-family` 全部纳入；同时让插件补上的加粗区域也对齐主题的加粗变量，确保「该加粗的」与「不该加粗的」在三个维度上都与阅读模式一致。

> 代码级细节见 [docs/technical-details.md](./docs/technical-details.md#改进一颜色与字体一并覆盖)。

### 改进二：定界符 `**` 的显示修正

![改进二：定界符随光标行显隐](./docs/images/fix-2-marker.png)

**现象**：修好颜色之后，实时渲染里那个多出来的 `**` 显示不正常——它被留在了正文中间，而按 Markdown 语义此时该不该显示，取决于光标位置。

**本版做法**：把定界符纳入同一套外观还原逻辑，并按行判断光标位置——**光标不在该行时隐藏定界符**（与原生行为一致），**光标在该行时保留**，方便继续编辑。

上图演示的正是这个行为：光标停在第一行时，该行的 `**` 完整显示出来；其余三行光标不在，定界符保持隐藏。

> 代码级细节见 [docs/technical-details.md](./docs/technical-details.md#改进二定界符的显示修正)。

### 改进三：代码块与行内代码不再被误加粗

![改进三：代码区内星号不受影响](./docs/images/fix-3-code.png)

**现象**：插件按行跑正则、不区分上下文，于是 ` ``` ` 代码块与 `` ` `` 行内代码里的 `**这段不该加粗**` 也被当成强调，被补上了加粗。

**本版做法**：从语法树收集 `code` / `math` / `frontmatter` / `comment` / `url` 节点作为**排除区间**，落在其中的匹配一律跳过。代码区里的星号恢复为字面量。

> 代码级细节见 [docs/technical-details.md](./docs/technical-details.md#改进三代码与公式区域的排除)。

---

## 尚未解决的问题

以下两项已确认存在，**本版暂未修复**，计划在后续版本处理：

**问题 1：标点边界加粗的两侧定界符颜色不一致**

以标点符号为边界的加粗，左侧的 `**` 显示为白色，右侧的 `**` 却是加粗色；而不以标点作边界的**普通加粗，左右两侧颜色是一致的**。属于外观细节上的不统一。

**问题 2：Ctrl+B 的识别逻辑仍有偏差**

使用加粗快捷键 <kbd>Ctrl</kbd>+<kbd>B</kbd> 时，若在标点边界的**加粗区间之外**施加加粗，实际效果是**取消掉原有的标点边界加粗**，而不是新产生一段加粗。说明底层的区间判定与 Obsidian 原生的加粗命令之间尚未对齐。

---

## 适用范围

| 项 | 支持情况 |
|---|---|
| 语法 | `**加粗**`、`*斜体*`、`***加粗斜体***` |
| 语言 | 中文（简体 / 繁体）、日文（假名 + 汉字）、韩文（谚文） |
| 模式 | 仅实时编辑模式；阅读模式无此问题，本就渲染正确 |

---

## 安装

### 手动安装

1. 克隆本仓库并安装依赖：

   ```bash
   npm install --legacy-peer-deps --ignore-scripts
   ```

2. 构建产物：

   ```bash
   npm run build
   ```

3. 在你的库中创建插件目录并放入文件：

   ```text
   <你的库>/.obsidian/plugins/dayrk-cjkbold/
   ├── main.js
   └── manifest.json
   ```

4. 重启 Obsidian，进入 **设置 → 第三方插件**，打开 **Dayrk-CJKBold** 的开关。

> 首次安装新插件需要重启 Obsidian 才会出现在列表里，这是 Obsidian 读取插件清单的时机决定的。启用时只点本插件自己的开关；**不要**使用「重新加载插件」，那会连带重载你的其余全部插件。

---

## 已知限制

- 只处理 `*` 系定界符，不支持 `__加粗__`、`_斜体_`、`==高亮==`
- 按行扫描，**跨行**的 `**a<换行>b**` 不处理
- 样式依赖 `!important` 覆盖，若主题有更强优先级的规则可能反压
- 光标判定只看主选区，多光标（副光标）所在行不会展开定界符
- 仅针对 CJK 标点场景；普通中英文加粗由 Obsidian 原生渲染，插件不做干预

---

## 开发

```bash
npm install --legacy-peer-deps --ignore-scripts
npm run dev      # 监听构建（内联 sourcemap）
npm run build    # 类型检查 + 生产构建（压缩）
```

| 路径 | 职责 |
|---|---|
| `src/main.ts` | 插件入口，注册编辑器扩展 |
| `src/extension.ts` | 核心：ViewPlugin + 四阶段装饰构建 |
| `src/cjk.ts` | Unicode 区块判断，识别 CJK 字符 |

构建产物 `main.js` 由 esbuild 生成，已加入 `.gitignore`，不随源码提交。

---

## 文档

| 文档 | 内容 |
|---|---|
| [技术细节](./docs/technical-details.md) | 四阶段流水线、区间运算、装饰类与 CSS 优先级、性能取舍 |
| [成因分析](./docs/root-cause-cjk-punctuation.md) | CommonMark flanking 规则、CJK 标点为何导致闭合失败、两种模式差异 |
| [English README](./docs/README.en.md) | 英文版说明 |

---

## 许可与署名

本项目采用 [MIT](./LICENSE) 许可。

原始版权归 **ebibibi**（[obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)）；本 fork 的颜色与字体覆盖、代码区排除、性能改造与文档由 **Dayrk** 完成。
