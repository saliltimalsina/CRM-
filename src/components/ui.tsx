import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export { clsx as cx };

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 select-none";
const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover",
  secondary: "border border-line-2 bg-bg text-fg-2 hover:bg-hover",
  ghost: "text-fg-2 hover:bg-hover",
  danger: "border border-line-2 bg-bg text-danger hover:bg-danger-soft",
};
// Fingers on cheap phones need bigger targets than a mouse; desktop keeps the dense look.
const buttonSizes = { sm: "h-6 px-2 text-[12px] pointer-coarse:h-8", md: "h-8 px-3 text-[13px] pointer-coarse:h-10", lg: "h-10 px-4 text-[14px] pointer-coarse:h-11" };

export function buttonClass(variant: ButtonVariant = "secondary", size: keyof typeof buttonSizes = "md", extra?: string) {
  return clsx(buttonBase, buttonVariants[variant], buttonSizes[size], extra);
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: ButtonVariant; size?: keyof typeof buttonSizes }) {
  return <button type="button" className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: keyof typeof buttonSizes }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

export function IconButton({ className, label, ...props }: ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx("inline-flex size-7 items-center justify-center rounded-md text-fg-3 transition-colors hover:bg-hover hover:text-fg-2 pointer-coarse:size-9", className)}
      {...props}
    />
  );
}

// 16px text on touch screens also stops phones zooming into the field.
export const inputClass =
  "h-8 w-full rounded-md border border-line-2 bg-bg px-2.5 text-[13px] text-fg placeholder:text-fg-4 outline-none transition-colors focus:border-accent disabled:opacity-60 pointer-coarse:h-10 pointer-coarse:text-[16px]";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={clsx(inputClass, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={clsx(inputClass, "h-auto min-h-16 py-1.5", className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={clsx(inputClass, "pr-7", className)} {...props} />;
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("flex flex-col gap-1", className)}>
      <span className="text-[12px] font-medium text-fg-2">{label}</span>
      {children}
      {error ? <span className="text-[12px] text-danger">{error}</span> : hint ? <span className="text-[12px] text-fg-3">{hint}</span> : null}
    </label>
  );
}

type Tone = "gray" | "green" | "orange" | "red" | "blue" | "purple";
const tones: Record<Tone, string> = {
  gray: "bg-hover text-fg-2",
  green: "bg-success-soft text-success",
  orange: "bg-warning-soft text-warning",
  red: "bg-danger-soft text-danger",
  blue: "bg-accent-soft text-accent",
  purple: "bg-[#f3eefe] text-[#7c4ddb] dark:bg-[#251a3d] dark:text-[#b69bff]",
};

export function Tag({ tone = "gray", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={clsx("inline-flex h-5 items-center gap-1 rounded px-1.5 text-[12px] font-medium whitespace-nowrap", tones[tone], className)}>{children}</span>;
}

export function StatusDot({ tone = "gray" }: { tone?: Tone }) {
  const color = { gray: "bg-fg-4", green: "bg-success", orange: "bg-warning", red: "bg-danger", blue: "bg-accent", purple: "bg-[#7c4ddb]" }[tone];
  return <span className={clsx("inline-block size-1.5 rounded-full", color)} />;
}

const avatarColors = ["#e8f0fe:#1961ed", "#fdeee8:#c2410c", "#e9f6ef:#18794e", "#f3eefe:#7c4ddb", "#fff4e5:#ad5700", "#feebec:#c62a2f", "#e6f6f8:#0e7c86"];

export function Avatar({ name, size = 20, square = false }: { name: string; size?: number; square?: boolean }) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  const [bg, fg] = avatarColors[Math.abs(hash) % avatarColors.length].split(":");
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span
      aria-hidden
      className={clsx("inline-flex shrink-0 items-center justify-center font-semibold", square ? "rounded" : "rounded-full")}
      style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.max(10, size * 0.5) }}
    >
      {initial}
    </span>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx("rounded-lg border border-line-2 bg-bg", className)}>{children}</div>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between">
      <h2 className="text-[11px] font-semibold tracking-wide text-fg-3 uppercase">{children}</h2>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
      {icon ? <div className="mb-1 text-fg-4">{icon}</div> : null}
      <div className="text-[14px] font-semibold text-fg">{title}</div>
      {description ? <div className="max-w-sm text-fg-3">{description}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "danger" | "success" }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-4 py-3">
      <span className="text-[12px] text-fg-3">{label}</span>
      <span className={clsx("tabular truncate text-[20px] font-semibold", tone === "danger" ? "text-danger" : tone === "success" ? "text-success" : "text-fg")}>{value}</span>
      {hint ? <span className="truncate text-[12px] text-fg-3">{hint}</span> : null}
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("overflow-x-auto", className)}>
      <table className="w-full border-separate border-spacing-0 text-left">{children}</table>
    </div>
  );
}

export function Th({ children, className, align }: { children?: ReactNode; className?: string; align?: "right" | "left" }) {
  return (
    <th
      className={clsx(
        "sticky top-0 z-[1] h-8 border-b border-line-2 bg-bg px-3 text-[12px] font-medium whitespace-nowrap text-fg-3",
        align === "right" && "text-right",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({ children, className, align }: { children?: ReactNode; className?: string; align?: "right" | "left" }) {
  return <td className={clsx("h-9 border-b border-line px-3 whitespace-nowrap", align === "right" && "tabular text-right", className)}>{children}</td>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded border border-line-2 px-1 font-sans text-[10px] text-fg-3">{children}</kbd>;
}

export function Tabs({ items, active }: { items: { key: string; label: ReactNode; href: string; count?: number }[]; active: string }) {
  return (
    <nav className="flex h-10 items-end gap-4 overflow-x-auto overflow-y-hidden border-b border-line-2 px-4 [scrollbar-width:none]">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          className={clsx(
            "-mb-px flex h-9 shrink-0 items-center gap-1.5 border-b px-0.5 text-[13px] whitespace-nowrap transition-colors",
            item.key === active ? "border-fg font-medium text-fg" : "border-transparent text-fg-3 hover:text-fg-2",
          )}
        >
          {item.label}
          {item.count !== undefined ? <span className="rounded bg-hover px-1 text-[11px] text-fg-3">{item.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
