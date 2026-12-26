import { lazy, Suspense, useEffect, useRef } from "react";
import { MotionConfig, motion } from "framer-motion";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Shell } from "@/components/Shell";
import { EASE_OUT } from "@/lib/motion";
import { clearChunkRefreshQuery, importWithRefresh } from "@/lib/chunkImport";
import Home from "@/pages/Home";
import ReceivePage from "@/pages/ReceivePage";
import DropReceivePage from "@/pages/DropReceivePage";
import PoolPage from "@/pages/PoolPage";
import NotFound from "@/pages/NotFound";

const Convert = lazy(() => importWithRefresh(() => import("@/pages/Convert")));
const Compress = lazy(() => importWithRefresh(() => import("@/pages/Compress")));
const Extract = lazy(() => importWithRefresh(() => import("@/pages/Extract")));
const Blog = lazy(() => importWithRefresh(() => import("@/pages/Blog")));
const Guide = lazy(() => importWithRefresh(() => import("@/pages/Guide")));
const Movie = lazy(() => importWithRefresh(() => import("@/pages/Movie")));
const MovieAdmin = lazy(() => importWithRefresh(() => import("@/pages/MovieAdmin")));

const ENTER = { opacity: 0, y: 8 };
const REST = { opacity: 1, y: 0 };

function AnimatedRoutes() {
  const location = useLocation();
  const landed = useRef(false);
  useEffect(() => { landed.current = true; }, []);
  // One key per tool, so switching intents or presets inside a tool keeps it mounted.
  const section = location.pathname.split("/")[1].replace(/^send$/, "");
  // AFilm runs its own transitions and relies on fixed positioning.
  const animated = landed.current && section !== "movie";

  // Chat apps glue dots, brackets and line breaks onto links.
  const shared = location.pathname.match(/^\/[sdp]\/[\w-]+/)?.[0];
  if (shared && shared !== location.pathname) return <Navigate to={shared + location.search + location.hash} replace />;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <motion.div
        key={section}
        initial={animated ? ENTER : false}
        animate={REST}
        transition={{ duration: 0.34, ease: EASE_OUT }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <Suspense fallback={<div className="flex flex-1" />}>
          <Routes location={location}>
            <Route path="/" element={<Home />} />
            <Route path="/send/:intent" element={<Home />} />
            <Route path="/s/:id" element={<ReceivePage />} />
            <Route path="/d/:transferId" element={<DropReceivePage />} />
            <Route path="/p/:poolId" element={<PoolPage />} />
            <Route path="/convert" element={<Convert />} />
            <Route path="/convert/:pair" element={<Convert />} />
            <Route path="/compress" element={<Compress />} />
            <Route path="/compress/:preset" element={<Compress />} />
            <Route path="/extract" element={<Extract />} />
            <Route path="/extract/:preset" element={<Extract />} />
            <Route path="/blog" element={<Blog />} />
            <Route path="/blog/:slug" element={<Guide />} />
            <Route path="/movie/:film?" element={<Movie />} />
            <Route path="/movie/admin" element={<MovieAdmin />} />
            <Route path="/not-found" element={<NotFound />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </motion.div>
    </div>
  );
}

/* Persistent shell + clean URL routing with animated page and photo changes. */
export default function App() {
  useEffect(() => clearChunkRefreshQuery(), []);

  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <Shell>
          <AnimatedRoutes />
        </Shell>
      </BrowserRouter>
    </MotionConfig>
  );
}
