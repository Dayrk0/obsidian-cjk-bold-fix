# Dayrk-CJKBold

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)
[![Obsidian](https://img.shields.io/badge/Obsidian-%E2%89%A5%200.15.0-7C3AED)](https://obsidian.md)
[![Version](https://img.shields.io/badge/version-1.1.0-green)](../manifest.json)

An [Obsidian](https://obsidian.md) plugin that fixes **Live Preview** rendering when **CJK punctuation acts as an emphasis boundary** — the text *outside* the boundary is wrongly styled as bold.

> Forked from [ebibibi/obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix) (MIT), maintained by **Dayrk** / **DS V4.1 flash 1214**.

<p align="center">
  <a href="#installation">Installation</a><br><br>
  <a href="#effect">Effect</a><br><br>
  <a href="#known-unresolved-issues">Known Unresolved Issues</a><br><br>
  <a href="#documentation">Documentation</a>
</p>

---

## Installation

### Manual installation

1. Clone this repository and install dependencies:

   ```bash
   npm install --legacy-peer-deps --ignore-scripts
   ```

2. Build the plugin:

   ```bash
   npm run build
   ```

3. Create the plugin directory in your vault and copy the files into it:

   ```text
   <your-vault>/.obsidian/plugins/dayrk-cjkbold/
   ├── main.js
   └── manifest.json
   ```

4. Restart Obsidian, open **Settings → Community plugins**, and enable **Dayrk-CJKBold**.

> A restart is required for a newly added plugin to appear — Obsidian reads the plugin manifest at startup. Enable only this plugin's own toggle; **do not** use "Reload plugins", which reloads all of your other plugins too.

You can also download `main.js` and `manifest.json` from [Releases](https://github.com/Dayrk0/obsidian-cjk-bold-fix/releases) and skip the build steps.

---

## Effect

![CJK Bold demo: fixed punctuation-boundary bold and code regions](./images/overview.png)

From top to bottom, the demo note in the screenshot shows:

1. `什么**“什么是什么”**什么` — with quotes as the bold boundary, bold **covers only**「什么是什么」inside the quotes; both「什么」outside stay normal body text. The cursor is on this line, so the leading `**` is visible; the other bold lines keep their markers hidden
2. `他说“你好”` — 「你好」inside the quotes keeps the bold color, while「他说」outside stays normal
3. `这是测试，后面的文字。` — bold stops at「测试，」; 「后面的文字。」no longer picks up the bold color
4. `这是重要的文本` — **ordinary CJK bold**, which needs no plugin at all; included as a control, with only「重要的」in bold
5. The `**这段不该加粗**` inside the code block — keeps ordinary code styling; the asterisks are shown literally and are not bolded
6. The `**不该加粗**` in inline code — keeps only the orange inline-code styling; the asterisks are shown literally and no longer treated as bold syntax

V1.1 fixes three things: **no color residue outside the boundary**, **correct `**` marker visibility**, and **code blocks / inline code no longer treated as bold**. For details and screenshots, see [V1.1 Improvements](./improvements.md).

---

## The Problem

**This bug only occurs when punctuation is the boundary. Ordinary CJK bold is unaffected.**

Live Preview runs on CodeMirror 6, whose Markdown parser follows CommonMark's left-flanking / right-flanking delimiter rules. Those rules were designed for **space-separated** languages: when the delimiter's inner side is punctuation and the outer side is a CJK ideograph, the ideograph counts as neither whitespace nor punctuation, and the closing test fails outright.

Once the parser fails to close, the `**` is no longer a delimiter, and the rest of the line gets absorbed into the bold span — **the styling runs to the end of the line or the next valid boundary**.

Reading View uses Obsidian's own rendering pipeline and is **not affected**; the issue exists only in Live Preview. Upstream discussion: [CommonMark issue #650](https://github.com/commonmark/commonmark-spec/issues/650).

> For the full breakdown (why `canClose=false`, why the two views differ), see [root-cause-cjk-punctuation.md](./root-cause-cjk-punctuation.md).

---

## Known Unresolved Issues

Two issues are confirmed and **not fixed in this release**; they are planned for a later version:

**Issue 1 — Mismatched delimiter colors at a punctuation boundary**

When punctuation is the boundary, the left `**` renders white while the right `**` keeps the bold color. Ordinary bold, without a punctuation boundary, has matching colors on both sides. This is a minor visual inconsistency.

**Issue 2 — Ctrl+B behaves incorrectly**

Pressing <kbd>Ctrl</kbd>+<kbd>B</kbd> outside a punctuation-boundary bold span **cancels the existing bold** instead of creating a new one. This indicates that the range detection has not yet been reconciled with Obsidian's native bold command.

---

## Compatibility

| Item | Support |
|---|---|
| Syntax | `**bold**`, `*italic*`, `***bold italic***` |
| Languages | Chinese (Simplified / Traditional), Japanese (kana + kanji), Korean (Hangul) |
| Mode | Live Preview only; Reading View is already correct |

---

## Limitations

- Only `*`-style delimiters: `__bold__`, `_italic_`, `==highlight==` are not supported
- Line-based scanning: multi-line `**a<br>b**` is not handled
- Styling relies on `!important`; a theme with stronger rules may override it
- Cursor detection reads the primary selection only; additional cursors do not expand markers
- Scoped to CJK punctuation scenarios; ordinary CJK and English bold are left to Obsidian's native renderer

---

## Development

```bash
npm install --legacy-peer-deps --ignore-scripts
npm run dev      # watch build (inline sourcemap)
npm run build    # type-check + production build (minified)
```

| Path | Responsibility |
|---|---|
| `src/main.ts` | Plugin entry, registers the editor extension |
| `src/extension.ts` | Core: ViewPlugin + four-phase decoration builder |
| `src/cjk.ts` | Unicode block detection for CJK characters |

The build artifact `main.js` is generated by esbuild and listed in `.gitignore`.

---

## Documentation

| Document | Contents |
|---|---|
| [V1.1 Improvements](./improvements.md) | Phenomena, screenshots, and a one-line rationale for the three improvements in V1.1 |
| [Technical details](./technical-details.md) | Four-phase pipeline, range math, decoration classes, CSS specificity, performance |
| [Root cause](./root-cause-cjk-punctuation.md) | CommonMark flanking rules, why CJK punctuation fails to close, view differences |
| [中文 README](../README.md) | Chinese version |

---

## License & Credits

Licensed under [MIT](../LICENSE).

Original copyright **ebibibi** ([obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)). This fork's color/font override, code-region exclusion, performance work, and documentation by **Dayrk**.

*This repository is for personal use only; improved and developed with DeepSeek V4.1 flash.*
