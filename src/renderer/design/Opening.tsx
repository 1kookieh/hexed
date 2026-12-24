import { t } from "../../core/text.ts";
import { useAction, useAppState } from "../bridge.ts";
import { Mask, Wordmark } from "./icons.tsx";
import "./opening.css";

/** The small window before the app: the mask puts itself together while the app looks for a new version. */
export function Opening() {
  const { status, isChecking, percent, next } = useAppState().update;
  const { run, busy } = useAction();
  const version = next ?? "";
  const isDownloading = status === "downloading";
  const text = isDownloading
    ? t("Downloading version {version}", { version })
    : status === "ready"
      ? t("Installing version {version}", { version })
      : isChecking
        ? t("Checking for updates")
        : t("Opening");
  return (
    <div className="opening">
      <div className="opening-mask" aria-hidden>
        <Mask />
      </div>
      <div className="opening-name">
        <Wordmark height={40} />
      </div>
      <p role="status">{text}</p>
      <div
        className={`opening-bar ${isDownloading ? "" : "moving"}`}
        role="progressbar"
        aria-label={text}
        aria-valuenow={isDownloading ? percent : undefined}
      >
        <span style={isDownloading ? { width: `${percent}%` } : undefined} />
      </div>
      {isDownloading && (
        <button type="button" disabled={busy} onClick={() => void run({ type: "open" })}>
          {t("Open now")}
        </button>
      )}
    </div>
  );
}
