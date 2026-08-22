import "../skeleton.css"

export default function SettingsLoading() {
  return (
    <main className="flex-1 px-container-padding pt-md pb-[100px] flex flex-col gap-xl relative z-10 w-full">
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