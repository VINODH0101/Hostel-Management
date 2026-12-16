import Link from "next/link";
import { Lock } from "lucide-react";
import { QuickDemoLauncher } from "@/components/auth/quick-demo-launcher";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default function LiveDemoPage() {
  const showDemo =
    process.env.NODE_ENV !== "production" ||
    process.env.ENABLE_DEMO_LOGIN === "true";

  if (!showDemo) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="w-full max-w-md shadow-md">
          <CardHeader>
            <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-1">
              <Lock className="h-5 w-5" />
            </div>
            <CardTitle>Live Demo Sandbox Disabled</CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              This production environment does not expose shared demo accounts.
              Please sign in with your workspace credentials or register a new
              organization.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button asChild className="flex-1">
              <Link href="/login">Sign In</Link>
            </Button>
            <Button asChild variant="outline" className="flex-1">
              <Link href="/register">Create Organization</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <QuickDemoLauncher />;
}
