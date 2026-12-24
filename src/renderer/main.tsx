import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/tokens.css";
import "./design/ui.css";
import "./design/app.css";
import "./design/window.css";
import { speak } from "../core/text.ts";
import { appState, onAppState } from "./bridge.ts";
import { keepPreferences } from "./preferences.ts";

keepPreferences();

// The words come first: the modules of the screens already use them while they load.
const { language } = appState();
await speak(language).catch(() => undefined);
document.documentElement.lang = language;
onAppState(() => {
  if (appState().language !== language) location.reload();
});
const [{ App }, { Opening }, { WindowButtons }, { Tray }] = await Promise.all([
  import("./App.tsx"),
  import("./design/Opening.tsx"),
  import("./design/WindowButtons.tsx"),
  import("./Tray.tsx"),
]);

const root = document.getElementById("root");
if (!root) throw new Error("Element #root missing in index.html");
createRoot(root).render(
  <StrictMode>
    {location.search === "?tray" ? (
      <Tray />
    ) : location.search === "?opening" ? (
      <Opening />
    ) : (
      <>
        <App />
        <WindowButtons />
      </>
    )}
  </StrictMode>,
);
