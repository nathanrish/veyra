# Phase 11: direct it

Idea 2 of [the six features](the-six-features.md). You act a move in front of a webcam and a character does it. You walk around with a phone and it films the scene.

## Decisions

- **Two halves, released separately.** Acting needs no server. The phone camera needs one for a moment, so that the phone can find the computer.
- **The picture from the webcam never leaves the computer.** [Google's pose model](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker/web_js) runs in the browser and gives 33 points of a body for each picture. Its package is Apache-2.0. Only the movement is kept.
- **The phone and the computer talk directly.** The site only passes on one message each way, in a table that is empty again once they have joined. So filming costs nothing to run, no picture or movement passes a server, and no relay is needed yet. The price is that some guest and company networks keep the two apart, and then the studio says so. To find a way through a router, each asks a public server of Cloudflare or Google for its own address.
- **The computer draws, and the phone shows its picture.** The phone never gets the scene, so it needs no strong graphics chip and nothing can be copied from it. The picture is as late as the network makes it.
- **A take is an ordinary animation.** It lands on the timeline, thinned to few keys, where it can be changed like any other. "No keyframes" means that nobody has to make them, not that there are none.
- **Feet are repaired, faces and fingers are left out.** One camera judges depth poorly, and sliding feet are what people notice first.
- **One webcam has a limit, and the first target was past it.** The plan asked for arms and legs within 15 degrees in 95% of the pictures. The pose model alone reaches 72% on ten test moves. A small network of Veyra's own, [taught with animated figures](../scripts/acting/README.md), brings that to 80%, and four times the numbers in it added nothing. A limb that leans 14 degrees towards the camera looks only 3% shorter, so most of what is left cannot be seen from one place. Kicks towards the camera are followed worst. Real people have not been measured, since their true angles are unknown.
- **Recording starts from the other end of the room.** Nobody can press a button and stand three metres away. The count begins once all of the actor is in the picture, in large type and with a sound.
- **The studio serves the pose model itself.** Google's library also reports how it is used to Google. It runs in a worker that can only reach Veyra's own address, so nothing is reported.
- **An honest phone camera.** Chrome on Android can follow the phone through the room. [Safari on iPhone does not offer that](https://caniuse.com/wf-webxr-ar), so there the phone first only turns the camera, and a thumb stick moves it. [One paid tool](https://superhivemarket.com/products/pocketcam-virtual-camera/docs) shows that Safari can estimate the walk from the camera picture, with some drift. That gets a trial of its own. The phone says which way it is using.
- **A filmed shot is a stop in the journey.** Today a scene has either a journey or a moving camera. A camera may now carry a take, which plays from the moment a stop shows it. What the hand did is kept as it was, so it can be steadied more or less later. The camera also learns to tilt sideways, which a hand does and the format cannot store yet.

## Not in this phase

Several people at once, faces, fingers, live broadcasting of an actor, professional motion quality, and a phone app to install.

## Slices

**11A, acting:** S11-1 to S11-3. **11B, the phone:** S11-4 and S11-5, without P11-22. **11C, a trial:** P11-22.

## Stories and criteria

Slices 11A and 11B are built. The trial is `later`.

### S11-1: Act a move

As a storyteller, I act a move and my character does it, so I never have to pose it by hand.

| ID | Proof | Criterion |
| --- | --- | --- |
| P11-01 | auto | "Act it" asks for the webcam with a reason, shows the author with the points found, and shows the character moving along. |
| P11-02 | auto | Before recording it checks that the whole body is in the picture and the light is good enough, and says what to change. |
| P11-03 | auto | A recording starts after a countdown, lasts up to 60 seconds, and can be seen, kept or done again. |
| P11-04 | auto | The character follows the actor's arms, legs, body and head. Body and head are within 15 degrees of the truth in at least 95% of the pictures. Arms and legs are within 15 degrees in at least 78%, and within 8 degrees in at least half. |
| P11-05 | auto | A foot that stands still stands still on the character too, and does not sink into the floor. |

### S11-2: Any character

As an author, I act for the character I have, not only for Veyra's own.

| ID | Proof | Criterion |
| --- | --- | --- |
| P11-06 | auto | It works for Veyra's robot and for models with a standard human skeleton, whatever their size and proportions. |
| P11-07 | auto | If the skeleton is not recognised, the author is shown which joints are missing and can press them. A model without joints is refused with the reason. |

### S11-3: Change the take

As an author, I fix the one bad second of a good take, so I do not act it all again.

| ID | Proof | Criterion |
| --- | --- | --- |
| P11-08 | auto | A take can be trimmed, sped up, looped, smoothed and changed key by key. Keeping it is one step in the history. |
| P11-09 | auto | A take of 10 seconds adds under 100 KB to the scene, and looks like the recording. |
| P11-10 | auto | Part of a take can be recorded again, or limited to the arms, and is blended in without a jump. |

### S11-4: Join a phone

As a director, I point my phone at a code and it becomes the camera, with nothing to install.

| ID | Proof | Criterion |
| --- | --- | --- |
| P11-11 | auto | A code on the computer opens a page on the phone. The two join within 10 seconds, and both show it. |
| P11-12 | auto | A code works once, for five minutes. A joined phone can only send its camera movement and a press of its film button. It gets a picture of the view, and cannot read or change the project. |
| P11-13 | auto | If the connection drops, the recording so far is kept, and the phone joins again by itself. |

### S11-5: Film a shot

As a director, I walk around my scene and film it, so that the shot feels held by a person.

| ID | Proof | Criterion |
| --- | --- | --- |
| P11-14 | auto | The phone shows the scene through its camera. On phones that can follow their place, walking moves the camera. On others the phone turns it and a thumb stick moves it, and the screen says so. |
| P11-15 | person | The picture on the computer follows the phone within 150 ms on the same network. |
| P11-16 | auto | The author can choose how far one step goes, steady the shake, set the zoom, and set the starting point. |
| P11-17 | auto | A kept shot becomes a stop in the journey, plays on a published page as it was filmed, tilt included, and can be steadied afterwards. |
| P11-18 | auto | With reduced motion, a filmed shot shows still pictures instead of the shaking one. |
| P11-22 | later | On an iPhone, walking moves the camera too, estimated on the phone from its camera picture. After walking a square of 2 m, the camera ends within 20 cm of its start. If no free method reaches that, the thumb stick stays. |

### S11-6: Private and light

As an actor, I know that nobody else sees me.

| ID | Proof | Criterion |
| --- | --- | --- |
| P11-19 | auto | No picture or body point leaves the device or is saved. The webcam's light goes out when the panel closes. |
| P11-20 | auto | The pose model loads only when "Act it" is opened. Published pages never contain it. |
| P11-21 | person | On an ordinary laptop, acting is followed at least 15 times a second while the studio stays usable. A slower computer can record first and work it out afterwards. |

## Test cases

The browser tests give Chrome a recorded video in place of a webcam. The videos show consenting adults, or an animated figure whose true joint angles are known.

| ID | Proves | Level | Case and expected result |
| --- | --- | --- | --- |
| T11-01 | P11-01, P11-03 | browser | Play the test video as the webcam. Open "Act it", record 5 seconds and keep it. The timeline has an animation of 5 seconds for the character. |
| T11-02 | P11-01 | browser | Refuse the webcam, then try with none attached. Each says what to do, and the scene is unchanged. |
| T11-03 | P11-02 | browser | Videos with the feet cut off, in the dark, and of an empty room each give their own advice, and recording waits. |
| T11-04 | P11-04 | unit | Compare 10 clips of the animated figure with its true angles. The limits are met for body and head, and for arms and legs. |
| T11-05 | P11-04 | unit | Turn right round, cross the arms and crouch. No joint flips by more than 60 degrees between two pictures, and no knee or elbow bends backwards. |
| T11-06 | P11-05 | unit | In a walking clip, a standing foot moves less than 2 cm and never goes below the floor. |
| T11-07 | P11-06 | unit | One take on the robot, a tall skeleton and a short one. The poses match, and no limb changes length. |
| T11-08 | P11-07 | browser | Load a skeleton with made-up joint names. Press the missing joints, and the take works. A chair is refused with the reason. |
| T11-09 | P11-08 | browser | Trim, loop and smooth a take, then change one key. Undo goes back one action at a time. |
| T11-10 | P11-09 | unit | A take of 10 seconds is under 100 KB, and no joint is off by more than 3 degrees from the recording. |
| T11-11 | P11-10 | unit | Record seconds 2 to 4 again, for the arms only. The legs are unchanged, and the joins have no jump. |
| T11-12 | P11-11, P11-14 | browser | Two pages stand in for computer and phone, with made-up phone movement. They join, and the view turns and moves as sent, for each kind of phone. |
| T11-13 | P11-12 | server | Use a code twice, after five minutes, and with one character changed. All are refused. Send an edit or a request for the scene as a phone: it is ignored. |
| T11-14 | P11-13 | browser | Cut the connection for 5 seconds while recording. The first part is kept, and the shot goes on without a leap across the room. |
| T11-15 | P11-15 | person | Film the computer and the phone together. The delay is under 150 ms on home Wi-Fi. |
| T11-16 | P11-16 | unit | Steadying removes at least 80% of a made-up shake and moves the path by less than 5 cm. |
| T11-17 | P11-17 | browser | Keep a shot with a sideways tilt, put it between two stops and publish. The page shows the same pictures at five times, and older journeys play as before. |
| T11-18 | P11-18 | browser | Open that page with reduced motion. The camera holds still between its stops. |
| T11-19 | P11-19 | browser | Record a take and watch every network request and everything stored. No picture or point is in them. After closing, the webcam is off. |
| T11-20 | P11-20 | browser | Open the studio and a published page without acting. The model is not requested, and the size check passes. |
| T11-21 | P11-21 | person | On Rishinath's laptop, the panel's own counter shows at least 15 a second. |
| T11-22 | P11-14 | person | Film one shot on an Android phone and one on an iPhone. The Android phone follows a walk, and the iPhone says that it uses the thumb stick. |
| T11-24 | P11-22 | trial | Walk a square of 2 m three times in a furnished room, a plain room and a dim one, with an iPhone. Note the distance from the start, the pictures a second and the heat. |
| T11-23 | P11-04 | person | Rishinath acts a wave, a walk and a jump, and recognises each on the character. |
