import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "@/App.jsx";
import { tv } from "@/lib/tv";
import "@/index.css";

if (tv) import("@/lib/remote").then(({ startRemote }) => startRemote()).catch(() => {});

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
