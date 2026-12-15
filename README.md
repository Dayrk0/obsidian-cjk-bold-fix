# Dayrk-CJKBold

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Obsidian](https://img.shields.io/badge/Obsidian-%E2%89%A5%200.15.0-7C3AED)](https://obsidian.md)
[![Version](https://img.shields.io/badge/version-1.1.0-green)](./manifest.json)

一个 [Obsidian](https://obsidian.md) 插件，修复**实时编辑模式**（Live Preview）下，**中日韩标点符号作为加粗边界**时，边界之外的文字被误判为加粗样式的问题。

> 本仓库 fork 自 [ebibibi/obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)（MIT），由 **Dayrk** / **DS V4.1 flash 1214** 维护与改造。


<p align="center">
  <a href="#安装">安装</a><br><br>
  <a href="#效果">效果</a><br><br>
  <a href="#未解决的渲染问题">尚未解决的问题</a><br><br>
  <a href="#文档">文档</a>
</p>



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

也可以直接从 [Releases](https://github.com/Dayrk0/obsidian-cjk-bold-fix/releases) 下载 `main.js` 与 `manifest.json` 两个附件，跳过构建步骤。

---

## 效果

![CJK Bold 演示：标点边界加粗的修复效果与代码区对照](./docs/images/overview.png)

截图里的演示笔记从上到下依次是：

1. `什么**“什么是什么”**什么` —— 引号作为加粗边界时，加粗**只覆盖**引号内的「什么是什么」，两侧的「什么」都是正常正文。注意：光标在这一行，开头的 `**` 可见但结束`**`不可见。
2. `他说“你好”` —— 引号内的「你好」保持加粗色，引号外的「他说」为正常正文
3. `这是测试，后面的文字。` —— 加粗在「测试，」处收束，「后面的文字。」不再被染成加粗色
4. `这是重要的文本` —— **普通中文加粗**，不需要本插件，用作对照，只有「重要的」为加粗色
5. 代码块里的 `**这段不该加粗**` —— 保持普通代码样式，星号按字面显示，没有被加粗
6. 行内代码里的 `**不该加粗**` —— 只保留行内代码自身的橙色样式，星号按字面显示，不再被当作加粗语法

V1.1 解决了三件事：**边界外文字的颜色不再残留**、**定界符 `**` 的显示恢复正常**、**代码块与行内代码不再被当成加粗**。逐项说明与截图见 [V1.1的改进](./docs/improvements.md)。

---

## 问题是什么

**这是一个只发生在“标点作边界”时的 bug，普通中文加粗不受影响。**

实时编辑模式由 CodeMirror 6 驱动，其 Markdown 解析严格遵循 CommonMark 的「左侧可开启 / 右侧可闭合」（left-flanking / right-flanking）定界符规则。这套规则是为**以空格分词**的语言设计的：当定界符内侧是标点、外侧是汉字时，汉字既不算空白也不算标点，闭合判定直接失败。

解析器判定失败后，`**` 不再是定界符，整行余下的文字就被当成普通文本吸收进加粗区间——**加粗样式一直延伸到行尾或下一个边界**。

阅读模式（Reading View）走的是 Obsidian 自己的渲染管线，**不受影响**；问题仅出现在实时编辑模式。上游成因见 [CommonMark issue #650](https://github.com/commonmark/commonmark-spec/issues/650)。

> 底层成因的完整拆解（为什么 `canClose=false`、两种模式为何表现不同）见 [docs/root-cause-cjk-punctuation.md](./docs/root-cause-cjk-punctuation.md)。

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
| [V1.1的改进](./docs/improvements.md) | V1.1 三项改进的现象、截图与一句话原理 |
| [技术细节](./docs/technical-details.md) | 四阶段流水线、区间运算、装饰类与 CSS 优先级、性能取舍 |
| [成因分析](./docs/root-cause-cjk-punctuation.md) | CommonMark flanking 规则、CJK 标点为何导致闭合失败、两种模式差异 |
| [English README](./docs/README.en.md) | 英文版说明 |

---

## 许可与署名

本项目采用 [MIT](./LICENSE) 许可。

原始版权归 **ebibibi**（[obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)）。

*本仓库仅供自用，由DeepSeek V4.1 flash开发改进*
