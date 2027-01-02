# Build calculation

Initial values live in `src/core/config.ts` and must be adjusted with real data.

## Base, per hero

1. **Mains.** High-rank players with at least `MIN_MAIN_MATCHES` matches with the hero in 30 days, the `MAX_MAINS` with most matches. They need `MIN_MAINS_TOTAL` matches together. With fewer, everybody's data takes their place and the build says so.
2. **Candidates**: published builds, including the ones from Blitz. First the ones that the mains use (`MIN_MAINS_BUILD_MATCHES`, `MIN_MAINS_BUILD_PLAYERS`). Then the ones that everybody uses (`MIN_BUILD_MATCHES`, `MIN_BUILD_PLAYERS`). A build used by 20 specialists measures the players, not the build.
3. **Score**: lower bound of the Wilson (95%) win rate. Popularity breaks ties. This way a build with 10 matches does not beat one with 5,000. Among the builds of the mains, only the common ones compete: the ones with at least `COMMON_BUILD_SHARE` (a third) of the matches of the most played one. The best result sets the bar, and a build only loses to it when it is worse with 95% certainty (`WORSE_BUILD_Z`). Of the ones left, the winner is the closest to what all the mains buy now: the cosine of the author's list and their shares, each item weighted by its price. Most lists are older than the last patch, so their date says little. Example: one Haze build won 55.5% and another 53.5%, which the samples cannot tell apart, but only 21% of the mains buy the Spiritual Overflow of the first one. The rare ones follow, most played first, because a few good players lift their win rate. Example: one Vindicta build won 60.6% in 566 matches, and the common one 52.2% in 5,328.
4. **Items**: the share of an item is the geometric mean of two shares: of everybody who uses that build, and of all the mains. Players follow the list on their screen, so the first one alone says what the author wrote, and the second one alone would mix two builds. An item of the style that at least `STAPLE_SHARE` of the mains buy counts with the plain mean (`wantedShare`), because the author may have forgotten it: 70% of the mains of Haze buy Active Reload, and the build that they follow does not list it. The items are the ones with enough share, not the author's whole list, which has extras that few matches reach. The share needed is `MIN_PATH_SHARE` (25% early and mid, 5% late). Staples (`STAPLE_SHARE`) enter first. The key items follow: tier 4 with at least `KEY_SHARE`, like Ricochet on Haze or Mystic Reverb on Lady Geist. Then come the others by step 5's score, while souls and slots allow. An upgrade always brings its components. A cheap item bought late only enters as a component.
5. **Item score**: `ln(share / MIN_ADOPTION) + effect / EFFECT_SCALE` (idea from deadlock-build-sync, MIT). The effect counts at most `MAX_EFFECT`, as much as being bought e times as often: a rare item looks strong because only the matches that call for it have it. The effect is the API's win probability added (`item-wpa-stats`), which compares items of the same tier bought by the same hero at a similar moment and chance to win. It needs `MIN_POWER_PURCHASES`. Without it, the win rate minus the average of the tier is used.
6. **Cleanup**: replace the item that almost nobody buys (`MIN_ADOPTION`), or whose best case loses to the worst case of another item of the same tier, slot and phase. At most `MAX_CLEANUP` replacements, and never a staple, a key item, a component or a started upgrade. Unless the item is abandoned, the new one must be at least half as common.
7. **No candidate**: the items come from the score alone, up to `COMPUTED_PHASE_ITEMS`.
8. **Several builds together**: a base follows a single author only when nobody else plays it in the same way. The build of step 3 is where the base starts, and up to `MAX_JOINED_BUILDS - 1` (4) others join it: clear examples of the same style, with at least `MIN_BUILD_MATCHES` matches, that do not clearly win less (`WORSE_BUILD_Z`), most played first. They must also play in the same way: the cosine between the author's list and what the players of the first build buy, by souls, is at least `MIN_JOINED_LIKENESS` (0.5). Without it, the bomb builds of Bebop would mix with his beam. The share of an item is then the average of the players of each build, and each build weighs the square root of its matches, so that the most famous one does not speak alone. What only one author likes loses weight, and what they agree on stays. The options of all the authors are offered. The win rate and the matches that the build shows are those of all of them. The imbue targets and the ability order still come from the first one, because an order only makes sense whole. The match build reads the same builds.
9. **Items of another kind**: many good builds are mixed, so no kind of item is forbidden. A weapon or melee item in a spirit build, or a spirit or melee item in a gun build, enters when `MIN_CROSS_SHARE` (25% early and mid, 10% late) of the players of that style buy it. When all of them follow one author, it may only be the taste of this author, so the mains must buy it too. Example: 44% of the players of one Calico build buy Fleetfoot, and only 17% of the mains. What the mains buy is not enough by itself: most of the mains of Drifter play melee, and that says nothing about his gun build. Vitality items belong to every style, and every item belongs to a tank. The style here is the one that is wanted for another base, and for the main one it is where the players of the build spend their souls. An item of another kind that is proven to raise the chance to win, with the low end of its effect above zero, enters from `MIN_PROVEN_SHARE` (15%). An opening of another kind that this share buys is offered next to the path without proof (`isSideOpening`): High-Velocity Rounds and Opening Rounds on many mages.
10. **Imbue**: the target in the chosen build. If it has none, the target that most authors of the `POPULAR_BUILDS` most favorited builds use, with one vote per author. The ultimate is left out when the item does not accept it. An imbue item without a target does not enter.
11. **Abilities**: at each step, the one that most players of the build at this rank took after the same steps, from `ability-order-tree`. When the API cannot answer, the author's list is used. An answer that is only late makes the hero wait for the next try. Ties go to the smaller ID. The author's list only fills what the tree does not reach, because it is not a timeline: many authors unlock everything first, and almost nobody plays that. The win rate does not decide: it grows with the length of the match, and correcting the order by it did not bring it closer to the real one. Then `withoutWaiting` (`src/core/abilities.ts`) plays the order against the levels of the game (`level_info` of the hero): an unlock at some levels, one point at the others. When the next step is an unlock that has not come yet, the next upgrade of an ability that is already open goes first. Points still wait to pay for that upgrade when it costs more than they have, as the players do.

