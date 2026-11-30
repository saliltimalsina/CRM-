export function Brand({ subtitle }: { subtitle: string }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-[16px] font-bold text-white">K</span>
      <div>
        <div className="text-[16px] font-semibold">Khata</div>
        <div className="text-fg-3">{subtitle}</div>
      </div>
    </div>
  );
}
