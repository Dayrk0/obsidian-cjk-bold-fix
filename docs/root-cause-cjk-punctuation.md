> 本文档编写中，随下一次更新补充。

# 成因分析：为什么 CJK 标点作为加粗边界会出问题

本文件将详细拆解底层成因：

- CommonMark 的 left-flanking / right-flanking 定界符规则原文与判定条件
- 为什么 CJK 标点作边界时 `canClose` 判定为 `false`
- 解析器判负之后，`**` 如何退化为普通字符、余下文字如何被吸收进加粗区间
- 实时编辑模式（CodeMirror 6 + HyperMD）与阅读模式渲染管线的差异
- 上游 issue：[CommonMark #650](https://github.com/commonmark/commonmark-spec/issues/650)
- 为什么普通中文加粗（非标点边界）不需要本插件
