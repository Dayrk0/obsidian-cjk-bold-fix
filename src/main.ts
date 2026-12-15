import { Plugin } from "obsidian";
import { cjkEmphasisExtension } from "./extension";

export default class DayrkCJKBoldPlugin extends Plugin {
	onload() {
		this.registerEditorExtension(cjkEmphasisExtension());
	}
}
