# Dayrk-CJKBold

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](../LICENSE)
[![Obsidian](https://img.shields.io/badge/Obsidian-%E2%89%A5%200.15.0-7C3AED)](https://obsidian.md)
[![Version](https://img.shields.io/badge/version-1.1.0-green)](../manifest.json)

An [Obsidian](https://obsidian.md) plugin that fixes **Live Preview** rendering when **CJK punctuation acts as an emphasis boundary** — the text *outside* the boundary is wrongly styled as bold.

> Forked from [ebibibi/obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix) (MIT), maintained by **Dayrk** / **DS V4.1 flash 1214**.

---

## Demo

![Overview](../docs/images/overview.png)

Four lines, four typical cases:

1. `阿**萨的”**奥赛德即可` — a closing quote inside the delimiters, a CJK ideograph outside: the bold **should cover only**「萨的”」but bleeds into「奥赛德即可」
2. `他说**“你好”**然后走了` — opening quote inside, a CJK ideograph after the closing delimiter: same overflow
3. `**测试。**后面还有字` — a full-width period hugging the delimiter: most obvious
4. `这是**重要的**文本` — **ordinary CJK bold**, which needs no plugin at all; included as a control

This release fixes three things: **no color residue outside the boundary**, **correct `**` marker visibility**, and **code blocks / inline code no longer treated as emphasis**.

---

## The Problem

**This bug only occurs when punctuation is the boundary. Ordinary CJK bold is unaffected.**

Live Preview runs on CodeMirror 6, whose Markdown parser follows CommonMark's left-flanking / right-flanking delimiter rules. Those rules were designed for **space-separated** languages: when the delimiter's inner side is punctuation and the outer side is a CJK ideograph, the ideograph counts as neither whitespace nor punctuation, and the closing test fails outright.

Once the parser fails to close, the `**` is no longer a delimiter, and the rest of the line gets absorbed into the bold span — **the styling runs to the end of the line or the next valid boundary**.

Reading View uses Obsidian's own rendering pipeline and is **not affected**; the issue exists only in Live Preview. Upstream discussion: [CommonMark issue #650](https://github.com/commonmark/commonmark-spec/issues/650).

> For the full breakdown (why `canClose=false`, why the two views differ), see [root-cause-cjk-punctuation.md](./root-cause-cjk-punctuation.md).

---

## What This Release Changes

### Fix 1 — Overriding color and font together

![Fix 1: no color residue](./images/fix-1-color.png)

**Symptom**: after installing the plugin, text outside the boundary was no longer bold — but **the theme's bold color remained**, so it still looked bold.

**Cause**: a theme's "bold appearance" is a *set* of properties, not just weight. In Blue Topaz:

```css
span.cm-strong {
  color: var(--accent-strong) !important;
  font-family: var(--font-family-strong) !important;
}
```

Upstream only overrode `font-weight`; color and font survived because of `!important`.

**Fix**: the override now restores the **complete body appearance** — `font-weight`, `font-style`, `color`, `-webkit-text-fill-color`, `font-family` — while regions the plugin bolds itself are aligned to the theme's bold variables, so both sides match Reading View.

> Code-level detail: [technical-details.md](./technical-details.md#改进一颜色与字体一并覆盖).

### Fix 2 — Marker (`**`) visibility

![Fix 2: markers follow the cursor line](./images/fix-2-marker.png)

**Symptom**: after fixing color, the leftover `**` was displayed incorrectly — whether it should be visible depends on cursor position.

**Fix**: markers are folded into the same appearance-restoration logic and evaluated per line — **hidden when the cursor is on another line** (matching native behavior), **kept when the cursor is on that line** for editing.

The screenshot above shows exactly this: with the cursor on the first line, that line's `**` is fully visible; the other three lines keep their markers hidden.

> Code-level detail: [technical-details.md](./technical-details.md#改进二定界符的显示修正).

### Fix 3 — Code blocks and inline code excluded

![Fix 3: asterisks inside code are untouched](./images/fix-3-code.png)

**Symptom**: the plugin scanned line-by-line without context, so `**not bold**` inside ` ``` ` fences and `` ` `` inline code was treated as emphasis and bolded.

**Fix**: `code` / `math` / `frontmatter` / `comment` / `url` nodes are collected from the syntax tree as **excluded ranges**; any match falling inside is skipped. Asterisks in code stay literal.

> Code-level detail: [technical-details.md](./technical-details.md#改进三代码与公式区域的排除).

---

## Known Unresolved Issues

Two issues are confirmed and **not fixed in this release**:

**Issue 1 — Mismatched delimiter colors at a punctuation boundary**

When punctuation is the boundary, the left `**` renders white while the right `**` keeps the bold color. Ordinary bold, without a punctuation boundary, has matching colors on both sides.

**Issue 2 — Ctrl+B behaves incorrectly**

Pressing <kbd>Ctrl</kbd>+<kbd>B</kbd> outside a punctuation-boundary bold span **cancels the existing bold** instead of creating a new one. This indicates the range detection has not yet been reconciled with Obsidian's native bold command.

---

## Compatibility

| Item | Support |
|---|---|
| Syntax | `**bold**`, `*italic*`, `***bold italic***` |
| Languages | Chinese (Simplified / Traditional), Japanese, Korean |
| Mode | Live Preview only; Reading View is already correct |

---

## Installation

### Manual

1. Clone and install dependencies:

   ```bash
   npm install --legacy-peer-deps --ignore-scripts
   ```

2. Build:

   ```bash
   npm run build
   ```

3. Copy into your vault:

   ```text
   <your-vault>/.obsidian/plugins/dayrk-cjkbold/
   ├── main.js
   └── manifest.json
   ```

4. Restart Obsidian, open **Settings → Community plugins**, and enable **Dayrk-CJKBold**.

> A restart is required for a newly added plugin to appear — Obsidian reads the plugin manifest at startup. Enable only this plugin's own toggle; **do not** use "Reload plugins", which reloads all of your other plugins too.

---

## Limitations

- Only `*`-style delimiters: `__bold__`, `_italic_`, `==highlight==` are not supported
- Line-based scanning: multi-line `**a<br>b**` is not handled
- Styling relies on `!important`; a theme with stronger rules may override it
- Cursor detection reads the primary selection only; additional cursors do not expand markers
- Scoped to CJK punctuation scenarios; ordinary bold is left to Obsidian's native renderer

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
| [Technical details](./technical-details.md) | Four-phase pipeline, range math, decoration classes, CSS specificity, performance |
| [Root cause](./root-cause-cjk-punctuation.md) | CommonMark flanking rules, why CJK punctuation fails to close, view differences |
| [中文 README](../README.md) | Chinese version |

---

## License & Credits

Licensed under [MIT](../LICENSE).

Original copyright **ebibibi** ([obsidian-cjk-bold-fix](https://github.com/ebibibi/obsidian-cjk-bold-fix)). This fork's color/font override, code-region exclusion, performance work, and documentation by **Dayrk**.
