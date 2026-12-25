import { Component, type ReactNode } from "react";
import { t } from "../../core/text.ts";
import { Button, Empty } from "./ui.tsx";

/** An error in one screen leaves the rest of the app working. It goes away with the next screen. */
export class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page">
        <Empty title={t("This screen did not open")}>
          <p className="dim">{t("The other screens still work.")}</p>
          <Button onClick={() => location.reload()}>{t("Reload")}</Button>
        </Empty>
      </div>
    );
  }
}
