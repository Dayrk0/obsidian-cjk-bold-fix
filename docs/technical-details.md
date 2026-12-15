# 技术细节

本文展开 Dayrk-CJKBold 的实现逻辑：它如何在 CodeMirror 6 的装饰体系里，把「解析器判错的加粗」纠正成阅读模式的样子。

> 成因背景（CommonMark flanking 规则为何在 CJK 上失效）见 [root-cause-cjk-punctuation.md](./root-cause-cjk-punctuation.md)。

---

## 总体策略：只纠正外观，不改解析器

插件不修改 Obsidian 的 Markdown 解析器，也不猴补丁（monkey-patching）任何内部 API。它注册一个 **ViewPlugin**，在编辑器渲染前计算一组 **Decoration**（装饰），用 CSS 类去覆盖个别字符范围的呈现。

这样做的三个好处：

1. **不碰解析器**：不会影响其他依赖语法树的插件（大纲、格式化、Linter 等）
2. **可见区间计算**：只在视口范围内工作，长文档不会因全文解析而卡顿
3. **可回退**：关闭插件即恢复原生行为，无残留状态

入口极简：

```ts
// src/main.ts
export default class DayrkCJKBoldPlugin extends Plugin {
	onload() {
		this.registerEditorExtension(cjkEmphasisExtension());
	}
}
```

`cjkEmphasisExtension()` 返回 `[Prec.highest(ViewPlugin), baseTheme]`——用 `Prec.highest` 确保本插件的装饰优先级最高，避免被其他扩展的装饰覆盖。

---

## 四阶段流水线

核心函数是 `buildDecorations(view)`，每次文档变更或视口变化时重建。它分四个阶段：

### Phase 1：收集解析器区间与排除区间

遍历语法树，收集三类信息：

| 收集项 | 用途 |
|---|---|
| `parserBoldRanges` | 解析器**已判定**为加粗的区间 —— 其中一部分是误判 |
| `parserEmRanges` | 解析器已判定为斜体的区间 |
| `excludedRanges` | 代码、公式等**不该参与**强调纠正的区域 |

遍历时限定在可见区间内：

```ts
for (const { from, to } of visibleRanges) {
	tree.iterate({ from, to, enter: collectNode });
}
```

> **关键细节**：Obsidian 的解析器是 HyperMD 派生的，节点名与标准 `@lezer/markdown` 不同。标准库用 `StrongEmphasis` / `Emphasis`，Obsidian 用 `strong` / `em` / `em_strong` / `formatting_formatting-strong_strong`。代码因此采用宽松匹配（`name.includes("strong")`）以同时兼容两套命名。

用 `Set` 去重是必要的：多个可见区间可能重叠覆盖同一段节点，重复收集会产生重复装饰。

### Phase 2：按行正则找出「应有」的强调

对每一行的文本跑三条正则，顺序很重要：

```ts
const strongEmRe = /\*\*\*(.+?)\*\*\*/g;   // 先匹配 ***加粗斜体***
const strongRe   = /\*\*(.+?)\*\*/g;       // 再匹配 **加粗**
const emphasisRe = /(?<!\*)\*([^*]+)\*(?!\*)/g; // 最后匹配 *斜体*
```

**为什么这个顺序**：`***x***` 会被 `**...**` 正则部分匹到，若先跑 `**` 就会误判。先吃掉三连星，两星和单星才不会抢食。

每条匹配还要过两道筛：

1. **内容须含 CJK 相关字符** —— `isCJKRelated(inner)`。英文加粗由原生渲染，插件不该插手
2. **不得落在排除区间内** —— `isExcluded(mFrom, mTo)`。代码块里的 `**x**` 是字面量

同一行内的重叠检测用局部数组 `lineMatches`，而非全局扫描：

```ts
const overlaps = lineMatches.some((cm) => mFrom < cm.to && mTo > cm.from);
```

因为跨行的强调本来就不会被逐行正则匹配到，只需与**本行**已收集项比较即可，复杂度从 O(n²) 降到均摊 O(1)。

### Phase 3：覆盖解析器的误判

对每个解析器加粗区间，判断它是否被某个「正确匹配」完整覆盖：

