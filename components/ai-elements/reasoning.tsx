"use client";

import { blurAfterPointerClick } from "@/components/focus-hygiene";
import { kindOpen, useDisclosure } from "@/components/disclosure-store";
import { useAppearance } from "@/components/settings/appearance";
import { Collapsible } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { thinkingPreview } from "@/components/thinking-preview";
import type { ComponentProps } from "react";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Streamdown } from "streamdown";

import { transformMathDelimiters } from "@/src/core";
import { streamdownPlugins, streamdownRehypePlugins, streamdownRemend } from "./message";
import { mdComponents } from "@/components/md-blocks";
import { Shimmer } from "./shimmer";

interface ReasoningContextValue {
  isStreaming: boolean;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  /** The fold button's aria-controls target: the content element's id. */
  contentId: string;
}

const ReasoningContext = createContext<ReasoningContextValue | null>(null);

export const useReasoning = () => {
  const context = useContext(ReasoningContext);
  if (!context) {
    throw new Error("Reasoning components must be used within Reasoning");
  }
  return context;
};

export type ReasoningProps = Omit<ComponentProps<typeof Collapsible>, "defaultOpen"> & {
  isStreaming?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

const AUTO_CLOSE_DELAY = 1000;

export const Reasoning = memo(
  ({
    className,
    isStreaming = false,
    open,
    onOpenChange,
    children,
    ...props
  }: ReasoningProps) => {
    // The row starts at the Agent thinking setting (factory: collapsed)
    // and never auto-opens on streaming (owner, streaming round
    // 2026-10-01): an auto-open effect re-fought a manual collapse, so
    // the block "wasn't collapsible until it finished".
    const [ownOpen, setOwnOpen] = useDisclosure("agentThinking");
    const expandByDefault = useAppearance().appearance.expandByDefault.agentThinking;
    const isOpen = open ?? ownOpen;
    const setIsOpen = useCallback(
      (next: boolean) => {
        setOwnOpen(next);
        onOpenChange?.(next);
      },
      [setOwnOpen, onOpenChange]
    );
    const hasEverStreamedRef = useRef(isStreaming);
    const [hasAutoClosed, setHasAutoClosed] = useState(false);

    // Auto-close when streaming ends (once only, and only if it ever
    // streamed) tidies a row the learner opened by itself. When every row
    // of the kind is open, by the setting or a shortcut, closing this one
    // would leave the chat in mixed states, so it stays open.
    useEffect(() => {
      if (
        !kindOpen("agentThinking", expandByDefault) &&
        hasEverStreamedRef.current &&
        !isStreaming &&
        isOpen &&
        !hasAutoClosed
      ) {
        const timer = setTimeout(() => {
          if (kindOpen("agentThinking", expandByDefault)) return;
          setIsOpen(false);
          setHasAutoClosed(true);
        }, AUTO_CLOSE_DELAY);

        return () => clearTimeout(timer);
      }
    }, [expandByDefault, isStreaming, isOpen, setIsOpen, hasAutoClosed]);

    const handleOpenChange = useCallback(
      (newOpen: boolean) => {
        setIsOpen(newOpen);
      },
      [setIsOpen]
    );

    const contentId = useId();
    const contextValue = useMemo(
      () => ({ isOpen, isStreaming, setIsOpen, contentId }),
      [isOpen, isStreaming, setIsOpen, contentId]
    );

    return (
      <ReasoningContext.Provider value={contextValue}>
        <Collapsible
          className={cn("not-prose mb-4", className)}
          onOpenChange={handleOpenChange}
          open={isOpen}
          {...props}
        >
          {children}
        </Collapsible>
      </ReasoningContext.Provider>
    );
  }
);

export type ReasoningContentProps = { children: string };

// Shares message.tsx's Streamdown config (math delimiters, dark mermaid,
// remark-breaks) — reasoning renders the same contract as message text.

/** The thinking's text: the one-line row that unfolds in place, in a fold
 *  group and outside one alike (owner, 2026-12-08: no "Agent's thinking"
 *  heading anywhere). */
export const ReasoningContent = memo((props: ReasoningContentProps) => <ThinkingRow text={props.children} />);

/** The thinking text, rendered as the message's Markdown. */
function ThinkingMarkdown({ children }: { children: string }) {
  const { isStreaming } = useReasoning();
  return (
    <Streamdown components={mdComponents} plugins={streamdownPlugins} rehypePlugins={streamdownRehypePlugins} remend={streamdownRemend} isAnimating={isStreaming}>
      {transformMathDelimiters(children)}
    </Streamdown>
  );
}

/* THE ROW (owner, 2026-12-05: "like Claude", in Claude's register too: the
   prose sans at text-sm, not the mono UI caps): folded, one muted line - the
   thought's start, cut off - with a chevron at the right; while it streams
   the line fills in live. A click unfolds it in place: the line gives way to
   the full text, and the chevron at the top right folds it back. The Agent
   thinking setting and its toggle-all shortcut open and close it as before. */
function ThinkingRow({ text }: { text: string }) {
  const { isStreaming, isOpen, setIsOpen, contentId } = useReasoning();
  // A thought with no text yet (or none at all) has nothing to unfold: a
  // plain line, never a button (owner, 2026-12-08: opened, it collapsed to
  // an empty box under its own fold button).
  if (!text.trim()) {
    return (
      <div data-testid="thinking-row" className="-mx-2 flex min-w-0 select-none items-center px-2 py-0.5 font-sans text-base text-foreground/80">
        <span className="min-w-0 flex-1 truncate">{isStreaming ? <Shimmer duration={1}>Thinking…</Shimmer> : "Thought"}</span>
      </div>
    );
  }
  if (!isOpen) {
    const preview = thinkingPreview(text);
    return (
      <button
        type="button"
        data-testid="thinking-row"
        aria-expanded={false}
        onClick={(event) => { setIsOpen(true); blurAfterPointerClick(event); }}
        className="lh-thinking-row-btn -mx-2 flex w-[calc(100%+1rem)] min-w-0 cursor-pointer select-none items-center gap-2 rounded-lg px-2 py-0.5 text-left font-sans text-base text-foreground/80 hover:text-foreground"
      >
        <span className="min-w-0 flex-1 truncate">
          {preview || (isStreaming ? <Shimmer duration={1}>Thinking…</Shimmer> : "Thought")}
        </span>
        <ChevronRightIcon aria-hidden className="lh-chevron size-4 shrink-0 opacity-65" />
      </button>
    );
  }
  return (
    <div className="lh-disclosure-reveal relative font-sans text-[14.5px] leading-relaxed">
      {/* The open thought's first line is its fold button (owner,
          2026-12-06): a click anywhere on it folds the thought back.
          Hovering lights that line's words and the chevron, with no bar
          behind the line (owner, 2026-12-11; globals.css .lh-thinking-fold). */}
      <button
        type="button"
        data-testid="thinking-row"
        aria-expanded
        aria-controls={contentId}
        aria-label="Fold thinking"
        onClick={(event) => { setIsOpen(false); blurAfterPointerClick(event); }}
        className="lh-thinking-fold absolute -inset-x-1.5 top-0 z-10 flex h-[1lh] cursor-pointer items-center justify-end rounded-md px-1.5 text-foreground/75 transition-colors hover:text-foreground"
      >
        <ChevronDownIcon aria-hidden className="size-4 opacity-75" />
      </button>
      <div id={contentId} className="lh-thinking-open-text pr-7 text-foreground/88">
        <ThinkingMarkdown>{text}</ThinkingMarkdown>
      </div>
    </div>
  );
}

Reasoning.displayName = "Reasoning";
ReasoningContent.displayName = "ReasoningContent";
