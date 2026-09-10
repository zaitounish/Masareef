import "./skeleton.css"

export default function DashboardLoading() {
  return (
    <main className="flex-1 w-full max-w-2xl mx-auto flex flex-col gap-4 px-4 pt-20 pb-32 animate-pulse">
      {/* Month selector skeleton */}
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-1">
          <div className="skeleton h-7 w-40"></div>
          <div className="skeleton h-4 w-32 mt-1"></div>
        </div>
        <div className="skeleton h-9 w-36 rounded-lg"></div>
      </div>

      {/* Summary Dashboard skeleton */}
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2 skeleton h-32 rounded-xl"></div>
        <div className="skeleton h-32 rounded-xl"></div>
        <div className="skeleton h-32 rounded-xl"></div>
      </div>

      {/* Category Breakdown skeleton */}
      <div className="skeleton rounded-xl p-6 h-48"></div>

      {/* Savings Goals skeleton */}
      <div className="skeleton rounded-xl p-6 h-40"></div>

      {/* Budget Pacing skeleton */}
      <div className="skeleton rounded-xl p-6 h-56"></div>

      {/* Daily Trends skeleton */}
      <div className="skeleton rounded-xl p-6 h-56"></div>
    </main>
  )
}