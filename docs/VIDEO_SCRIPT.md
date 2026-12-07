# Demo video script: YieldGuard (target 2:50, rule 2–3 min)

> **Final cut v1 (7 Dec 2026):** recorded from the live public site, 2:45, synthetic narration (Google Cloud TTS Chirp 3 HD "Charon"; the official Arbiter pages do not forbid an AI voice, and it is disclosed). Its timed script is `docs/video/final/narration-v1.txt`, subtitles `docs/video/final/yieldguard-v1.srt`. The table below is the earlier own-voice plan.

Recording setup: 1440×900 browser window, `npm start`, light mode, presenter's own voice (no synthetic voice in the final cut). Speak calmly, about 125 words a minute; the voice-over is about 330 words.

**The first 20 seconds carry the differentiator:** judges can attack the detector (sealed sabotage), and the alarm works during the shift, not at month-end.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:20 | **Cold open: Break the plant yourself.** Page opened as `http://localhost:5173/?duelSeed=1205`, scrolled to section 09. *I write it* → **Bad supplier lot**, **Bakery L1** (first line in the detective's list, so the lot is named first), **+1.5 pp**, Clues **None** → **Seal the order & build the plant** (hash visible) → **Release the detective** (lanes flip) → **Break the seal**: green **Caught.**, *✓ hash matches* | "I just hid a problem in a food plant: a wet supplier lot, losing food nobody writes down. The order is sealed with a hash before the detective looks. Blind, it names the lot. The seal matches. Caught. It catches 171 of 200 held-out sabotages, and it can raise the alarm during the shift." |
| 0:20–0:38 | Scroll to the top: hero, equation, KPI strip, section 01 bars | "YieldGuard closes the mass balance on every batch. This synthetic plant has a bakery, a salad line and a yogurt line: six weeks, 216 batches. The red sliver is food that left without a record, about 2.5 tonnes, invisible to any waste report." |
| 0:38–1:02 | **LIVE section:** press **Replay as live**. The date runs, alarms drop into the log. Pause on the Salad L2 night-shift DRIFT rows ("still under the 2.5% tolerance"), end on the summary line "7 batches before" | "Now replay the six weeks as the shift lead lived them. Each batch is judged when it closes, using only earlier batches. On the salad night shift a slow drift raises the alarm seven batches before any batch crosses the plant's tolerance. That is a worn blade caught while there is still time to change it." |
| 1:02–1:20 | Click the highest red Dairy point in section 02 (L3-261104-N, 7.1 %) to open the drawer; close it | "Every flag explains itself: which signal, which line and shift, which numbers. A spike on the dairy night shift: 7.1 percent unaccounted against a half-percent median. Below are the operators' own notes, sorted by a food-safety lexicon." |
| 1:20–1:38 | Section 03 action cards, then the section 04 ladder | "Then it says what to do, prevention first: cut the Friday bakery overrun and book a food-bank pickup. 12.7 tonnes a month can leave landfill, and unsafe food never reaches people or animals. A person confirms every unsure call." |
| 1:38–1:58 | **Investigation.** Section 08, case "Salad L2 · night shift · CUSUM drift", click **Investigate** (recorded run replays), end on the report card and "20 of 20" | "Then we ask why. Claude Opus states four hypotheses, and code tests each one. Operator, lot and shift are rejected; the worn blade is confirmed, 171 kilograms a month. Twenty of twenty planted causes found." |
| 1:58–2:16 | Section 07 model card: baseline tile, then held-out notes tile | "We score ourselves on synthetic plants. A plain tolerance gets an F1 of 0.74; ours gets 0.95, and 0.92 across a hundred plants even with no hindsight at all. Notes route at 89 percent on held-out notes, every unsafe one caught." |
| 2:16–2:30 | Section 06: **Write shift brief**, show the Source label | "Claude Haiku writes the shift handover from totals only. If the model fails, rules write it, and the label says so." |
| 2:30–2:40 | Back to the hero | "YieldGuard. Find the food your plant lost but never logged. It runs in a browser on the CSV you already have." |

Notes
- Cold open: the label must read *Deterministic detective · no model · $0*; say "blind detective", never "Claude", in this scene. `?duelSeed=1205` pins the plant (lot MK-7222, caught, 0 false alarms, same 6.5 s animation); the hash differs per take (fresh nonce). Do not claim the detective never misses: the bars show 15/33 at +0.6 pp.
- LIVE scene: the replay takes about 6 s for 216 batches; it is a replay of recorded batches, so say "replay", never "connected to the line". "Seven batches before" is in the summary line under the button. Two of those early alarms are scored as false alarms (below the labelling cut-off); do not call the live mode error-free.
- Investigation scene: use **Investigate** (replay of the recorded run, no key, no cost), not **Run live**. Label: "Replay · recorded claude-opus-5-5 run".
- Say "synthetic" on screen and in voice (second block).
- Every spoken number is on screen in the default demo: 171 of 200, 216 batches, 2,458 kg, 7 batches before, 7.1 % on L3-261104-N, 12.7 t/month, F1 0.743 / 0.952, and in the same tile "No hindsight (LIVE): F1 0.933 … mean 0.919 over 100 plants", 89 % with 16 of 16 unsafe. Re-check with `npm run eval:seeds`, `npm run eval:live` if the generator changes.
- If the brief API is not configured, the label reads "Source: deterministic". That is fine.
- Subtitles: `docs/video/subtitles.en.srt`; narration only: `docs/video/narration.txt`. Both follow this table.
- Export at 1080p; upload to YouTube as Unlisted or Public and paste the link into Devpost.
