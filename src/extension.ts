import {
	ViewPlugin,
	ViewUpdate,
	Decoration,
	DecorationSet,
	EditorView,
} from "@codemirror/view";
import { Extension, Prec, Range } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { isCJKCharacter } from "./cjk";

interface MatchRange {
	from: number;
	to: number;
	contentFrom: number;
	contentTo: number;
	delimLen: number;
	cssClass: string;
	/** 该匹配所在的行号，避免应用阶段重复调用 doc.lineAt()。 */
	line: number;
}

interface ParserRangeInfo {
	from: number;
	to: number;
	/** 内容是否含 CJK 相关字符。 */
	cjk: boolean;
	/** 是否已被“正确的加粗匹配”完整覆盖。 */
	fullyCovered: boolean;
}

/**
 * 字符串里是否存在 CJK 相关字符。
 *
 * 原先另有一个独立的“全角标点”判断，但其码位区间全部被
 * isCJKCharacter 的区间包含，属于冗余分支，故合并为一次遍历。
 */
function isCJKRelated(text: string): boolean {
	for (const ch of text) {
		const code = ch.codePointAt(0);
		if (code !== undefined && isCJKCharacter(code)) return true;
	}
	return false;
}

/**
 * 判断语法树节点是否属于“这里的星号没有强调语义”的区域：
 * 代码块、行内代码、数学公式、frontmatter、注释。
 * 这些位置里的 `**x**` 必须原样保留，不能参与加粗纠正。
 */
function isNonEmphasisNode(name: string): boolean {
	return (
		name.includes("code") ||
		name.includes("math") ||
		name.includes("frontmatter") ||
		name.includes("comment") ||
		name.includes("url")
	);
}

