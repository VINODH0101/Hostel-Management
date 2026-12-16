import { AuthPortal } from "@/components/auth/auth-portal";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const params = await searchParams;
  const showDemo =
    process.env.NODE_ENV !== "production" ||
    process.env.ENABLE_DEMO_LOGIN === "true";

  return (
    <AuthPortal
      initialTab={params.tab === "signup" ? "signup" : "signin"}
      showDemo={showDemo}
    />
  );
}
