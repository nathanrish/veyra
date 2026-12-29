# Phase 18: ask for it

An author writes "a wooden lantern with a door that opens" and an agent builds it in the open scene. Then they write "make the door wider", or change it by hand, or both.

The idea came from [Bob](https://github.com/Bndrwe/bob). Only the idea is taken: none of its code, and Blender's engine stays the engine.

## What we do not know

Whether a model builds things that are **right** and can still be **edited by hand** afterwards. Everything else here is ordinary work. So this phase is a proof: ten props from text, each followed by two change requests, scored. If it fails, the actions, the measuring and the cut tool are still useful to authors, and the agent is switched off.

## Decisions

- **The agent has hands, not a console.** It works through a short, fixed list of actions with checked input. It never sends code. What can be done wrongly is therefore known, everything it does can be stored as a step, and a scene from a stranger that says "ignore your instructions" can at worst lead to an ugly chair.
- **An action is an ordinary step.** It goes through the same store as a press of a button, so undo, the history, versions, saving and publishing need nothing new. There is no "AI object".
- **Things are made of named parts.** A lantern is a group with a base, posts, a roof and a door, not one melted mesh. That is what makes "make the door wider" answerable, by the agent and by a person. Text-to-3D services give one mesh, and that is the difference we are betting on.
- **Simple parts stay simple.** Blender's engine is used where a part needs it: cutting, smoothing, more detail. A plain box stays a plain box, whose colour can be animated.
- **It measures before it looks.** Sizes, open edges and parts that touch nothing are worked out exactly and cost a few words. Pictures cost more and are for what numbers cannot say.
- **To change something, it prefers to change the step that made it.** "Make the hole bigger" changes the cut in the history, and does not add another cut.
- **Authors bring their own key.** Veyra pays for nothing and sees nothing: the browser talks to the AI service directly, without a relay of ours. A relay would put everybody's keys in one place.
- **The page can use a key, and cannot read it.** A small worker of its own, the keeper (`agent/keeper.ts`), holds the keys and makes the calls. There is no message that asks it for a key. It puts a key only into requests to the address that the key was given for, and only to the paths that a talk needs, follows no redirects, and takes the key out of whatever a service sends back. The site's rules let the page itself reach no AI service.
- **Keys are never stored.** They are gone when the page closes or loads again. A password manager is a better place than a browser's storage, which every script of the site can read. "Remember" was built first, and taken out again for this reason.
- **Any service, through three adapters.** Rishinath asked for this: any AI key should do. `Talk` in `agent/talk.ts` is all that the loop knows of a model. Claude and Gemini each have their own adapter, because both need what a model thought to be sent back in their own way. Everything else goes through OpenAI's chat format, which OpenAI, OpenRouter, xAI, most other services and local programs speak. `agent/services.ts` lists them.
- **A custom address does not weaken the page.** Only the keeper may connect to any `https` address or to this computer, and it is about 50 lines long and uses no libraries. A key that is given for one address cannot go to another.
- **Unknown prices are not guessed.** Where neither we nor the service name a price, the panel counts tokens, and the limit is one on tokens.
- **What a model lacks is said.** Without pictures it goes on by measuring. Without tools it cannot build, and the panel says so.
- **A limit on money, not only on steps.** One request stops by itself at a sum the author can change. The sums are worked out from list prices, so they are close, not exact.
- **Proof without a key is labelled as such.** The actions for the ten props were also written by hand, by Claude while building this phase. Playing them back proves that the actions are enough, that the checks work, and that the results can be edited. It says nothing about how well a model does by itself, and no report may suggest that.

## Risks

| Risk | What is done |
| --- | --- |
| Somebody's key leaks. | See "What a key is safe from" below. |
| A scene from a stranger holds words that try to steer the agent. | Its actions cannot open an address, read a key or run code, so there is nothing to send a secret with. The worst is a spoiled scene, which one press takes back, and tokens up to the limit. |
| A free key lets few answers through. Google allows some a minute and few a day. | The agent waits when a minute is full and says so, and stops with a clear sentence when a day is. |
| A service changes its format or its models. | Models can be typed in by name, and names are fetched from the service. |
| Parts stand in the right place by the numbers and still look wrong. | Pictures from several sides, and a person's verdict in the proof. |
| A long talk becomes expensive, because every answer reads all of it again. | The start of the talk is cached by the maker, results are short, and pictures are small. The panel shows the cost as it grows. |
| Cutting makes a shape detailed, and then its colour cannot be animated. | Said in the action's description, so the agent cuts only where needed. |

## What a key is safe from

| Danger | What stands against it | What remains |
| --- | --- | --- |
| Veyra's servers or logs | They never get it. | Nothing |
| Saved projects, history, published pages, friends who join | The key is in none of them, and a test searches for it. | Nothing |
| The browser's storage, or a computer that is used by others | It is never stored. | An open tab can be used until it is closed or the key is forgotten. |
| A script that gets into the page | No outside scripts are allowed. After the key is handed in, it is not in the page's memory, and a test searches that too. | Such a script could read the next key as it is typed, and use the keeper for requests while the page is open. |
| A key that is sent to the wrong service | Each key is tied to one address. Keys whose maker shows in their first letters are refused elsewhere, and so is a request that has a key in its words. | A key without such letters can be typed in for the wrong service. |
| A malicious library in Veyra's own code | Versions are fixed in `package-lock.json`, and the keeper uses none. | It would be like a script that got into the page. |
| A browser extension, or a virus on the computer | Nothing that a site can do. | All of it |
| The AI service itself, or an address that the author typed | Only `https`, or this computer. | They see the key, requests and pictures. |

So an author should make a key only for Veyra, with a spending limit, and delete it when it is not needed any more. That limits what a leak can cost, whatever its reason.

## How it fits together

```
AgentPanel ── request ──> Agent (the loop) ── say() ──> Talk: Claude, Gemini or OpenAI's format
                            │                                          └──> keeper (a worker, holds the key) ──> the AI service
                            │ one action at a time, checked
                            v
                          actions ──> EditorStore ──> steps of the history ──> scene
                            │                └──> Blender's engine
                            ├──> measure      sizes, open edges, what touches what
                            └──> Viewport     pictures from several sides
```

## Not in this phase

Rigging and keyframes by the agent, joining shapes, textures, importing models, OpenAI's newer Responses format (some of its models think only there when they use tools, so here they answer without thinking), talks that go on after a reload, and an agent in the playground.

## Stories and criteria

### S18-1: My key, my money

As an author, I use my own account, and know where my key goes and what I spend.

| ID | Proof | Criterion |
| --- | --- | --- |
| P18-01 | auto | The key goes to the chosen AI service and nowhere else. It is not in the project file, the browser's stored projects, a published page or the console. |
| P18-02 | auto | The key is never stored. After a reload it is gone, and "Forget the key" removes it before that. |
| P18-03 | auto | A wrong key, an empty account, too many requests and no connection are each said in a sentence. The scene keeps what was finished, and the author can go on. |
| P18-04 | auto | The panel shows about what a request has cost, or its tokens where no price is known. At the limit the agent stops, says so, and goes on when it is asked to. |

| P18-24 | auto | Claude, Gemini and any service that speaks OpenAI's chat format can build. The author can change the service or the model between two requests, and the next one knows what was asked before. |
| P18-25 | auto | A model that cannot see pictures goes on without them. One that cannot use tools is refused with a sentence. |
| P18-26 | auto | Another address can be typed in. It has to be `https` or on this computer, and a local program needs no key. |
| P18-27 | auto | The page cannot read a key once it is handed in: it is not in the page's memory, in an answer or in an error. The page can reach no AI service itself. The keeper sends a key only to the address and paths that it is for. |
| P18-28 | auto | A key that is pasted into a request is not sent, and one that shows its maker is not taken for another service. |

### S18-2: Build it in front of me

As an author, I ask for a thing and watch it being built from parts.

| ID | Proof | Criterion |
| --- | --- | --- |
| P18-05 | auto | A request leads to named parts in the open scene. Each action is one ordinary step, listed in the panel, and a press on it opens that step in the history. |
| P18-06 | auto | Only the fixed actions exist. An unknown one, a wrong or missing value, a number outside its limits or a part that is not there changes nothing, and the agent is told why. |
| P18-07 | auto | The agent can measure: sizes and places, open edges, parts that touch nothing, parts hidden inside others, and whether the thing stands on the ground. |
| P18-08 | auto | The agent can take pictures of one thing from several sides, without handles or other objects in them. The author's own view does not move. |
| P18-09 | auto | The author can stop it at any time. Finished steps stay, and nothing is half done. |
| P18-10 | auto | The engine is downloaded only after the author's yes. After a no, the agent is told and goes on without it. |
| P18-11 | auto | An answer that was cut short or refused never runs an action from it. |

### S18-3: Cut

As an author, I have a hole where I want one, and can still move it tomorrow.

| ID | Proof | Criterion |
| --- | --- | --- |
| P18-12 | auto | A box, a cylinder or a ball can be cut out of a shape. The result has no open edges, and what is gone is as large as it should be. |
| P18-13 | auto | A cut that touches nothing, leaves nothing or goes into a shape with holes in its surface is refused with a reason. |
| P18-14 | auto | The place and size of a cut can be changed later in the history, by hand and by the agent. |

### S18-4: Change it, both of us

As an author, I change what it made by asking or by hand, in any order.

| ID | Proof | Criterion |
| --- | --- | --- |
| P18-15 | auto | A later request works on the same thing, and the agent is told what was changed by hand since. |
| P18-16 | auto | The agent can change an earlier step, and the later ones follow. If they do not fit any more, the change is taken back and the agent is told. |
| P18-17 | auto | Everything from one request can be taken back with one press, as one thing to undo. What the author did by hand meanwhile stays. |
| P18-18 | auto | What the agent made can be selected, shaped, saved, opened again and published like anything else. |
| P18-19 | auto | The panel can be used with the keyboard and passes the accessibility check. |

### S18-5: Is it any good?

As Rishinath, I see honest numbers before we build more on this.

| ID | Proof | Criterion |
| --- | --- | --- |
| P18-20 | auto | Ten props with two changes each have checks that were written before any model was tried. Actions written by hand pass all of them through the real loop, and leaving a part out makes them fail. |
| P18-21 | auto | "Editable" is tested, not assumed: for each prop a face is pulled, a number of an early step is changed, everything is undone, and the project is saved and opened again without a difference. |
| P18-22 | auto | The report says who wrote the actions, shows pictures from several sides, and gives checks, cost and time for each prop. |
| P18-23 | person | With a real model at least 8 of 10 props and 16 of 20 changes pass their checks, all of them are editable, and Rishinath calls at least 8 of 10 right from the pictures. The median cost of a prop with its two changes is written down. |

## The ten props

The checks of each are in `proof/props.mjs`. A check looks at the scene, never at the talk.

| Prop | First change | Second change | What it tries |
| --- | --- | --- | --- |
| Table | 20 cm taller | round the edges of the top | Parts that must meet, a change that moves others |
| Mug | a wider handle | paint the outside blue | Cutting, a hollow, a ring |
| Bookshelf | one more shelf | a back panel | Even spacing |
| Lantern with a door | make the door open the other way | a warmer, brighter light | A moving part and a lamp |
| Chest of drawers | drawers in another colour | longer | Several moving parts |
| Barrel | an iron hoop in the middle | lay it on its side | Bulging, turning a whole |
| Birdhouse | a bigger hole | a perch below the hole | A cut that is changed later |
| Desk fan | four blades instead of three | spin faster | Repeating around an axis |
| Signpost | a second sign that points the other way | shorten the post | Leaning parts, a change that pulls others along |
| Toy car | bigger wheels | a roof rack | Left and right alike, a car that drives |

## Test cases

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T18-01 | P18-01 | browser | Use a marked key, build, save, publish, and search the project file, the stored projects, the site, the console and all requests for it. It is only in the headers of requests to the maker. |
| T18-02 | P18-02 | browser | Give a key, look into the browser's storage, forget it, give it again and reload. It is stored at no time, and asked for again both times. |
| T18-03 | P18-03 | unit, browser | Answer with 401, 400 for no credit, 429, 529 and a dropped connection. Each has its own sentence, and the next request works. |
| T18-04 | P18-04 | unit | Answers with known token counts add up to the right sum. With a low limit it stops before the next answer, and "go on" continues the same talk. |
| T18-05 | P18-05 | browser | Ask for a stool with a scripted model. Four parts appear, four lines are in the panel, and pressing one opens its step. |
| T18-06 | P18-06 | unit | Call every action with nothing, with a wrong type, with infinity, with a number that is far too large and with a missing part. The scene is the same object afterwards. |
| T18-07 | P18-07 | unit | A stool with one leg moved away, one leg inside the seat and a box without its lid. Each fault is named, and a sound stool has none. A turned plank that only its box touches counts as loose. |
| T18-08 | P18-08 | browser | Take pictures of a red box next to a green one, with the red one selected. No green, no handles, and the camera is where it was. |
| T18-09 | P18-09 | unit, browser | Stop while the model answers, between two actions and during an engine step. The scene is whole each time and the talk can go on. |
| T18-10 | P18-10 | browser | Say no to the download: nothing is fetched and the agent hears it. Say yes: the cut is done. |
| T18-11 | P18-11 | unit | An answer that ends for length, or is refused, with a complete action in it. Nothing is done. |
| T18-12 | P18-12 | browser | Cut each of the three out of a box of an uneven size. The volume is right within 1 percent, and no edge is open. |
| T18-13 | P18-13 | browser | Cut beside the shape, cut all of it, and cut a box without its lid. Three different reasons, and no step. |
| T18-14 | P18-14 | browser | Change the width of a cut in the history panel. The hole is wider and the steps after it are still there. |
| T18-15 | P18-15 | unit | Move a part by hand between two requests. The second request says so. |
| T18-16 | P18-16 | unit, browser | Change the size of an early part: the later pull on it follows. Change a cut so that a later step loses its face: it is as before, and the agent hears why. |
| T18-17 | P18-17 | unit, browser | Build, change a colour by hand, take the request back: the parts are gone and the colour stays. One undo brings them back. |
| T18-18 | P18-18, P18-21 | browser | For each of the ten props: pull a face, change a number of an early step, undo both, save, open again and compare. Publish one. |
| T18-19 | P18-19 | browser | Go through the panel by keyboard, and check it before, during and after a request. |
| T18-20 | P18-20 | browser | Play the actions written by hand for ten props and twenty changes through the real loop. All checks pass. Leave out one part of each: at least one check fails each time. |
| T18-21 | P18-22 | browser | The report of a playback carries its label and holds a picture and all numbers for each prop. |
| T18-23 | P18-24, P18-25, P18-26 | unit, browser | Build with a scripted Gemini, OpenAI and local program in one talk. Each request has the form that its service insists on. Refuse pictures, thinking and tools. Type addresses that are not safe. |
| T18-24 | P18-27 | unit, browser | Search a snapshot of the page's memory for the key after a request. Call three AI services from the page. Ask the keeper for addresses that only look alike, and let a service repeat the key. |
| T18-25 | P18-28 | unit, browser | Paste a key into a request, and a Gemini key into the form of OpenAI. Nothing is sent. |
| T18-26 | P18-24, P18-26 | person | One request each with a real key for OpenAI, OpenRouter and xAI, and with a local model from the live site. Whether they let a browser call them is only known then. |
| T18-22 | P18-23 | person | `npm run proof` with a key, outside a shared computer. Then Rishinath looks at the pictures. |
