# Changelog

All notable changes to promptime. Versions follow `MAJOR.MINOR.PATCH`.

## 1.0.3, 2026-12-02

- **The name is on the outer side of each stamp.** Your prompts now read `2026-12-01 13:40 · You`, with "You" at the right end, mirroring `Claude · 2026-12-01 13:41` on the left.
- **A prompt's stamp ends level with the right edge of its bubble.** Before, it stopped a little short of it.
- A stamp drawn by an earlier version is still recognised, so two copies of different versions never stamp a message twice.
- New tests hold every drawing to one rule: the app's own row is never wrapped, padded, moved or resized.

## 1.0.2, 2026-12-01

- **The first reply of a new session is stamped.** The desktop app can start a session ahead of time and give it its folder at the first prompt. The first reply could then be drawn before the session's record held its time, and it stayed without a stamp. A message drawn early now gets its stamp as soon as the record holds it.
- **Stamps keep working after a session changes folder.** The app moves a session's record along with the session (entering a worktree, say). promptime now asks where the record is each time it reads, and no longer looks in the old place.
- A subagent finishing its work no longer makes promptime think Claude's own turn has ended.

## 1.0.1, 2026-12-01

- **No double stamps.** If promptime ends up loaded twice (installed from the Plugins menu and also from a folder, say), each message is still stamped once: a copy that finds another copy's stamp on a message leaves it as it is.
- **Checked on Linux, Windows and macOS.** Every change now runs Claude Code's validator, promptime's tests and a load from a folder on all three systems.
- The README says what runs where, and how to install by hand on Windows.

## 1.0.0, 2026-12-01

The first open-source release (GPL-3.0).

- A small line above each message says who wrote it and when: `You · 2026-12-01 13:40` on the right for your prompts, `Claude · 2026-12-01 13:41` on the left for Claude's replies, and the time alone for notices from background tasks and other sessions.
- Only the name tags are coloured ("You" blue, "Claude" orange). The date and time stay small and grey, with no box.
- One stamp per minute per side: several parts of one reply within the same minute show one stamp. A prompt and its reply in the same minute each keep their own.
- Messages written before the add-on was installed show their true times, read from the session's own record.
- A reply that starts with tool activity shows when it began under its first tool line, when that minute differs from its first text's.
