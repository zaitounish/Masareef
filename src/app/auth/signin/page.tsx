import { devSignInEnabled } from "@/lib/auth";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  const { callbackUrl } = await searchParams;
  return (
    <SignInForm
      dev={devSignInEnabled()}
      destination={typeof callbackUrl === "string" ? callbackUrl : "/"}
    />
  );
}
