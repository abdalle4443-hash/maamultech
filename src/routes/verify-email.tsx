import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { verifyEmail } from "@/lib/backend";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/verify-email")({
  head: () => pageHead("Verify email", "Verify your MaamulTech School Hub email address."),
  component: VerifyEmailPage,
});

function VerifyEmailPage() {
  const [status, setStatus] = useState<"working" | "success" | "error">("working");
  const [message, setMessage] = useState("Verifying your email address…");
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    if (!token) {
      setStatus("error");
      setMessage("Verification token is missing.");
      return;
    }
    void verifyEmail(token)
      .then(() => {
        setStatus("success");
        setMessage("Your email is verified. You can now sign in after your school is approved.");
      })
      .catch((error: unknown) => {
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "Could not verify this email.");
      });
  }, []);
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <section className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-6 text-center shadow-card">
        {status === "success" ? (
          <CheckCircle2 className="mx-auto size-10 text-success" />
        ) : status === "error" ? (
          <XCircle className="mx-auto size-10 text-destructive" />
        ) : (
          <div className="mx-auto size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        )}
        <h1 className="text-xl font-bold">
          {status === "success"
            ? "Email verified"
            : status === "error"
              ? "Verification failed"
              : "Please wait"}
        </h1>
        <p className="text-sm text-muted-foreground">{message}</p>
        <Button asChild className="w-full">
          <Link to="/">Return to MaamulTech sign in</Link>
        </Button>
      </section>
    </main>
  );
}
