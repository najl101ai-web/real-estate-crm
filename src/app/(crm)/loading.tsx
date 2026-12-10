export default function CrmLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading CRM data">
      <div className="space-y-2 border-b border-slate-200/80 pb-4">
        <div className="h-7 w-56 animate-pulse rounded-lg bg-slate-200/80" />
        <div className="h-4 w-80 animate-pulse rounded-md bg-slate-200/60" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className="h-28 animate-pulse rounded-xl border border-slate-200/80 bg-white"
          />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-xl border border-slate-200/80 bg-white" />
    </div>
  );
}