```ts
fullyCovered = correctMatches.some(
	(cm) => cm.cssClass === "cm-cjk-strong" &&
	        cm.contentFrom <= pbr.from && cm.contentTo >= pbr.to
);
```

- **完全未被覆盖** → 整段加 `cm-cjk-fix-override`
- **部分被覆盖** → 用 `subtractRanges` 挖掉正确部分，剩下的碎片各自覆盖

这里有一个性能要点：`doc.sliceString()` 是相对昂贵的调用（跨文档的字符串提取）。原实现把它放在双层循环内层，最坏情况产生 O(n²) 次调用。现在**预先算好每个区间的属性**存入 `ParserRangeInfo`：

```ts
const boldInfo: ParserRangeInfo[] = parserBoldRanges
	.filter((pbr) => !isExcluded(pbr.from, pbr.to))
	.map((pbr) => ({
		from: pbr.from,
		to: pbr.to,
		cjk: isCJKRelated(doc.sliceString(pbr.from, pbr.to)), // 只算一次
		fullyCovered: correctMatches.some(...),
	}));
```

同样地，定界符的邻接判断原本是 `O(marker × bold)` 的嵌套 `some()`，现改为预建两个 `Set`：

```ts
const wrongBoldStarts = new Set<number>();
const wrongBoldEnds   = new Set<number>();
// 之后 O(1) 查表
if (wrongBoldEnds.has(fmr.to) || wrongBoldStarts.has(fmr.from)) { ... }
```

### Phase 4：补齐样式与定界符显隐

对每个正确匹配：

1. **样式补齐**：若语法树已正确处理（`parserHandled`），不再重复加样式，避免 CSS 冲突
2. **定界符显隐**：光标不在该行时隐藏 `**`，在该行时保留

```ts
const cursorOnLine = cm.line === cursorLine;
if (!cursorOnLine) {
	decoRanges.push(hideMarkerDeco.range(cm.from, cm.from + cm.delimLen));
	decoRanges.push(hideMarkerDeco.range(cm.to - cm.delimLen, cm.to));
}
```

行号在 Phase 2 采集匹配时就已存入 `MatchRange.line`，避免应用阶段对每个匹配调用两次 `doc.lineAt()`。

---

## 改进一：颜色与字体一并覆盖

### 问题

主题里的「加粗外观」不是单一属性，而是一组。Blue Topaz 的实际规则：

```css
span.cm-strong {
	color: var(--accent-strong) !important;          /* #FF8A78 橙色 */
	font-family: var(--font-family-strong) !important;
}
```

上游只写了 `font-weight: normal !important`。由于主题用 `!important` 指定颜色，仅覆盖字重后颜色与字体依然生效——表现为「不再是粗体，但颜色还是加粗色」。

实测对照（同一段被误判文本）：

| 状态 | font-weight | color | font-family |
|---|---|---|---|
| 修复前 | 400 | `rgb(255,138,120)` 加粗橙 | 加粗字体 |
| 修复后 | 400 | `rgb(198,198,198)` 正文色 | 正文字体 |

### 实现

覆盖规则从单属性扩展为五属性：

```ts
const NORMAL_COLOR = "var(--text-normal, inherit)";
const NORMAL_FONT  = "var(--font-text, inherit)";

".cm-cjk-fix-override": {
	fontWeight: "normal !important",
	fontStyle: "normal !important",
	color: `${NORMAL_COLOR} !important`,
	WebkitTextFillColor: `${NORMAL_COLOR} !important`,
	fontFamily: `${NORMAL_FONT} !important`,
},
```

同时，插件**补上**的加粗区域也必须长得像原生加粗，否则会出现「该加粗的地方颜色不对」的反向错误：

```ts
const BOLD_COLOR = "var(--bold-color, var(--accent-strong, var(--text-normal)))";
const BOLD_FONT  = "var(--font-family-strong, var(--font-text, inherit))";

".cm-cjk-strong": {
	fontWeight: "bold !important",
	color: `${BOLD_COLOR} !important`,
	WebkitTextFillColor: `${BOLD_COLOR} !important`,
	fontFamily: `${BOLD_FONT} !important`,
},
```

### 两个容易踩的点

