# Submit checklist: Arbiter Hacks V1, Theme Track "Rethinking Waste"

Checked 2026-12-07 against the official Devpost pages (read while signed in):

- Overview and requirements: https://arbiter-hacks-v1.devpost.com/
- Rules (tracks, prizes, rubric): https://arbiter-hacks-v1.devpost.com/rules
- Our draft entry: https://devpost.com/submit-to/30789-arbiter-hacks-v1/manage/submissions/1332784-yieldguard-ai/edit (status on 7 Dec: DRAFT, 2/4 steps done)

## Rules that decide eligibility

| Rule (official wording, summarised) | Source | Our status |
|---|---|---|
| Deadline **Dec 20, 2026 @ 9:00 pm PST** (= 21 Dec 08:00 Türkiye). Late submissions are not judged. | Overview | Target: submit by **19 Dec**; edits stay possible until the deadline |
| Students only, ages 13+, companies/professional organisations excluded | Overview, "Who can participate" | Founder confirms eligibility as an individual student; no company name on the entry |
| Team of 1 to 4, solo allowed | Rules | Solo |
| **One submission per team, to one track only.** "You may only submit to one track." Switching is allowed before the deadline. | Rules + Overview | **Theme Track only.** Do not enter General with this or any other project |
| Theme Track: the project's primary purpose must address waste reduction, sorting or recycling; judges check the theme is central, not bolted on | Overview, "What to Build" | Food loss in processing is the whole product |
| **Public code repository** (missing repo = ineligible) | Overview, "What to Submit" | https://github.com/ozgundoganbatuhan-lang/yieldguard-ai (public, MIT) |
| **Demo video, 2 to 3 minutes max**, showing the project working, uploaded to **YouTube or Vimeo** and linked (missing video = ineligible) | Overview, "What to Submit" | `docs/video/final/yieldguard-v1.mp4`, 2:45 (local, not in git); founder uploads |
| Written description: what it does, how you built it, what you'd do next | Overview | `~/Desktop/YieldGuard-Devpost-FINAL.md` |
| Theme Track only: **one paragraph** on the specific waste problem and how you'd measure whether it worked | Overview | Section "Theme Track paragraph" in the Devpost text |
| AI or synthetic voice in the video | Not mentioned on the overview or rules page | Allowed as far as the official pages say; we **disclose** it in the YouTube description, the Devpost text and on the closing card |

## Judging (Theme Track, 100 points, scored only against other Theme entries)

Impact on the waste problem 35 · Technical execution 25 · Feasibility (could this actually be deployed?) 20 · Presentation and demo clarity 20.
Theme prizes: 1st, 2nd, Best ML Usage, Best Pitch (amounts listed as TBD on the rules page; the overview lists $2,100 / $1,550 cash plus credits for 1st/2nd, and one $500 Participation Prize).

## Devpost form fields (seen in the draft)

| Step | Field | Limit | Paste from |
|---|---|---|---|
| Project overview | Project name | 60 chars | Devpost text, "Title" |
| Project overview | Elevator pitch | 200 chars | Devpost text, "Tagline" |
| Project overview | Thumbnail | JPG/PNG/GIF, 5 MB, 3:2 | `docs/14-duel-reveal.png` |
| Project details | About the project (Markdown) | none stated | Devpost text, "About the project" |
| Project details | Built with | up to 25 tags | Devpost text, "Built with" |
| Project details | "Try it out" links | | live demo + repository |
| Project details | Image gallery | up to 15 images, 5 MB each, 3:2 best | Devpost text, "Gallery" (order + captions) |
| Project details | Video demo link | YouTube/Vimeo URL | after upload |
| Submit | Terms checkbox: read and agree to the Official Rules and the Devpost Terms | | **founder ticks** |

## Founder steps (about 20 minutes)

1. [ ] Watch `docs/video/final/yieldguard-v1.mp4` once (2:45, synthetic voice, subtitles burned in; `.srt` alongside).
2. [ ] Upload to YouTube (Public or Unlisted) with the title and description from the Devpost text (chapters included). Upload `yieldguard-v1.srt` as English subtitles.
3. [ ] Devpost → Project overview: paste title and tagline, upload thumbnail.
4. [ ] Project details: paste "About the project", Built with tags, both links, gallery images in the listed order with captions, the YouTube link.
5. [ ] Confirm the track shown for the entry is **Theme Track, Rethinking Waste** (chosen at registration; one track only).
6. [ ] Submit step: tick the rules box and press **Submit project**. Then open the public project page once to check that the video embeds.

## Checks already done (7 Dec)

- Live demo https://yieldguard-ai-roan.vercel.app: duel (seed 1205) → Caught, hash matches; live replay → 23 alarms, "7 batches before"; investigator replay → recorded claude-opus-5-5 run. No API POST calls during the recorded take.
- Video length 2:45 (< 3:00), narration gaps under 1.0 s, frames checked every 15 s (`docs/video/final/frames/` locally).
- Secret scan of the repository before the docs commit.
