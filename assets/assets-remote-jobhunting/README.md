# Remote Job Hunting

A private, login-only web tool for organizing a remote job search. You keep notes and uploaded files, write work diaries, save reusable AI prompt templates, and run five kinds of AI analysis on your own material. Each analysis opens as a conversation, so you can ask follow-up questions.

The page is plain HTML, CSS and JavaScript. It talks to a Cloudflare Worker, which stores data in Cloudflare D1, keeps uploaded files in Google Drive through Google Apps Script, and sends prompts to the Gemini API.

---

## Contents

1. [What it does](#what-it-does)
2. [How the pieces fit together](#how-the-pieces-fit-together)
3. [Files in this project](#files-in-this-project)
4. [Sections of the tool](#sections-of-the-tool)
5. [How an analysis is built](#how-an-analysis-is-built)
6. [Login and accounts](#login-and-accounts)
7. [Uploads and Google Drive](#uploads-and-google-drive)
8. [Activity log](#activity-log)
9. [Limits](#limits)
10. [Setup](#setup)
11. [API routes](#api-routes)
12. [Database tables](#database-tables)
13. [Security notes](#security-notes)
14. [Troubleshooting](#troubleshooting)

---

## What it does

- Log in with a username and password that you type into a Google Sheet.
- Save **ISMCO templates** (Intent, Scope, Method, Constraints, Output), each tied to one kind of analysis.
- Keep a list of **Words and Phrases to Avoid**. The text is added to the end of CONSTRAINTS every time a template is used.
- Save **notes** that hold plain text, uploaded files (PDF, PNG, JPG, WEBP, TXT), or both.
- Keep **work diaries** with timestamped entries that you can edit and delete one by one.
- Run five AI analyses (diary, experience, description, classification, application) and keep the full result.
- Continue each analysis as a chat with the AI. Delete any of your messages together with the reply to it.
- See every date and time in UTC+8, whatever the device clock says.

## How the pieces fit together

```
Browser (GitHub Pages)
  remote-jobhunting.html / .css / .js
        |
        |  HTTPS + Bearer token
        v
Cloudflare Worker  ----------------->  Gemini API (analyses and follow-ups)
  |            |
  |            +--> Cloudflare D1  (templates, notes, diaries, analyses, messages, password hashes)
  |
  +--> Google Apps Script web app  (uploads, downloads, deletes, activity log)
            |
            +--> Google Sheet   (tab1-login-credentials, tab2-activity-log)
            +--> Google Drive   (remote-jobhunting-objects/)

Google Sheet edit --> Apps Script (30 second delay) --> Worker /api/sync-credentials --> D1 hashes
```

Three rules hold across the design:

1. No username or password sits in any code file. Logins live in the Google Sheet and reach D1 only as PBKDF2 hashes.
2. The browser never talks to Google Drive, Apps Script or Gemini. Only the Worker does, using secrets kept in Cloudflare.
3. The Worker and Apps Script trust each other through one shared secret, `RJH_TOKEN`.

## Files in this project

| File | Runs on | Role |
|---|---|---|
| `remote-jobhunting.html` | Browser | Page structure: login form, sidebar, eight panels, and every popup (forms, view popup, file preview, delete confirmation). |
| `remote-jobhunting.css` | Browser | Layout and look: section colors, cards, popups, chat bubbles, the split result and conversation view, mobile rules. Loads after `assets/toolstyle.css` and reuses its palette and fonts. |
| `remote-jobhunting.js` | Browser | All page behavior: login, tab switching, API calls, rendering, popups, forms, markdown display, delete confirmation. |
| `remote-jobhunting-worker-javascript.js` | Cloudflare Worker | The API. Checks logins, reads and writes D1, builds prompts, calls Gemini, and reaches Drive and the log through Apps Script. |
| `remote-jobhunting-gas-script.js` | Google Apps Script | Bound to the spreadsheet. Syncs credentials to the Worker, stores files in Drive, and writes the activity log. |

The HTML file expects these paths on the site:

```
assets/toolstyle.css                                   (shared styles, not part of this project)
assets/assets-remote-jobhunting/remote-jobhunting.css
assets/assets-remote-jobhunting/remote-jobhunting.js
assets/necktie.png                                     (page icon)
```

## Sections of the tool

The sidebar has eight sections. Each one shows its items as square cards, and a card opens a popup. The sidebar collapses with the toggle button, and the layout switches to a stacked arrangement under 700 pixels wide.

| # | Section | What it holds |
|---|---|---|
| 1 | ISMCO Templates | Reusable prompts split into INTENT, SCOPE, METHOD, CONSTRAINTS and OUTPUT, plus an **Applies to** choice. The icon beside **+ Add template** opens Words and Phrases to Avoid. |
| 2 | Notes | A note has a title and either or both of: plain text, and up to five uploaded files. |
| 3 | Diary Analysis | AI analysis of a work diary. |
| 4 | Experience Analysis | AI analysis of a work diary, using a template built for experience. |
| 5 | Description Analysis | AI analysis of a work diary, using a template built for descriptions. |
| 6 | Classification Analysis | AI analysis of a note with uploads, checked against a plain-text reference note. |
| 7 | Application Analysis | AI analysis of a note with uploads against a job post you paste in. |
| 8 | Work Diary | Diaries with a title, a context, and a chat-style list of dated entries. |

### ISMCO Templates

- A template needs a name (what the prompt is for), the five ISMCO fields, and one **Applies to** value: Diary, Experience, Description, Classification or Application.
- A template cannot be saved until Words and Phrases to Avoid has been filled in.
- The view popup shows CONSTRAINTS with the avoid list already attached, which matches what the AI receives.
- A template only appears in the dropdown of the analysis type it applies to.

### Words and Phrases to Avoid

- One list per user, opened from the circle-slash icon next to **+ Add template**.
- The popup opens read-only. Use the pencil to edit and the disk icon to save. Escape cancels an edit.
- Best written as one word or phrase per line.
- The Worker adds it under the heading `Words and phrases to avoid:` at the end of CONSTRAINTS for every analysis.
- Internally it is a row in the notes table with `kind = 'avoid'`. It never shows up in the Notes section.

### Notes

- Tick **Plain Notes**, **With Uploads**, or both.
- Five upload slots accept PDF, PNG, JPG, WEBP and TXT, 4 MB each.
- On upload, each file is renamed from the Worker clock, for example `2026-01jan-13-0742am-utc-0342pm-utc8.pdf` (UTC date, UTC time, then UTC+8 time). A counter is added if two files share the same second.
- The view popup shows thumbnails: an image preview, the first page of a PDF, or the first part of a text file. A click opens a larger preview.
- Plain text has a **copy** button.
- Removing a file in the edit form deletes it from Google Drive and from D1.

### Work Diary

- A diary has a title and an optional context.
- Inside a diary, type a message and choose **Save Diary** (or press Enter) to add a dated entry. Shift+Enter adds a new line.
- Each entry bubble has its own **Edit** and **Delete**. Edit changes that bubble in place. Delete asks you to type `DELETE`.
- Deleting the whole diary removes its entries too.

### The five analyses

| Kind | Source | Extra fields |
|---|---|---|
| Diary, Experience, Description | A work diary | None. The form shows the covered timeframe and the exact diary text that will be sent. |
| Classification | A note with uploads | A plain-text note as the reference. |
| Application | A note with uploads | Job post title, job post details, full job post description. |

Saving the form runs the AI right away, which can take a little while. The button reads **Analyzing...** until the result returns, and then the result popup opens.

The result popup is split in two on wide screens: the result on the left (rendered from markdown), and the conversation with a message box on the right. On narrow screens the two stack.

Editing an analysis:

- Changing only the title updates the title.
- Changing the source, template or job post fields runs the analysis again and clears the conversation.

## How an analysis is built

The Worker assembles one prompt out of these parts, in this order, skipping any that are empty:

```
INTENT:        (from the template)
SCOPE:         (from the template)
METHOD:        (from the template)
CONSTRAINTS:   (from the template, followed by "Words and phrases to avoid:" and your list)
OUTPUT:        (from the template)
INPUT:         (built from your source, see below)

Before you start the analysis, I have a question: Is the source present in the scope of the
ISMCO Template being used? ... (source check question, added last)
```

What goes into INPUT depends on the kind:

- **Diary, Experience, Description:** the purpose you typed, the diary title, its context, the covered timeframe, and every entry with its UTC+8 timestamp, oldest first.
- **Classification:** the purpose, the source note title, the reference note's text, and the source files attached to the request.
- **Application:** the purpose, the job post title, details and full description, the source note title, and the source files attached to the request.

Files are read from Google Drive through Apps Script and sent to Gemini as inline data. The model is set by `GEMINI_MODEL` at the top of the Worker file (currently `gemini-3.5-flash-lite`) with thinking level `high`.

**Follow-up messages** send the saved prompt (with the source files, if the source note still exists), the first answer, the earlier messages, and your new message. If Gemini fails, your message is removed again so the chat stays clean.

## Login and accounts

1. Open `tab1-login-credentials` in the Google Sheet and type a **username** and **password** in columns B and C.
2. Apps Script fills in `user_id`, `updated_dt` and `status` on its own. Those three columns are protected and revert if edited by hand.
3. Thirty seconds after the last edit, Apps Script sends all rows to the Worker. Each new edit restarts the 30 seconds.
4. The Worker hashes each password with PBKDF2 (SHA-256, 100,000 iterations, random 16-byte salt) and stores only the hash in D1.
5. The `status` column then shows one of:
   - `Pending` (waiting for the sync)
   - `Synced`
   - `Incomplete: enter a password`
   - `Error: ...` (with the reason)

Other account rules:

- Usernames are not case sensitive and must be unique. A duplicate shows `Error: Duplicate username`.
- Renaming a user keeps all of their data, because the Worker updates the owner name in every table.
- Changing a password changes `updated_dt`, which ends every login session of that user.
- Deleting a row from the sheet removes the account from D1. Their saved data stays in D1 under the old username.
- A successful login returns a signed token (HS256) that lasts 12 hours. Every API reply sends back a fresh token in the `X-Refreshed-Token` header, so an active session keeps going.
- Wrong usernames and wrong passwords give the same message and take the same time. A failed attempt also waits 600 ms.
- The page keeps the token, the username and the last open section in `localStorage` (`remoteJobHuntingToken`, `remoteJobHuntingUser`, `remoteJobHuntingActiveTab`), so a refresh does not log you out. **Log out** clears all three.
- If the Worker answers 401, the page logs you out and says the session expired.

## Uploads and Google Drive

Files are stored in a folder called `remote-jobhunting-objects`, created next to the spreadsheet:

```
remote-jobhunting-objects/
  note-<noteId>/
    <renamed file>
```

- The Worker checks the extension and the first bytes of each file (PDF, PNG, JPG and WEBP signatures) before accepting it.
- Apps Script accepts only these types: PDF, PNG, JPEG, WEBP, plain text. File names must match `[\w.-]{1,120}`.
- Apps Script reads or deletes a file only if it sits exactly at `remote-jobhunting-objects/note-<id>/file`.
- An empty note folder is moved to the trash after its last file is deleted.
- If an upload fails partway, the files already saved in that request are removed again.
- Files are served back through the Worker (`GET /api/files/:id`), so the browser never gets a Drive link.

## Activity log

`tab2-activity-log` has four columns: `logged_dt`, `username`, `action`, `detail`.

- A successful login writes `Log in`.
- Every other successful request that changes something (anything but GET) writes the HTTP method and the path, for example `POST` and `/api/notes`.
- A failed log write never breaks the request.
- Values that start with `=`, `+`, `-` or `@` get a leading apostrophe so the sheet cannot treat them as formulas.

## Limits

| Item | Limit |
|---|---|
| Files per note | 5 |
| Size of one file | 4 MB |
| Total size of source files sent to the AI | about 14 MB (Gemini accepts roughly 20 MB per request, and base64 adds a third) |
| Title fields | 200 characters |
| Most text fields (notes, template fields, diary context, entries) | 20,000 characters |
| Full job post description | 30,000 characters |
| Chat message | 10,000 characters |
| Login session | 12 hours, refreshed on each request |

## Setup

### 1. Google Sheet and Drive

1. Make a Google Drive folder named `remote-jobhunting-html` and put a spreadsheet named `remote-jobhunting-html-registry` inside it.
2. Open **Extensions → Apps Script** from that spreadsheet and paste in `remote-jobhunting-gas-script.js`.
3. Check `WORKER_URL` at the top of the script. It must be your Worker's address.
4. In **Project Settings → Script properties**, add `RJH_TOKEN` with a random value of at least 32 characters.
5. Run `setup()` once and accept the Sheets and Drive permissions. It creates both tabs, sets the header rows, protects the locked columns, installs the edit and change triggers, and finds or creates `remote-jobhunting-objects`.
6. **Deploy → New deployment → Web app.** Execute as **Me**, access **Anyone**. Copy the `/exec` link. That is `GAS_URL` in the Worker.

### 2. Cloudflare D1

1. Create a D1 database.
2. Run the `CREATE TABLE` and `CREATE INDEX` statements from the comment block at the top of `remote-jobhunting-worker-javascript.js`, one at a time if the console asks.
3. If your notes table was created before Words and Phrases to Avoid existed, run the `ALTER TABLE ... ADD COLUMN kind` statement from that same comment block before creating the unique index.

### 3. Cloudflare Worker

1. Create a Worker and paste in `remote-jobhunting-worker-javascript.js`.
2. Bind the D1 database with the name `DB`.
3. Add these as secrets:

   | Name | Value |
   |---|---|
   | `AUTH_SECRET` | Random, at least 32 characters. Signs login tokens. |
   | `RJH_TOKEN` | The same value saved in Apps Script. |
   | `GAS_URL` | The Apps Script `/exec` link. |
   | `GEMINI_API_KEY` | A key from Google AI Studio. |

4. Add the variable `ALLOWED_ORIGIN` (for example `https://gladys-lacia.github.io`). Several origins can be listed, separated by commas.
5. Test it: `GET /api/health` should return `{"ok":true,"service":"remote-jobhunting-worker"}`.

### 4. The web page

1. Put the HTML, CSS and JS files at the paths listed under [Files in this project](#files-in-this-project).
2. In `remote-jobhunting.js`, set `API_BASE_URL` to your Worker address.
3. Publish the site (for example on GitHub Pages) from an origin that matches `ALLOWED_ORIGIN`.

### 5. First run

1. Type your first username and password into `tab1-login-credentials`. Wait for `status` to read `Synced`.
2. Log in on the page.
3. Open **ISMCO Templates** and fill in **Words and Phrases to Avoid** first. Templates and analyses will not save without it.
4. Add a template for each kind of analysis you plan to run.
5. Add a work diary or a note, then run your first analysis.

## API routes

Everything except `/api/health`, `/api/auth/login` and `/api/sync-credentials` needs the header `Authorization: Bearer <token>`. Deletes need a JSON body of `{"confirm":"DELETE"}`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Service check |
| POST | `/api/auth/login` | Log in with `identifier` and `password` |
| POST | `/api/sync-credentials` | Called by Apps Script, checked with `RJH_TOKEN` |
| GET | `/api/all` | Templates, notes (with files), avoid list, diaries, analysis summaries |
| POST, PUT, DELETE | `/api/templates`, `/api/templates/:id` | Save or remove an ISMCO template |
| PUT | `/api/avoid` | Save Words and Phrases to Avoid |
| POST, PUT, DELETE | `/api/notes`, `/api/notes/:id` | Create, update or remove a note |
| POST | `/api/notes/:id/files` | Upload files (form data, field name `files`) |
| GET | `/api/files/:id` | Read one uploaded file |
| POST, PUT, DELETE | `/api/diaries`, `/api/diaries/:id` | Work diaries |
| GET, POST | `/api/diaries/:id/entries` | List or add entries |
| PUT, DELETE | `/api/entries/:id` | Edit or remove one entry |
| POST | `/api/analyses` | Run a new analysis |
| GET, PUT, DELETE | `/api/analyses/:id` | Read, update (possibly rerun) or remove |
| POST | `/api/analyses/:id/messages` | Ask a follow-up question |
| DELETE | `/api/messages/:id` | Remove one of your messages and its reply |

Every query includes the signed-in username, so one user cannot read or change another user's rows.

## Database tables

All table names begin with `remote-jobhunting-`.

| Table | Holds |
|---|---|
| `login-credentials` | `user_id`, `username`, `password_hash`, `updated_dt` |
| `tool-templates` | ISMCO fields, `applies_to`, timestamps |
| `tool-notes` | Notes, and the one `kind = 'avoid'` row per user |
| `tool-files` | File name, Drive ID, size, content type, owning note |
| `tool-diaries` | Diary title and context |
| `tool-entries` | Diary entries |
| `tool-analyses` | Kind, title, template and source links, job post fields, the exact prompt sent, and the result |
| `tool-messages` | Follow-up chat, with the reply linked to its question through `parent_id` |

## Security notes

- Keep every secret as a Worker secret or an Apps Script property. Never paste one into a code file.
- The Google Sheet holds passwords as plain text. Limit who can open it.
- Page text from the database is inserted with `textContent`. The markdown viewer builds elements itself and does not use `innerHTML` for AI output, so a reply cannot inject markup.
- The page sets `noindex, nofollow` so search engines skip it.
- Requests from origins outside `ALLOWED_ORIGIN` receive no CORS permission.
- The Apps Script web app is open to anyone who has the link, but every action fails unless the token matches `RJH_TOKEN`. The comparison takes the same time whatever the input.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `status` stays `Pending` | The 30 second delay has not finished, or the time trigger did not install. Run `setup()` again. |
| `Error: Unauthorized` in the sheet | `RJH_TOKEN` differs between Apps Script and the Worker. |
| "Worker secrets GAS_URL and RJH_TOKEN must both be set." | One of the two secrets is missing in Cloudflare. |
| "Worker secret AUTH_SECRET is missing or shorter than 32 characters." | Set a longer `AUTH_SECRET`. |
| "Could not reach the server." | `API_BASE_URL` is wrong, or `ALLOWED_ORIGIN` does not match the site's origin. |
| "Add Words and Phrases to Avoid..." | Fill in the avoid list before saving a template or running an analysis. |
| "Choose an ISMCO template." with an empty dropdown | No template has **Applies to** set to that analysis type. |
| Upload fails with a Google Drive message | The spreadsheet is not inside a Drive folder, or Drive permission was not granted. Run `setup()` again. |
| "The uploaded files are too large to send to the AI together." | The source note's files add up to more than about 14 MB. Use fewer or smaller files. |
| "Gemini error: ..." | The message comes from the Gemini API. Check the key and the model name. |
| Logged out unexpectedly | The password changed in the sheet, the row was deleted, or 12 hours passed with no activity. |
