import { useEffect, useState } from "react";
import { describe } from "@/pages/movie/Extras";

// What each trailer is called, asked for only when somebody gets to see it.
export function useNames(trailers) {
  const [names, setNames] = useState([]);
  const ids = trailers.map(({ id }) => id).join();
  useEffect(() => {
    if (!ids) return undefined;
    const control = new AbortController();
    Promise.all(trailers.map((trailer) => describe(trailer, control.signal))).then((all) => { if (!control.signal.aborted) setNames(all.map((item) => item?.title)); });
    return () => control.abort();
  }, [ids]);
  return names;
}
