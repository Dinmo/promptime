import type { EngineInterface, Register, RenderNode } from 'claude-code'

// promptime — Created by Dinmo · a Yours Truly project.
// © 2026 Dinmo (Yours Truly). GNU GPL-3.0 (see LICENSE).
//
// Shows who and when above the messages, as one small quiet line.
//
//   Your own prompts:  "2026-12-01 13:40 · You", on the right, "You" in blue.
//   Claude's replies:  "Claude · 2026-12-01 13:41", on the left, "Claude" in
//                      Claude's orange.
//
// The name tag is on the outer side of each stamp, the side the stamp sits on.
// A prompt's stamp ends flush with the right edge of the prompt's bubble.
//
// How a stamp is drawn, and what must not change (the tests hold it):
// the hook answers ONE column Box whose direct children are the stamp's own
// line and the app's own row (what `next(e)` gave), in that order. The app's
// row is never put inside another Box and never given padding, margins, a
// width or a position: the app lays a prompt's bubble out against the full
// width of the row, and a Box of its own (a row by default) takes that away,
// which throws the bubble to the left and squeezes it. Nothing is drawn past
// the row's edges either: the app cuts it off there. A stamp is placed with
// `justifyContent` on its own line, and nothing else.
//   Notices from background tasks and other sessions: the time alone, left.
//
// One stamp per minute per side: a message whose stamp would repeat the one
// before it on the same side shows none. A prompt and its reply in the same
// minute each keep theirs.
//
// A reply that opens with tool calls shows when it began under its first tool
// line, but only when that minute differs from its first text's (or it has no
// text yet): otherwise the text's own stamp already says it.
//
// The time is the one the session's own record (its transcript file) holds
// for the message, so messages written before this mod was installed are
// stamped correctly too. A message drawn before the record holds it is drawn
// again, stamped, once it does. Nothing is sent to the model or leaves the
// computer: the mod only reads that file and draws.
//
// The look is meant to be noticed without distracting: no box, small dim
// text, colour on the name tags alone.

type Files = Pick<EngineInterface, 'fs' | 'session'>
type Side = 'you' | 'claude' | 'other'

/** Which row carries the stamp of a reply's opening tool calls. */
type Claim = { key: string; order: number; isGroup: boolean }

/** Message id -> when it was written, in milliseconds since 1970. */
const times = new Map<string, number>()
/** Messages whose stamp would repeat the one before it on the same side. */
const repeats = new Set<string>()
/** Assistant messages whose text has been counted once already. */
const counted = new Set<string>()
/** Every tool call the transcript holds. */
const toolCalls = new Set<string>()
/** A tool call made before its reply's first text -> the reply it opens. */
const replyOf = new Map<string, number>()
/** The same calls -> their place in the order they were made. */
const orderOf = new Map<string, number>()
/** A reply -> when its first tool call was made. */
const replyStart = new Map<number, number>()
/** A reply -> the one row that shows its opening stamp. */
const claims = new Map<number, Claim>()
/** Replies whose first text's own stamp already says when they began. */
const quietOpenings = new Set<number>()
/** Ids already looked up in the transcript once, found or not. */
const lookedUp = new Set<string>()
/** Ids of rows drawn before the transcript held them: drawn again once it does. */
const awaited = new Set<string>()

