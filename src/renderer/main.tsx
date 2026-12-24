import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/tokens.css";
import "./design/ui.css";
import "./design/app.css";
import "./design/window.css";
import { App } from "./App.tsx";
import { Opening } from "./design/Opening.tsx";
import { WindowButtons } from "./design/WindowButtons.tsx";
import { applyPreferences } from "./preferences.ts";
import { Tray } from "./Tray.tsx";

applyPreferences();
// The app stays open for days: the season can end meanwhile.
addEventListener("focus", applyPreferences);

const root = document.getElementById("root");
if (!root) throw new Error("Element #root missing in index.html");
createRoot(root).render(
  <StrictMode>
    {location.search === "?tray" ? (
      <Tray />
    ) : (
      <>
        <App />
        <Opening />
        <WindowButtons />
      </>
    )}
  </StrictMode>,
);
