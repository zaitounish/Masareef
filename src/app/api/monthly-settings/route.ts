import { getMonthlySettings, upsertMonthlySettings } from "@/lib/actions";
import { assertSameOrigin, financialResponse, readJsonBody } from "@/lib/finance-http";
export const runtime = "nodejs";
export async function GET(req: Request) {
  return financialResponse(async () => {
    const month = new URL(req.url).searchParams.get("month");
    return month
      ? getMonthlySettings(month)
      : { settings: await getMonthlySettings() };
  });
}
export async function POST(req: Request) {
  return financialResponse(async () => {
    assertSameOrigin(req);
    return upsertMonthlySettings(
      await readJsonBody<Parameters<typeof upsertMonthlySettings>[0]>(req),
    );
  });
}
