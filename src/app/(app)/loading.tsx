export default function Loading() {
  return (
    <div className="flex flex-col gap-3 p-6" aria-busy="true" aria-label="Loading">
      <div className="h-6 w-48 animate-pulse rounded bg-hover" />
      <div className="h-24 animate-pulse rounded-lg bg-hover" />
      <div className="h-64 animate-pulse rounded-lg bg-hover" />
    </div>
  );
}
