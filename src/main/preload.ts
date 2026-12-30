import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { type CallName, channelOf, STATE_CHANNEL } from "../core/channels.ts";
import type { AppState, Bridge } from "../core/contract.ts";

const call = <T>(name: CallName, request?: unknown): Promise<T> =>
  ipcRenderer.invoke(channelOf(name), request) as Promise<T>;

const bridge: Bridge = {
  state: () => call("state"),
  onState(listener) {
    const forward = (_event: IpcRendererEvent, state: AppState): void => listener(state);
    ipcRenderer.on(STATE_CHANNEL, forward);
    return () => void ipcRenderer.off(STATE_CHANNEL, forward);
  },
  hero: (heroId) => call("hero", heroId),
  broker: (request) => call("broker", request),
  brawl: (heroId) => call("brawl", heroId),
  tiers: (request) => call("tiers", request),
  patches: () => call("patches"),
  itemTexts: () => call("itemTexts"),
  history: () => call("history"),
  past: (matchId) => call("past", matchId),
  backups: () => call("backups"),
  mods: () => call("mods"),
  diagnosis: () => call("diagnosis"),
  insights: () => call("insights"),
  profile: (request) => call("profile", request),
  board: (request) => call("board", request),
  players: (text) => call("players", text),
  lobby: () => call("lobby"),
  plan: (plan) => call("plan", plan),
  act: (action) => call("act", action),
};
contextBridge.exposeInMainWorld("hexed", bridge);
