import type { ComponentProps } from "react";

/**
 * A Markdown table in a post: scrolls sideways on a narrow screen instead of
 * breaking its words mid-way.
 */
const ProseTable = (props: ComponentProps<"table">) => (
  <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
    <table className="min-w-xl wrap-normal" {...props} />
  </div>
);

export { ProseTable };
