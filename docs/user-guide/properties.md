# Properties, Lock & Self-destruct

## Properties

Every saved QuKi has a **Properties** dialog holding all of its per-QuKi settings in one place.

Open it from:

- **The QuKi editor**: tap <i-lucide-ellipsis /> **More** at the right of the top bar, then <i-lucide-sliders-horizontal /> **Properties** (greyed out on a new, blank QuKi until it has been saved once).
- **The QuKi list**: swipe a row left to open its tray, tap <i-lucide-ellipsis /> **More**, then <i-lucide-sliders-horizontal /> **Properties**.

Properties shows:

- **Dog-ear** (**Dog-ear** or **Unfold**) — see [Dog-ears & Flipping](/user-guide/dog-ears).
- **Pin** (**Pin** or **Unpin**) — see [QuKi List → Pins and list order](/user-guide/qukis-list#pins-and-list-order).
- **Lock** (**Lock** or **Unlock**, plus **Checkboxes still work while locked**).
- **Self-destruct** (the active countdown or `Never`, preset buttons, and a custom duration).
- **Notebook** (shown only when [Codex mode](/user-guide/notebooks) is on) — the QuKi's current notebook, with **Move to notebook** and **Copy to notebook**.
- **Created** and **Last changed** dates and times.

Tap **Close**, tap outside the dialog, or press **Escape** (or Android **Back**) to close it.

All of these settings are stored in QuKi Notes' `.meta` record alongside your QuKis, never inside the `.md` file itself, so your `.md` text and its modification time stay untouched.

## Lock

Locking a QuKi protects it from accidental edits and deletion inside QuKi Notes.

Lock or unlock a QuKi from its row's swipe tray in the QuKi list (<i-lucide-lock /> **Lock** / <i-lucide-lock-open /> **Unlock**) or in **Properties**.

While a QuKi is locked:

- It is **read-only** in the QuKi editor. Tapping the page doesn't place a cursor, bring up the on-screen keyboard, show the formatting toolbar, or add blank lines below the text, and typing, pasting and editing shortcuts make no changes.
- A <i-lucide-lock /> icon shows near the top right of the editor (next to the dog-ear corner) and on the QuKi's row in the QuKi list.
- **Delete** is disabled in both the editor's <i-lucide-ellipsis /> **More** menu and the list's swipe tray.
- **Move to notebook** is disabled, though **Copy to notebook** still works.
- You can still **dog-ear**, **pin** or **send** the QuKi, and **a self-destruct timer still moves a locked QuKi to Trash** when its time runs out.

::: info
A lock is enforced by QuKi Notes (and by the `quki` CLI and `quki-mcp` server), not by your operating system's file permissions. Another program opening the `.md` file directly on disk can still edit or delete it.
:::

### Checkboxes while locked

By default, tapping a task checkbox (`- [ ]`) on a locked QuKi does nothing. If you want a reusable or protected checklist you can still tick off, open **Properties** while the QuKi is locked and tick **Checkboxes still work while locked**. Tapping a checkbox then ticks or unticks it without making the rest of the QuKi editable.

Unlocking the QuKi resets this option to off.

## Self-destruct

Give a temporary QuKi a self-destruct timer when you want it to clear itself out of your list automatically after a set time.

Open **Properties** and under **Self-destruct** choose:

- **1 hour**, **1 day** or **1 week**
- A custom whole number of **hours** or **days** (from `1` up to ten years), then **Set**
- **Never** to cancel an active timer

While a timer is active, the time left, with a <i-lucide-bomb /> bomb icon, shows in the strip at the bottom of the QuKi editor (see [Capturing QuKis → Status strip](/user-guide/capturing-qukis#status-strip)), and a <i-lucide-bomb /> bomb with the time left follows the age on the QuKi's row in the QuKi list.

### What happens when the time passes

- The QuKi **moves to Trash** — it is never permanently erased straight away.
- **Self-destruct beats a lock**: a locked QuKi still moves to Trash when its timer runs out.
- If the QuKi is open in the editor when it expires, any pending edits are saved first, the QuKi moves to Trash with the message `"QuKi moved to Trash."`, and the editor switches to a new, blank QuKi.
- In Trash it stays for the usual **30-day hold** and can be restored like any other trashed QuKi (see [QuKi List → Trash](/user-guide/qukis-list#trash)). **Restoring a QuKi clears its self-destruct timer** while keeping its other settings (such as dog-ear, pin or lock).

### When timers are checked

QuKi Notes checks for expired QuKis:

- when the app starts
- when you return to the app after it was hidden or paused
- each time you open the QuKi list
- on a timer while the app is open
- at the start of every [`quki`](/command-line/cli) command and [`quki-mcp`](/command-line/mcp) tool call

Nothing runs in the background while QuKi Notes is closed. If a QuKi's time passes while the app is closed, its `.md` file stays in the folder until the next check runs when you open the app (or run a CLI or MCP command).
