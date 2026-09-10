import "../skeleton.css"

export default function HistoryLoading() {
  return (
    <main className="flex-1 w-full max-w-2xl mx-auto flex flex-col gap-4 px-4 pt-20 pb-32 animate-pulse">
      {/* Title skeleton */}
      <div className="flex flex-col gap-1">
        <div className="skeleton h-7 w-32"></div>
        <div className="skeleton h-4 w-48 mt-1"></div>
      </div>

      {/* Month selector + filter chips */}
      <div className="flex flex-col gap-3">
        <div className="skeleton h-9 w-36 rounded-lg"></div>
        <div className="flex gap-3">
          {[1,2,3,4,5,6,7].map(i => (
            <div key={i} className="skeleton h-9 w-20 rounded-full flex-shrink-0"></div>
          ))}
        </div>
      </div>

      {/* Transaction list skeleton */}
      <div className="flex flex-col gap-3">
        {[1,2,3,4,5].map(i => (
          <div key={i} className="skeleton h-20 rounded-lg"></div>
        ))}
      </div>
    </main>
  )
}