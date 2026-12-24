import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/tokens.css";
import "./design/ui.css";
import "./design/app.css";
import "./design/window.css";
import { App } from "./App.tsx";
import { Opening } from "./design/Opening.tsx";
import { WindowButtons } from "./design/WindowButtons.tsx";
import { keepPreferences } from "./preferences.ts";
import { Tray } from "./Tray.tsx";

keepPreferences();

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
