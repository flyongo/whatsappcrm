import { Fragment, type ReactNode } from 'react';
import Linkify from 'linkify-react';

interface LinkifyTextProps {
  text: string;
  isAgent: boolean;
  className?: string;
}

function LinkifiedSegment({ text, isAgent }: { text: string; isAgent: boolean }) {
  return (
    <Linkify
      as="span"
      options={{
        defaultProtocol: 'https',
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
        className: isAgent
          ? 'text-primary-foreground underline underline-offset-2 hover:opacity-80'
          : 'text-blue-600 underline underline-offset-2 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300',
        validate: {
          url: (url) => /^https?:\/\//i.test(url) || /^www\./i.test(url),
        },
      }}
    >
      {text}
    </Linkify>
  );
}

/**
 * Parse inline WhatsApp formatting:
 * - ```monospace```
 * - `inline code`
 * - *bold*
 * - _italic_
 * - ~strikethrough~
 *
 * URLs (https://..., http://..., www....) are matched first so underscores
 * or asterisks inside URLs are preserved intact.
 */
function renderInlineWhatsApp(text: string, isAgent: boolean, keyPrefix: string): ReactNode[] {
  const tokenRegex =
    /(https?:\/\/\S+|www\.\S+|```[\s\S]+?```|`[^`\n]+`|\*(?=\S)([^*\n]*?\S)\*|_(?=\S)([^_\n]*?\S)_|~(?=\S)([^~\n]*?\S)~)/g;

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <Fragment key={`${keyPrefix}-t-${partIdx++}`}>
          {text.slice(lastIndex, match.index)}
        </Fragment>,
      );
    }

    const full = match[0];
    const k = `${keyPrefix}-m-${partIdx++}`;

    if (/^(https?:\/\/|www\.)/i.test(full)) {
      nodes.push(<LinkifiedSegment key={k} text={full} isAgent={isAgent} />);
    } else if (full.startsWith('```') && full.endsWith('```') && full.length > 6) {
      nodes.push(
        <code
          key={k}
          className={
            isAgent
              ? 'rounded bg-primary-foreground/15 px-1.5 py-0.5 font-mono text-[0.85em]'
              : 'rounded bg-background/60 px-1.5 py-0.5 font-mono text-[0.85em]'
          }
        >
          {full.slice(3, -3)}
        </code>,
      );
    } else if (full.startsWith('`') && full.endsWith('`') && full.length > 2) {
      nodes.push(
        <code
          key={k}
          className={
            isAgent
              ? 'rounded bg-primary-foreground/15 px-1 py-0.5 font-mono text-[0.85em]'
              : 'rounded bg-background/60 px-1 py-0.5 font-mono text-[0.85em]'
          }
        >
          {full.slice(1, -1)}
        </code>,
      );
    } else if (full.startsWith('*') && full.endsWith('*')) {
      nodes.push(
        <strong key={k} className="font-semibold">
          {renderInlineWhatsApp(full.slice(1, -1), isAgent, k)}
        </strong>,
      );
    } else if (full.startsWith('_') && full.endsWith('_')) {
      nodes.push(
        <em key={k} className="italic">
          {renderInlineWhatsApp(full.slice(1, -1), isAgent, k)}
        </em>,
      );
    } else if (full.startsWith('~') && full.endsWith('~')) {
      nodes.push(
        <del key={k} className="line-through opacity-80">
          {renderInlineWhatsApp(full.slice(1, -1), isAgent, k)}
        </del>,
      );
    } else {
      nodes.push(<Fragment key={k}>{full}</Fragment>);
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    nodes.push(
      <Fragment key={`${keyPrefix}-e-${partIdx}`}>
        {text.slice(lastIndex)}
      </Fragment>,
    );
  }

  return nodes;
}

/**
 * Render message text with WhatsApp rich-text formatting (*bold*, _italic_,
 * ~strikethrough~, `code`, ```monospace```, > quotes, and bullet lists) plus
 * safe clickable HTTP(S) and www links.
 */
export function LinkifyText({ text, isAgent, className }: LinkifyTextProps) {
  if (!text) return null;

  const lines = text.split('\n');

  return (
    <span dir="auto" className={className}>
      {lines.map((line, i) => {
        const key = `ln-${i}`;
        const trimmed = line;

        let content: ReactNode;
        if (trimmed.startsWith('> ')) {
          content = (
            <span
              className={
                isAgent
                  ? 'inline-block border-l-2 border-primary-foreground/50 pl-2 opacity-90'
                  : 'inline-block border-l-2 border-primary/50 pl-2 opacity-90'
              }
            >
              {renderInlineWhatsApp(trimmed.slice(2), isAgent, key)}
            </span>
          );
        } else if (/^[-*]\s+/.test(trimmed)) {
          content = (
            <span className="inline-flex items-start gap-1.5">
              <span aria-hidden="true">•</span>
              <span>{renderInlineWhatsApp(trimmed.replace(/^[-*]\s+/, ''), isAgent, key)}</span>
            </span>
          );
        } else {
          content = renderInlineWhatsApp(line, isAgent, key);
        }

        return (
          <Fragment key={key}>
            {content}
            {i < lines.length - 1 ? '\n' : null}
          </Fragment>
        );
      })}
    </span>
  );
}
