"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[app] render error:", error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center px-6 bg-background text-foreground">
      <div className="max-w-md w-full text-center">
        <div className="font-serif text-3xl tracking-tight">
          Something went wrong
        </div>
        <p className="text-sm text-muted-foreground mt-3">
          We hit an unexpected error loading this page. Try again, or head back
          to your sources.
        </p>
        <div className="flex items-center justify-center gap-3 mt-8">
          <Button variant="primary" onClick={() => reset()}>
            Try again
          </Button>
          <Button variant="outline" onClick={() => (window.location.href = "/sources")}>
            Back to sources
          </Button>
        </div>
      </div>
    </div>
  );
}
