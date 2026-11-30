"use client";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 p-16 text-center">
      <div className="text-[15px] font-semibold">Something went wrong</div>
      <p className="text-fg-3">Your data is safe. Try again.</p>
      <button type="button" onClick={reset} className="mt-2 rounded-md border border-line-2 px-3 py-1.5 hover:bg-hover">
        Try again
      </button>
    </div>
  );
}
