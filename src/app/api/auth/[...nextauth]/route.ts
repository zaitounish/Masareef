import NextAuth from "next-auth";
import { getAuthOptions } from "@/lib/auth";
const { GET, POST } = NextAuth(getAuthOptions());
export { GET, POST };