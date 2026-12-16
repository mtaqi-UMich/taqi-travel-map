# Sorting the photo inbox

Taqi drops photos into the **inbox** (admin mode → the tray button, or the iPhone Shortcut) without
choosing a place. This is the procedure Claude follows to put them on the map. It runs every night at
1:45 AM Detroit time (a scheduled task in the Claude project, which opens a new thread for each run), and whenever Taqi says **"sort my inbox"** in the project chat.

No Anthropic API is involved: the sorting is done by a Claude Code session on Taqi's plan, reading
the photos and committing the result to `main` like the admin tools do.

## Where things are

| Path | What it is |
| --- | --- |
| `inbox/photos/*.jpg` | Photos waiting to be sorted (max 2000px). Not part of the live site. |
| `inbox/inbox.json` | Albums, plus per-photo details: date and GPS read on upload, album, Taqi's hint, Claude's last question. |
| `inbox/last-run.md` | Summary of the latest sort (what went where, questions for Taqi). |
| `public/data/overrides.json` | Place edits and places added on the site (ids starting with `A`). Albums are saved here as `"albums": ["Zion"]`. |
| `public/photos/<place id>/` | Published photos. Sorted photos land here as `inbox-<name>.jpg`. |

Photos from the iPhone Shortcut have no entry in `inbox.json`; their date and GPS are in the file name
(`ios_<yyyyMMdd-HHmmss>_<lat>_<lng>_<n>.jpg`). The scan handles that.

## Steps

1. **Get the latest code.** `git checkout main && git pull`, then `npm ci` if `node_modules` is missing.
   If `inbox/photos/` is empty or missing, stop and report "Inbox is empty".

2. **Scan.** `npm run inbox -- scan`. It prints one line per photo and writes:
   - `.inbox/report.json` with each photo's date, GPS, album (and the album's note), Taqi's hint,
     the 4 nearest existing places with distances, and near-duplicates of published photos;
   - `.inbox/sheet-N.jpg` contact sheets with numbered tiles (the number is `n` in the report).

3. **Look at every photo.** Open the contact sheets with the Read tool; open a single photo
   (`inbox/photos/<file>`) when you need detail. Decide for each photo, in this order:

   1. **Hint first.** If Taqi left a hint ("This is Angels Landing", "skip this one"), follow it.
   2. **Duplicate?** If `duplicateOfPublished` says `same photo`, it's a duplicate. If it says
      `very similar, compare`, open both photos; treat it as a duplicate only if it's the same shot
      (same moment and framing; a different angle at the same place is *not* a duplicate).
      Also, if several inbox photos are the same shot (`sameAsOtherInboxPhotos`), keep the best one and
      mark the rest as duplicates of it.
   3. **GPS within ~1 km of an existing place** (`nearest[0].km`), and the photo plausibly shows
      that place → **assign** it there. For big places (national parks, cities), up to ~5 km is fine.
      If two places are close, pick the one the photo actually shows.
   4. **GPS but no place nearby** → **create** a new place. Name it after the specific spot the photo
      shows (a viewpoint, trail, landmark, restaurant), not just the town. Use your knowledge of the
      coordinates; WebSearch the coordinates if you're unsure. Fill `place`, `city_area`, `region`,
      `country` (use the same spelling as existing places, e.g. "United States"), `type` (one of the
      types already used on the map, e.g. Viewpoint, Park, City, Food, Museum, Beach, Mountain), `lat`/`lng`
      (the photo's GPS, or the landmark's coordinates if the photo was clearly taken of it from afar),
      `date` (YYYY-MM-DD from `takenAt`), `confidence: "high"`. Group photos of the same new spot into
      one `create` entry.
   5. **No GPS** → identify the place from what's in the photo, the album (and its note), the date,
      and photos taken around the same time that do have GPS. Assign it only if you're confident
      (a recognisable landmark, or clearly the same scene as a GPS-tagged photo from the same day).
      Use `confidence: "medium"` for a new place you're fairly but not fully sure about.
   6. **Otherwise ask.** Write one short, specific question Taqi can answer in a few words,
      e.g. "No location on this one. It looks like a canyon trail in Utah. Is it Zion or Bryce?"

   **Albums:** an album is Taqi's grouping (e.g. "Zion" holds Zion and nearby spots). It doesn't
   change where a photo goes, but it's a strong clue for photos without GPS. The apply step tags
   every place that gets a photo from an album with that album's name.

   **Privacy:** never put a home address or a private house on the map without a hint from Taqi
   saying so; ask instead.

4. **Write the plan** to `.inbox/plan.json` (format at the top of `scripts/inbox.ts`):
   `assign`, `create`, `duplicate`, `ask`, `skip`. Every photo should appear in exactly one list.

5. **Apply.** `npm run inbox -- apply .inbox/plan.json`. It copies photos into `public/photos/<id>/`
   (re-encoded, so EXIF and GPS are stripped from the public copy), updates `overrides.json` and
   `inbox/inbox.json`, deletes sorted photos from the inbox, and writes `inbox/last-run.md`.
   If it lists problems, fix the plan and run apply again for the remaining photos.

6. **Check.** `npx tsc -b` and `npm run photos` must succeed (the second confirms every photo reads).

7. **Commit and push to `main`.** One commit, e.g. `Sort inbox: 12 photos onto 7 places (3 new), 2 questions`.
   `git pull --rebase` first; if `overrides.json` or `inbox/inbox.json` conflict (Taqi edited at the same
   time), keep both sides' changes. Pushing makes Vercel rebuild, and the photos are live in about a minute.

8. **Report.** Reply with the contents of `inbox/last-run.md` in plain sentences: how many photos went
   where, which new places were created, which were skipped as duplicates, and each question for Taqi.
   Questions also show up in the inbox on the site (an amber badge on the photo), where Taqi can answer;
   the answer is used on the next sort.

## Notes

- Commits that only touch `inbox/` don't trigger a Vercel build (see `vercel.json`).
- Duplicate detection is a 64-bit difference hash. ≤ 6 differing bits is almost surely the same shot;
  7–12 is "look at both".
- Removed or skipped photos stay in git history, so nothing is lost for good.
