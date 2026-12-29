# Veyra

An open-source tool for making animated, interactive 3D in the browser. It has three parts:

- **Playground** (`/`): six ready-made scenes that anyone can change and play with. No account.
- **Studio** (`/studio/`): import models, build and light scenes, animate them on a timeline, order cameras into a journey, turn them into small games, and publish them as web pages. A guide leads new people through a first game. On the live site it opens for people who sign in with GitHub and are approved.
- **Review** (`/review/`): for teams that make models and shots in Blender. They send versions, and a reviewer comments on the exact spot in the browser, approves or asks for changes. A proof of concept.

Projects stay in their author's browser, and a project file is a plain zip. For those, the server only knows who may open the studio. The review is different: what is sent there is stored, for the people in that project.

| Phase | What it adds | State |
| --- | --- | --- |
| 0 | Player: draws, animates and reacts from a JSON scene | Done |
| 1 | Scene editor: import, place, light, undo, autosave, project files | Done |
| 2 | Timeline and interactions in the editor | Done, apart from trying it with a newcomer |
| 3 | Publishing a site folder and to GitHub Pages, and scroll reactions | Done, apart from trying it with real people and a real repository |
| 4 | Game layer: physics, movement, win conditions | Done, apart from trying it with real people |
| 5 | Open playground, and sign-in with approval for the studio | Done, apart from trying it with real people |
| 6 | The whole loop in one scene: shape, look, cameras, play | Done, apart from one person going all the way in ten minutes |
| 7 | The workspace: a dark studio with four modes, better light, materials, one style everywhere | Done, but for one person's verdict |
| 8 | The first ten minutes: a start window, a guided first game, one-press movements | Done, apart from trying it with a newcomer |
| 9 | Things that work by themselves: doors, drawers, cars, lamps, switches, fans, balls, cloth, glass and characters, and playing inside the studio while building | Built: also [recognised in imported models](specs/phase-9-things-that-work.md). Still to be tried on a phone |
| 10 | A history that can be changed: every step is kept, an early one can be changed, and the later ones follow | Done for Veyra's own shapes, with several versions of a scene side by side and merging. [Characters that adapt](specs/phase-10-change-the-past.md) are not built |
| 11 | Act a move in front of a webcam, and a character does it. Film the scene with a phone that you carry around | [Built](specs/phase-11-direct-it.md). Still to be tried on real phones |
| 12 | Your style: Veyra learns the look of your scenes and gives it to others | [Built](specs/phase-12-your-style.md). Still to be tried blind by people |
| 13 | Build while they play: friends open a link and walk around in the scene you are building | [Built](specs/phase-13-build-while-they-play.md). Still to be tried by friends on other networks |
| 14 | Objects from photos | [Planned](specs/the-six-features.md), not built |
| 15 | Detailed shapes with [Blender's engine](specs/phase-15-the-engine-in-the-studio.md), running in the browser | The first slice is built: one shape of hundreds of thousands of faces, from start to publishing. Not tried in Safari on a Mac, or on a computer with 8 GB |
| 16 | Ready-made characters: twelve everyday people from [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) (MIT) and nine fantasy ones by [KayKit](https://kaylousberg.com) (CC0), rigged, animated and picked from pictures | [Built](specs/phase-16-ready-made-characters.md) |
| 17 | Review for CGI teams: versions of models, shots and renders from Blender, comments that find their spot again in the next version, approval, and the cut | [Built as a proof of concept](specs/phase-17-review.md). Still to be tried by a real team |
| 18 | Ask for it: an agent builds and changes things from text in the open scene, with your own key for Claude, Gemini or another AI service. Every action is a step that can be changed by hand | [Built as a proof](specs/phase-18-ask-for-it.md). Actions written by hand pass for ten props with two changes each. No model has been scored yet |

Each phase starts from a written spec. See [`specs`](specs/README.md).

## Run it

Needs Node 22, from 22.18 on.

```sh
npm install
npm run dev        # the playground; open the address it prints
npm run dev:studio # the studio, without sign-in and without detailed shapes, which need the built one
npm run dev:demo   # the player demo and speed test
npm run dev:review # the review with its server, kept in memory, without any account
npm run blender-test # tries the add-on in real Blender: pip install bpy numpy, and say where with BLENDER_PYTHON
npm run check      # types
npm test           # scene format, playback, edits, project files, storage
npm run build      # the whole site in apps/playground/dist, and the demo in apps/demo/dist. Fetches the engine, 49 MB, the first time
npm run characters -- <folder>  # makes the ready-made characters again from KayKit's files, see the script
npm run people -- <folder> <made>  # and the people from Rocketbox's, which needs Blender
npm run character-pictures      # and their pictures, after a build
npm run pictures   # takes the playground's scene pictures again, after a build
npm run proof      # asks a real model for ten props and scores them, after a build. It asks for your key and costs money: see scripts/proof.mjs. With "-- --replay" it plays actions written by hand instead
npm run size       # fails if the player passes 250 KB compressed
npm run spec       # fails if an acceptance criterion has no test
npm run e2e        # drives both built apps in Chrome; set CHROME to its path if needed
npm run verify     # all of the above, which every merge must pass
```

Every push is verified on GitHub. Vercel builds each branch, and `main` is the live site. Push finished work to `staging`, not to `main`: when every test passes there, GitHub moves `main` to it. `vercel.json` holds the build steps and the site's security headers, and the browser tests run with those same headers.

## Layout

| Folder | What it holds | May depend on |
| --- | --- | --- |
| `packages/core` | Scene format, validation, edits, undo, the steps that made a scene (`@veyra/core/recipe`), its versions and how they merge (`@veyra/core/versions`), keyframe playback. No 3D code | zod |
| `packages/player` | Drawing (`view.ts`), model loading, reactions, physics, and what makes doors, cars, cloth and the other things work (`things.ts`, a file for each) | core, three.js |
| `packages/phone` | How a phone and the studio find each other and talk directly, and all that a phone can say | core |
| `packages/scenes` | The ready-made scenes and their pictures, for the playground and the studio | nothing |
| `apps/playground` | The playground, login and admin pages, and the page that turns a phone into the camera | core, phone, player, scenes, React |
| `apps/editor` | The studio: `store.ts` holds all state, `viewport.ts` the 3D view, `ui/` the panels, `agent/` what builds from text | core, phone, player, scenes, engine, React |
| `engine` | Our build of Blender for the browser: how it is made (`build.sh`, `patches`), how the studio talks to it (`host`), and its own tests. The built files are on the branch `engine-files` | nothing |
| `apps/review` | The review page. `stage/` shows a version and finds a comment's spot in it | player, three.js, React |
| `blender` | The add-on that sends to the review (`veyra_review`), its trial in real Blender, and what makes the samples | Blender |
| `server` | Sign-in and approval, and the review's projects and files (`review/`). `api/index.js` and `middleware.js` connect it to Vercel | postgres, Vercel Blob |
| `proof` | The ten props that the agent is scored on: requests, checks, and actions written by hand | the built studio |
| `apps/demo` | A published page as a visitor sees it | player |

The scene format is defined in `packages/core/src/format.ts`. The editor and the player draw through the same `SceneView`, so the editor shows what visitors get. The player must never import from the editor.

## Run your own copy

The playground needs nothing. For sign-in, set these on the server. Without them the login page says that sign-in is not set up.

| Variable | Value |
| --- | --- |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | From a GitHub OAuth app whose callback address is `https://<your site>/api/auth/callback` |
| `SITE_ADDRESS` | `https://<your site>`, if the site can be opened at more than one address. GitHub accepts only one, so signing in moves there |
| `DATABASE_URL` | Any Postgres. The tables are made on first use |
| `ADMIN_GITHUB_ID` | The number of the GitHub account that approves people, from `https://api.github.com/users/<name>` |
| `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN` | Set by Vercel when a private Blob store is connected to the project. Without them the review says that it is not set up. Another storage needs only the four calls of `server/review/blobFiles.js` |

Changing the client secret signs everyone out. The live site uses Supabase's free plan, through its shared pooler with a role that reaches only its own schema. The pooler's host has a cluster number, so copy it from Supabase's Connect dialog. Also, `vercel.json` asks the database a question every 4 hours so that it is not paused.

## Editor shortcuts

`1` to `4` choose Shape, Look, Animate or Play, `?` lists the shortcuts, `W` move, `E` turn, `R` resize, `F` zoom to the selection, `Escape` stops Play here, `Delete` delete, `Ctrl+D` duplicate, `Ctrl+Z` undo, `Ctrl+Shift+Z` redo. On a Mac, use `Cmd` for `Ctrl`. While an animation is open, `Space` plays and pauses, and the arrow keys move the playhead or the focused key by 0.05 s.

## Known limits

- A project file holds the whole history and every version, also things that were deleted. Folding early steps into one removes them for good. A published page never holds it.
- A step that worked on one face, edge or corner finds it again by where it came from. When an earlier change took it away, or two parts fit equally well, the step is marked instead.
- Models must be self-contained `.glb` files under 10 MB and 500,000 triangles, and 40 MB together in a project. Draco and KTX2 compression are not supported; meshopt is.
- An open animation records every change to placement, colour and camera. Choose another mode to edit the scene itself.
- A shape can have up to 2,000 faces. With "Add detail" it can have 500,000 triangles, but then its colour cannot be animated. Shapes cannot be joined together yet. A box, cylinder or ball can be cut out of one, but only by asking for it.
- Asking for things needs a key of your own, best one only for Veyra and with a spending limit. It is never stored, and [the spec](specs/phase-18-ask-for-it.md) says what it is safe from and what not. No service has built anything with a real key yet. A local model needs a context of at least 32,000 tokens, and its program has to allow calls from the page. Costs are worked out from list prices, or counted in tokens where those are not known. The talk is gone after a reload, and what was built stays.
- Detailed shapes need Chrome, Edge or Firefox on a computer. They are not offered on phones, or in Safari, where nobody has tried them. The page has to be isolated (`Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`, as in `vercel.json`).
- While detailed shapes are edited, changing an early step works only if the later ones still fit. Otherwise the change is taken back.
- While a journey has stops, it decides what visitors see, and a recorded camera move is not shown. Shadows reach only about 6 units from the middle of the scene, so a camera far from there sees none.
- The review takes `.glb`, `.mp4`, `.png` and `.jpg` files up to 100 MB, and 900 MB for the whole site. Vercel's free Blob plan allows 10 GB of downloads a month, and when that is used up the files cannot be opened for 30 days. It never charges. Hair, fluids, compositing and Blender's own light are not in a 3D version, only in a render.
- The review's comments keep their spot when a mesh is edited or rebuilt, as long as the new surface is near the old one. Otherwise they say "Check position".
- Colour and opacity can be changed and animated on basic shapes, not on models.
- A scene can have up to eight lamps, and they cast no shadows. There is no sound.
- The camera that follows the player does not move around walls, so a wall between them hides the player.
- Only Veyra's own shapes, or things that an author marks by hand, can work as a door, a car or anything else. A car needs its wheels as separate parts, and nobody steers it but the player. While the scene runs in the studio, a journey does not play. Preview shows it.

## Licence

The scene format, the player, the playground and everything a published page contains are under the MIT licence. The studio (`apps/editor`) and `engine` are under the GNU General Public License, version 3 or later, because the studio works with Blender's engine. So is the add-on in `blender/veyra_review`, because it runs inside Blender. The review page and its server are under MIT. What people make with it is theirs. The demo robot is generated by `scripts/make-robot.mjs`, so no outside artwork is included. The build fetches Google's [pose model](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) (Apache-2.0) for acting in front of a webcam. How Veyra's own part of that was taught is in [scripts/acting](scripts/acting/README.md).
