import { Fragment, type ReactNode } from "react";

// Minimal inline-markdown renderer for assistant answers and citation text.
// Handles **bold** / __bold__, *italic* / _italic_, and `code`. It is
// deliberately inline-only — block constructs (lists, headings) are left as
// literal text. Unbalanced markers fall through as plain text rather than
// swallowing the rest of the string. Parents keep whitespace-pre-wrap, so
// newlines are preserved by the surrounding element.

type Rule = { regex: RegExp; render: (inner: string) => ReactNode };

const RULES: Rule[] = [
  {
    regex: /\*\*([^*]+?)\*\*|__([^_]+?)__/,
    render: (inner) => <strong>{inner}</strong>,
  },
  {
    regex: /(?<![*\w])\*([^*\n]+?)\*(?![*\w])|(?<![_\w])_([^_\n]+?)_(?![_\w])/,
    render: (inner) => <em>{inner}</em>,
  },
  {
    regex: /`([^`\n]+?)`/,
    render: (inner) => (
      <code className="font-mono text-[0.85em] bg-muted px-1 py-0.5 rounded">
        {inner}
      </code>
    ),
  },
];

function parse(text: string, ruleIndex: number): ReactNode[] {
  if (ruleIndex >= RULES.length) return [text];
  const { regex, render } = RULES[ruleIndex];
  const out: ReactNode[] = [];
  let rest = text;

  for (;;) {
    const m = rest.match(regex);
    if (!m || m.index === undefined) {
      out.push(...parse(rest, ruleIndex + 1));
      break;
    }
    const before = rest.slice(0, m.index);
    if (before) out.push(...parse(before, ruleIndex + 1));
    const inner = m[1] ?? m[2] ?? "";
    out.push(render(inner));
    rest = rest.slice(m.index + m[0].length);
  }

  return out;
}

export function InlineMarkdown({ children }: { children: string }): ReactNode {
  // Keys are assigned by final sibling position so they are unique within the
  // flat node list regardless of how the rules nest. Strings interleave with
  // elements, so a stable index key is the correct identity here.
  return (
    <>
      {parse(children, 0).map((node, i) => (
        <Fragment key={i}>{node}</Fragment>
      ))}
    </>
  );
}
