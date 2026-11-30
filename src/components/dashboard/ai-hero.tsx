"use client";

import { IconArrowUp, IconPaperclip, IconSparkles } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useShell } from "../shell";

export function AiHero() {
  const { openAi } = useShell();
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const submit = () => {
    if (!text.trim()) return openAi();
    openAi(text);
    setText("");
  };
  return (
    <div className="rounded-xl border border-line-2 bg-bg p-1 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-accent">
      <div className="flex items-center gap-1">
        <span className="flex size-8 shrink-0 items-center justify-center text-accent">
          <IconSparkles size={18} />
        </span>
        <input
          aria-label="Tell Khata AI what happened"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files);
            if (files.length) {
              e.preventDefault();
              openAi(text, files);
              setText("");
            }
          }}
          placeholder="Ram lai 2 shirt 4000, 1000 diyo…  or paste a bill screenshot"
          className="h-9 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-fg-4"
        />
        <input
          ref={fileRef}
          type="file"
          hidden
          multiple
          accept="image/*,application/pdf,audio/*"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) openAi(text, files);
          }}
        />
        <button type="button" aria-label="Attach a photo or PDF" onClick={() => fileRef.current?.click()} className="flex size-8 items-center justify-center rounded-md text-fg-3 hover:bg-hover hover:text-fg-2">
          <IconPaperclip size={18} />
        </button>
        <button type="button" aria-label="Send to AI" onClick={submit} className="flex size-8 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-hover">
          <IconArrowUp size={17} />
        </button>
      </div>
    </div>
  );
}
