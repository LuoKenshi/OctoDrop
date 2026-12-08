# Octo Drop — Devvit Web Application

Octo Drop is a 60-second underwater trash-cleanup game built with TypeScript and Phaser 3 (`3.90.0`), running inside Reddit's Devvit Web platform (`@devvit/web@0.15.6`).

## Project Structure

```text
octo-drop/
├── devvit.json                        # Devvit app slug, entrypoints, menu actions, triggers
├── package.json                       # Dependencies and npm/Devvit scripts
├── vite.config.ts                     # @devvit/start/vite client + server bundler config
├── vitest.config.ts                   # Vitest configuration for gameplay unit/simulation tests
├── tools/                             # Split TypeScript configs (client, server, shared, vite)
├── public/
│   └── assets/
│       ├── backgrounds/
│       │   ├── background.webp        # Launch screen backdrop
│       │   └── play-screen.webp       # 850x393 gameplay backdrop
│       ├── gameplay/
│       │   ├── octopus-idle.png       # Sprite 1 (launch UI / excluded from active swimming)
│       │   ├── octopus-flat.png       # Sprite 2 (IDLE / SINKING)
│       │   ├── octopus-extended.png   # Sprite 3 (BOOSTING)
│       │   ├── octopus-streamlined.png# Sprite 4 (DASHING)
│       │   ├── shark-closed-mouth.png
│       │   ├── shark-open-mouth.png
│       │   ├── trash-bottle.png
│       │   ├── trash-ring.png
│       │   ├── trash-can.png
│       │   └── trash-gear.png
│       └── ui/
│           └── title.webp             # Octo Drop title logo
├── src/
│   ├── client/
│   │   ├── splash.html / .css / .ts   # Lightweight inline Reddit feed launch view
│   │   ├── game.html / .css / .ts     # Expanded gameplay view mounting OctoDropEngine
│   │   ├── vite-env.d.ts
│   │   ├── game/                      # Standalone Phaser gameplay engine
│   │   │   ├── config/                # constants, gameConfig, modeConfig, movementConfig, sharkConfig, trashConfig
│   │   │   ├── contracts/             # playerTypes.ts, attemptPolicy.ts (attempt & leaderboard contracts)
│   │   │   ├── core/                  # OctoDropEngine, EventBus, SeededRandom, TemporaryDailySeed, PracticeSeed
│   │   │   ├── entities/              # OctopusPlayer, OctopusSpriteStateMachine, SharkHazard, TrashItem
│   │   │   ├── input/                 # InputController
│   │   │   ├── scenes/                # BootScene, MainMenuScene, LeaderboardScene, PlayScene
│   │   │   ├── systems/               # ScoreManager, SessionStateManager, TutorialStateMachine, TrashManager, TrashSpawnScheduler, SharkManager, SharkSpawnScheduler, SweptCollision
│   │   │   └── ui/                    # TemporaryDebugHud, TemporaryTouchControls, TutorialOverlay, DebugHitboxOverlay
│   │   └── __tests__/                 # Vitest gameplay & deterministic simulation test suites
│   ├── server/
│   │   ├── index.ts                   # Hono server entrypoint (bundled to dist/server/index.cjs)
│   │   ├── core/post.ts               # Custom post creator (reddit.submitCustomPost)
│   │   └── routes/                    # api.ts, menu.ts, triggers.ts
│   └── shared/
│       └── api.ts                     # Shared client/server types
└── dist/                              # Built output (dist/client/* and dist/server/index.cjs)
```

## Gameplay Engine & Entrypoints

- **Gameplay Engine Location**: `src/client/game/core/OctoDropEngine.ts` (Phaser `3.90.0`, with an injected Reddit API client).
- **Client Entrypoints** (`devvit.json`):
  - `default` (`inline: true`): `src/client/splash.html` (`src/client/splash.ts`) — lightweight inline launch card calling `requestExpandedMode(event, 'game')` on user click.
  - `game`: `src/client/game.html` (`src/client/game.ts`) — expanded gameplay view mounting `OctoDropEngine` inside `#game-root`.
- **Server Entrypoint**: `src/server/index.ts` -> builds to `dist/server/index.cjs`:
  - Moderator menu action: `POST /internal/menu/post-create` ("Create Octo Drop post").
  - Install trigger: `POST /internal/triggers/on-app-install`.
  - Daily challenge and progression API: `/api/*` (`src/server/routes/api.ts`).

## Required Dependencies

- Runtime: `@devvit/start` (`0.15.6`), `@devvit/web` (`0.15.6`), `@hono/node-server` (`2.1.6`), `devvit` (`0.15.6`), `hono` (`4.13.17`), `phaser` (`3.90.0`).
- Dev / Tooling: `typescript` (`6.0.3`), `vite` (`8.3.7`), `vitest` (`^4.1.12`), `eslint` (`10.14.0`), `typescript-eslint` (`8.72.2`), `@types/node` (`^24.13.3`).
- Node.js `>=24.0.0` (verified on Node `v26.13.1`).

## Mounting & Destroying `OctoDropEngine`

Mount inside a sized DOM container (`clientWidth > 0 && clientHeight > 0`), and always destroy on unmount/page disposal to prevent duplicate canvases or input listeners:

```ts
import { OctoDropEngine } from './game/core/OctoDropEngine';
import { getTemporaryUtcDailySeed } from './game/core/TemporaryDailySeed';

const container = document.getElementById('game-root');
if (!container) throw new Error('Missing #game-root');

const engine = new OctoDropEngine(container, {
  seed: getTemporaryUtcDailySeed(),
  showTemporaryControls: true, // set false when React supplies production controls
  showDebugHud: true,          // set false when React supplies production HUD & modals
  showDebugHitboxes: false,
});

// If the container resizes independently of window.resize:
engine.refreshScale();

// On view disposal / React useEffect cleanup:
engine.destroy();
```

