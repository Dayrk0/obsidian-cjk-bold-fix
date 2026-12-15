/**
 * CJK 字符识别工具。
 *
 * 用于判断一个 Unicode 码位是否属于 CJK 文字区块。
 * 本插件的全部逻辑都建立在"这个字符是不是中日韩字符"之上：
 * CommonMark 的 flanking（定界符左右侧）规则是为以空格分词的语言设计的，
 * 在"无空格"的 CJK 语境下会误判，因此需要自己识别字符类别来纠正。
 */

/**
 * 判断码位是否属于 CJK 表意文字、假名或谚文——
 * 也就是"不需要空格分词"的文字，CommonMark 的强调规则在这些文字旁边会失效。
 */
export function isCJKCharacter(code: number): boolean {
	return (
		// CJK 统一表意文字
		(code >= 0x4e00 && code <= 0x9fff) ||
		// CJK 统一表意文字扩展 A
		(code >= 0x3400 && code <= 0x4dbf) ||
		// CJK 统一表意文字扩展 B
		(code >= 0x20000 && code <= 0x2a6df) ||
		// CJK 兼容表意文字
		(code >= 0xf900 && code <= 0xfaff) ||
		// 平假名
		(code >= 0x3040 && code <= 0x309f) ||
		// 片假名
		(code >= 0x30a0 && code <= 0x30ff) ||
		// 片假名语音扩展
		(code >= 0x31f0 && code <= 0x31ff) ||
		// 谚文音节
		(code >= 0xac00 && code <= 0xd7af) ||
		// 谚文字母
		(code >= 0x1100 && code <= 0x11ff) ||
		// 谚文兼容字母
		(code >= 0x3130 && code <= 0x318f) ||
		// 注音符号
		(code >= 0x3100 && code <= 0x312f) ||
		// 注音符号扩展
		(code >= 0x31a0 && code <= 0x31bf) ||
		// CJK 部首补充
		(code >= 0x2e80 && code <= 0x2eff) ||
		// 康熙部首
		(code >= 0x2f00 && code <= 0x2fdf) ||
		// CJK 标点符号
		(code >= 0x3000 && code <= 0x303f) ||
		// 半角／全角形式
		(code >= 0xff00 && code <= 0xffef) ||
		// 带圈 CJK 字母与月份
		(code >= 0x3200 && code <= 0x32ff) ||
		// CJK 兼容字符
		(code >= 0x3300 && code <= 0x33ff)
	);
}
