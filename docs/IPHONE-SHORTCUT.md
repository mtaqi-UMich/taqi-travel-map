# Send photos to the inbox from the iPhone share sheet

**Why a Shortcut?** iPhone doesn't let websites or home-screen web apps (PWAs) appear in the share
sheet. Apple's Safari doesn't support the "Web Share Target" feature that Android uses for this
([WebKit bug 194593](https://bugs.webkit.org/show_bug.cgi?id=194593), open since 2019). An Apple
Shortcut *can* appear in the share sheet, and it can upload straight to the site's GitHub repo, so
that's what this sets up.

A bonus: a Shortcut reads the photo's location from the Photos library directly, so GPS isn't lost the
way it sometimes is when Safari uploads a photo.

## What you need

The same GitHub token you pasted into the site's admin sign-in (fine-grained, *Contents: Read and
write*, only the `taqi-travel-map` repo). If you don't have it handy, make a new one at
github.com → Settings → Developer settings → Fine-grained tokens.

## Build the Shortcut (about 5 minutes, once)

Open the **Shortcuts** app → **+** → name it **Add to Travel Map**. Then add these actions in order
(tap **Search Actions** at the bottom and type the name):

1. **Receive** — tap the shortcut's **ⓘ** (info) button and turn on **Show in Share Sheet**. Back in
   the editor the first block now reads *Receive **Images** from **Share Sheet***. Set
   "If there's no input" to **Ask For Photos**, so you can also run it from the home screen.

2. **Text** — paste your GitHub token into it. Long-press the block → **Rename** → `Token`.

3. **Repeat with Each** — item in *Shortcut Input*. Put actions 4 to 11 *inside* the repeat.

4. **Get Details of Images** → **Date Taken** of *Repeat Item*.

5. **Format Date** → *Details of Images* → Date Format **Custom** → `yyyyMMdd-HHmmss`.

6. **Get Details of Images** → **Location** of *Repeat Item*.
   Then **Get Details of Locations** → **Latitude** of that Location, and another
   **Get Details of Locations** → **Longitude**. (If a photo has no location these are blank, and
   Claude places it from what's in the photo.)

7. **Text** → type `ios_`, then insert the variables so it reads:
   `ios_` *Formatted Date* `_` *Latitude* `_` *Longitude* `_` *Repeat Index* `.jpg`
   Rename it `File name`.

8. **Resize Image** → *Repeat Item* → by **Longest Edge** → `2000`.

9. **Convert Image** → *Resized Image* to **JPEG**, quality about **0.85**.

10. **Base64 Encode** → *Converted Image*. Tap **Show More** → Line Breaks: **None**.

11. **Get Contents of URL**
    - URL: `https://api.github.com/repos/mtaqi-UMich/taqi-travel-map/contents/inbox/photos/` then
      insert the *File name* variable at the end.
    - Tap **Show More** → Method **PUT**.
    - Headers: `Authorization` = `Bearer ` followed by the *Token* variable;
      `Accept` = `application/vnd.github+json`.
    - Request Body **JSON**, three Text fields:
      `message` = `Inbox: photo from iPhone`, `content` = the *Base64 Encoded* variable,
      `branch` = `main`.

12. After the repeat (outside it): **Show Notification** → `Sent to your travel map inbox. Claude sorts it tonight.`

## Using it

In **Photos**, select one photo, many, or a whole album's worth → **Share** → **Add to Travel Map**.
The first time, iPhone asks to allow the Shortcut to talk to api.github.com; tap **Always Allow**.

Photos show up in the site's **Inbox** (admin mode → the tray button) right away. You can move them into
an album there. Claude puts them on the map overnight (around 2 AM), or right away if you say **"sort my inbox"**.

Sharing the same photo twice is harmless: GitHub refuses a second file with the same name.

## If something goes wrong

- *Nothing arrives*: open the Shortcut, tap ▶︎ with one photo, and look at the result of step 11.
  `401` means the token is wrong or expired; `404` means the token can't see the repo; `422` with
  "sha" means that photo is already in the inbox.
- *The Shortcut isn't in the share sheet*: scroll to the bottom of the share sheet → **Edit Actions**
  and add it to Favourites.
