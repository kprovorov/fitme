"use client";

import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

interface CodeBlockProps {
  code: string;
  copyLabel?: string;
  label: string;
}

const COPIED_FOR_MS = 2000;

/** A labelled block of code in mono, with a button copying it. */
const CodeBlock = ({ code, copyLabel = "Copy", label }: CodeBlockProps) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);

    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    // The clipboard can refuse (an insecure origin, a denied permission); the
    // code stays on screen to select by hand.
    navigator.clipboard
      .writeText(code)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };

  return (
    <div className="bg-background overflow-hidden rounded-2xl border">
      <div className="flex items-center justify-between gap-2 border-b py-2 pr-2 pl-4">
        <span className="text-mono-caption-1 text-muted-foreground min-w-0 truncate uppercase">
          {label}
        </span>
        <Button
          icon={copied ? IconCheck : IconCopy}
          onClick={copy}
          size="sm"
          variant="ghost"
        >
          {copied ? "Copied" : copyLabel}
        </Button>
        <span aria-live="polite" className="sr-only">
          {copied ? "Copied to the clipboard" : ""}
        </span>
      </div>
      <pre className="text-mono-subhead overflow-x-auto p-4">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export { CodeBlock };
