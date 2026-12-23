# Phase 5: an open playground, and an advanced mode behind sign-in

Decided by Rishinath on 23 December 2026. This replaces "no accounts, no backend" in the baseline.

## Purpose

- **Playground:** anyone opens a ready-made 3D scene, changes it, and sees it react at once. No account.
- **Studio (the advanced mode):** everything built in phases 1 to 3, which is modelling with shapes, model import, the timeline and publishing. It opens for people who sign in and whom Rishinath has approved.
- No payments.

## Decisions

| Question | Choice | Why, and what it costs |
| --- | --- | --- |
| Where is work kept? | In the visitor's browser, as before. Published pages go to the author's own host. | Costs Veyra no storage. Work does not follow people to another device. |
| How do people sign in? | With GitHub, asking for no permissions. | No passwords to protect and no email service to run. Publishing already uses GitHub. People without a GitHub account need one. Google can be added later. |
| Where do accounts live? | One table in Supabase Postgres, on its free plan. | It could be set up without a card or anyone's help. The free plan [pauses a database](https://supabase.com/docs/guides/platform/free-project-pausing) after 7 days with little use, so the site asks it a small question every 4 hours. If it is paused anyway, someone resumes it in Supabase within 90 days, and until then only signing in stops. The server speaks plain Postgres, so moving elsewhere means changing `DATABASE_URL`. |
| What runs on the server? | A few Vercel functions for sign-in and approval, and a check in front of `/studio/`. | The playground uses none of them, so it works when sign-in or the database is down. |
| Who is the admin? | One GitHub account, named by its numeric ID in the server's settings. | It is not in the database, so nothing a visitor sends can make them admin. |
| How is approval enforced? | The server hands out the studio's files only with a signed pass, which lasts 15 minutes and is renewed after asking the database. | Removing someone takes effect within 15 minutes. |

### What the gate can and cannot do

It controls who uses the studio **on this site**. It is not a secret: the code is open source, so anyone may run their own copy, and an approved person could keep the files they were sent. Nothing private sits behind it, because the server holds no one's projects.

### Personal data

Stored for each person who signs in: GitHub ID, GitHub user name, status, and the times they asked and were answered. No email address, real name, picture or GitHub token is stored. People can delete their account themselves. There is no tracking.

## Capacity

Free monthly allowance on Vercel's Hobby plan: 100 GB of traffic and 1,000,000 requests. A Hobby team over its limit can be paused, so the first visit has to stay small. Sources: [Hobby plan](https://vercel.com/docs/plans/hobby), [fair use](https://vercel.com/docs/limits/fair-use-guidelines).

- A first visit to the editor as it is today downloads about 0.4 MB in 6 to 8 requests. By that measure traffic lasts for about 250,000 first visits a month, and requests for about 140,000. Requests run out first.
- So: a first visit stays under 0.5 MB and 10 requests, and files whose name changes with their content are kept by the browser for a year.
- Supabase's free plan has 500 MB of database. A person takes well under 1 KB.
- Hobby is for personal, non-commercial use. Charging money later means a paid plan.

### Limits for imported models (studio only)

These protect the visitor's device, not Veyra's storage.

| | Limit |
| --- | --- |
| One model file | 10 MB (25 MB before) |
| All models in a project | 40 MB |
| Triangles in one model | 500,000 |
| Largest texture side | 4096 pixels |

Each refusal says which limit was passed and by how much. Projects that already hold more still open.

## Not in this phase

- Keeping projects on a server, or opening them on another device.
- Sharing a changed playground scene by link. It fits later without storage, by putting the changes in the link.
- Making games in the studio, which is the rest of phase 4. The playground can already contain ready-made ones.
- Email messages when someone asks or is approved.

## Acceptance criteria

### Playground

| ID | Proof | Criterion |
| --- | --- | --- |
| P5-01 | auto | The first page is the playground, usable without an account or any request to the sign-in service. |
| P5-02 | auto | At least five ready-made scenes can be opened from a gallery with pictures. Each moves or reacts. |
| P5-03 | auto | A visitor can pick an object and change its colour and size, drag it, and remove it, while the scene keeps playing. |
| P5-04 | auto | A visitor can change the light and the background, slow down, speed up or stop time, and add shapes, up to 40. |
| P5-05 | auto | Changes stay in that browser after a reload, for each scene. Undo, and starting over, both work. |
| P5-06 | auto | It works on a phone with touch, and with a keyboard alone. |
| P5-07 | auto | Import, the timeline and publishing are not offered. One link says how to get the advanced mode. |
| P5-08 | auto | A first visit downloads under 0.5 MB in at most 10 requests, and a second visit downloads almost nothing. |
| P5-09 | auto | With the sign-in service or the database down, the playground works and the login page says what is wrong. |

### Sign-in and approval

| ID | Proof | Criterion |
| --- | --- | --- |
| P5-10 | auto | The login page signs a person in with GitHub, asks for no permissions there, and says what is stored. |
| P5-11 | auto | Someone new is waiting for approval after signing in, is told so, and can still use the playground. |
| P5-12 | auto | Only an approved person or the admin gets any file under `/studio/`. Everyone else is sent to the login page. |
| P5-13 | auto | Nobody can approve themselves or become admin: a changed cookie, a made-up request, or a request from another site changes nothing. |
| P5-14 | auto | The admin page lists who is waiting, approved and declined, and changes that with one press. Only the admin can read it. |
| P5-15 | auto | Someone whose approval is withdrawn loses the studio within 15 minutes, without signing out. |
| P5-16 | auto | A person can sign out, and can delete their account and everything stored about them. |
| P5-17 | auto | A sign-in cannot be replayed, or finished in another browser than the one that began it. |
| P5-24 | auto | A question on a schedule keeps the database from being paused for lack of use. |
| P5-18 | auto | Only the data listed above is stored. The GitHub token is thrown away as soon as the name is known. |

### Studio

| ID | Proof | Criterion |
| --- | --- | --- |
| P5-19 | auto | Everything from phases 1 to 3 works in the studio, and projects made before this phase are still there. |
| P5-20 | auto | A model over a limit is refused with the reason. A project that already holds one still opens. |

### Quality

| ID | Proof | Criterion |
| --- | --- | --- |
| P5-21 | auto | The playground, login and admin pages have no accessibility violations that an automated checker can find, at WCAG 2.1 AA. |
| P5-22 | person | Rishinath signs in on the live site, a second person asks, and Rishinath approves them. |
| P5-23 | person | Five people try the playground. At least four change a scene without help. |
