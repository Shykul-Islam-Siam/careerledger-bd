# Sync and saving

A user can be logged in on several phones and computers at once. The app saves automatically, and it never lets one device silently overwrite another device's changes.

## Saving

Code that changes data edits the in-memory `vault` and then calls one of two functions:

| Function | When to use | Behaviour |
|---|---|---|
| `scheduleSave()` | Toggles, stars, small edits | Waits 450 ms, then saves. Rapid changes become one save. |
| `await forceSave()` | Form submits, before export, logout or deletion | Saves now. Returns `true` or `false`, and shows an error message if it fails. |

Never write to the `workspaces` table any other way.

Both functions go through `queueSave()`, which chains saves on a promise (`saveChain`) so only one runs at a time. `persistVault()` does the actual write:

```js
update workspaces set data = <vault>
where user_id = <me> and version = <workspaceVersion>
returning version
```

A trigger in the database bumps `version` on every update.

- **One row comes back**: the save worked. The device stores the new `version`.
- **No rows come back**: another device saved after this one last loaded. The app opens the conflict dialog.
- **Network error**: the status shows "Not saved — will retry". The change stays in memory and is saved again when the browser comes back online.

`unsavedChanges` stays `true` until a save succeeds. While it's true, leaving the page brings up the browser's "unsaved changes" warning.

## Pulling changes from other devices

`syncFromCloud()` runs when the tab becomes visible, when the browser comes back online, and every 2 minutes. It:

1. Skips the pull if this device has unsaved changes, and saves them first instead.
2. Fetches only the `version` column. If it matches, nothing has changed.
3. Otherwise it fetches the full row, replaces `vault`, re-renders, and shows "Updated from another device".

## Conflicts

If a save finds that the version has moved on, `handleConflict()` shows a dialog with two choices:

- **Use the other device's version**: reload from the database, discarding this device's unsaved edits.
- **Keep this device's version**: adopt the database's current `version` number, then save this device's vault over it.

Saves are paused while the dialog is open.

The whole vault is one JSON document, so conflicts are all-or-nothing. Edits to different records on two devices still count as a conflict. See the [future plan](../planning/future-plan.md) for per-record merging.

## Offline copy

Each load and save also writes the workspace to `localStorage` as `careerledger-offline` (`{userId, version, pending, data}`). `pending` is `true` from the moment a save starts until it succeeds. At start-up:

- If the account can't be reached, the app opens this copy (only if it belongs to the same user) and shows "Offline — showing this device's copy". When the browser comes back online, pending changes are saved, or newer cloud changes are pulled in.
- If the account loads but the copy is still `pending` (the tab was closed before a save got through), the copy is opened instead and saved straight away. The save carries the copy's old `version`, so if another device saved in the meantime the usual conflict dialog appears.

Signing out (and deleting the account) removes the copy.

## First login

`startSession()` loads the user's row. If there is none, it inserts a fresh default vault. If two devices do this at the same moment, the second insert fails with a unique-key violation (`23505`), and that device then loads the row the first one created.
