import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { getAuthOptions } from "@/lib/auth";

function handler(
  req: NextRequest,
  context: { params: Promise<{ nextauth: string[] }> },
) {
  return NextAuth(req, context, getAuthOptions());
}
export { handler as GET, handler as POST };
