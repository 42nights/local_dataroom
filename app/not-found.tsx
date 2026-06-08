import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center px-6 bg-background text-foreground">
      <div className="max-w-md w-full text-center">
        <div className="font-serif text-5xl tracking-tight text-primary">404</div>
        <div className="font-serif text-2xl tracking-tight mt-2">
          Page not found
        </div>
        <p className="text-sm text-muted-foreground mt-3">
          That page doesn&rsquo;t exist. Let&rsquo;s get you back to the data room.
        </p>
        <Link
          href="/sources"
          className="inline-flex items-center justify-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 px-4 py-2 text-sm font-medium mt-8 transition-colors"
        >
          Back to sources
        </Link>
      </div>
    </div>
  );
}
