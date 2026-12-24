import { useEffect, useState } from "react";
import { Mask, Wordmark } from "./icons.tsx";
import "./opening.css";

const SEEN = "opened";

/** The mask puts itself together, opens its eyes and lets the player in. Once per window, and any key or click ends it. */
export function Opening() {
  const [isOpen, setOpen] = useState(
    () =>
      !sessionStorage.getItem(SEEN) &&
      document.documentElement.dataset.calm === undefined &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    sessionStorage.setItem(SEEN, "yes");
    if (!isOpen) return;
    const end = (): void => setOpen(false);
    addEventListener("keydown", end);
    addEventListener("pointerdown", end);
    return () => {
      removeEventListener("keydown", end);
      removeEventListener("pointerdown", end);
    };
  }, [isOpen]);
  if (!isOpen) return null;
  return (
    <div
      className="opening"
      aria-hidden
      onAnimationEnd={({ target, currentTarget }) => target === currentTarget && setOpen(false)}
    >
      <div className="opening-mask">
        <Mask />
      </div>
      <div className="opening-name">
        <Wordmark height={54} />
      </div>
    </div>
  );
}
