# Changelog

All notable changes to promptime. Versions follow `MAJOR.MINOR.PATCH`.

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