### Configuring Gameplay UI

Pass both flags as `false` in `OctoDropEngineOptions`:

```ts
const engine = new OctoDropEngine(container, {
  seed: authoritativeDailySeed,
  showTemporaryControls: false,
  showDebugHud: false,
  showDebugHitboxes: false,
});
```

When disabled, `PlayScene` omits `TemporaryTouchControls` and `TemporaryDebugHud` while keeping all gameplay physics, keyboard/pointer boost input, deterministic schedulers, and `EventBus` emissions active.

## Providing the Daily Seed

The daily start endpoint supplies the authoritative UTC seed and run ID. Trash and shark schedules use separate deterministic random streams. A run crossing midnight retains its authorized date. Play Again obtains the current server date and personal multiplier.

## Available Engine Methods & Events

### `OctoDropEngineApi` Methods

- Navigation: `getCurrentScreen()`, `getGameplayMode()`, `goToMainMenu()`, `startDailyChallenge(seed?)`, `startTutorial(startInPractice?)`, `openLeaderboards()`, `abandonRunToMainMenu()`, `getTutorialStep()`
- Lifecycle: `startSession(seed?)`, `pauseSession()`, `resumeSession()`, `resetSession(seed?)`, `destroy()`
- Seed: `setSeed(seed)`, `getSeed()`
- Controls: `setHorizontalInput(direction, active)`, `triggerBoost()`, `triggerDash()`, `releaseAllInputs()`, `resetPlayer()`, `resetScore()`
- Viewport: `refreshScale()`
- Snapshots: `getPlayerState()`, `getPlayerFacing()`, `getDashStatus()`, `getPlayerSnapshot()`, `getScoreSnapshot()`, `getSessionSnapshot()`, `getRemainingTimeMs()`, `getRunResult()`
- Events: `on(event, handler)` -> returns unsubscribe function `() => void`

### `GameplayEvents`

- Navigation & Tutorial: `'navigation:changed'`, `'tutorial:stepChanged'`
- Player: `'player:ready'`, `'player:stateChanged'`, `'player:facingChanged'`, `'player:boosted'`, `'player:dashed'`, `'player:dashCooldownChanged'`, `'player:died'`, `'player:reset'`, `'player:snapshot'`
- Collectibles & Score: `'trash:spawned'`, `'trash:collected'`, `'trash:missed'`, `'score:changed'`
- Sharks: `'shark:spawned'`, `'shark:despawned'`
- Session: `'session:started'`, `'session:paused'`, `'session:resumed'`, `'session:timerChanged'`, `'session:ended'`, `'session:reset'`, `'session:abandoned'`

## Commands

### Tests, Typecheck, Lint, and Build

```powershell
npm.cmd run test:types
npm.cmd run lint
npm.cmd run test:unit
npm.cmd run build
```

### Reddit Playtesting, Private Upload, and Post Creation

```powershell
# 1. Verify authenticated Reddit account
npx.cmd devvit whoami

# 2. Build client and server bundles
npm.cmd run build

# 3. Start live playtest in your test subreddit (< 200 subscribers)
npx.cmd devvit playtest r/<your_test_subreddit>

# 4. Upload a private app version
npx.cmd devvit upload

# 5. Install the uploaded version into your test subreddit
npx.cmd devvit install r/<your_test_subreddit>

# 6. Inspect app details / version info and stream logs
npx.cmd devvit view
npx.cmd devvit logs r/<your_test_subreddit>
```

Installing the app triggers `onAppInstall` (`/internal/triggers/on-app-install`) to create an initial post. Moderators can also create a new post from the subreddit menu (**Create Octo Drop post** -> `/internal/menu/post-create`).

## Final progression and audio

Competitive attempts are unlimited. The server authorizes each UTC day's deterministic challenge and run identifier. Personal daily trash accumulates across valid completed attempts, with a 100-trash target. Multipliers are locked at run start: 1x below 50 trash, 1.25x at 50, and 1.5x at 100. Final scores use nearest-integer rounding of the complete base score.

The global community reef retains its 1,000-trash daily target. Contributors rank by actual all-time trash, with today's contribution shown separately. Daily high scores remain accessible through the ranking toggle. Practice is excluded. One Redis transaction records the receipt, global and personal daily contributions, all-time total, contributor ranking, and daily best score.

Personal and all-time tracking begin with deployment of this progression update. Historical run receipts expire after 48 hours and have no persistent per-user index. Existing global reef and daily score records cannot reliably reconstruct historical per-player totals. Existing records are retained without inventing historical contributions.

Share Score requires confirmation and uses accepted server statistics. Failed or ambiguous posting attempts retain duplicate protection and offer copy/open-post fallback. Run submissions retain pending recovery.

The director's procedural Web Audio music, first-gesture unlock, mute control and shark jaw-close chomp are preserved. No audio downloads are added. Lilita One remains bundled locally with its license.

## Verification and limitations

TypeScript, lint, unit tests and production build are required before deployment. Browser checks use mocked API responses and cover desktop, mobile portrait, manual rotation, native landscape, replay, tutorial and practice. Physical-device layout, audible sound quality, and live multi-user progression require Reddit testing.

Client collection reports are bounded by deterministic spawn and duration validation. They do not prove every movement or collision occurred. Redis transactions prevent repeated submissions from multiplying contributions.

Playtest community: https://www.reddit.com/r/octo_drop_dev2/
