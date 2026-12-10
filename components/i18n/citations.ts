/**
 * THE CITATION SURFACES' TEXT (the selection toolbar's Cite, the comment
 * editor and its popover), in English and Chinese. The language is the
 * app's (components/app-locale.tsx). A citation's own words (the cited text
 * and the learner's comment) are not here.
 */

import type { AppLanguage } from "@/src/core";
import { useAppLocale } from "@/components/app-locale";
import type { CommentEditorCopy } from "@/components/citation-comment-editor";

const en = {
	/** The comment editor's default words (CITATION_COMMENT_COPY). */
	commentCopy: {
		label: "Comment on selected text",
		description: "Enter to save the citation comment; Command/Ctrl+Enter to save and send; Shift+Enter for a new line.",
		placeholder: "Add an optional comment...",
		save: "Save",
		tooLong: "Comments can contain up to 8,000 characters.",
		shorten: "Shorten comment",
	} as CommentEditorCopy,
	cancel: "Cancel",
	editComment: "Edit citation comment",
	// The selection toolbar's Cite.
	cite: "Cite",
	citeSelection: "Cite selection in your input",
	shortenSelection: "Shorten selection",
};

export type CitationStrings = typeof en;

const zh: CitationStrings = {
	commentCopy: {
		label: "评论选中的内容",
		description: "Enter 保存引用评论，Command/Ctrl+Enter 保存并发送，Shift+Enter 换行。",
		placeholder: "添加评论（可选）…",
		save: "保存",
		tooLong: "评论最多 8,000 个字符。",
		shorten: "缩短评论",
	},
	cancel: "取消",
	editComment: "编辑引用评论",
	cite: "引用",
	citeSelection: "把选中的内容引用到输入框",
	shortenSelection: "请缩短选中的内容",
};

export function citationStrings(locale: AppLanguage): CitationStrings {
	return locale === "zh" ? zh : en;
}

export function useCitationStrings(): CitationStrings {
	return citationStrings(useAppLocale());
}
