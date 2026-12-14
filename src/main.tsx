import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "@fontsource/lato/400.css";
import "@fontsource/lato/400-italic.css";
import "@fontsource/lato/700.css";
import "@fontsource/lato/900.css";
import "./theme.css";
import { applyTheme, firstPaintTheme } from "./theme";

applyTheme(firstPaintTheme()); // before the first paint, so the page never flashes the wrong colours

const start = () =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

// `npm run demo`: run on made-up data with no backend (the branch is removed from production builds).
if (import.meta.env.MODE === "demo") void import("./demo").then((d) => { d.installDemo(); start(); });
else start();
