# Phase 13: build while they play

Idea 3 of [the six features](the-six-features.md), for more than one person. A friend opens your link and walks around while you are still building.

Phase 9 already lets one person build in a running scene. This phase lets others in.

## Decisions

- **The author's browser is in charge.** It runs the game and tells guests what happened. This needs no game servers. When the author leaves, the room waits.
- **Guests connect to the author's browser directly.** The first plan was a relay on a server, which needs an account somewhere and has a daily allowance. The site already introduces a phone to a computer ([phase 11](phase-11-direct-it.md)), and introduces guests in the same way: it passes on one message each way, and forgets it. After that no scene and no movement comes past the site. This is free however long people play. It costs three things: some company and guest networks prevent it, the author can find out the network address of a guest and a guest that of the author, and the author's upload carries everyone.
- **Guests have the scene with the game taken out.** What opens, falls and counts happens in the author's browser only. A guest's browser shows what it is told, and tells what the guest touched, clicked or used.
- **Each guest moves their own character at once,** and the author's browser corrects it if needed. Waiting for the network at every step would feel bad.
- **Guests play. They do not build.** Building together needs answers to who wins and who may undo, and is a phase of its own.
- **Up to eight guests.** More would be a lot for the author's upload.
- **Sending someone away changes the link.** Otherwise they could come straight back.
- **No chat and no public list of rooms.** Both would need moderators.

## Not in this phase

Guests who drive cars or shove crates (they can roll balls and kick them), the pieces of broken glass and the clips of models that a reaction starts, guests who build, voice and text chat, rooms that go on without their author, saved scores, contests where cheating matters, and large crowds.

## Stories and criteria

### S13-1: Let people in

As an author, I send a link and my friend is in the scene, with no account and nothing to install.

| ID | Proof | Criterion |
| --- | --- | --- |
| P13-01 | auto | "Invite" and "Open the room" make a link. Whoever opens it sees the scene as it is now and gets a character, without an account. |
| P13-02 | auto | The author sees who is there, can send someone away, and can close the room. A closed link never works again. |
| P13-03 | auto | At most eight guests fit. The ninth is told that the room is full. People who come at the same moment come in one after another, and nobody is told that an open room is closed. |
| P13-04 | auto | Before opening a room, the author is told that guests receive a copy of the scene and its models, and can find out the network address of the author's computer. Guests are told the same about theirs before they come in. |

### S13-2: They see it change

As a guest, I see the world being built around me while I play.

| ID | Proof | Criterion |
| --- | --- | --- |
| P13-05 | auto | A change by the author shows for every guest within half a second on an ordinary connection, in the same order for all. |
| P13-06 | auto | No change throws a guest out, freezes them or leaves them inside something solid. |
| P13-07 | auto | A large new model shows as a simple stand-in until it has arrived, and play goes on meanwhile. |
| P13-08 | auto | Guests can see where the author is working. |

### S13-3: Play together

As friends, we share one world, so a door I open is open for you.

| ID | Proof | Criterion |
| --- | --- | --- |
| P13-09 | auto | Everyone sees the others move smoothly. Doors, balls, counters and the end of the game are the same for all. |
| P13-10 | auto | If two people take the same coin, it counts once. |
| P13-11 | auto | One's own character answers at once, even with a delay of 200 ms and 2% of messages lost. |

### S13-4: When it goes wrong

As anyone in the room, I know what is happening when the connection is bad.

| ID | Proof | Criterion |
| --- | --- | --- |
| P13-12 | auto | A guest who loses the connection for up to 30 seconds comes back as the same person in the same place. |
| P13-13 | auto | If the author's connection drops, guests are told and the scene holds still. It goes on when the author returns, and closes after five minutes. |
| P13-14 | auto | When the site cannot introduce guests, the author is told, and building alone still works. |

### S13-5: Safe for both

As an author, I let strangers in without risk to my project. As a guest, I open a link without risk to me.

| ID | Proof | Criterion |
| --- | --- | --- |
| P13-15 | auto | A guest can only send their own movement and touches. Anything else is ignored, and a flood gets them removed. |
| P13-16 | auto | Everything a guest receives is checked like any stranger's scene. It cannot run code or call other sites. |
| P13-17 | auto | A link cannot be guessed. The site sees no scene and no movement, and no address of one guest is told to another. |
| P13-18 | auto | Names that guests choose are short plain text, and the author can hide them all. |

## Test cases

The browser tests open several pages on one computer. Their lines can be made slow and lose messages.

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T13-01 | P13-01 | browser | Open the link in a fresh browser, twice, 30 seconds of building apart. Each guest sees the scene as it was at that moment, and can walk. |
| T13-02 | P13-02 | browser | Send a guest away: their page says so, and the same link does not let them back in. Close the room: a new visitor is told that it has ended. |
| T13-03 | P13-03 | browser | Nine people join at the same instant. Eight are in, and one is told that it is full. |
| T13-20 | P13-03 | browser, unit | Nine people join at once while the author needs seconds to make room for the next one, after someone who took the author's message and turned back. Eight get in and one is told that it is full. |
| T13-21 | P13-12 | browser | A guest's page freezes for 14 seconds right after coming in. The guest stays in the room on the same line. |
| T13-04 | P13-04 | browser | Open a room for the first time. The notice comes before any data is sent, and saying no sends nothing. |
| T13-05 | P13-05 | browser | With a delay of 100 ms, make 50 changes. At least 95% show within half a second, and all guests end with the same scene. |
| T13-06 | P13-06 | browser | While guests move, delete the floor, put a wall on one of them, and change the player's size. Each guest is moved to a free place or falls, and can go on. |
| T13-07 | P13-07 | browser | Add a model of 10 MB on a slow connection. A stand-in shows, and the guests' movement does not stop for more than 200 ms. |
| T13-08 | P13-08 | browser | Select a wall as author. Guests see it marked with the author's name. |
| T13-09 | P13-09 | browser | A guest opens a door and pushes a ball. After two seconds of rest, all pages agree on the door within 1 degree and the ball within 5 cm. |
| T13-10 | P13-10 | unit | Two touches of one coin arrive in either order, and one arrives twice. The counter goes up by one. |
| T13-11 | P13-11 | browser | With 200 ms delay and 2% lost, press a key. One's own character moves within 50 ms and is never pulled back by more than 30 cm on a clear floor. |
| T13-12 | P13-12, P13-13 | browser | Cut off a guest for 20 seconds, then the author for 20 seconds, then the author for good. Each ends as the criteria say. |
| T13-13 | P13-14 | browser | Open a room while the site's database is broken. The author sees a plain message, the project keeps saving, and a new room opens once it works again. |
| T13-14 | P13-15 | browser, unit | Send edits, movements of someone else, a leap of 100 m, a message of 200 KB and 1,000 messages a second as a guest. None has an effect on the scene, and the flood removes the sender. |
| T13-15 | P13-16 | browser | Send a guest a scene with a script in a name, a link to another site and a damaged shape. It is refused with a message, and nothing runs or loads. |
| T13-16 | P13-17 | browser | Codes have at least 128 random bits. With eight guests in, the site holds one message at most, and none that a guest hears contains an address. |
| T13-17 | P13-18 | browser | Use a name with markup, one of 500 letters and an empty one. Each shows as short plain text. "Hide names" hides them for all. |
| T13-18 | P13-01 | browser | Join by keyboard and at phone size. The accessibility checker finds nothing. |
| T13-19 | P13-09, P13-11 | person | Rishinath builds while two friends walk around from other networks, one on a phone. Nobody has to reload in ten minutes. |
