import { useEffect, useState } from "react";
import { t } from "../../core/text.ts";
import { bridge } from "../bridge.ts";
import { Icon } from "./icons.tsx";

/** Windows makes a maximized window at least as large as the free part of the screen. */
const fillsScreen = (): boolean => outerWidth >= screen.availWidth && outerHeight >= screen.availHeight;

/** Minimize, maximize and close, over every screen of the app. */
export function WindowButtons() {
  const [isLarge, setLarge] = useState(fillsScreen);
  useEffect(() => {
    const update = (): void => setLarge(fillsScreen());
    addEventListener("resize", update);
    return () => removeEventListener("resize", update);
  }, []);
  const buttons = [
    { step: "minimize", icon: "minimize", label: t("Minimize") },
    { step: "maximize", icon: isLarge ? "restore" : "maximize", label: isLarge ? t("Restore") : t("Maximize") },
    { step: "close", icon: "shut", label: t("Close") },
  ] as const;
  return (
    <div className="window-buttons">
      {buttons.map(({ step, icon, label }) => (
        <button
          key={step}
          type="button"
          className={step}
          aria-label={label}
          title={label}
          onClick={() => void bridge.act({ type: "window", step })}
        >
          <Icon name={icon} size={16} />
        </button>
      ))}
    </div>
  );
}
