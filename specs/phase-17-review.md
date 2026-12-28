# Phase 17: review for CGI teams

A sub-project of Veyra. Artists keep working in Blender on their own computers. When something is ready, they send it, and a reviewer opens it in a browser with nothing to install: turns the model around, plays the shot, points at the exact spot that is wrong, and approves or asks for changes. A project can hold only models, only shots, or many of both.

Rishinath asked for a proof of concept that suits many shots and multiple models, that covers comments, review and shot management and more than final renders, and that leaves out scheduling and permissions.

## Decisions

Everything here that Rishinath did not say is a choice made while building, and can be changed.

- **Artists send versions. Nothing is copied live from their computers.** Half-finished work is never seen by accident, and a decision always applies to one exact version, which never changes after it was sent.
- **Blender first.** The page itself takes any `.glb`, so Maya can follow with its own sender, or by hand.
- **One kind of item.** A model and a shot are the same thing, and a shot also has a sequence, a place in it, a frame range, a camera and a list of the models inside. A project without shots shows nothing about shots.
- **3D and render are two tracks of one item,** each with its own versions and its own decision.
- **A shot is sent whole.** What it is made of comes along as a list of models and versions, read from marks that sending a model leaves on its objects. If a marked object was altered afterwards, the list says so instead of naming a version that is not quite what is there.
- **A comment on a model holds the object, the triangle and the place in it,** the same place in the object at rest, the frame and the view. Where it belongs in a later version is worked out each time from these, not saved, so it does not drift from version to version. Someone who corrects it pins it for that version and those after it.
- **The same mesh keeps the triangle.** A rebuilt mesh gets the nearest spot at rest, if that is within 5% of the object's size and faces the same way. Anything else says "Check position" and is never quietly put somewhere wrong.
- **No roles.** Whoever is in a project can do everything in it, under their own name, except that only the person who made it can delete it. Only people approved for the studio can start one, because it takes up storage. Members need no approval.
- **Blender has its own key,** which can send to one project and nothing else, is shown once, stored only as a hash, and can be withdrawn.
- **Files are in private storage,** reached by links that run out. The storage is behind an interface of four calls. On the live site it is Vercel Blob, because it is free without a payment card and stops instead of charging. Cloudflare R2, named in the plan, would allow ten times as much.
- **The review page draws with its own small view** and opens files with the player's rules for models. The scenes of the player are made of Veyra's things, and a review shows a file as it is.

## Not in this phase

Comparing versions side by side, reviewing together live, drawing on the picture, fixes shown in 3D, signing in from an ERP, Maya's sender, a cut without pauses, and exact frames in browsers that do not say which frame they show.

## Stories and criteria

### S17-1: One place for models and shots

As a lead, I have everything that is being made in one project.

| ID | Proof | Criterion |
| --- | --- | --- |
| P17-01 | auto | A project holds any number of models and shots. Its page lists each with a picture, the newest version, the state of each track and how many comments are open. |
| P17-02 | auto | A project without shots shows nothing about shots. |
| P17-03 | auto | Shots stand in sequences, in an order that can be changed. An empty shot can be planned with a frame range. |
| P17-04 | auto | Only members can see a project, its files or that it exists. Somebody is added by GitHub name, also before they ever signed in, and loses everything at once when removed. |
| P17-05 | auto | Only someone approved can start a project. Nothing can be read or changed by a request from another site, a made-up key or a key of another project. |
| P17-06 | auto | Deleting a project, an item or an account leaves no file behind that only it had. Only the person who made a project can delete it. |
| P17-07 | auto | A link to a version, opened signed out, leads there after signing in. |

### S17-2: Send it from Blender

As an artist, I send what I have open and get on with my work.

| ID | Proof | Criterion |
| --- | --- | --- |
| P17-08 | auto | With the add-on, a model or a shot goes from Blender to the review page, with its frame rate, frame range and camera, and the artist gets a link. The working file is not sent. |
| P17-09 | auto | Sending again makes the next version of the same item. A version that was sent can never be changed. |
| P17-10 | auto | Every object keeps its identity between versions, also when it is renamed. A duplicate made in Blender gets its own. |
| P17-11 | auto | A shot says which models at which versions are in it, whether they were linked or copied, and says when one was altered since. |
| P17-12 | auto | Without Blender, a `.glb`, `.mp4`, `.png` or `.jpg` can be dropped on the page. Anything else, too large or damaged, is refused with the reason, and leaves no version behind. |
| P17-13 | auto | A key for Blender is shown once, sends to its project only, and stops working when withdrawn or when its owner leaves the project. |

### S17-3: Look at it properly

As a reviewer, I see the real thing, not a turntable.

| ID | Proof | Criterion |
| --- | --- | --- |
| P17-14 | auto | A version opens from its link and can be turned, moved and zoomed. Its animation plays, and steps frame by frame with the numbers that the artist sees in Blender. |
| P17-15 | auto | A shot can be seen through its own camera, in its own shape of picture. |
| P17-16 | auto | A render plays and steps by frame, and the frame shown is the frame that is named. |
| P17-17 | auto | Every version stays, and an older one can be opened. |
| P17-18 | auto | The page works by keyboard, and at the size of a phone, and an automated checker finds no accessibility violations at WCAG 2.1 AA. |

