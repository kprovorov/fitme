import { cn } from "@/lib/utils";

interface ChapterHeadProps {
  /** Anton instead of Roboto Condensed (the Plan chapter's). */
  anton?: boolean;
  note: string;
  tag: string;
  title: string;
}

/**
 * A chapter's head: the rule, the lime stencil headline and its tag, and the
 * note on the right. It draws itself in once scrolled into view
 * (`data-reveal`, see RevealOnScroll).
 */
const ChapterHead = ({ anton = false, note, tag, title }: ChapterHeadProps) => (
  <div className="chapter-head" data-reveal>
    <div className="chapter-rule" />
    <div className="chapter-head-row">
      <div className="chapter-title-group">
        <span className="stencil-mask">
          <span className={cn("stencil-headline", anton && "stencil-anton")}>
            {title}
          </span>
        </span>
        <span className="chapter-tag">{tag}</span>
      </div>
      <div className="chapter-note">{note}</div>
    </div>
  </div>
);

export { ChapterHead };