const ROW = /"uuid":"([0-9a-f-]{36})","timestamp":"([^"]+)"/g
const API_ID = /"id":"(msg_[A-Za-z0-9]+)"/
/** The one block an assistant row holds: its kind and, for a tool call, its id. */
const BLOCK = /"content":\[\{"type":"([a-z_]+)"(?:,"id":"(toolu_[A-Za-z0-9_]+)")?/
/** A reply's text block is drawn as `<API message id>-t<n>`. */
const BLOCK_SUFFIX = /-t\d+$/
const CHUNK_BYTES = 2 * 1024 * 1024
/** Where a prompt row comes from when the person wrote it themselves. */
const OWN_PROMPT_KINDS = new Set(['composer', 'bridge', 'sdk', 'unclassified'])
/** Readable on a light and on a dark background alike. */
const YOU_COLOR = '#3b82f6'
/** Claude's own orange. */
const CLAUDE_COLOR = '#d97757'

/** Where the transcript was at the last read. */
let transcriptPath = ''
let bytesRead = 0
let unfinishedLine = ''
let reading: Promise<void> = Promise.resolve()
let isTurnRunning = false
/** A turn began and no text of its reply has been seen yet. */
let isAwaitingText = false
/** The reply now open, or the last one. */
let reply = 0
/** A prompt was submitted and its row is not yet read from the transcript. */
let isPromptRowPending = false
let callsSeen = 0
/** The side and words of the last stamp in the order the messages were written. */
let lastSide: Side | undefined
let lastStamp = ''
/** Draws the rows again, after a stamp already drawn turned out to repeat. */
let redraw = (): void => undefined

const two = (n: number) => String(n).padStart(2, '0')

/** `2026-12-01 13:40`, in the computer's own time zone. */
function stamp(at: number): string {
  const d = new Date(at)

  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

/**
 * A stamp as `stamp` writes it in a run of text: alone (a notice's, and a
 * prompt's since 1.0.3), after a name tag's dot (" · 2026-12-01 13:41": a
 * reply's, and a prompt's up to 1.0.2), or before one ("2026-12-01 13:40 · "),
 * should a copy draw its whole line as one run.
 */
const STAMPED = /(?:^| · )\d{4}-\d\d-\d\d \d\d:\d\d(?: · |$)/

/**
 * Whether a row as drawn so far already carries a stamp.
 *
 * It does when promptime is loaded twice (installed from a marketplace and
 * also from a folder, say): the copy nearer the app draws first, and this one
 * then leaves the row as it is, so no message is ever stamped twice.
 */
function isStamped(node: RenderNode): boolean {
  if (typeof node === 'string') {
    return STAMPED.test(node)
  }

  return 'children' in node && (node.children ?? []).some(isStamped)
}

/** Whether a stamp for `side` at `at` would repeat the last one written. */
const wouldRepeat = (side: Side, at: number) => side === lastSide && stamp(at) === lastStamp

/** Takes the next message in the order written: does its stamp repeat? */
function count(id: string, side: Side, at: number): void {
  if (wouldRepeat(side, at)) {
    repeats.add(id)
  } else {
    repeats.delete(id)
  }

  lastSide = side
  lastStamp = stamp(at)
}

/** Counts a tool call made before any text as part of the open reply's start. */
function joinOpening(toolId: string, at: number): void {
  if (!replyOf.has(toolId)) {
    orderOf.set(toolId, callsSeen++)
  }

  replyOf.set(toolId, reply)

  if (!replyStart.has(reply)) {
    replyStart.set(reply, at)
  }
}

/** The open reply's first text arrived at `at`: is its opening stamp needed? */
function endOpening(at: number): void {
  const began = replyStart.get(reply)

  isAwaitingText = false

  if (began === undefined || stamp(began) !== stamp(at) || quietOpenings.has(reply)) {
    return
  }

  quietOpenings.add(reply)

  if (claims.has(reply)) {
    redraw()
  }
}

/** Records what every transcript row in `text` says about time and order. */
function index(text: string): void {
  const lines = (unfinishedLine + text).split('\n')

  unfinishedLine = lines.pop() ?? ''

  for (const line of lines) {
    let at: number | undefined
    let rowId = ''

    for (const [, id = '', written = ''] of line.matchAll(ROW)) {
      const parsed = Date.parse(written)

      if (!Number.isNaN(parsed)) {
        at = parsed
        rowId = id
        times.set(id, parsed)
      }
    }

    if (at === undefined || line.includes('"isSidechain":true')) {
      continue
    }

    if (line.includes('"type":"user","message"')) {
      // A message that starts a turn: a prompt, or a notice that wakes Claude.
      // A tool's result and a skill's text arrive mid-reply and start none.
      const hasOrigin = line.includes('"origin":{"kind"')
      const startsTurn = !line.includes('"type":"tool_result"') && (hasOrigin || !line.includes('"isMeta":true'))

      if (startsTurn) {
        // The prompt `prompt.submit` already opened a reply for is this row.
        reply += isPromptRowPending ? 0 : 1
        isPromptRowPending = false
        isAwaitingText = true
        count(rowId, !hasOrigin || line.includes('"origin":{"kind":"human"') ? 'you' : 'other', at)
      }

      continue
    }

    const [, kind, toolId] = line.includes('"type":"assistant"') ? (BLOCK.exec(line) ?? []) : []
    const apiId = API_ID.exec(line)?.[1]

    // A reply is drawn under its API message id, and its text is what is
    // drawn: the row that holds the text sets the time, any other only
    // stands in until that row is read.
    if (apiId !== undefined && (kind === 'text' || !times.has(apiId))) {
      times.set(apiId, at)
    }

    if (kind === 'tool_use' && toolId !== undefined) {
      toolCalls.add(toolId)

      if (isAwaitingText) {
        joinOpening(toolId, at)
      }
    }

    if (kind === 'text') {
      if (isAwaitingText) {
        endOpening(at)
      }

      if (apiId !== undefined && !counted.has(apiId)) {
        counted.add(apiId)
        count(apiId, 'claude', at)
      }
    }
  }
}

/** The file's own name: the last part of its path, whichever slash the system uses. */
const fileName = (path: string) => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)

/** Forgets all that was read: what is read next starts a transcript over. */
function forget(): void {
  for (const learnt of [times, repeats, counted, toolCalls, replyOf, orderOf, replyStart, claims, quietOpenings, lookedUp]) {
    learnt.clear()
  }

  bytesRead = 0
  unfinishedLine = ''
  callsSeen = 0
  lastSide = undefined
  lastStamp = ''
}

/**
 * Takes where the transcript is now.
 *
 * The app moves a session's transcript when the session changes folder (one
 * it started ahead of time and then gave a folder, one entering a worktree):
 * the file keeps its name, and the reading goes on from where it stopped.
 * A file of another name is another conversation's, read from its start.
 */
function follow(path: string): void {
  if (transcriptPath !== '' && fileName(path) !== fileName(transcriptPath)) {
    forget()
  }

  transcriptPath = path
}

/**
 * Has the rows drawn before the transcript held them drawn again, once it
 * does and what it says gives them a stamp.
 */
function settle(): void {
  let isStampDue = false

  for (const id of awaited) {
    if (times.has(id) || toolCalls.has(id)) {
      awaited.delete(id)
      isStampDue = isStampDue || replyOf.has(id) || (times.has(id) && !repeats.has(id))
    }
  }

  if (isStampDue) {
    redraw()
  }
}

/** Reads what the transcript gained since the last read; one read at a time. */
function readNewRows($: Files): Promise<void> {
  reading = reading
    .then(async () => {
      // Asked at every read: the transcript does not always stay where it was.
      const path = (await $.session.info()).transcriptPath

      if (path === '') {
        return
      }

      follow(path)

      const { size } = await $.fs.stat(path)

      if (size < bytesRead) {
        forget()
      }

      while (bytesRead < size) {
        const length = Math.min(CHUNK_BYTES, size - bytesRead)

        index(await $.fs.read(path, { offset: bytesRead, length }))
        bytesRead += length
      }

      settle()
    })
    .catch(() => undefined)

  return reading
}

/**
 * When the message was written, if its stamp is to be drawn: undefined when
 * nothing says when, and when the stamp would repeat the one before it.
 */
async function stampTimeOf($: EngineInterface, drawnId: string, side: Side): Promise<number | undefined> {
  const id = drawnId.replace(BLOCK_SUFFIX, '')

  if (!times.has(id) && !lookedUp.has(id)) {
    lookedUp.add(id)
    await readNewRows($)
  }

  if (!times.has(id) && isTurnRunning) {
    // A message arriving right now, not yet in the transcript: now is its
    // time, and the transcript's row settles the rest once it is read.
    const now = await $.clock.now()

    times.set(id, now)

    if (wouldRepeat(side, now)) {
      repeats.add(id)
    }

    if (side === 'claude' && isAwaitingText) {
      endOpening(now)
    }
  }

  if (!times.has(id)) {
    awaited.add(id)
  }

  return repeats.has(id) ? undefined : times.get(id)
}

/**
 * When the reply began, if this row is the one that shows it: the first row
 * the app draws of the tool calls a reply makes before its first text.
 *
 * The app hides some calls (its own task list's, say), so the first call made
 * is not always drawn: the stamp goes to the drawn row holding the earliest.
 */
async function openingTimeOf(
  $: EngineInterface,
  key: string,
  ids: readonly string[],
  isGroup: boolean,
): Promise<number | undefined> {
  if (!ids.some(id => toolCalls.has(id)) && !lookedUp.has(key)) {
    lookedUp.add(key)
    await readNewRows($)
  }

  // Calls being made right now, before any text and not yet in the transcript.
  if (isTurnRunning && isAwaitingText && ids.some(id => !toolCalls.has(id))) {
    const now = await $.clock.now()

    for (const id of ids) {
      if (!toolCalls.has(id)) {
        joinOpening(id, now)
      }
    }
  }

  for (const id of ids) {
    if (!toolCalls.has(id) && !replyOf.has(id)) {
      awaited.add(id)
    }
  }

  const order = Math.min(...ids.map(id => orderOf.get(id) ?? Infinity))
  const opened = replyOf.get(ids.find(id => orderOf.get(id) === order) ?? '')

  if (opened === undefined) {
    return undefined
  }

  const claim = claims.get(opened)
  const isOwn = claim === undefined || claim.key === key
  const isEarlier =
    claim !== undefined && (order < claim.order || (order === claim.order && isGroup && !claim.isGroup))

  if (!isOwn && !isEarlier) {
    return undefined
  }

  claims.set(opened, { key, order, isGroup })

  return quietOpenings.has(opened) ? undefined : replyStart.get(opened)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)

    redraw = () => $.ui.invalidate('ui.render')
    await readNewRows($)

    return started
  })

  on('prompt.submit', async ($, e, next) => {
    // Everything written so far belongs to earlier turns: read it first, so
    // that what is read from here on is this prompt's reply.
    await readNewRows($)
    isTurnRunning = true
    isAwaitingText = true
    isPromptRowPending = true
    reply++

    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    // A subagent's turn ends inside Claude's own, which goes on.
    if (e.agentId !== undefined) {
      return next(e)
    }

    isTurnRunning = false

    const ended = await next(e)

    // The turn's rows are written by now: one drawn before its own was is settled.
    await readNewRows($)

    return ended
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const { origin, task, from } = e.props
    const isOwnPrompt = OWN_PROMPT_KINDS.has(origin.kind) && task === undefined && from === undefined
    const at = await stampTimeOf($, e.requestId, isOwnPrompt ? 'you' : 'other')

    if (at === undefined) {
      return next(e)
    }

    const row = await next(e)

    if (isStamped(row)) {
      return row
    }

    const { Box, Text } = $.ui.resolve(e)

    if (!isOwnPrompt) {
      return (
        <Box flexDirection="column">
          <Text dimColor size="caption">
            {stamp(at)}
          </Text>
          {row}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="flex-end">
          <Text size="caption">
            <Text dimColor>{stamp(at)}</Text>
            <Text dimColor>{' · '}</Text>
            <Text color={YOU_COLOR} weight="medium">
              You
            </Text>
          </Text>
        </Box>
        {row}
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const at = await stampTimeOf($, e.requestId, 'claude')

    if (at === undefined) {
      return next(e)
    }

    const row = await next(e)

    if (isStamped(row)) {
      return row
    }

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        <Text size="caption">
          <Text color={CLAUDE_COLOR} weight="medium">
            Claude
          </Text>
          <Text dimColor>{` · ${stamp(at)}`}</Text>
        </Text>
        {row}
      </Box>
    )
  })

  // A run of tool calls folded into one line ("Ran 2 commands, checked usage").
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const ids = e.props.calls.flatMap(call => call.tool_use_id ?? [])
    const at = await openingTimeOf($, e.requestId, ids, true)

    if (at === undefined) {
      return next(e)
    }

    const row = await next(e)

    if (isStamped(row)) {
      return row
    }

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        <Text size="caption">
          <Text color={CLAUDE_COLOR} weight="medium">
            Claude
          </Text>
          <Text dimColor>{` · ${stamp(at)}`}</Text>
        </Text>
        {row}
      </Box>
    )
  })

  // A tool call drawn as a row of its own.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const at = await openingTimeOf($, e.requestId, [e.requestId], false)

    if (at === undefined) {
      return next(e)
    }

    const row = await next(e)

    if (isStamped(row)) {
      return row
    }

    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        <Text size="caption">
          <Text color={CLAUDE_COLOR} weight="medium">
            Claude
          </Text>
          <Text dimColor>{` · ${stamp(at)}`}</Text>
        </Text>
        {row}
      </Box>
    )
  })
}
