import { Link } from "react-router-dom";
import { cn } from "@/lib/cn";
import { MAKER } from "@/content/seoCatalog";

/*
  "Powered by Varkių Entertainment" credit, the way into AFilm. Geist, -4%
  tracking, 14px, white at 80% opacity, smoothly brightening to 100% on hover.
  Desktop: bottom-left. Mobile: centered near the bottom at bottom-[38px] —
  a tight ~24px gap above the Unsplash attribution so the two 14px credits read
  as one small block. z-0 keeps both credits behind the content boxes
  (<main> is z-10) while still sitting above the full-bleed background photo.
*/
export function PoweredBy({ corner = true }) {
  return (
    <Link
      to="/movie"
      style={{ fontFamily: "'Geist', system-ui, sans-serif", letterSpacing: "-0.04em" }}
      className={cn("fixed bottom-[38px] left-1/2 z-0 -translate-x-1/2 whitespace-nowrap text-[14px] text-white opacity-80 transition-opacity duration-200 hover:opacity-100 before:absolute before:-inset-x-2 before:-top-[14px] before:bottom-0", corner && "short:bottom-4 short:left-4 short:translate-x-0 lg:bottom-4 lg:left-4 lg:translate-x-0")}
    >
      © 2026 Powered by <span className="underline">{MAKER}</span>
    </Link>
  );
}
