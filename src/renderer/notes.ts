/** What changed in each version, only what a player notices most. The whole list is in CHANGELOG.md. */
import { t } from "../core/text.ts";

export interface VersionNotes {
  version: string;
  /** "2026-12-27". Null until the version comes out. */
  day: string | null;
  points: string[];
}

/** From the newest. The app shows the versions up to its own, so the next one can wait here. */
export const NOTES: readonly VersionNotes[] = [
  {
    version: "2.2.7",
    day: "2027-01-02",
    points: [
      t("Choose a separate language for hero and item names in Settings, while descriptions stay in the app language."),
      t(
        "Match counters in the shop: see the counter items for your match and when to buy each one while the shop is open.",
      ),
      t("More builds: melee Venator and gun Apollo. Strong enemies are checked every 2m 30s using kills and souls."),
    ],
  },
  {
    version: "2.2.6",
    day: "2027-01-01",
    points: [
      t(
        "The new Overlay button at the top has what the game shows: Street Brawl ratings, the next ability, and timers for objectives and ultimates.",
      ),
      t(
        "More builds: Jar of Dead Graves, melee Apollo and Baba, support Ivy. The builds can also start from Ritualist or Emissary.",
      ),
      t("The matches of a profile are grouped by day."),
    ],
  },
  {
    version: "2.2.5",
    day: "2026-12-31",
    points: [
      t("Your profile shows your Street Brawl matches, and a click on a player in the Lobby opens their profile."),
      t("After you change the rank, open the shop in the Hideout: the builds of your hero change without a restart."),
      t(
        "Street Brawl: enhanced items have their own grades, in the draft and in the app, and each hero shows its ability order.",
      ),
    ],
  },
  {
    version: "2.2.4",
    day: "2026-12-30",
    points: [t("Fixed: Heroes could show no grades for Street Brawl.")],
  },
  {
    version: "2.2.3",
    day: "2026-12-30",
    points: [
      t(
        "One match build per hero. Change it on the Match screen or select another base in the shop, then open the shop again.",
      ),
      t(
        "Each item says what it does and why it is there, with tips for new players. The build answers an enemy who gets strong, and Street Brawl has a tier list for each hero.",
      ),
      t("Fixed: the match build could stop coming in after Copy to game, or when the shop was closed too early."),
    ],
  },
  {
    version: "2.2.2",
    day: "2026-12-30",
    points: [
      t("More builds: support, and a second build for another ability of the same hero."),
      t("Hexed builds have new names and icons in the game, such as ✦ Sleep Dagger Haze ◎ GUN."),
      t("The latest changes of each hero are in your language, with the words of Valve."),
    ],
  },
  {
    version: "2.2.1",
    day: "2026-12-28",
    points: [
      t("The page of each hero shows what the last patches changed, skill by skill."),
      t("Report a bug, suggest an idea or share an opinion inside the app. You need no account."),
      t("Hexed has a Discord now: news, help and other players, one click away."),
    ],
  },
  {
    version: "2.1.0",
    day: "2026-12-27",
    points: [
      t("Choose the rank on every screen with numbers. It also changes the builds in the game."),
      t("A new rank loads at once, without waiting for the next day."),
      t("The builds have new names in the game, such as « HAZE » Match Gun."),
    ],
  },
  {
    version: "2.0.3",
    day: "2026-12-26",
    points: [
      t("Discord shows the right hero and party size in the Hideout."),
      t("The Broker left the game, so his items left the screens too."),
    ],
  },
  {
    version: "2.0.2",
    day: "2026-12-26",
    points: [
      t("Hexed follows the Steam account that is signed in, also when you change it."),
      t("Updates arrive within minutes, and only install with Deadlock closed."),
    ],
  },
  {
    version: "2.0.0",
    day: "2026-12-26",
    points: [
      t("Every screen has a new layout, which fits any window and text size."),
      t("Match shows your hero, the enemies and the first changes in one window."),
      t("The Lobby shows both teams without scrolling, and marks the enemies of your lane."),
    ],
  },
  {
    version: "1.9.5",
    day: "2026-12-25",
    points: [
      t("Items say what they do, with the texts and the numbers of the game."),
      t("Your Discord profile shows your hero, your party and the time of the match."),
    ],
  },
];
