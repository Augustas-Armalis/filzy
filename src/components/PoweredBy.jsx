/*
  "Powered by Varkių Entertainment" credit. Geist, -4% tracking, 14px, white at
  80% opacity.
  Desktop: bottom-left. Mobile: centered near the bottom at bottom-[38px] —
  a tight ~24px gap above the Unsplash attribution so the two 14px credits read
  as one small block. z-0 keeps both credits behind the content boxes
  (<main> is z-10) while still sitting above the full-bleed background photo.
*/
export function PoweredBy() {
  return (
    <p
      style={{ fontFamily: "'Geist', system-ui, sans-serif", letterSpacing: "-0.04em" }}
      className="fixed bottom-[38px] left-1/2 z-0 -translate-x-1/2 whitespace-nowrap text-[14px] text-white opacity-80 lg:bottom-4 lg:left-4 lg:translate-x-0"
    >
      Powered by Varkių Entertainment
    </p>
  );
}
