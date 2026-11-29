import { getServerSession } from "next-auth";
import { getAuthOptions } from "@/lib/auth";

/**
 * Wrapper around getServerSession for the app's auth options.
 * Use this to get the session in server components and API routes.
 */
export async function auth() {
  return getServerSession(getAuthOptions());
}

/**
 * Returns the authenticated user's id, or null if not signed in.
 * Use this to gate API routes and server actions.
 */
export async function getUserId(): Promise<string | null> {
  return (await auth())?.user?.id ?? null;
}

export async function requireUserId() {
  const id = await getUserId();
  if (!id) throw new Error("Unauthorized");
  return id;
}
