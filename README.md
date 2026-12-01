# promptime

[![Check](https://github.com/Dinmo/promptime/actions/workflows/check.yml/badge.svg)](https://github.com/Dinmo/promptime/actions/workflows/check.yml)

Date and time stamps for your Claude Code conversations.

promptime is an add-on (a "mod") for Claude Code, for macOS, Windows and Linux. It puts one small, quiet line above each message that says who wrote it and when. An illustration of the layout:

```text
                                                  You · 2026-12-01 13:40
                                          ┌────────────────────────────┐
                                          │ Can you check the build?   │
                                          └────────────────────────────┘

Claude · 2026-12-01 13:41
The build passes. Two warnings are left, both in the tests.
```

- **Your prompts:** on the right, "You" in blue.
- **Claude's replies:** on the left, "Claude" in orange.
- **Notices** from background tasks and other sessions: the time alone, on the left.

It is made to be noticed without distracting: no boxes, small grey text, colour on the name tags only.

**Status: 1.0.2.** It runs wherever Claude Code shows a conversation: the Claude desktop app (Code tab) on macOS, Windows and Linux, and also the terminal, VS Code and mobile. What has been checked, and how, is under [Good to know](#good-to-know).

## What to expect

- **One stamp per minute per side.** A reply made of several parts within the same minute shows one stamp, not one per part. A prompt and its reply in the same minute each keep their own.
- **Older messages are stamped too.** The times come from the record Claude Code already keeps of each session, so conversations from before you installed promptime show their true times.
- **Times are in your computer's own time zone.**
- **Replies that start with tool activity.** When a reply begins with a line such as "Ran 3 commands" and its first text comes in a later minute, the time the reply began is shown under that line.

## Install

**In the Claude desktop app:** click **+** next to the prompt box, then **Plugins** (some versions say **Add plugins**), add the marketplace `Dinmo/promptime`, then add the plugin **promptime**. The menu's exact words differ a little between app versions.

**In a Claude Code terminal session**, at the prompt:

```text
/plugin install promptime --marketplace Dinmo/promptime
```

Answer `y` to add the marketplace, then pick a scope (the user scope puts it in all your sessions).

**From a shell:**

```bash
claude plugin install promptime --marketplace Dinmo/promptime
```

Sessions pick promptime up the next time they start.

Installed it twice by accident, once from the Plugins menu and once by hand? Nothing breaks: promptime notices a stamp that another copy of itself drew and never adds a second one.

### Install by hand

`~` below means your home folder: `/Users/<you>` on macOS, `/home/<you>` on Linux, `C:\Users\<you>` on Windows (so `~/.claude` is `C:\Users\<you>\.claude` there).

1. Download this repository (the green **Code** button on GitHub, then **Download ZIP**) and unzip it.
2. Put the folder at `~/.claude/mods/promptime` (make the `mods` folder if it is not there).
3. Open `~/.claude/settings.json` (make it if it is not there) and add the `env` line below, written exactly like this on every system, forward slashes included. Keep whatever else the file already holds.

   ```json
   {
     "env": {
       "CLAUDE_CODE_PLUGIN_DIRS": "~/.claude/mods/promptime"
     }
   }
   ```

   If `CLAUDE_CODE_PLUGIN_DIRS` is already there, add this folder to it after a `:` (on Windows, a `;`).
4. Quit and reopen Claude, or start a new session.

To turn a hand-installed copy off, remove that line. To remove it, also delete the folder.

## Privacy

promptime runs on your computer only. It reads the session's own transcript file to learn when each message was written, and draws. It sends nothing anywhere, does not change what Claude sees or says, and stores nothing.

## Good to know

- **Checked automatically on Linux, Windows and macOS.** Every change runs Claude Code's own validator, promptime's tests, and a load of the add-on from a folder, on all three systems. The badge at the top of this page shows the latest result.
- **Checked by eye in the desktop app on macOS, in dark mode.** The app draws conversations the same way on Windows and Linux, but the look there, in light mode, in the terminal, in VS Code and on mobile has not been confirmed by eye yet. If something looks off for you, please open an issue with a screenshot.
- **Needs a Claude Code that runs add-ons:** version 2.1.287 or later (desktop app 2.1.286 or later). promptime is built with 2.1.330.
- **Not in the desktop app's WSL sessions:** Claude Code does not run plugins there.
- The short progress summaries the app sometimes shows between tool lines carry no stamp: the session's record holds no time for them.
- A message that arrives while you watch is stamped with the time it starts to appear. After a restart it shows the time the record holds, which can be a minute later for a long message.
- The add-on API of Claude Code is early access, and promptime leans on how Claude Code stores sessions today. If an update changes either, the stamps may stop showing until promptime is updated. Nothing else is affected: without a stamp, a message is simply drawn as usual.

## Development

`hooks/register.tsx` is the whole add-on. `hooks/register.test.tsx` holds its tests. To try a change, point Claude Code at your working copy with `claude --plugin-dir <folder>`, and check it with:

```bash
claude plugin validate .
```

```bash
claude plugin test .
```

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Credits and licence

**promptime** — Created by **Dinmo** · a **Yours Truly** project.

© 2026 Dinmo (Yours Truly). promptime is free software: you can redistribute it and/or modify it under the terms of the **GNU General Public License, version 3** ([LICENSE](LICENSE)), as published by the Free Software Foundation. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

promptime ships no third-party parts; see [NOTICE](NOTICE).