**为何同时写 `color` 和 `-webkit-text-fill-color`**：部分主题（尤其带渐变文字的）用后者渲染文字，只改 `color` 在视觉上无效。

**为何变量带 fallback 链**：`var(--bold-color, var(--accent-strong, var(--text-normal)))`。不同主题暴露的变量名不同——Minimal 用 `--bold-color`，Blue Topaz 用 `--accent-strong`，都没有时退回 `--text-normal`。这样无需为每个主题单独适配。

---

## 改进二：定界符的显示修正

### 问题

修好颜色后，被误判区间里那个 `**` 仍留在正文中间。而按 Obsidian 的原生语义，定界符是否显示取决于**光标是否停在那一行**：

- 光标在某行 → 该行显示完整的 Markdown 源码（`**` 可见），便于编辑
- 光标不在该行 → 定界符隐藏，呈现渲染后的样子

### 实现

沿用同一套机制，但按行判断：

```ts
const hideMarkerDeco = Decoration.mark({ class: "cm-cjk-hide-marker" });

if (!cursorOnLine) {
	decoRanges.push(hideMarkerDeco.range(cm.from, cm.from + cm.delimLen));
	decoRanges.push(hideMarkerDeco.range(cm.to - cm.delimLen, cm.to));
}
```

CSS 用 `font-size: 0` 而非 `display: none`：

```ts
".cm-cjk-hide-marker": {
	fontSize: "0 !important",
	overflow: "hidden !important",
},
```

**为什么不用 `display: none`**：`Decoration.mark` 只能包裹范围、不能移除字符。用 `display: none` 会让字符在 DOM 中消失但光标偏移量仍按原宽度计算，导致光标定位错乱。`font-size: 0` 保留 DOM 节点与字符数、把视觉宽度压到零，光标行为仍然正确。

### 光标行判定与重建优化

插件缓存上一次的光标行，只有**跨行**时才重建装饰：

```ts
if (update.selectionSet) {
	const cursorLine = update.state.doc.lineAt(...).number;
	if (cursorLine !== this.cursorLine) {
		this.cursorLine = cursorLine;
		this.decorations = buildDecorations(update.view);
	}
}
```

同一行内移动光标不会改变任何装饰，跳过重建可以显著减少长行编辑时的开销。

---

## 改进三：代码与公式区域的排除

### 问题

Phase 2 是按行跑正则的，不区分上下文。于是：

```markdown
\`\`\`
**这段不该加粗**
\`\`\`
```

代码块里的星号是字面量，却被当成强调匹配，补上了加粗。

### 实现

Phase 1 顺带把非强调语境的节点登记为排除区间：

```ts
function isNonEmphasisNode(name: string): boolean {
	return (
		name.includes("code") ||
		name.includes("math") ||
		name.includes("frontmatter") ||
		name.includes("comment") ||
		name.includes("url")
	);
}
```

Phase 2 的每条匹配都要过 `isExcluded()`：

```ts
if (isExcluded(mFrom, mTo)) continue;
```

`isExcluded` 使用已合并排序的区间数组，提前 `break` 加速：

```ts
const isExcluded = (from: number, to: number): boolean => {
	for (const e of excluded) {
		if (e.from >= to) break;          // 后续区间都在右侧，无需再比
		if (from < e.to && to > e.from) return true;
	}
	return false;
};
```

覆盖范围包含行内代码（`inline-code`）、围栏代码块（`HyperMD-codeblock`）、数学公式、frontmatter 与 HTML 注释——因为节点名都用 `includes` 宽松匹配，新增语法只要名字带这些关键词就会自动被覆盖。

---

## 区间运算

两个基础函数支撑全部逻辑。

### mergeRanges —— 合并重叠/相邻区间

```ts
function mergeRanges(ranges) {
	if (ranges.length === 0) return [];
	const sorted = [...ranges].sort((a, b) => a.from - b.from);
	const merged = [{ ...sorted[0] }];
	for (let i = 1; i < sorted.length; i++) {
		const last = merged[merged.length - 1];
		if (sorted[i].from <= last.to) {
			last.to = Math.max(last.to, sorted[i].to);
		} else {
			merged.push({ ...sorted[i] });
		}
	}
	return merged;
}
```

