import Link from "next/link";
import { readAppearance } from "@/lib/appearance";

export default async function NotFound() {
  const { language } = await readAppearance();
  const ar = language === "ar-eg";
  return (
    <main className="page page-narrow">
      <div className="ledger-sheet stack">
        <h1>{ar ? "الصفحة مش موجودة" : "Page not found"}</h1>
        <p className="quiet">
          {ar
            ? "الرابط ده مش متاح في مصاريف. ارجع لصفحة اليوم أو التاريخ."
            : "That address is not in Masareef. Head back to Today or History."}
        </p>
        <div className="row-actions">
          <Link className="btn btn-primary" href="/">
            {ar ? "ارجع لليوم" : "Back to Today"}
          </Link>
          <Link className="btn" href="/history">
            {ar ? "افتح السجل" : "Open History"}
          </Link>
        </div>
      </div>
    </main>
  );
}
