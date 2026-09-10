import "../skeleton.css"

export default function SettingsLoading() {
  return (
    <main className="flex-1 w-full max-w-2xl mx-auto flex flex-col gap-4 px-4 pt-20 pb-32 animate-pulse">
      {/* Title skeleton */}
      <div className="flex flex-col gap-1">
        <div className="skeleton h-7 w-32"></div>
        <div className="skeleton h-4 w-48 mt-1"></div>
      </div>

      {/* Monthly Setup card */}
      <div className="skeleton rounded-xl p-6 h-80"></div>

      {/* Savings Goals card */}
      <div className="skeleton rounded-xl p-6 h-64"></div>
    </main>
  )
}