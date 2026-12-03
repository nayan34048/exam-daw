import katex from 'katex';
import 'katex/contrib/mhchem';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderPlainSegment(text: string): string {
  return escapeHtml(text).replace(/\n/g, '<br />');
}

/**
 * Renders mixed Bengali/English text with LaTeX ($...$ inline, $$...$$ display)
 * and mhchem (\ce{...}) via KaTeX.
 */
export function renderLatexToHtml(input: string): string {
  if (!input) return '';

  // Match $$...$$ (display) or $...$ (inline, not preceded by backslash)
  const regex = /\$\$([\s\S]+?)\$\$|(?<!\\)\$([^$\n]+?)\$/g;
  let lastIndex = 0;
  let output = '';
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      output += renderPlainSegment(input.slice(lastIndex, match.index));
    }

    const displayMath = match[1];
    const inlineMath = match[2];
    const isDisplay = displayMath !== undefined;
    const tex = (isDisplay ? displayMath : inlineMath).trim();

    try {
      const rendered = katex.renderToString(tex, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: false,
        trust: false,
      });
      output += rendered;
    } catch {
      output += escapeHtml(match[0]);
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    output += renderPlainSegment(input.slice(lastIndex));
  }

  return output;
}
