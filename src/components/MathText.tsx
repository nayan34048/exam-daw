import { useMemo } from 'react';
import { renderLatexToHtml } from '../utils/latex';

interface MathTextProps {
  text: string;
  className?: string;
}

export function MathText({ text, className = '' }: MathTextProps) {
  const html = useMemo(() => renderLatexToHtml(text), [text]);

  if (!text) return null;

  return (
    <span
      className={`break-words ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
