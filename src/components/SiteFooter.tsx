import Link from "@/components/IntentPrefetchLink";

// Site-wide footer used on every page. Kept simple and identical across
// routes so the bottom of every page reads the same.
export default function SiteFooter() {
  return (
    <footer className="border-t border-rule mt-10 px-6 py-6">
      <div className="mx-auto max-w-5xl text-xs text-muted flex flex-col sm:flex-row items-center justify-between gap-2">
        <span>What&rsquo;s On SLO</span>
        <span className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <Link
            href="/about"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            About
          </Link>
          <Link
            href="/"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            Events
          </Link>
          <Link
            href="/this-weekend"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            This weekend
          </Link>
          <Link
            href="/towns"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            Towns
          </Link>
          <Link
            href="/visiting-slo"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            Visiting SLO
          </Link>
          <Link
            href="/hiking"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            Hiking
          </Link>
          <Link
            href="/submit"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            Submit your event
          </Link>
          <Link
            href="/for-venues"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            For venues
          </Link>
          <Link
            href="/comments"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            Contact
          </Link>
          <Link
            href="/subscribe"
            className="underline decoration-dotted underline-offset-2 hover:text-accent"
          >
            Subscribe
          </Link>
        </span>
      </div>
    </footer>
  );
}
