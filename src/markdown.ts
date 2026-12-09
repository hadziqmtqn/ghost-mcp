import MarkdownIt from "markdown-it";

// html:false escapes raw HTML in the source, so a draft cannot carry scripts or iframes.
const md = new MarkdownIt({ html: false, linkify: true, typographer: false });

export const renderMarkdown = (source: string): string => md.render(source);
