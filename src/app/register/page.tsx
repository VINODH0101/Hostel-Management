import { AuthPortal } from "@/components/auth/auth-portal";

export const dynamic = "force-dynamic";

export default function RegisterPage() {
  const showDemo =
    process.env.NODE_ENV !== "production" ||
    process.env.ENABLE_DEMO_LOGIN === "true";

  return <AuthPortal initialTab="signup" showDemo={showDemo} />;
}
