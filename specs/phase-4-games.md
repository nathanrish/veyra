# Phase 4: a first game layer

Built in two parts: the player that runs games, then the studio's controls for making them.

## Purpose

An author can turn a scene into a small game, such as "collect three coins before time runs out", without writing code. It publishes the same way as any other scene.

## Decisions

- **Small on purpose.** One player, solid things, falling things, touch zones, counters, a timer, winning and losing. That covers collecting, dodging and reaching a goal.
- **Reactions stay the only logic.** Games add new things that can happen and new things to do, not a second system to learn.
- **Rapier does the physics.** It is open source (Apache 2.0) and mature. It adds about 1.6 MB compressed, so only pages that use physics carry it.
- **The first player gets ground to stand on.** Making something the player also makes the floor solid, if nothing is solid yet, and says so. Otherwise every new game would begin with a fall.
- **Reactions arrive filled in.** A thing the player touches disappears and counts. A counter wins when everything that adds to it has happened. Both are easy to change.
- **Try it in Preview.** The editor does not simulate while editing, so nothing moves by itself under the author's hands. Since [phase 9](phase-9-things-that-work.md) it also runs in the studio, when the author presses Play here.
- **Playing again starts from scratch.** Nothing is remembered between games.

## Not in this phase

- Enemies that think, several levels, saved scores, sound and multiplayer.
- More than one player, first-person view, and turning the camera by hand.
- A player that rides a moving platform. Platforms can move and block, but do not carry.
- Combining a game with a page that scrolls. The game's keys are the ones that scroll.

## Acceptance criteria

### Moving and touching

| ID | Proof | Criterion |
| --- | --- | --- |
| P4-01 | auto | An object can be made the player, solid, falling, or a zone that notices touch. Only one object is the player. |
| P4-02 | auto | The player walks with the arrow keys or W, A, S and D, relative to what the camera sees, and turns to face where it goes. |
| P4-03 | auto | The player jumps to the chosen height, only from the ground, and lands on solid things. |
| P4-04 | auto | Solid things stop the player, including imported models with their real shape. Hidden things do not. |
| P4-05 | auto | Falling things drop, rest on solid things, and can be pushed. |
| P4-06 | auto | "The player touches it" happens once each time the player arrives, not on every frame. |
| P4-07 | auto | A player that falls off the world returns to the start, and a reaction can count it. |
| P4-08 | auto | The camera follows the player or stays put, as chosen. |
| P4-09 | auto | On a touch screen, a stick and a jump button appear, and work at the same time. |

### Rules

| ID | Proof | Criterion |
| --- | --- | --- |
| P4-10 | auto | Counters start at a chosen number, change by a chosen amount, and show on screen if wanted. |
| P4-11 | auto | Reactions can happen when a counter reaches a number, going up or down, and after a number of seconds of play. |
| P4-12 | auto | A reaction can end the game as won or lost, with the author's message. After that nothing else counts. |
| P4-13 | auto | A game waits for Start, which says how to play. Play again puts everything back as it was. |
| P4-14 | auto | Rules that set each other off without end cannot freeze the page. |

### Editing and publishing

| ID | Proof | Criterion |
| --- | --- | --- |
| P4-15 | auto | The gate: from an empty project, a game with a player, coins, a counter, a win and a loss is made with the editor's own controls, published as a site folder, and can be won and lost there. |
| P4-16 | auto | The start window offers a small finished game to change. It can be won. |
| P4-17 | auto | Duplicating an object copies its reactions, so a second coin works like the first. |
| P4-18 | auto | Deleting a player, an object or a counter also removes the rules that need it, and undo brings them back. |
| P4-19 | auto | A page without physics neither includes nor downloads the physics engine, and stays under 250 KB before models. |
| P4-20 | auto | Projects made before this phase open unchanged. |

### Quality

| ID | Proof | Criterion |
| --- | --- | --- |
| P4-21 | auto | The start, playing and end screens and the game controls in the editor have no accessibility violations that an automated checker can find, at WCAG 2.1 AA. |
| P4-22 | auto | The same input gives the same result, whatever the screen's frame rate. |
| P4-23 | person | A game runs at 30 frames per second or better on a mid-range phone, and its touch controls feel right. |
| P4-24 | person | Someone new makes a small playable game with no code and no help. |
