import { forwardRef, useMemo, useRef, type TextareaHTMLAttributes } from 'react';
import { lexer, type Token } from 'marked';
import { BRAND_TEXT_COLORS } from '../lib/prompt-colors.js';
import { getBrandTextColor, useBrandConfig } from '../providers/BrandThemeProvider.js';

const color = BRAND_TEXT_COLORS;
/** Highlight source only: React escapes every token and submitted text stays unchanged. */
export function promptParts(value: string) {
  try {
    const parts = lexer(value).flatMap((token: Token) => {
      if (token.type === 'paragraph' && token.tokens) {
        const raw = token.tokens.map((part) => part.raw).join('');
        if (token.raw.startsWith(raw))
          return [
            ...token.tokens.map((part) => ({
              text: part.raw,
              color: color[part.type] ? part.type : '',
            })),
            { text: token.raw.slice(raw.length), color: '' },
          ];
      }
      return [{ text: token.raw, color: color[token.type] ? token.type : '' }];
    });
    return parts.map((part) => part.text).join('') === value ? parts : [{ text: value, color: '' }];
  } catch {
    return [{ text: value, color: '' }];
  }
}
export const AgentPromptTextarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; highlight?: boolean }
>(function AgentPromptTextarea(
  { value, className = '', highlight = true, onScroll, ...props },
  ref
) {
  const { brandConfig, resolvedTheme } = useBrandConfig();
  const dark = resolvedTheme === 'dark';
  const background = dark ? brandConfig.darkBackgroundColor : brandConfig.backgroundColor;
  const palette = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(color).map(([type, colors]) => [
          type,
          getBrandTextColor(colors[dark ? 1 : 0], [background]),
        ])
      ),
    [dark, background]
  );
  const backdrop = useRef<HTMLPreElement>(null);
  const parts = useMemo(
    () => (highlight ? promptParts(value) : [{ text: value, color: '' }]),
    [value, highlight]
  );
  const typography =
    'w-full whitespace-pre-wrap break-words border p-3 font-sans text-sm leading-6 [tab-size:2] [scrollbar-gutter:stable]';
  const direction = props.dir === 'auto' && value === '' ? undefined : props.dir;
  return (
    <div className="relative min-w-0">
      <pre
        ref={backdrop}
        aria-hidden="true"
        dir={direction}
        style={Object.fromEntries(
          Object.entries(palette).map(([name, value]) => [`--syntax-${name}`, value])
        )}
        className={`pointer-events-none absolute inset-0 m-0 overflow-hidden rounded-md border-transparent text-foreground forced-colors:hidden ${typography}`}
      >
        {parts.map((part, index) => (
          <span
            key={index}
            className={
              part.color
                ? `text-inherit ${palette[part.color] === 'var(--foreground)' ? 'underline decoration-dotted underline-offset-4' : ''}`
                : undefined
            }
            style={part.color ? { color: `var(--syntax-${part.color})` } : undefined}
          >
            {part.text}
          </span>
        ))}
        {'\u200b'}
      </pre>
      <textarea
        {...props}
        data-slot="agent-prompt"
        dir={direction}
        ref={ref}
        value={value}
        className={`relative block max-h-[65svh] min-h-28 resize-none rounded-lg border-input bg-transparent text-transparent caret-foreground selection:bg-muted selection:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground aria-invalid:border-destructive forced-colors:text-[CanvasText] ${typography} ${className}`}
        onScroll={(event) => {
          if (backdrop.current) {
            backdrop.current.scrollTop = event.currentTarget.scrollTop;
            backdrop.current.scrollLeft = event.currentTarget.scrollLeft;
          }
          onScroll?.(event);
        }}
      />
    </div>
  );
});