/** 合并重叠或相邻的区间。 */
function mergeRanges(
	ranges: { from: number; to: number }[]
): { from: number; to: number }[] {
	if (ranges.length === 0) return [];
	const sorted = [...ranges].sort((a, b) => a.from - b.from);
	const merged: { from: number; to: number }[] = [{ ...sorted[0] }];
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

/** 从 base 区间里挖掉 excludes，返回剩余的不重叠片段。 */
function subtractRanges(
	from: number,
	to: number,
	excludes: { from: number; to: number }[]
): { from: number; to: number }[] {
	const result: { from: number; to: number }[] = [];
	const sorted = [...excludes]
		.filter((e) => e.from < to && e.to > from)
		.sort((a, b) => a.from - b.from);

	let cursor = from;
	for (const exc of sorted) {
		if (exc.from > cursor) {
			result.push({ from: cursor, to: Math.min(exc.from, to) });
		}
		cursor = Math.max(cursor, exc.to);
	}
	if (cursor < to) {
		result.push({ from: cursor, to });
	}
	return result;
}

function buildDecorations(view: EditorView): DecorationSet {
	const decoRanges: Range<Decoration>[] = [];
	const doc = view.state.doc;
	const tree = syntaxTree(view.state);
	const cursorLine = doc.lineAt(view.state.selection.main.head).number;
	const visibleRanges = view.visibleRanges;

	// 语法树只在可见区间内遍历：原先遍历全文档，长笔记每次击键都要解析全文，
	// 而下游（Phase 2）本来就只处理可见行，限定范围不改变可见区域的渲染结果。
	const rawStrongRanges: { from: number; to: number }[] = [];
	const rawEmRanges: { from: number; to: number }[] = [];
	const rawFormattingStrongRanges: { from: number; to: number }[] = [];
	const excludedRanges: { from: number; to: number }[] = [];
	const seenStrong = new Set<string>();
	const seenEm = new Set<string>();
	const seenFormatting = new Set<string>();

	const collectNode = (node: { name: string; from: number; to: number }) => {
		const name = node.name;

		// 代码/公式/frontmatter 等区域内的星号没有强调语义，先登记为排除区间。
		if (isNonEmphasisNode(name)) {
			excludedRanges.push({ from: node.from, to: node.to });
			return;
		}

		if (name.includes("formatting")) {
			// 强调定界符（** 或 *）
			if (name.includes("strong")) {
				const key = `${node.from}:${node.to}`;
				if (!seenFormatting.has(key)) {
					seenFormatting.add(key);
					rawFormattingStrongRanges.push({
						from: node.from,
						to: node.to,
					});
				}
			}
			return;
		}

		if (!name.includes("strong") && !name.includes("em")) return;

		if (name.includes("strong")) {
			const key = `${node.from}:${node.to}`;
			if (!seenStrong.has(key)) {
				seenStrong.add(key);
				rawStrongRanges.push({ from: node.from, to: node.to });
			}
		}
		if (
			(name === "em" || name.startsWith("em_") || name.includes("_em")) &&
			!name.includes("strong")
		) {
			const key = `${node.from}:${node.to}`;
			if (!seenEm.has(key)) {
				seenEm.add(key);
				rawEmRanges.push({ from: node.from, to: node.to });
			}
		}
	};

	for (const { from, to } of visibleRanges) {
		tree.iterate({ from, to, enter: collectNode });
	}

	const excluded = mergeRanges(excludedRanges);
	const isExcluded = (from: number, to: number): boolean => {
		for (const e of excluded) {
			if (e.from >= to) break;
			if (from < e.to && to > e.from) return true;
		}
		return false;
	};

	const parserBoldRanges = mergeRanges(rawStrongRanges);
	const parserEmRanges = mergeRanges(rawEmRanges);

	// Phase 2：按行用正则找出“本应成立”的强调
	// 正则对象每次构建新建一份，避免模块级 /g 状态（lastIndex）在重入时串味。
	const strongEmRe = /\*\*\*(.+?)\*\*\*/g;
	const strongRe = /\*\*(.+?)\*\*/g;
	const emphasisRe = /(?<!\*)\*([^*]+)\*(?!\*)/g;
	const correctMatches: MatchRange[] = [];
	const scannedLines = new Set<number>();

	for (const { from, to } of visibleRanges) {
		const startLine = doc.lineAt(from).number;
		const endLine = doc.lineAt(to).number;

		for (let lineNum = startLine; lineNum <= endLine; lineNum++) {
			// 多个可见区间可能覆盖同一行，避免重复扫描产生重复装饰。
			if (scannedLines.has(lineNum)) continue;
			scannedLines.add(lineNum);

			const line = doc.line(lineNum);
			const lineText = line.text;
			const lineFrom = line.from;
			// 同一行的匹配：后来者只需与本行已收集项比较重叠，
			// 因为跨行的强调不会被逐行正则匹配到。
			const lineMatches: MatchRange[] = [];

			// 先找 ***...***（加粗+斜体）
			strongEmRe.lastIndex = 0;
			let match: RegExpExecArray | null;
			while ((match = strongEmRe.exec(lineText)) !== null) {
				const inner = match[1];
				if (!isCJKRelated(inner)) continue;

				const mFrom = lineFrom + match.index;
				const mTo = mFrom + match[0].length;
				if (isExcluded(mFrom, mTo)) continue;

				const cm: MatchRange = {
					from: mFrom,
					to: mTo,
					contentFrom: mFrom + 3,
					contentTo: mTo - 3,
					delimLen: 3,
					cssClass: "cm-cjk-strong-em",
					line: lineNum,
				};
				lineMatches.push(cm);
				correctMatches.push(cm);
			}

			// 再找 **...**（仅加粗）
			strongRe.lastIndex = 0;
			while ((match = strongRe.exec(lineText)) !== null) {
				const inner = match[1];
				if (!isCJKRelated(inner)) continue;

				const mFrom = lineFrom + match.index;
				const mTo = mFrom + match[0].length;

				const overlaps = lineMatches.some(
					(cm) => mFrom < cm.to && mTo > cm.from
				);
				if (overlaps) continue;
				if (isExcluded(mFrom, mTo)) continue;

				const cm: MatchRange = {
					from: mFrom,
					to: mTo,
					contentFrom: mFrom + 2,
					contentTo: mTo - 2,
					delimLen: 2,
					cssClass: "cm-cjk-strong",
					line: lineNum,
				};
				lineMatches.push(cm);
				correctMatches.push(cm);
			}

			// 最后找 *...*（仅斜体）
			emphasisRe.lastIndex = 0;
			while ((match = emphasisRe.exec(lineText)) !== null) {
				const inner = match[1];
				if (!isCJKRelated(inner)) continue;

				const mFrom = lineFrom + match.index;
				const mTo = mFrom + match[0].length;

				const overlaps = lineMatches.some(
					(cm) => mFrom < cm.to && mTo > cm.from
				);
				if (overlaps) continue;
				if (isExcluded(mFrom, mTo)) continue;

				const cm: MatchRange = {
					from: mFrom,
					to: mTo,
					contentFrom: mFrom + 1,
					contentTo: mTo - 1,
					delimLen: 1,
					cssClass: "cm-cjk-emphasis",
					line: lineNum,
				};
				lineMatches.push(cm);
				correctMatches.push(cm);
			}
		}
	}

	// Phase 3：覆盖解析器误判的加粗／斜体
	const overrideDeco = Decoration.mark({ class: "cm-cjk-fix-override" });

	// 预先算好每个解析器加粗区间的属性，避免在循环里反复 sliceString（O(n²) 次分配）。
	const boldInfo: ParserRangeInfo[] = parserBoldRanges
		.filter((pbr) => !isExcluded(pbr.from, pbr.to))
		.map((pbr) => ({
			from: pbr.from,
			to: pbr.to,
			cjk: isCJKRelated(doc.sliceString(pbr.from, pbr.to)),
			fullyCovered: correctMatches.some(
				(cm) =>
					cm.cssClass === "cm-cjk-strong" &&
					cm.contentFrom <= pbr.from &&
					cm.contentTo >= pbr.to
			),
		}));

	for (const info of boldInfo) {
		if (!info.cjk) continue;

		const overlappingCorrect = correctMatches.filter(
			(cm) =>
				(cm.cssClass === "cm-cjk-strong" ||
					cm.cssClass === "cm-cjk-strong-em") &&
				cm.contentFrom < info.to &&
				cm.contentTo > info.from
		);

		if (overlappingCorrect.length === 0) {
			decoRanges.push(overrideDeco.range(info.from, info.to));
		} else {
			const pieces = subtractRanges(
				info.from,
				info.to,
				overlappingCorrect.map((cm) => ({
					from: cm.contentFrom,
					to: cm.contentTo,
				}))
			);
			for (const p of pieces) {
				if (p.from < p.to) {
					decoRanges.push(overrideDeco.range(p.from, p.to));
				}
			}
		}
	}

	// 把“误判加粗”的起始／结束位置做成集合，邻接判断从 O(marker × bold) 降到 O(1)。
	const wrongBoldStarts = new Set<number>();
	const wrongBoldEnds = new Set<number>();
	for (const info of boldInfo) {
		if (!info.cjk || info.fullyCovered) continue;
		wrongBoldStarts.add(info.from);
		wrongBoldEnds.add(info.to);
	}

	// 同时覆盖属于误判强调的定界符（** 或 *）
	const allFormattingStrong = mergeRanges(rawFormattingStrongRanges);
	for (const fmr of allFormattingStrong) {
		if (isExcluded(fmr.from, fmr.to)) continue;

		const isPartOfCorrectMatch = correctMatches.some(
			(cm) =>
				cm.cssClass === "cm-cjk-strong" &&
				((fmr.from >= cm.from && fmr.to <= cm.from + cm.delimLen) ||
					(fmr.from >= cm.to - cm.delimLen && fmr.to <= cm.to))
		);
		if (isPartOfCorrectMatch) continue;

		if (wrongBoldEnds.has(fmr.to) || wrongBoldStarts.has(fmr.from)) {
			decoRanges.push(overrideDeco.range(fmr.from, fmr.to));
		}
	}

	// 误判的斜体同理
	for (const per of parserEmRanges) {
		if (isExcluded(per.from, per.to)) continue;
		const content = doc.sliceString(per.from, per.to);
		if (!isCJKRelated(content)) continue;

		const overlappingCorrect = correctMatches.filter(
			(cm) =>
				cm.cssClass === "cm-cjk-emphasis" &&
				cm.contentFrom < per.to &&
				cm.contentTo > per.from
		);

		if (overlappingCorrect.length === 0) {
			decoRanges.push(overrideDeco.range(per.from, per.to));
		} else {
			const pieces = subtractRanges(
				per.from,
				per.to,
				overlappingCorrect.map((cm) => ({
					from: cm.contentFrom,
					to: cm.contentTo,
				}))
			);
			for (const p of pieces) {
				if (p.from < p.to) {
					decoRanges.push(overrideDeco.range(p.from, p.to));
				}
			}
		}
	}

	// Phase 4：套用正确的强调样式，并在非光标行隐藏定界符
	const hideMarkerDeco = Decoration.mark({ class: "cm-cjk-hide-marker" });

	for (const cm of correctMatches) {
		// 加粗+斜体需要语法树的加粗与斜体都能覆盖到内容
		let parserHandled = false;
		if (cm.cssClass === "cm-cjk-strong-em") {
			parserHandled =
				parserBoldRanges.some(
					(pr) => pr.from <= cm.contentFrom && pr.to >= cm.contentTo
				) &&
				parserEmRanges.some(
					(pr) => pr.from <= cm.contentFrom && pr.to >= cm.contentTo
				);
		} else {
			const targetRanges =
				cm.cssClass === "cm-cjk-strong"
					? parserBoldRanges
					: parserEmRanges;
			parserHandled = targetRanges.some(
				(pr) => pr.from <= cm.contentFrom && pr.to >= cm.contentTo
			);
		}

		// 光标就在这一行时保留定界符，便于继续编辑
		const cursorOnLine = cm.line === cursorLine;

		if (!cursorOnLine) {
			decoRanges.push(
				hideMarkerDeco.range(cm.from, cm.from + cm.delimLen)
			);
			decoRanges.push(hideMarkerDeco.range(cm.to - cm.delimLen, cm.to));
		}

		// 语法树已经正确加粗／倾斜时不再重复加样式
		if (!parserHandled) {
			decoRanges.push(
				Decoration.mark({ class: cm.cssClass }).range(
					cm.contentFrom,
					cm.contentTo
				)
			);
		}
	}

	return Decoration.set(decoRanges, true);
}

const cjkEmphasisViewPlugin = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;
		/** 上次构建时的光标行，用于过滤纯光标移动引发的无效重建。 */
		cursorLine: number;

		constructor(view: EditorView) {
			this.decorations = buildDecorations(view);
			this.cursorLine = view.state.doc.lineAt(
				view.state.selection.main.head
			).number;
		}

		update(update: ViewUpdate) {
			if (update.docChanged || update.viewportChanged) {
				this.decorations = buildDecorations(update.view);
				this.cursorLine = update.state.doc.lineAt(
					update.state.selection.main.head
				).number;
				return;
			}

			if (update.selectionSet) {
				// 只有“光标换了行”才会改变定界符的显隐，其余选区变化可跳过重建。
				const cursorLine = update.state.doc.lineAt(
					update.state.selection.main.head
				).number;
				if (cursorLine !== this.cursorLine) {
					this.cursorLine = cursorLine;
					this.decorations = buildDecorations(update.view);
				}
			}
		}
	},
	{
		decorations: (v) => v.decorations,
	}
);

