"use client";

import { IconArrowUp, IconExternalLink, IconFileTypePdf, IconMicrophone, IconPaperclip, IconPlayerStopFilled, IconSparkles, IconTrash, IconX } from "@tabler/icons-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { AiResult, HistoryTurn } from "@/lib/ai/types";
import { useT } from "../i18n";
import { useShell } from "../shell";
import { cx, IconButton } from "../ui";
import { DraftCard } from "./draft-card";

type Attachment = { id: string; file: File; preview: string | null };
type UserMessage = { id: string; role: "user"; text: string; attachments: { name: string; preview: string | null; mime: string }[] };
type AssistantMessage = { id: string; role: "assistant"; result: AiResult | null; error?: string };
type Message = UserMessage | AssistantMessage;

const ACCEPT = "image/*,application/pdf,audio/*";
const SUGGESTIONS = [
  "Ram lai 2 shirt 4000, 1000 diyo baaki udhaaro",
  "Sita didi le 2000 eSewa bata tirin",
  "Bijuli bill 2300",
  "Hari Traders lai 5000 tiryo",
  "Kasle kati tirna baaki cha?",
  "Aaja kati bechiyo?",
];

let counter = 0;
const uid = () => `${Date.now()}-${counter++}`;

function resultText(result: AiResult | null) {
  if (!result) return "";
  if (result.kind === "draft") return `${result.reply} [draft ${result.draft.type}]`;
  return result.reply;
}

