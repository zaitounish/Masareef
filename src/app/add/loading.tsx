import "../skeleton.css"

export default function AddLoading() {
  return (
    <main className="flex-1 flex flex-col items-center justify-center p-container-padding w-full relative pb-28 gap-12 z-10">
      {/* Status pill skeleton */}
      <div className="h-9 skeleton w-48 rounded-full"></div>

      {/* Instruction text */}
      <div className="skeleton h-16 w-64 rounded-lg"></div>

      {/* Mic button skeleton */}
      <div className="skeleton w-40 h-40 rounded-full"></div>

      {/* Preview area */}
      <div className="skeleton w-full max-w-[300px] h-20 rounded-xl"></div>

      <div className="flex-1"></div>

      {/* Switch button */}
      <div className="skeleton h-12 w-64 rounded-full"></div>
    </main>
  )
}