### S17-4: Say exactly what is wrong

As a reviewer, I point at it, and the artist knows what I mean.

| ID | Proof | Criterion |
| --- | --- | --- |
| P17-19 | auto | A comment on a model is pinned to the spot that was pressed, at that frame. It stays on that spot while the thing moves. Opening it brings back the frame and the view. |
| P17-20 | auto | A comment on a render is pinned to a frame and a spot in the picture. |
| P17-21 | auto | A comment is open, then fixed, then accepted, and can be opened again. Each step carries a name. |
| P17-22 | auto | In the next 3D version, a comment that is not accepted is on the same spot, also when the object was moved, renamed or its mesh was changed. When Veyra cannot tell, it says "Check position", and someone can pin it again. |
| P17-23 | auto | At least 9 of 10 comments on a model whose mesh was rebuilt are within 3% of its size from where they belong, or say "Check position". |
| P17-24 | auto | In the next render, a comment is at the same spot and frame, and says "Check position". |

### S17-5: Decide

As a lead, I know what is approved and what a change touches.

| ID | Proof | Criterion |
| --- | --- | --- |
| P17-25 | auto | "Approve" and "Ask for changes" apply to one version, with a name and a time. A new version starts without a decision, and earlier decisions stay to be seen. |
| P17-26 | auto | 3D and render are approved separately. A shot is finished when its render is approved. |
| P17-27 | auto | A model lists the shots that it is in, at which version, and which of them are approved. A shot says when a newer version of a model in it exists. |
| P17-28 | auto | The cut plays the shots of a sequence in order: the render, or else the 3D through its camera, or else an empty picture of the right length. |

### S17-6: Try it

| ID | Proof | Criterion |
| --- | --- | --- |
| P17-29 | auto | One press fills a project with sample models and shots under a free licence. |
| P17-30 | auto | One command runs all of it on a developer's own computer, without any account. |
| P17-31 | person | Rishinath's team reviews one real model and one real shot with it, and prefers it to what they do today. |

## Test cases

| ID | Proves | Level | Case |
| --- | --- | --- | --- |
| T17-01 | P17-01, P17-03, P17-09, P17-25, P17-26 | server | Make a project with two models and three shots, send versions, decide, reorder. Every number and state is as expected, and a second finish of a version changes nothing. |
| T17-02 | P17-04, P17-05, P17-13 | server | A stranger, a removed member, a request from another site, a made-up key, a key of another project and a withdrawn key try every address. All get the same answer as for a project that does not exist. |
| T17-03 | P17-06 | server | Delete an item, a project and an account. The storage and the tables hold nothing of them. |
| T17-04 | P17-12 | server | A file that was never uploaded, is larger than it said, or has another type makes no version. Uploads that were given up are cleared away. |
| T17-05 | P17-27, P17-11 | server | A shot that names models of another project, or versions that do not exist, is not listed there. |
| T17-06 | P17-22, P17-23 | unit | Pin 100 comments on a model, change it in every way that the criterion names, and measure how far each lands from where it belongs. |
| T17-07 | P17-14, P17-15, P17-16 | unit | Frame numbers and times, forwards and back, for 23.976, 24, 25, 30 and 60 frames a second. |
| T17-08 | P17-08, P17-09, P17-10, P17-11 | trial | In real Blender, run by `npm run blender-test`: make a chair, send it, link it into a shot and copy it into another, change it, send it again, duplicate and rename objects, and compare what arrives. |
| T17-09 | P17-08, P17-10, P17-11 | unit | Read the files that Blender sent, which are kept as samples: the frame rate, camera, identities and models in them are as promised. |
| T17-10 | P17-01, P17-02, P17-18, P17-29 | browser | Start a project, add a model, see nothing about shots. Fill another with the samples. Check both by keyboard, at phone size and with the accessibility checker. |
| T17-11 | P17-14, P17-15, P17-17, P17-19, P17-21 | browser | Open the knight, step to a frame, comment on it, play on, open the comment: frame and view are back, and the pin is on the spot. Mark it fixed, and accept it. |
| T17-12 | P17-22, P17-25, P17-27 | browser | Send the next version by dropping it. The comment is still on the spot. One on a thing that was removed says "Check position", and is pinned again. |
| T17-13 | P17-16, P17-20, P17-24, P17-26 | browser | Open a render that has its frame number drawn in the picture. Step, jump and compare. Comment, send the next one, and find the comment there. |
| T17-14 | P17-28 | browser | Play the cut of three shots, one with a render, one with 3D and one empty. Each comes in turn. |
| T17-15 | P17-12 | browser | Drop a text file, a damaged `.glb` and one that needs other files. Each is refused in plain words. |
| T17-16 | P17-07 | browser | Open a link signed out, sign in, and be there. |
| T17-17 | P17-30 | server | Start the local copy and send a version to it with a key. |
| T17-18 | P17-31 | person | The trial with a real team. |
| T17-19 | P17-04, P17-13 | browser | Add a member and a key on the page, remove both. |
