"use client";

import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { sendSiteEvent } from "@/lib/analytics";

interface CodeCopyProps {
  /** The Creator code, in capitals. */
  code: string;
}

type CopyState = "copied" | "idle" | "refused";

const COPIED_FOR_MS = 2000;

/**
 * A Creator's code in large mono with a Copy button. A copy that landed
 * sends `Creator Code Copied` with the code. Where the browser refuses the
 * clipboard (some in-app browsers do), the code is selected instead and the
 * visitor is told to copy it by hand; a tap on the code selects it whole.
 */
const CodeCopy = ({ code }: CodeCopyProps) => {
  const [state, setState] = useState<CopyState>("idle");
  const codeRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (state !== "copied") {
      return;
    }

    const timer = setTimeout(() => setState("idle"), COPIED_FOR_MS);

    return () => clearTimeout(timer);
  }, [state]);

  const selectCode = () => {
    const element = codeRef.current;
    const selection = window.getSelection();

    if (element && selection) {
      selection.selectAllChildren(element);
    }
  };

  const refused = () => {
    // An insecure origin, a denied permission, an in-app browser without the
    // clipboard: the code stays on screen, selected, to copy by hand
    selectCode();
    setState("refused");
  };

  const copied = () => {
    setState("copied");
    sendSiteEvent("Creator Code Copied", { code });
  };

  const copy = () => {
    // Some in-app browsers have no clipboard at all
    if (!navigator.clipboard) {
      refused();

      return;
    }

    navigator.clipboard.writeText(code).then(copied).catch(refused);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="bg-background flex items-center justify-between gap-3 rounded-2xl border py-3 pr-3 pl-5">
        <span
          className="text-mono-title-2-semibold min-w-0 tracking-widest select-all"
          ref={codeRef}
        >
          {code}
        </span>
        <Button
          icon={state === "copied" ? IconCheck : IconCopy}
          onClick={copy}
          size="lg"
          variant={state === "copied" ? "secondary" : "default"}
        >
          {state === "copied" ? "Copied" : "Copy"}
        </Button>
      </div>
      <p aria-live="polite" className="text-footnote text-muted-foreground">
        {state === "refused"
          ? "Your browser didn’t let us copy it. The code is selected: copy it from there."
          : null}
        {state === "copied" ? (
          <span className="sr-only">Code copied</span>
        ) : null}
      </p>
    </div>
  );
};

export { CodeCopy };
