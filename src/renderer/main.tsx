import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/tokens.css";
import "./design/ui.css";
import "./design/app.css";
import { App } from "./App.tsx";
import { applyPreferences } from "./preferences.ts";

applyPreferences();

const root = document.getElementById("root");
if (!root) throw new Error("Element #root missing in index.html");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
