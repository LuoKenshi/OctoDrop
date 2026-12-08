Octo Drop
Daily Ocean Cleanup

Octo Drop is a daily underwater cleanup arcade game built for Reddit. Control an octopus, collect falling ocean trash, dodge patrolling sharks, and compete on the daily leaderboard while contributing to a shared community cleanup goal.

How to Play
- Press PLAY on the main menu to start the 60-second Daily Challenge.
- Collect as much trash as possible before time runs out.
- Dodge sharks. Hitting one ends your run immediately.
- Replay as many times as you want to beat your personal best.
- Use TUTORIAL to practice movement and hazards before a ranked run.

Controls
Desktop
- A / D or Left / Right Arrow Keys: Swim horizontally
- Space or Left Click: Boost upward (you sink automatically when idle)
- Shift: Horizontal dash burst (1.1s cooldown)
- P or Esc: Pause / Resume

Mobile and Touch
- On-screen Left / Right Buttons: Swim horizontally
- Tap anywhere in the water: Boost upward
- DASH Button: Horizontal dash burst
- Pause Icon: Pause / Resume

Scoring
Item Points
Bottle 10
Ring 20
Can 50
Gear 50

Features
- Daily Challenge: Shared daily seed so all players face the exact same trash and shark spawns.
- 60-Second Runs: Fast, high-stakes arcade cleanup rounds.
- Unlimited Replays: Jump right back in to climb the daily ranks.
- Interactive Tutorial and Free Practice: Guided 5-step onboarding plus an untimed practice sandbox.
- Daily Leaderboard and Personal Best: Compete against other Redditors and track your top daily score.
- Your Reef Today tracks personal daily trash and unlocks personal score multipliers. Community cleanup is displayed separately on the contributor rankings.
- Share Score: Post your validated run recap directly to the Reddit post comments.
- Procedural Web Audio: Synthesized background music and gameplay sound effects with an in-game mute toggle, requiring zero external audio files.

Built With
- Phaser 3
- TypeScript
- Reddit Devvit
- Web Audio API

Play
"Play Octo Drop on Reddit" (https://www.reddit.com/r/octo_drop_dev2/)


## Final progression and audio

Competitive attempts are unlimited. The server authorizes each UTC day's deterministic challenge and run identifier. Personal daily trash accumulates across valid completed attempts, with a 2,500-trash target. Multipliers are locked at run start: 1x below 1,250 trash, 1.25x at 1,250, and 1.5x at 2,500. Final scores use nearest-integer rounding of the complete base score.

The global community reef retains its 50,000-trash daily target. Contributors rank by actual all-time trash, with today's contribution shown separately. Daily high scores remain accessible through the ranking toggle. Practice is excluded. One Redis transaction records the receipt, global and personal daily contributions, all-time total, contributor ranking, and daily best score.

Personal and all-time tracking begin with deployment of this progression update. Historical run receipts expire after 48 hours and have no persistent per-user index. Existing global reef and daily score records cannot reliably reconstruct historical per-player totals. Existing records are retained without inventing historical contributions.

Share Score requires confirmation and uses accepted server statistics. Failed or ambiguous posting attempts retain duplicate protection and offer copy/open-post fallback. Run submissions retain pending recovery.

The director's procedural Web Audio music, first-gesture unlock, mute control and shark jaw-close chomp are preserved. No audio downloads are added. Lilita One remains bundled locally with its license.

## Verification and limitations

TypeScript, lint, unit tests and production build are required before deployment. Browser checks use mocked API responses and cover desktop, mobile portrait, manual rotation, native landscape, replay, tutorial and practice. Physical-device layout, audible sound quality, and live multi-user progression require Reddit testing.

Client collection reports are bounded by deterministic spawn and duration validation. They do not prove every movement or collision occurred. Redis transactions prevent repeated submissions from multiplying contributions.

Playtest community: https://www.reddit.com/r/octo_drop_dev2/


## Deployment transport workaround

Use `npm.cmd run playtest:compressed` with CLI 0.15.6 if AppVersion/Create reports a delayed authentication error. The helper gzip-encodes only the normal HTTPS AppVersion/Create JSON request. Reddit accepted this content encoding in the verified v0.0.2.72 playtest deployment. The CLI continues to own authentication and installation.

The uncompressed request returned HTTP 401 after 83.94 seconds while authenticated account requests succeeded. Compressed version requests returned HTTP 200 in 26.67 and 41.01 seconds. This matches the payload-related failure reported in https://github.com/reddit/devvit/issues/302. The exact internal Reddit timeout is not observable from the client.

Server source maps are also disabled to reduce optional build metadata. The CLI still generates its own bundle metadata, so this setting alone does not eliminate the large request. The helper is a local transport workaround, not an official CLI compression flag.


## Final live-playtest polish

Thirty December challenge seeds produce 66?70 spawned items per 60-second run. The balancing assumption is 50 collected items per good run, giving 50 good runs to the 2,500-trash personal target. Actual player collection rates remain unmeasured. Community completion equals 20 personal targets. Existing Redis totals and finalized scores are preserved.

Both menu and pause music buttons control background music only. Gameplay effects continue with music disabled. Preference uses the existing local setting. Shark jaw-close gain peaks are reduced by 40%, with the existing overlap limiter retained.

The expanded and inline HTML now include small critical presentation styles. Optional backend requests and font readiness do not gate inline visibility. Phaser remains isolated from the inline entrypoint. The expanded HTML loader exists before JavaScript, with its exit delay removed. Reddit webview creation and delivery latency remain outside application control.

One cover-scaled CSS underwater background fills the presentation behind the transparent fixed-world canvas. This avoids duplicate background seams and dark letterboxing while preserving physics and input coordinates. Canvas tap highlighting and touch callouts are disabled. Physical Reddit verification of the reported movement flash remains required.

Source artwork remains limited to a 325x153 logo, 852x393 menu background and 850x393 gameplay background. No higher-resolution original was found in the repository or matching local source files. These assets have not been enlarged and represented as HD. Raster asset size and source texture dimensions are unchanged. The two menu audio SVGs add about 5.3 KB to menu-essential loading and reuse gameplay textures.

Local Chromium first-contentful-paint was 644 ms in one development-server run. This is a local observation, with no comparable cold/warm Reddit baseline. No measured Reddit startup speedup or physical audio-mix approval is claimed.

Verified deployment for this polish pass: Devvit v0.0.2.74, r/octo_drop_dev2. TypeScript, ESLint, 42 unit tests, production build and five local Chromium viewport/navigation scenarios passed. Physical-device sound mix and movement-flash verification remain pending.
