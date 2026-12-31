/** The only door between the screens and the main process. Every request is validated here. */
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from "electron";
import { z } from "zod";
import {
  type Action,
  type ActionResult,
  actionSchema,
  type AppState,
  type BackupRow,
  type BrokerRequest,
  type TierRequest,
  tierSchema,
  brokerSchema,
  planSchema,
  type Plan,
  type Patch,
  type PlanResult,
  type HistoryRow,
  type ModRow,
  type BoardRequest,
  boardSchema,
  type ProfileRequest,
  profileSchema,
} from "../core/contract.ts";
import { type CallName, channelOf } from "../core/channels.ts";
import type { ItemText } from "../core/itemText.ts";
import { SEARCH_LENGTH } from "../core/config.ts";
import type { Board } from "../core/board.ts";
import type { BrokerView } from "../core/broker.ts";
import type { TierList } from "../core/tiers.ts";
import type { Insights } from "../core/insights.ts";
import type { Lobby } from "../core/lobby.ts";
import type { PlayerView } from "../core/players.ts";
import type { Profile } from "../core/profile.ts";
import type { BrawlView, BuildView, HeroPage } from "../core/view.ts";
import { t } from "../core/text.ts";

export interface Handlers {
  state(): AppState;
  hero(heroId: number): Promise<HeroPage | null>;
  broker(request: BrokerRequest): Promise<BrokerView | null>;
  brawl(heroId: number): Promise<BrawlView | null>;
  tiers(request: TierRequest): Promise<TierList | null>;
  patches(): Promise<Patch[]>;
  itemTexts(): Promise<Record<number, ItemText>>;
  history(): HistoryRow[];
  past(matchId: string): BuildView | null;
  backups(): Promise<BackupRow[]>;
  mods(): Promise<ModRow[]>;
  diagnosis(): string;
  insights(): Insights;
  profile(request: ProfileRequest): Promise<Profile | null>;
  board(request: BoardRequest): Promise<Board | null>;
  players(text: string): Promise<PlayerView[] | null>;
  lobby(): Promise<Lobby | null>;
  plan(plan: Plan): Promise<BuildView>;
  /** Returns what happened, in words. Throws with what to do when it did not work. */
  act(action: Action): Promise<string>;
}

const heroId = z.number().int().positive();
const search = z.string().trim().min(SEARCH_LENGTH.min).max(SEARCH_LENGTH.max);
const matchId = z.string().regex(/^\d{1,20}$/);

export function registerIpc(handlers: Handlers, isAllowed: (page: WebContents, name: CallName) => boolean): void {
  function answer(name: CallName, work: (request: unknown) => unknown): void {
    ipcMain.handle(channelOf(name), async (event: IpcMainInvokeEvent, request: unknown): Promise<unknown> => {
      if (!isAllowed(event.sender, name) || event.senderFrame !== event.sender.mainFrame)
        throw new Error("Not allowed");
      return work(request);
    });
  }
  answer("state", () => handlers.state());
  answer("hero", (request) => handlers.hero(heroId.parse(request)));
  answer("broker", (request) => handlers.broker(brokerSchema.parse(request)));
  answer("brawl", (request) => handlers.brawl(heroId.parse(request)));
  answer("history", () => handlers.history());
  answer("past", (request) => handlers.past(matchId.parse(request)));
  answer("backups", () => handlers.backups());
  answer("mods", () => handlers.mods());
  answer("diagnosis", () => handlers.diagnosis());
  answer("tiers", (request) => handlers.tiers(tierSchema.parse(request)));
  answer("patches", () => handlers.patches());
  answer("itemTexts", () => handlers.itemTexts());
  answer("insights", () => handlers.insights());
  answer("profile", (request) => handlers.profile(profileSchema.parse(request ?? {})));
  answer("board", (request) => handlers.board(boardSchema.parse(request)));
  answer("players", (request) => handlers.players(search.parse(request)));
  answer("lobby", () => handlers.lobby());
  answer("plan", async (request): Promise<PlanResult> => {
    try {
      return { build: await handlers.plan(planSchema.parse(request)) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  });
  answer("act", async (request): Promise<ActionResult> => {
    const action = actionSchema.safeParse(request);
    if (!action.success) return { ok: false, text: t("This value is not valid.") };
    try {
      return { ok: true, text: await handlers.act(action.data) };
    } catch (error) {
      return { ok: false, text: error instanceof Error ? error.message : String(error) };
    }
  });
}
