"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

// A Link that waits for a sign of intent (hover, keyboard focus or the start
// of a tap) before prefetching. Plain <Link> prefetches every static route as
// soon as it scrolls into view, so a listing of hundreds of event cards made
// hundreds of CDN requests per visitor, most for pages never opened. The nav
// and footer did the same on every page view (each prefetch is several
// requests, one per route segment), so use this for every internal link.
// Plain next/link should only be imported here.
export default function IntentPrefetchLink({
  onMouseEnter,
  onFocus,
  onTouchStart,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [active, setActive] = useState(false);
  return (
    <Link
      {...props}
      prefetch={active ? null : false}
      onMouseEnter={(e) => {
        setActive(true);
        onMouseEnter?.(e);
      }}
      onFocus={(e) => {
        setActive(true);
        onFocus?.(e);
      }}
      onTouchStart={(e) => {
        setActive(true);
        onTouchStart?.(e);
      }}
    />
  );
}
