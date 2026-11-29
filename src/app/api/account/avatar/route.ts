import { getUserId } from "@/lib/session";
import { prisma } from "@/lib/prisma";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

export async function GET() {
  const id = await getUserId();
  if (!id) return new Response(null, { status: 401, headers: privateHeaders });
  try {
    const row = await prisma.user.findUnique({
      where: { id },
      select: { avatarData: true, avatarMime: true, image: true },
    });
    if (row?.avatarData && row.avatarMime === "image/webp") {
      return new Response(new Uint8Array(row.avatarData), {
        headers: { ...privateHeaders, "Content-Type": row.avatarMime },
      });
    }
    const legacy = row?.image?.match(
      /^data:(image\/(?:jpeg|png|webp));base64,([\w+/=]+)$/,
    );
    if (legacy && legacy[2].length <= 2_800_000) {
      return new Response(new Uint8Array(Buffer.from(legacy[2], "base64")), {
        headers: { ...privateHeaders, "Content-Type": legacy[1] },
      });
    }
    return new Response(null, { status: 404, headers: privateHeaders });
  } catch (err) {
    console.error("[avatar-error]", err instanceof Error ? err.name : "unknown");
    return new Response(null, { status: 500, headers: privateHeaders });
  }
}