注意 `{ ...sorted[0] }` 的浅拷贝——直接引用会污染调用方传入的数组对象。

### subtractRanges —— 挖洞

从 `[from, to)` 中扣掉若干排除区间，返回剩下的碎片：

```ts
function subtractRanges(from, to, excludes) {
	const result = [];
	const sorted = [...excludes]
		.filter((e) => e.from < to && e.to > from)   // 先裁掉不相交的
		.sort((a, b) => a.from - b.from);

	let cursor = from;
	for (const exc of sorted) {
		if (exc.from > cursor) {
			result.push({ from: cursor, to: Math.min(exc.from, to) });
		}
		cursor = Math.max(cursor, exc.to);
	}
	if (cursor < to) result.push({ from: cursor, to });
	return result;
}
```

`cursor = Math.max(cursor, exc.to)` 是关键：排除区间本身可能互相重叠，取最大值才不会产生倒退的碎片。

---

## 装饰类与 CSS 优先级

| 类名 | 目标 | 关键属性 |
|---|---|---|
| `cm-cjk-fix-override` | 把误判区间还原成正文 | `font-weight/style/color/-webkit-text-fill-color/font-family` 全部 `normal` + 正文变量 |
| `cm-cjk-strong` | 补上加粗 | `font-weight: bold` + 加粗色与加粗字体 |
| `cm-cjk-emphasis` | 补上斜体 | `font-style: italic` |
| `cm-cjk-strong-em` | 补上加粗+斜体 | 上述合并 |
| `cm-cjk-hide-marker` | 隐藏定界符 | `font-size: 0` + `overflow: hidden` |

所有属性均带 `!important`。原因是主题规则普遍带有 `!important`，不加则被反压：

```css
span.cm-strong { color: var(--accent-strong) !important; }
```

配合 `Prec.highest()`，装饰节点的优先级在 CodeMirror 层最高；`!important` 则在 CSS 层最高。两层都到位才能稳定生效。

---

## 性能设计

| 优化点 | 原实现 | 现实现 |
|---|---|---|
| 语法树遍历 | 全文遍历，每次击键全量解析 | 限定 `visibleRanges` |
| 区间属性 | 双层循环内反复 `sliceString`，O(n²) 次分配 | 预计算一次，存入 `ParserRangeInfo[]` |
| 邻接判断 | `marker × boldRanges` 嵌套 `some()` | 预建 `Set`，O(1) 查表 |
| 重叠检测 | 全局 `correctMatches` 线性扫描 | 只看同行 `lineMatches` |
| 行号获取 | 每匹配两次 `doc.lineAt()` | 采集时存入 `MatchRange.line` |
| 光标移动 | 任何 `selectionSet` 都重建 | 仅跨行时重建 |
| 重复扫描 | 多可见区间可能重复处理同行 | `scannedLines` 去重 |

---

## 已知行为边界

- **仅实时编辑模式**：阅读模式走 Obsidian 自己的渲染管线，本就正确，插件不介入
- **仅 `*` 系语法**：`__加粗__`、`_斜体_`、`==高亮==` 未处理
- **按行处理**：跨行的 `**a<换行>b**` 不覆盖
- **主选区**：光标判定只读 `selection.main.head`，多光标副选区不展开定界符

以上部分已列入 [README 的「尚未解决的问题」](../README.md#尚未解决的问题)。

---

## 回归验证方法

改动渲染逻辑后按这套流程验证：

1. 建一份测试笔记，覆盖：标点边界加粗、普通中文加粗、英文加粗、代码块、行内代码、加粗斜体
2. `npx tsc -noEmit -skipLibCheck` 通过
3. 构建并只重载本插件：`obsidian plugin:reload id=dayrk-cjkbold`
4. 用 `obsidian eval` 读实际 DOM，核对计算样式：

```js
[...line.querySelectorAll('span')].map(s => {
	const cs = getComputedStyle(s);
	return { cls: s.className, text: s.textContent,
	         w: cs.fontWeight, color: cs.color, fs: cs.fontSize };
});
```

5. 截图与改动前对比，有可见差异即回退
