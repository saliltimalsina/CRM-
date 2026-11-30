import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 p-6 text-center">
      <div className="text-[16px] font-semibold">Page not found</div>
      <p className="text-fg-3">This record may have been removed.</p>
      <Link href="/" className="mt-2 text-accent hover:underline">
        Back to dashboard
      </Link>
    </main>
  );
}