## Styles

Some heroes are played in more than one way. Each way gets its own base when the data shows it: up to `MAX_STYLES` (3) bases per hero, the main one included. No list of heroes is fixed. Not tested in the game.

1. **Souls by group.** The souls of the items of a build go to four base groups — gun (weapon items), spirit, melee and tank (vitality) — plus a **support** counter for ally-healing/barrier/aura items (`isSupport` in `src/data/assets.ts`). A melee item counts as melee, although the store sells it as a gun item. The damage souls are gun, spirit and melee together.
2. **Style of a build.** Support when support items are at least `SUPPORT_SHARE` (0.14) of all souls. Otherwise melee when melee is at least `MELEE_SHARE` (0.3) of the damage souls and `MIN_MELEE_SOULS` (0.12) of all souls. Otherwise tank when tank is at least `TANK_SHARE` (0.55) of all souls, and the larger of gun and spirit is under `MIN_CLEAR_SHARE` (0.55) of the damage souls. Otherwise gun or spirit, whichever has more souls. A build is a clear example of its style when it is support, melee, or tank, or when the larger of gun and spirit is at least `MIN_CLEAR_SHARE` of the damage souls.
3. **Main style.** The style of the first base, from the same reading. It can be any of the five styles.
4. **Other styles and ability-focused variants.** Any clear example of a style other than the main one (including tank and support) can enter via `otherStyles`. Within the main style, `focusVariants` also checks for a second distinct ability focus (first ability maxed to 4 points, e.g. Grey Talon's Guided Owl alongside Charged Shot) when its clear builds have at least `MIN_FOCUS_MATCHES` (1,200) matches and `MIN_FOCUS_SHARE` (0.15) of the style's matches.
   **Picked builds.** `PICKED_BUILDS` names eleven builds that the author wants: Apollo melee, Apollo gun, Venator melee, Baba melee, Ivy support, Graves spirit with Grasping Hands and her ultimate, Graves spirit with Jar of Dead, Haze gun with Fixation beside Sleep Dagger, Rem spirit with Pillow Toss in the place of a second support build, Mirage spirit with Djinn's Mark, and Infernus melee. Few people play them, so the purchases of everybody would turn them into the usual build of the hero. Each one follows the list of one published build, in its order (`authored`), and its own players say when each item is bought (`ownTimes`). For the items that the API leaves out because too few people play it, the moment is when the souls of the hero pay for the list up to there (`pacedTimes`). The data of the hero only says what the souls pay for and what the slots hold. They skip the twin check, `MIN_FOCUS_SHARE` and `MIN_STYLE_MATCHES`. Those builds had 54 to 293 matches at Oracle+ on 2026-12-30, so their win rates say little, and the app shows how many matches each has. When the build is gone, the best one with the same first maxed ability takes its place, with `MIN_STYLE_MATCHES`. When so few people buy its items at the rank that what is left is another style, the purchases of the next lower rank decide, down to Ritualist.
5. **Enough matches.** All published builds of another style together need at least `MIN_STYLE_MATCHES` (300) matches. With fewer, it is an experiment, and not a way that people play the hero.
6. **Candidate.** A published build with at least `MIN_STYLE_PLAYERS` (30) players (filter of the API query) and `MIN_BUILD_MATCHES` (100) matches. The app opens the `MAX_STYLE_CANDIDATES` (40) most used ones. Those that win less than `styleWinFloor` — `min(MIN_STYLE_WIN_RATE, heroWinRate - MAX_STYLE_WR_DROP)` — are left out, so weak-meta heroes still keep healthy alternatives. The common builds come first, then the rarer ones, and each group is ranked by the Wilson score. The first candidate that gives a base is used.
7. **Items and order.** The mains mostly play the first style, so their purchases would bring its items back. The purchases of the players of the candidate decide its items and order.
8. **Players of a build.** The purchases of everybody who uses the build count, mains or not. The same for the mains only costs 16 times more, and gave the same items in 65 of 68 bases (2026-12-25).
9. **Refused.** A base is refused when it ends in a style other than the one it was made for. It is also refused when it is a twin of a base already there: the two share more than `MAX_SHARED_SOULS` (0.55) of the souls of the smaller one (or `MAX_SUPPORT_SPIRIT_SHARED`, 0.72, between a support and a spirit base, which share core spirit/utility items). Same-style ability variants are distinguished by their maxed ability instead of the twin check. When a candidate is a twin with other builds joined, the build is tried alone. And it is refused when it is not a clear example of its style, or has less than `MIN_STYLE_SOULS` (0.25) of its souls in that kind of item (or `SUPPORT_SHARE` for support): a tank with a few spirit items is not a spirit build.
10. **Keeping it.** A base of the previous run stays for `KEEP_STYLE_MS` (7 days) when a later run does not find it again, so that it does not come and go with the sample. It stays only when its style is not in the new set, it is not a twin of a new base, and the total stays within `MAX_STYLES`. A hero whose calculation fails keeps its previous bases.
11. **New style.** People play a new style before a published build of it has its matches: on 2026-12-24, Titanic Magazine on Rem went from 6% to 15% in a week, and all her gun builds together had 100 matches. So for gun, spirit and melee, when none of the steps above gave a base, the app looks at the purchases of the last `NEW_STYLE_DAYS` (7) days (`anchorsOf`, `emerging`). An anchor is an item of that kind bought before `MAX_ANCHOR_TIME_S` on average, in at least `MIN_ANCHOR_MATCHES` matches and `MIN_ANCHOR_SHARE` of the matches of the hero. The most expensive one goes first, up to `MAX_ANCHORS` tries. The players who bought it are the group: they must play the style by the souls of all their items, and win at least `MIN_STYLE_WIN_RATE`. Their purchases and ability order make the base, and rule 9 applies to it. The match build reads the same group again. On 44 heroes at Phantom+ this gave Rem gun, Abrams spirit and Viscous gun, and left the other 60 bases as they were.

The hero page chooses the style that the match build starts from (see `IMPORT.md`).

## Purchase path

The order must work with the game's auto-buy, which follows the queue without thinking.

- **Order**: average purchase time. The time of everybody is the start, the mains take over as their sample grows (`PATH_K`), and then the players of this build. An item that everybody buys comes up to `POPULAR_LEAD_S` earlier. Tier and price never decide, so a T4 as the fourth item is fine when that is what the players do. A component always comes before its upgrade.
- **Phases**: cut by the same time (`EARLY_END_S`, `MID_END_S`).
- **Inside the late game**: many matches end there, so an item that everybody buys comes up to `LATE_LEAD_S` earlier, and one that few people buy waits.
- **Souls**: at each item of the early and mid game, the total spent must fit in the hero's average souls at that moment plus `BUDGET_SLACK_S`. The late game must fit in the souls of a match that is `LATE_EXTRA_S` longer than the average, because half of the matches are longer and an average match ends on the way there. Selling an item refunds `SELL_REFUND` (50%) of its cost in souls.
- **Short of souls**: when the mid game costs more than its moment pays for, the least bought item waits for the late game, with the upgrades that depend on it. A tier 3 or 4 item that is not a staple waits before a cheap one, which would be of no use later. A component that few people buy (under the mid game value of `MIN_PATH_SHARE`) comes right before its upgrade.
- **Hyper Late**: the best items that did not fit in the late game, up to `MAX_HYPER`. When the players of the build do not agree on enough of them, the ones that at least `MIN_ADOPTION` of all the mains buy follow. From the late game on, the slots are full of good items, so up to `MAX_REPLACED` tier 3 items of the early and mid game that players sell give their place to a tier 4. A tier 3 of the late game was just bought, and stays. An upgrade is bought whole, because a component alone would take the place of a better item. They come last in the queue, so auto-buy goes on when the match is long.
- **Slots**: the whole queue is simulated with `LANE_SLOTS` slots up to the end of the mid game, `FINAL_SLOTS` after it, and `MAX_ACTIVE` active items. The extra slots come from objectives, and at minute 25 half of the players hold nine items or fewer (2,100 matches of 35 minutes or more at Oracle+, Dec 12 to 25, 2026). Nothing is sold in the lane. An order that gets stuck is refused.
- **Items that wait** (`waiting`): the queue only takes an item into Hyper Late when something that players sell frees its slot, so 5 of 68 bases had none and 24 had one. Until Hyper Late has `MIN_HYPER` items of the build, without counting the answers of a match, the next ones of the top tier in the same order, and then the ones that everybody buys with the hero, end Hyper Late without a sale, and the player decides what leaves. They are apart from `path`, so the order, the sales and the swaps of a match do not change, and versions before 1.9.4 ignore them. Measured on 2026-12-25: all bases have three or more at Oracle (68) and Ascendant (57), and 45 of 47 at Eternus, where the API has no item for the other two. Of the 136 match builds, 134 have three or more besides their answers, and two have two. Players have the added items in 31% of their matches of 45 minutes or more.
- **Selling**: items below `KEEP_TIER` that no later upgrade consumes, and from the late game on a tier 3 that players do sell, for a tier 4. The ones that players really sell most go first. The API counts an item that became an upgrade as sold, so the matches of its upgrades are taken out (`sellRates` in `path.ts`). When fewer than `MIN_KEPT_SHARE` of the purchases are left, the item gets the rate of its tier. The players of the build decide alone about an item from `MIN_SALES_MATCHES` purchases of theirs, because most players of a hero may play another style. An item that `CORE_SHARE` of the mains, or of the players of the build, buy and that fewer than `CORE_SELL_RATE` sell is a core item. A tier 3 that fewer than `CORE_SELL_RATE` sell is core however few buy it. A core item is not sold. The one exception is a cheap one, after all the others, for an item that more of these players buy. Example: 55% buy Split Shot on Calico Gun and 2% of them sell it, so Swift Striker, Fleetfoot and Enduring Speed leave instead. In the mid and the late game, what was bought in the same phase is sold last. In a match build, the answers to the enemies go after everything else, and never in the phase that buys them. An answer that would have to leave so soon does not enter. Mid Game, Late Game and Hyper Late each have their own sell priority in the description, as "A > B > C": the sales that make room for the items of the phase (`sellIn` in `present.ts`). The one of Late Game starts with those of the mid game, because a player with extra slots still holds them, and ends with the cheap items that nothing else replaces. The `sell_priority` field stays empty.
- **Checked with real matches** on 2026-12-25: 2,100 matches of 35 minutes or more at Oracle+, Dec 12 to 25, and 68 bases. After 50 to 60 minutes players hold 1.1 tier 2, 4.5 tier 3 and 6.3 tier 4 items. The bases end with 0.9, 4.3 and 6.8, and before this change with 0.9, 3.3 and 7.8. Of the players who own a tier 3 that the build sells, 3.9% sell it, up from 1.1%. Pairs of items in the same order as the players: 88.2%, up from 87.7%. The order of the sales agrees in 93% of the pairs, down from 98%, because the mid game now sells the older items first.
- **Players of the build**, checked again on 2026-12-25 with the same matches and bases: sales of tier 1 and 2 items that fewer than 10% of the players make fell from 24 to 13, and what a build sells is sold by 31% of its owners, up from 28%. The bases end with 1.2, 4.6 and 6.2 items of tier 2, 3 and 4; players after 50 minutes hold 1.0, 4.4 and 6.5. 63 of 68 bases keep their items. The cost: Hyper Late has 2.3 items on average, down from 2.8, and the order of the sales agrees in 91% of the pairs.
- **Tier 3**, checked on 2026-12-25 in matches of 40 minutes or more: of the 309 tier 3 items in the bases that fewer than 5% of all players sell, 2% to 7% are sold there, whatever their share. Above it, half of the players sell Cultist Sacrifice, at 36 minutes. So Seven keeps Superior Duration, and sells Cultist Sacrifice first in Hyper Late. Over the four ranks and 237 bases, the sales of an item that fewer than 15% of these players sell fell from 129 to 29, and the bases keep their items in all but three. The cost: Hyper Late has 1.8 items on average, down from 2.3, it is empty in 24 of the 237 bases, up from 12, and the bases end with 1.1, 5.1 and 5.8 items of tier 2, 3 and 4.
- **Options**: each phase has up to `MAX_OPTIONS` alternatives beside it, and the build ends with up to `MAX_SITUATIONAL` for the whole match. These categories are optional, so the game does not queue them.
- **Notes**: what the item does and when to use it (`IMPORT.md`, "Texts"), then why it is there: the enemies that call for it, how many matches have it (of the players of the build or of all the mains, the larger share), and its effect when the 95% interval is above zero. An answer to an enemy shows only the enemy part, because it is rare in other matches. The game shows every number of an item, so the note only says in simple words what it is for.

## Match

The signal is what players of the hero buy more often against each enemy. For hero `h`, item `i` and enemy `e`:

```text
usual(i)    = matches of h with i / matches of h
ratio(i, e) = (matches of h with i vs e / matches of h vs e) / usual(i)
pooled(i, e) = ln(bought / expected) * expected / (expected + LIFT_K)     all heroes together
lift(i, e)  = (ln(ratio) * n + pooled(i, e) * LIFT_K) / (n + LIFT_K)      n = usual(i) * matches of h vs e
drift(t, e) = mean of lift(i, e) over the items of tier t, each one weighted by usual(i)
score(i)    = sum of lift(i, e) - drift(tier of i, e) over the enemies present
```

- **All heroes together.** One hero buys Plated Armor or Metal Skin in 1% to 2% of its matches, so its own numbers are noise. The same enemies make everybody buy them: against Haze, all heroes together buy Metal Skin 2.0 times as often and Plated Armor 1.4 times. With few purchases, the lift follows all heroes, and with many, the hero itself. Checked on 2026-12-23 by leaving each hero out: for vitality items, the others predict its ratio with a correlation of 0.76, and the squared error falls from 5.0e-3 to 2.2e-3. For the other items, 0.55 and 1.3e-3 to 1.0e-3.
- `expected` adds, for each hero, its usual share times its matches against the enemy. A hero counts when it should have at least `MIN_POOL_EXPECTED` purchases. The choice never looks at the purchases themselves, because the API leaves out the rare ones.
- The daily run makes these numbers and saves them in `pool.json`, when it had at least `MIN_POOL_HEROES` heroes. A match only reads the file, because asking the API would cost one expensive call per hero. Without the file, `pooled` is zero.
- The API leaves out an item with fewer than 20 purchases. When the hero has no number of its own, all heroes speak. When it should have at least `LIFT_K` purchases, a missing number counts as 20, which is a strong "less often".
- An enemy is not labeled as "gun" or "spirit". The purchases tell what it calls for, and they do not always follow its build: Infernus spends more on spirit, and makes players buy Plated Armor 1.35 times as often.

- **The whole tier.** Against some enemies all expensive items go up together (6% against Pocket) or down (8% against Nurse Harrow), probably because of how long those matches last. With six enemies this alone could pass `MIN_LIFT`, so an item looked like an answer when every item of its price did the same. `drift` takes it off. It needs `MIN_DRIFT_ITEMS` items with a lift, or it is zero. The team note keeps the plain lift, because it tells how often the item is bought. When the team as a whole does not call for an item that the lane does, the note names the enemies of the lane instead. Measured on 2026-12-24 with 192 random teams of 8 popular heroes: changes with an item of tier 4 went from 247 to 214, and the changes per team from 2.80 to 2.73.
- It is a sum, not an average: a real answer to one or two heroes must not be diluted by the other four.
- Early items count `LANE_WEIGHT` (2x) against the enemies in the player's lane when the lane is known (from the mod, or from the live roster), while enemies outside the lane only contribute a reduced positive weight (`NON_LANE_EARLY_WEIGHT`, 0.25x) so other lanes never cancel a needed lane counter. From the mid game on, the lane does not count, and all enemies weigh the same. These weights only rank the items and never show up in a number.
- The win rate of an item against one enemy is not used. Measured on 2026-12-23 with two separate fortnights, it correlated 0.02 to 0.24 with itself, so it is mostly noise. The purchase ratio correlated 0.59 to 0.77.

**What can be an answer.** People also buy farming items and general stats more against some heroes, because of how those matches go, and that answers nobody. So an item needs `counter` (`effectsOf` in `src/data/assets.ts`, which also names what the item does for the notes), read from the properties that the API gives to each item, without a list of names:

- It protects: a barrier, a parry, reflected damage, or resistance from `MIN_RESIST` (10% in a vitality item without lifesteal, 20% in any other, where a small one is a side effect).
- Or it hinders: less healing, damage, resistance, fire rate or movement for the enemy, a stun, a silence, or damage by the health of the enemy.
- Never an item that gives souls or works on troopers, nor a weapon item with `BIG_WEAPON_DAMAGE` or more.

The reasons "against" in the notes of a base (`itemNote` in `src/core/present.ts`) and the items of the Planner follow the same rule. The page of an item still shows how often it is bought against each hero, because that is a plain number. Measured on 2026-12-25 in 136 match builds: 12 kinds of item no longer enter, such as Trophy Collector, Golden Goose Egg and Refresher, and 18 builds have no answer, up from 16. Named counters whose effect is not expressed in numeric API properties (`Armor Piercer`, `Rescue Beam`, silence actives) and scaling resistances (`Escalating Resilience`) are explicitly recognized.

**An enemy who gets strong.** From minute 10 the mod tells the souls and kills of the 12 players every 2 minutes 30 seconds (`MOD.md`). An enemy with `STRONG_SOULS` (1.25x) of the average souls of the match or more, or at least `STRONG_KILLS` (5) kills and `STRONG_KILLS_RATIO` (2x) the average kills of the match, is strong, and stays so for the rest of the match. `answerStrong` in `src/core/strong.ts` then changes the build that the player follows, once for each such enemy:
- What the souls of the player have already paid for, in the order of the build, never moves, and neither does the item being saved for.
- An answer needs `MIN_STRONG_LIFT` (1.15x) against that enemy, without the drift of its tier, and a score of `MIN_LIFT` against the team, in which strong enemies weigh `STRONG_WEIGHT` (2x).
- Up to `MAX_STRONG_SWAPS` (2) answers become the next purchases. One that was planned comes sooner. One that was not takes the time of the least bought item left, which moves to Hyper Late from tier 3 on. Core items, staples, other answers and started upgrades never leave.
- Without such an answer nothing changes, and nothing is pasted again.

Measured on 2026-12-30 in 150 matches from Oracle up (300 teams), from minute 9 to 30: the richest enemy has 1.19x the average at the median and 1.38x at the 90th percentile. About 32% of the teams face one at 1.25x at any moment, 2% face two, and 81% of the ones strong at minute 15 are still near it at minute 20. With Haze, Seven and Wraith against one team, 22 of 54 cases changed the build.

**Answers.** An item that can be an answer and whose score is at least `MIN_LIFT` answers this team, and it enters the path by itself, in its own phase. The strongest answer goes first, up to `MAX_SWAPS`. Each one takes the first of these ways that fits the souls and the slots:
1. **Correction.** The wrong defense leaves for the right one (see Defenses).
2. **Room.** It is one more item, and nothing leaves. If the mid game then costs more than its moment pays for, its least bought item waits for the late game.
3. **Swap.** An item of the same phase and tier leaves, when it is expected no more often than the new one, scores at least `MIN_LIFT` less, and the new one is not clearly weaker. It goes to the options.
4. **Delay.** An item of the late phase that does not answer this team moves to the front of Hyper Late, and the answer takes its place.

```text
expected(i) = share(i) * exp(sum of lift(i, e) over the enemies, without LANE_WEIGHT)
```

Up to `MAX_HYPER_ANSWERS` answers of tier `KEEP_TIER` or higher that did not fit become the first items of Hyper Late. The last items there make room.

**Counters.** An answer of the top tier that still has no slot, because players keep all the others, goes beside Hyper Late (`counters`, up to `MAX_OPTIONS`) and not to the options of the late game. Auto-buy skips it, and the player decides what leaves for it. Measured on 2026-12-25 with two drawn teams for each of the 68 bases of Oracle+: 39 of 136 match builds have counters, 56 in total. Builds with fewer than two items to look at after the late game fell from 82 to 56, and empty ones from 17 to 6. Before, 72 of 310 answers were sold in their own phase, and none is now. The cost: 264 answers enter, and 70 other cheap items, up from 43, are bought and sold in one phase to make room.

**Phase of the base items.** Every item of the base stays in the phase that the base gave to it (`placed` in `src/core/path.ts`). The match does not ask for the income of the hero, so it cannot find out again which items wait for the late game. Before, they all went back to the mid game, nothing fitted any more, and no answer entered: the spirit build of Shiv had no swap in two real matches.

**Place in the phase.** An answer does not wait at the end of its phase, because the match is still open when the phase starts. In the lane and the mid game, `advance` (`src/core/path.ts`) moves it right after the last staple of its phase (`STAPLE_SHARE`) and the components that it needs, and ahead of the items that few people miss. It moves at most `SIMILAR_BUY_TIME_S` ahead of its usual purchase time, and the souls are checked at that earlier moment.

In the late game, `interleave` spreads the answers between the items of the base. When the base has more items than answers, one answer comes after each base item and the rest of the base comes last. When it has fewer, some answers come one after another. A component goes with its answer, and a component always comes before its upgrade. Hyper Late keeps the answers first, with what they are made of. Not tested in the game.

**Defenses.** Vitality items answer the team more than they belong to the hero, and each of them is rare on average. So they have their own rules:
- One can enter or show up as an option when at least `MIN_DEFENSE_ADOPTION` (1%) of the players of the hero buy it. Other items need `MIN_ADOPTION` (3%), and must suit the style of the base.
- **Wrong defense.** A vitality item with a score below zero gives its place to one of the same phase and tier whose score is at least `STRONG_LIFT` higher, without looking at the shares. Example: Spirit Resilience leaves for Metal Skin against a team of guns.
- An item that answers the team itself (`MIN_LIFT`) is never delayed.

The least expected item makes room first. Core items, staples (`STAPLE_SHARE`), components and started upgrades never move. At most `MAX_SWAPS` changes. The new order goes through the same purchase path rules. An item of Hyper Late can come forward. Measured on 2026-12-24 on 352 teams drawn by pick rate: 93% change the path. There are 1010 changes in total, and 855 of them only add an item. The paths hold 971 answers (2.8 per team). About 672 of them sit in the middle of their phase, and 112 open Hyper Late. Before the place rule, most late answers were last in their phase.. Not tested in the game.

An answer that still found no place is the first option of its phase. If nothing passes, the match build is the same as the base, and the app says so.

**Team note** on each swap (`teamLift` in `src/core/heroData.ts`, text from `teamText` in `src/core/present.ts`). It covers all six enemies together, not one at a time. The ratio is the product of the purchase ratio against each enemy that has data, each one with the shrinkage above. `matches` is the largest sample among those enemies. A sum would count one match up to six times, so the number shown is a floor of the distinct matches. The text adds "some of other heroes" when part of the number comes from all heroes. `top` has up to two enemies with the largest positive part of the ratio, and the text names them first. Example of the text: `Mostly for Haze and Silver. Bought 2.1x as often against this team (98,120 matches, some of other heroes).`

## Initial values

| Name | Value | Role |
|---|---|---|
| `MIN_BUILD_MATCHES` | 100 | minimum sample of a candidate |
| `MIN_BUILD_PLAYERS` | 100 | minimum of different players of a candidate |
| `MAX_CANDIDATES` | 6 | candidates opened before using item results alone |
| `MIN_CANDIDATE_ITEMS` | 8 | non-situational items a candidate must have |
| `MIN_MAIN_MATCHES` | 20 | matches in 30 days that make a player a main |
| `MAX_MAINS` | 500 | mains followed, most matches first |
| `MIN_MAINS_TOTAL` | 1500 | matches the mains need together |
| `MIN_MAINS_BUILD_MATCHES` | 300 | matches of the mains with a candidate |
| `MIN_MAINS_BUILD_PLAYERS` | 30 | mains that use a candidate |
| `COMMON_BUILD_SHARE` | 1/3 | matches of a common build, against the most played one of the mains |
| `WORSE_BUILD_Z` | 1.645 | certainty to call a build worse than the best one, one-sided 95% |
| `STAPLE_SHARE` | 0.5 | share from which an item is a staple |
| `KEY_SHARE`, `KEY_TIER` | 30%, 4 | share that makes an item of 6,400 souls a key item of the build |
| `PATH_K` | 200 | purchases at which a smaller group weighs as much as the wider one |
| `POPULAR_LEAD_S` | 120 | how much earlier an item that everybody buys is placed |
| `BUDGET_SLACK_S` | 90 | how far ahead of the average souls the path may spend |
| `MIN_POWER_PURCHASES` | 1500 | purchases before the effect of an item is used |
| `POPULAR_BUILDS` | 100 | builds that vote on imbue targets |
| `LATE_EXTRA_S` | 600 | how much longer than the average the match is that pays for the late game |
| `MAX_HYPER` | 8 | items of Hyper Late |
| `MIN_HYPER` | 3 | items that Hyper Late shows at least, with the ones that wait for a slot |
| `MAX_HYPER_ANSWERS` | 2 | answers to the enemies that may go to the start of Hyper Late |
| `MAX_OPTIONS` | 4 | options beside each phase |
| `MAX_SITUATIONAL` | 14 | options for the whole match |
| `LANE_SLOTS` | 9 | slots in the lane and in the mid game |
| `FINAL_SLOTS` | 12 | slots at the end |
| `MAX_ACTIVE` | 4 | active items at once |
| `KEEP_TIER` | 3 | tier from which an item stays: from the late game on, a tier 4 replaces one of this tier that players sell, and nothing replaces a higher one |
| `CORE_SHARE` | 40% | share from which an item below `KEEP_TIER` is core |
| `CORE_SELL_RATE` | 5% | sales below which players do not sell an item |
| `MIN_SALES_MATCHES` | 200 | purchases at which the players of a build decide alone how often it sells an item |
| `MAX_REPLACED` | 2 | tier 3 items that a build replaces at most |
| `LATE_LEAD_S` | 1200 | how much sooner an item that everybody buys comes, inside the late game |
| `MAX_SELL_ITEMS` | 8 | longest sell list |
| `MIN_ADOPTION` | 0.03 | below this, an item counts as abandoned |
| `MIN_REPLACEMENT_ADOPTION` | 0.08 | minimum adoption of a replacement |
| `CLEANUP_MARGIN` | 0.01 | distance between the two Wilson intervals |
| `MAX_CLEANUP` | 3 | replacements per base |
| `SIMILAR_BUY_TIME_S` | 240 | largest gap between purchase times that can be compared |
| `EFFECT_SCALE` | 0.025 | effect worth as much as multiplying adoption by e |
| `CORE_ITEMS` | 3 | most bought items that a match never swaps |
| `EARLY_END_S` | 600 | end of the early phase |
| `MID_END_S` | 1500 | end of the mid phase |
| `MAJOR_PATCH_CHANGES` | 40 | changed lines that make a balance patch |
| `MAX_PERIOD_DAYS` | 30 | longest period |
| `SHORT_PERIOD_DAYS` | 14 | shortest period that may give a base from item results alone |
| `K` | 500 | shrinkage strength |
| `LIFT_K` | 200 | expected purchases that halve a lift |
| `MIN_POOL_EXPECTED` | 50 | purchases expected from a hero before it counts among all heroes |
| `MIN_POOL_HEROES` | 20 | heroes that a run needs to replace the saved numbers |
| `MIN_DRIFT_ITEMS` | 8 | items with a lift before the mean of their tier comes off |
| `GRADE_CUTS` | 1, 0.4, -0.3, -0.9, -1.5 | where S, A, B, C and D begin |
| `GRADE_DOUBT` | 0.3 | standard errors that come off a result |
| `S_MIN_PICK` | 5%, 2%, 3% | share that S needs: hero, item, Broker item |
| `PICK_WORTH` | 0.03 | what being in every match is worth, as win rate |
| `MIN_GRADED_PICKS`, `MIN_GRADED_GROUP` | 300, 3 | sample and size of the group below which there is no grade |
| `BROKER_STRENGTH`, `BROKER_MIN_PICKS` | 200, 50 | picks of every hero that count for one hero, and picks before a grade |
| `BRAWL_DAYS`, `BRAWL_PICK_WORTH`, `BRAWL_COMMON_SHARE` | 7, 0.003, 0.5 | days, weight of the picks and share for S in Street Brawl |
| `BRAWL_STEP_MATCHES`, `BRAWL_STEP_SHARE` | 200, 0.5 | matches, and share of the most common next step, from which a step of the ability order counts in Street Brawl. Of those, the best win rate minus its error wins |
| `MIN_RESIST` | 10 in vitality, 20 in the others | resistance, in percent, from which an item is a defense |
| `BIG_WEAPON_DAMAGE` | 20 | weapon damage, in percent, from which a weapon item is bought for the damage only |
| `MIN_DEFENSE_ADOPTION` | 0.01 | share of the players of the hero that a defense needs |
| `STRONG_LIFT` | 0.4 | distance at which the right defense takes the place of the wrong one |
| `MIN_CROSS_SHARE` | 0.25, 0.25, 0.1 | share of the players of the style for an item of another kind, by phase |
| `MIN_PROVEN_SHARE` | 0.15 | the same for an item with a proven effect, and for an opening offered as an option |
| `MIN_LIFT` | 0.2 | minimum score of an answer: 1.2 times as many purchases |
| `MIN_MATCHUP_MATCHES` | 2000 | matches against each enemy before widening the period |
| `MAX_SWAPS` | 6 | swap limit |
| `LANE_WEIGHT` | 2 | weight of the lane enemy in the early game |
| `MELEE_SHARE` | 0.3 | share of the damage souls that makes a melee build |
| `TANK_SHARE` | 0.55 | share of all souls in vitality that makes a tank build |
| `MIN_CLEAR_SHARE` | 0.55 | share of the damage souls of one kind that makes a clear example of its style |
| `MIN_MELEE_SOULS` | 0.12 | share of all souls that a melee build needs in melee items |
| `MIN_STYLE_SOULS` | 0.25 | share of all souls that another base needs in its own kind of item |
| `MAX_SHARED_SOULS` | 0.55 | souls two bases may share, as a share of the smaller one |
| `MAX_STYLES` | 3 | bases of a hero, the main one included |
| `MIN_STYLE_MATCHES` | 300 | matches of all builds of the other style together |
| `MIN_STYLE_PLAYERS` | 30 | players of a candidate of the other style |
| `MIN_STYLE_WIN_RATE` | 0.45 | lowest win rate of a candidate of the other style |
| `MAX_STYLE_CANDIDATES` | 40 | published builds opened for the other styles |
| `MAX_JOINED_BUILDS` | 5 | published builds that a base joins |
| `NEW_STYLE_DAYS` | 7 | days in which a new style is looked for |
| `MIN_ANCHOR_MATCHES`, `MIN_ANCHOR_SHARE` | 300, 5% | how common the item of a new style must be |
| `MAX_ANCHOR_TIME_S`, `MAX_ANCHORS` | 900, 4 | latest average purchase of that item, and items to try |
| `MIN_JOINED_LIKENESS` | 0.5 | how close another build must be to what the players of the first one buy |
| `KEEP_STYLE_MS` | 7 days | time a base of another style stays without new data |

## Assembly rules

Inventory slots, the active item limit, components consumed by upgrades, and items unavailable to the hero come from the assets or from a source recorded in `FACTS.md`. A component and its upgrade never count as two final items.

## Insufficient sample

When a hero has few matches, the periods are tried in this order (`periods` in `src/data/periods.ts`):
1. since the last balance patch, at the requested rank;
2. since the last balance patch, at the next rank below;
3. the last 30 days, at the requested rank;
4. the last 30 days, at each lower rank.

The 30-day periods bring matches from before the patch, which is why they come last. Items that were nerfed in the patch would look strong there. When the last patch is more than 30 days old, only the 30-day periods are used. A period of 14 days or more (`SHORT_PERIOD_DAYS`) may already give a base from the item results alone. The last period of each rank does the same. Mains are still found over the whole 30 days. When a 30-day query times out, the period is repeated with 14 days. The screen shows the rank and period actually used. Not tested in the game.

## Builds that took off

`src/core/rising.ts`. The list "Top builds right now" follows what players are trying, so the win rate is shown and does not count.
- For the last 7 and the last 2 days, the share of a build in the matches of its hero is compared with its share in the rest of the 30 days. The month does not start at a patch: the first days of one are when players try new builds.
- A build enters with `MIN_RISING_MATCHES` (40) matches and `MIN_RISING_SHARE` (1.5%) of the matches with the hero, when that share is at least `MIN_RISING_GROWTH` (1.5) times the one before. The API client also asks for `MIN_STYLE_PLAYERS` (30) players.
- It shows the span where it gained more. The largest gains come first, `MAX_RISING` (3) per hero.
- The numbers are always from Oracle up. In two days, the ranks above have too few matches.
- A build that is the source of a base at the rank of the app stays out, because the app already has it.

Measured with the answers of 2026-12-25: 34 of 44 heroes had at least one.

### What stands out among the bases
`markOf` gives the button of a base one sign at most, in this order:
1. "New build": its share grew as above, to at least `NEW_BUILD_GROWTH` (5) times the one before.
   It is also new when the style took off without its published builds: most players do not follow one. The items that no other base of the hero has, and that `CORE_SHARE` of its players buy, speak for the style, at least `MIN_WAY_ITEMS` (3) of them. The middle one has to be in `NEW_WAY_GROWTH` (3) times more matches in the last 7 days than in the month before the last one, from `NEW_WAY_MAX_BEFORE` (5%) at most.
2. "Trending": its share grew as above, by less than that. The share of a base is the one of its source build and of the builds that count with it (`also`).
3. "Win rate": one of the `TOP_META` (10) highest win rates among the bases of all heroes with `MIN_META_MATCHES` (1,000) matches or more. The number on the button is its place.

Measured on 2026-12-25, Oracle+: Rem Gun by its builds (0.3% to 3.5%), and by their items Calico Gun (2.8% to 9.2%), Dynamo Gun (4.1% to 18.7%) and Viscous Gun (0.7% to 9.8%). The three builds behind Calico Gun stayed at 3.3%. The next ones grew 2.6 times or less. Lash Gun grew 5 times, from 8%, and is not new. The items cost two calls more a day (`item-stats` and `hero-stats` of the month before), only in the run that publishes.

## Grades
A grade from S to F compares a thing with the others of its group. The score is the distance from the median of the group, after a small part of the standard error comes off (`GRADE_DOUBT`), in units of the usual distance there (median absolute deviation times 1.4826). S starts at 1, A at 0.4, B at -0.3, C at -0.9, D at -1.5, and F is below (`GRADE_CUTS`). When everything is equal, everything is B. One extreme result moves neither the middle nor the unit.

| List | Group | Result that is compared |
|---|---|---|
| Heroes | all heroes | win rate, plus 3 points times the part of the matches with the hero (`PICK_WORTH`): rare heroes win more because mostly their mains play them |
| Items | items of the same price | mean effect of a purchase on the chance to win (`item-wpa-stats`) |
| Broker | items of the same tier | win rate minus the one of the tier, plus 1.5 points for each time that players take it over the usual share of the tier (`BROKER_PICK_WORTH`). For one hero, 200 picks of what the item does for every hero count too (`BROKER_STRENGTH`), also in the win rate on the screen |
| Street Brawl | items of the same tier, legendaries as a tier of their own | as the Broker, with 0.3 points for each time over the usual share (`BRAWL_PICK_WORTH`). S needs half of the usual share of the tier (`BRAWL_COMMON_SHARE`). With the 1.5 points of the Broker, 18.4% of the S and A went to items that win less than usual; with 0.3 it is 9.7% (2026-12-30) |

- Items do not use their win rate: it counts who was already winning.
- S also needs a part of the matches or picks (`S_MIN_PICK`), and an item with no positive effect is never S.
- No grade below 300 matches or purchases, below 50 picks of all heroes from the Broker, or in a group with fewer than 3. It is never an F for lack of data.
- The share of a Broker item is its part of all the picks of the tier. The API does not know which three items were offered, so this is not how often it is taken when offered. Three random items of a tier would let an estimate of that, but it passes 100% for some heroes with more than 1,000 picks (Oracle+, 2026-12-24), so the offers are not even and the estimate is not used.

## Profile numbers

`src/core/profile.ts` and `src/core/record.ts`, with `PROFILE_FORM` (20) and `PROFILE_PAGE` (10) in `src/core/config.ts`. Only matches that counted (a win or a loss) enter the numbers.
- **Form**: the last 20 counted matches, newest first. Win rate is wins divided by matches.
- **KDA**: (kills + assists) divided by deaths. Deaths are at least 1.
- **Souls per minute**: all souls divided by all minutes of the matches. Minutes are at least 1.
- **Statistics**: the same numbers over the matches that the filters leave, plus means per match, the longest run of wins, and the run that the newest match is in. A match that did not count does not break a run.
- **Heroes**: each hero with its own numbers, most matches first.
- **Rank**: the tier of the badge, its name and its division, such as "Oracle 3". Points: the progress on the whole ladder, minus the points of the tiers and divisions below. The size of each division comes from the season of the last ranked match. Eternus has no points, and neither has a number outside its division.

Not tested in the game. The API rules are in `API.md`, "Player profile".

## Lobby numbers

`src/core/lobby.ts`. The mean rank of a team uses only the players who have a rank, and the title says how many they are.
- Each badge is a step on the whole ladder: each tier has 6 divisions, so the step is tier × 6 + division − 1. The mean is the average of these steps, rounded, then turned back into a badge. Averaging the raw badge numbers does not work: Oracle 5 (85) and Phantom 1 (91) would give 88, which is not a rank. With the steps, they give Oracle 6 (86). Not tested in the game.
- Friends: two players of one team are friends when one of them lists the other in the Steam friend list. Friends of friends count as one group. A group has at least 2 players. Groups are numbered in order. Friends are only marked in a match, not in the party.

## Method limit

Rates show association. The app's texts say "bought more often against", not "makes you win". The purchase times are averages of matches of every length, and the souls are the average of the hero, so a player who is ahead or behind reaches the items at other moments.