/**
 * 主题里的“加粗外观”通常不止字重，还包含颜色与字体。
 *
 * 例如 Blue Topaz：
 *   span.cm-strong { color: var(--accent-strong) !important;
 *                    font-family: var(--font-family-strong) !important; }
 *
 * 上游插件只处理 font-weight / font-style，于是被误判的区间虽然不再加粗，
 * 却仍然保留加粗的颜色与字体——看上去就是“字重改回来了，颜色还错着”。
 * 这里把 color / font-family / -webkit-text-fill-color 一并纳入覆盖。
 */
const BOLD_COLOR =
	"var(--bold-color, var(--accent-strong, var(--text-normal)))";
const BOLD_FONT = "var(--font-family-strong, var(--font-text, inherit))";
const NORMAL_COLOR = "var(--text-normal, inherit)";
const NORMAL_FONT = "var(--font-text, inherit)";

const cjkEmphasisTheme = EditorView.baseTheme({
	// 被误判为加粗的区域：完整还原成正文外观（字重、样式、颜色、字体）
	".cm-cjk-fix-override": {
		fontWeight: "normal !important",
		fontStyle: "normal !important",
		color: `${NORMAL_COLOR} !important`,
		WebkitTextFillColor: `${NORMAL_COLOR} !important`,
		fontFamily: `${NORMAL_FONT} !important`,
	},
	// 应当加粗但解析器漏掉的区域：外观与原生加粗保持一致
	".cm-cjk-strong": {
		fontWeight: "bold !important",
		color: `${BOLD_COLOR} !important`,
		WebkitTextFillColor: `${BOLD_COLOR} !important`,
		fontFamily: `${BOLD_FONT} !important`,
	},
	".cm-cjk-emphasis": {
		fontStyle: "italic !important",
	},
	".cm-cjk-strong-em": {
		fontWeight: "bold !important",
		fontStyle: "italic !important",
		color: `${BOLD_COLOR} !important`,
		WebkitTextFillColor: `${BOLD_COLOR} !important`,
		fontFamily: `${BOLD_FONT} !important`,
	},
	".cm-cjk-hide-marker": {
		fontSize: "0 !important",
		overflow: "hidden !important",
	},
});

export function cjkEmphasisExtension(): Extension {
	return [Prec.highest(cjkEmphasisViewPlugin), cjkEmphasisTheme];
}