export function AiPanel({ aiReady, onClose }: { aiReady: boolean; onClose: () => void }) {
  const t = useT();
  const { ai } = useShell();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [dragging, setDragging] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const handledNonce = useRef(-1);
  const latest = useRef({ text, attachments, messages });
  useEffect(() => {
    latest.current = { text, attachments, messages };
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  function addFiles(files: File[]) {
    const next = files.slice(0, 5).map((file) => ({ id: uid(), file, preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null }));
    setAttachments((current) => [...current, ...next].slice(0, 5));
  }

  async function send(input: string, files: File[]) {
    const trimmed = input.trim();
    if ((!trimmed && files.length === 0) || busy) return;
    const history: HistoryTurn[] = latest.current.messages
      .map((m) => (m.role === "user" ? { role: "user" as const, text: m.text || "(sent a file)" } : { role: "assistant" as const, text: resultText(m.result) }))
      .filter((t) => t.text)
      .slice(-6);
    const userMessage: UserMessage = {
      id: uid(),
      role: "user",
      text: trimmed,
      attachments: files.map((f) => ({ name: f.name, mime: f.type, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null })),
    };
    setMessages((m) => [...m, userMessage]);
    setText("");
    setAttachments([]);
    setBusy(true);
    const form = new FormData();
    form.append("text", trimmed);
    form.append("history", JSON.stringify(history));
    for (const file of files) form.append("files", file, file.name);
    try {
      const response = await fetch("/api/ai", { method: "POST", body: form, signal: AbortSignal.timeout(110_000) });
      const result = (await response.json()) as AiResult;
      setMessages((m) => [...m, { id: uid(), role: "assistant", result }]);
    } catch {
      setMessages((m) => [...m, { id: uid(), role: "assistant", result: { kind: "error", reply: "Network problem. Check your connection and try again." } }]);
    } finally {
      setBusy(false);
      textareaRef.current?.focus();
    }
  }

  // A prompt or files handed over from elsewhere (dashboard box, ⌘K) is sent right away.
  useEffect(() => {
    if (handledNonce.current === ai.nonce) return;
    // Deferred so React's double-run of effects in dev can't send the same prompt twice.
    const timer = setTimeout(() => {
      if (handledNonce.current === ai.nonce) return;
      handledNonce.current = ai.nonce;
      if (ai.prompt || ai.files.length) void send(ai.prompt ?? "", ai.files);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ai.nonce]);

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const type = recorder.mimeType.split(";")[0] || "audio/webm";
        const blob = new Blob(chunks, { type });
        if (blob.size < 1000) return;
        const file = new File([blob], `voice-${Date.now()}.${type.includes("mp4") ? "m4a" : "webm"}`, { type });
        void send(latest.current.text, [...latest.current.attachments.map((a) => a.file), file]);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setMessages((m) => [...m, { id: uid(), role: "assistant", result: { kind: "error", reply: "Microphone is not available. Allow microphone access in your browser." } }]);
    }
  }

  return (
    <div
      className="relative flex h-full min-h-0 flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line-2 px-3">
        <span className="flex size-6 items-center justify-center rounded-full bg-accent-soft text-accent">
          <IconSparkles size={14} />
        </span>
        <span className="flex-1 font-medium">Khata AI</span>
        {messages.length ? (
          <IconButton label="Clear chat" onClick={() => setMessages([])}>
            <IconTrash size={15} />
          </IconButton>
        ) : null}
        <IconButton label="Close AI panel" onClick={onClose}>
          <IconX size={16} />
        </IconButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {!aiReady ? (
          <div className="mb-3 rounded-lg bg-warning-soft p-3 text-[12px] text-warning">
            {t("AI keys are not set. Add GROQ_API_KEY or OPENROUTER_API_KEY to .env.local and restart.")}
          </div>
        ) : null}
        {messages.length === 0 ? (
          <div className="flex flex-col gap-3 pt-2">
            <div>
              <div className="text-[15px] font-semibold">{t("What happened in the shop?")}</div>
              <div className="mt-1 text-fg-3">{t("Type in Nepali or English, speak, or attach a bill photo, payment screenshot, PDF or a page of your old khata notebook. I'll prepare it for you to check and save.")}</div>
            </div>
            <div className="flex flex-col gap-1">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => send(s, [])} className="rounded-md border border-line-2 px-2.5 py-1.5 text-left text-fg-2 hover:bg-hover">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-3">
          {messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="flex flex-col items-end gap-1">
                {message.attachments.length ? (
                  <div className="flex flex-wrap justify-end gap-1">
                    {message.attachments.map((a, i) =>
                      a.preview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={i} src={a.preview} alt={a.name} className="h-20 rounded-md border border-line-2 object-cover" />
                      ) : (
                        <span key={i} className="flex items-center gap-1 rounded-md border border-line-2 px-2 py-1 text-[12px] text-fg-2">
                          {a.mime === "application/pdf" ? <IconFileTypePdf size={14} /> : <IconMicrophone size={14} />}
                          {a.mime.startsWith("audio/") ? t("Voice note") : a.name}
                        </span>
                      ),
                    )}
                  </div>
                ) : null}
                {message.text ? <div className="max-w-[85%] rounded-lg bg-hover px-3 py-2 whitespace-pre-wrap">{message.text}</div> : null}
              </div>
            ) : (
              <AssistantBubble key={message.id} result={message.result} />
            ),
          )}
          {busy ? (
            <div className="flex items-center gap-2 text-fg-3">
              <span className="size-2 animate-pulse rounded-full bg-accent" />
              Reading…
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-line-2 p-2">
        {attachments.length ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {attachments.map((a) => (
              <span key={a.id} className="flex items-center gap-1 rounded-md border border-line-2 py-0.5 pr-0.5 pl-1 text-[12px]">
                {a.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.preview} alt="" className="size-6 rounded object-cover" />
                ) : (
                  <IconFileTypePdf size={14} className="text-fg-3" />
                )}
                <span className="max-w-32 truncate">{a.file.name}</span>
                <button type="button" aria-label={`Remove ${a.file.name}`} className="flex size-5 items-center justify-center rounded text-fg-3 hover:bg-hover" onClick={() => setAttachments((c) => c.filter((x) => x.id !== a.id))}>
                  <IconX size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <div className={cx("flex items-end gap-1 rounded-lg border bg-bg p-1 transition-colors focus-within:border-accent", dragging ? "border-accent" : "border-line-2")}>
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            data-testid="ai-file-input"
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <IconButton label="Attach photo, PDF or audio" onClick={() => fileInput.current?.click()}>
            <IconPaperclip size={17} />
          </IconButton>
          <textarea
            ref={textareaRef}
            aria-label="Message Khata AI"
            rows={1}
            value={text}
            placeholder={recording ? t("Listening… tap stop when done") : t("Type, paste a screenshot, or attach a bill…")}
            onChange={(e) => {
              setText(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
            }}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files);
              if (files.length) {
                e.preventDefault();
                addFiles(files);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send(text, attachments.map((a) => a.file));
              }
            }}
            className="max-h-40 min-h-7 flex-1 resize-none bg-transparent px-1 py-1 text-[13px] outline-none placeholder:text-fg-4"
          />
          <IconButton label={recording ? "Stop recording" : "Record voice note"} onClick={toggleRecording} className={recording ? "text-danger" : ""}>
            {recording ? <IconPlayerStopFilled size={16} /> : <IconMicrophone size={17} />}
          </IconButton>
          <button
            type="button"
            aria-label="Send"
            disabled={busy || (!text.trim() && attachments.length === 0)}
            onClick={() => send(text, attachments.map((a) => a.file))}
            className="flex size-7 items-center justify-center rounded-md bg-accent text-white transition-opacity disabled:opacity-30"
          >
            <IconArrowUp size={16} />
          </button>
        </div>
        <div className="mt-1 px-1 text-[11px] text-fg-4">{t("AI drafts are never saved until you press Save.")}</div>
      </div>
      {dragging ? <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-accent-soft/60 font-medium text-accent">Drop files to attach</div> : null}
    </div>
  );
}

function AssistantBubble({ result }: { result: AiResult | null }) {
  if (!result) return null;
  return (
    <div className="flex flex-col gap-2">
      {result.transcript ? <div className="text-[12px] text-fg-3 italic">Heard: “{result.transcript}”</div> : null}
      {result.kind === "error" ? (
        <div className="rounded-lg bg-danger-soft px-3 py-2 text-danger" role="alert">
          {result.reply}
        </div>
      ) : (
        <div className="whitespace-pre-wrap text-fg">{result.reply}</div>
      )}
      {result.kind === "draft" ? <DraftCard initial={result.draft} fileId={result.fileId} warnings={result.warnings} /> : null}
      {result.kind === "answer" && result.table ? (
        <div className="overflow-hidden rounded-lg border border-line-2">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr>
                {result.table.columns.map((c, i) => (
                  <th key={i} className={cx("border-b border-line-2 bg-bg-2 px-2 py-1.5 font-medium text-fg-3", i > 0 && "text-right")}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.table.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td key={i} className={cx("border-b border-line px-2 py-1.5 last:border-b-0", i > 0 && "tabular text-right")}>
                      {i === 0 && result.table?.links?.[r] ? (
                        <Link href={result.table.links[r]!} className="text-accent hover:underline">
                          {cell}
                        </Link>
                      ) : (
                        cell
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {result.kind === "answer" && result.actions?.length ? (
        <div className="flex flex-wrap gap-1.5">
          {result.actions.map((a) =>
            a.external ? (
              <a key={a.href} href={a.href} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1 rounded-md border border-line-2 px-2 text-[12px] text-fg-2 hover:bg-hover">
                {a.label} <IconExternalLink size={12} />
              </a>
            ) : (
              <Link key={a.href} href={a.href} className="inline-flex h-7 items-center rounded-md border border-line-2 px-2 text-[12px] text-fg-2 hover:bg-hover">
                {a.label}
              </Link>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}
