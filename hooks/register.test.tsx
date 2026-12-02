import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const PROMPT = '11111111-1111-4111-8111-111111111111'
const NOTICE = '55555555-5555-4555-8555-555555555555'
const PROMPT_5 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const PROMPT_6 = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
const PROMPT_7 = '12121212-1212-4121-8121-121212121212'

let rows = 0

/** One transcript row written at 11:`clock` UTC on 2026-12-01. */
const row = (clock: string, rest: string, uuid = `00000000-0000-4000-8000-${String(rows++).padStart(12, '0')}`) =>
  `{${rest},"uuid":"${uuid}","timestamp":"2026-12-01T11:${clock}.000Z"}`

const prompt = (clock: string, uuid?: string) =>
  row(clock, '"type":"user","message":{"role":"user","content":"hi"},"origin":{"kind":"human"}', uuid)
const said = (clock: string, apiId: string, block: string) =>
  row(clock, `"message":{"id":"${apiId}","content":[${block}]},"type":"assistant"`)
const text = (clock: string, apiId: string) => said(clock, apiId, '{"type":"text","text":"hello"}')
const call = (clock: string, apiId: string, toolId: string) =>
  said(clock, apiId, `{"type":"tool_use","id":"${toolId}"}`)

const ROWS = [
  // A turn that opens with text.
  row('39:00', '"type":"user","message":{"role":"user","content":"hi"}', PROMPT),
  said('40:00', 'msg_abc123', '{"type":"thinking"}'),
  text('41:00', 'msg_abc123'),
  call('42:00', 'msg_abc123', 'toolu_late'),
  // A notice wakes Claude, whose reply is two tool calls and no text.
  row('43:00', '"type":"user","message":{"role":"user","content":"done"},"isMeta":true,"origin":{"kind":"task-notification"}', NOTICE),
  call('44:00', 'msg_def456', 'toolu_first'),
  row('45:00', '"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_first","type":"tool_result"}]}'),
  call('46:00', 'msg_def456', 'toolu_second'),
  // A reply whose first call the app never draws, its text two minutes on.
  prompt('47:00'),
  call('48:00', 'msg_ghi789', 'toolu_hidden'),
  call('49:00', 'msg_ghi789', 'toolu_shown'),
  text('50:00', 'msg_ghi789'),
  call('51:00', 'msg_ghi789', 'toolu_after_text'),
  // A reply of several parts, the first two within one minute of its start.
  prompt('52:00'),
  call('52:05', 'msg_jkl', 'toolu_quick'),
  text('52:30', 'msg_jkl'),
  text('52:40', 'msg_mno'),
  text('53:10', 'msg_pqr'),
  // A prompt and its reply inside the minute the last reply ended in.
  prompt('53:20', PROMPT_5),
  text('53:40', 'msg_stu'),
  // Two prompts in one minute, nothing from Claude between them.
  prompt('54:00', PROMPT_6),
  prompt('54:30', PROMPT_7),
  '',
].join('\n')

/** What the mod draws for 11:`clock` UTC on 2026-12-01, in this machine's zone. */
function local(clock: string): string {
  const d = new Date(`2026-12-01T11:${clock}.000Z`)
  const two = (n: number) => String(n).padStart(2, '0')

  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

/**
 * Whether `path`, as the engine hands it to a hook beneath the plugin, is the
 * file a test wrote as `written`. The tests write paths as "/work/s.jsonl".
 * On Windows a hook is handed the same path spelled another way (comparing
 * the whole text failed there, and only there), so a fake file system here
 * compares the end of the path, with either slash.
 */
const isFile = (path: string, written: string) => path.replace(/\\/g, '/').endsWith(written)

const SURFACES = ['desktop', 'terminal', 'vscode', 'mobile'] as const
type Surface = (typeof SURFACES)[number]

const CALL = { tool: 'Bash', input: { command: 'ls' }, isRunning: false, isErrored: false, isInterrupted: false }

/** The words of the stamp a mounted row drew, its name tag and its time. */
const read = async (ui: { find: (q: { type: 'Text'; text: RegExp }) => Promise<{ text: string } | undefined>; unmount: () => Promise<void> }) => {
  const name = await ui.find({ type: 'Text', text: /^(You|Claude)$/ })
  const time = await ui.find({ type: 'Text', text: /\d{4}-\d\d-\d\d \d\d:\d\d(?: · You)?$/ })

  await ui.unmount()

  return time === undefined ? undefined : `${name?.text ?? ''}|${time.text}`
}

const ofPrompt = async ($: Engine, surface: Surface, requestId: string, kind: 'sdk' | 'task-notification' = 'sdk') =>
  read(
    await $.ui.mount({
      plugin: 'promptime',
      surface,
      component: 'UserMessage',
      requestId,
      props: { text: 'hi', origin: { kind }, isExpanded: true },
    }),
  )

const ofReply = async ($: Engine, surface: Surface, apiId: string) =>
  read(
    await $.ui.mount({
      plugin: 'promptime',
      surface,
      component: 'AssistantMessage',
      requestId: `${apiId}-t0`,
      props: { text: 'hello', isFirstOfReply: true },
    }),
  )

const ofRow = async ($: Engine, surface: Surface, tool_use_id: string) =>
  read(
    await $.ui.mount({
      plugin: 'promptime',
      surface,
      component: 'ToolUse',
      requestId: tool_use_id,
      props: { ...CALL, tool_use_id },
    }),
  )

const ofGroup = async ($: Engine, surface: Surface, ids: string[]) =>
  read(
    await $.ui.mount({
      plugin: 'promptime',
      surface,
      component: 'ToolGroup',
      requestId: `group:${ids[0]}`,
      props: { calls: ids.map(tool_use_id => ({ ...CALL, tool_use_id })), isActive: false, isExpanded: false },
    }),
  )

// The name tag is a run of its own (it alone is coloured) inside the line.
const you = (clock: string) => `You|${local(clock)} · You`
const claude = (clock: string) => `Claude|Claude · ${local(clock)}`

test('stamps say who and when, once a minute a side', async ($, on) => {
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: ROWS.length, mtimeMs: 0, isLink: false } }))
  on('fs.read', () => ({ value: ROWS }))

  for (const surface of SURFACES) {
    const at = <T,>(got: T) => [surface, got]

    // Who and when.
    expect(at(await ofPrompt($, surface, PROMPT))).toEqual(at(you('39:00')))
    expect(at(await ofReply($, surface, 'msg_abc123'))).toEqual(at(claude('41:00')))
    expect(at(await ofPrompt($, surface, NOTICE, 'task-notification'))).toEqual(at(`|${local('43:00')}`))
    expect(at(await ofPrompt($, surface, 'unknown-id'))).toEqual(at(undefined))

    // Several parts of one reply in one minute: the first alone is stamped.
    expect(at(await ofReply($, surface, 'msg_jkl'))).toEqual(at(claude('52:30')))
    expect(at(await ofReply($, surface, 'msg_mno'))).toEqual(at(undefined))
    expect(at(await ofReply($, surface, 'msg_pqr'))).toEqual(at(claude('53:10')))

    // A prompt and its reply in that same minute each keep theirs.
    expect(at(await ofPrompt($, surface, PROMPT_5))).toEqual(at(you('53:20')))
    expect(at(await ofReply($, surface, 'msg_stu'))).toEqual(at(claude('53:40')))

    // Two prompts in one minute: one stamp.
    expect(at(await ofPrompt($, surface, PROMPT_6))).toEqual(at(you('54:00')))
    expect(at(await ofPrompt($, surface, PROMPT_7))).toEqual(at(undefined))
  }

  // A reply that opens with tool calls and has no text: its first row drawn
  // says when it began, and only that row.
  for (const surface of SURFACES) {
    const at = <T,>(got: T) => [surface, got]

    expect(at(await ofRow($, surface, 'toolu_first'))).toEqual(at(claude('44:00')))
    expect(at(await ofRow($, surface, 'toolu_second'))).toEqual(at(undefined))
    expect(at(await ofRow($, surface, 'toolu_late'))).toEqual(at(undefined))
  }

  for (const surface of SURFACES) {
    const at = <T,>(got: T) => [surface, got]

    // Folded into one line: the line carries it, and its rows then do not.
    expect(at(await ofGroup($, surface, ['toolu_first', 'toolu_second']))).toEqual(at(claude('44:00')))
    expect(at(await ofRow($, surface, 'toolu_first'))).toEqual(at(undefined))

    // The first call is one the app hides, and the text comes minutes later:
    // the line that is drawn says when the reply began.
    expect(at(await ofGroup($, surface, ['toolu_shown']))).toEqual(at(claude('48:00')))
    expect(at(await ofReply($, surface, 'msg_ghi789'))).toEqual(at(claude('50:00')))
    expect(at(await ofGroup($, surface, ['toolu_after_text']))).toEqual(at(undefined))

    // The text comes within the minute the reply began: its stamp says it.
    expect(at(await ofGroup($, surface, ['toolu_quick']))).toEqual(at(undefined))
  }
})

test('a row another copy of promptime already stamped is left as it is', async ($, on) => {
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: ROWS.length, mtimeMs: 0, isLink: false } }))
  on('fs.read', () => ({ value: ROWS }))

  // What sits beneath the plugin here stands for a second copy of it, nearer
  // the app: it has drawn its stamp as one run of text.
  on('ui.render', { component: 'AssistantMessage' }, ($$, e) => {
    const { Box, Text } = $$.ui.resolve(e)

    return (
      <Box flexDirection="column">
        <Text>{`Claude · ${local('41:00')}`}</Text>
      </Box>
    )
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: 'promptime',
      surface,
      component: 'AssistantMessage',
      requestId: 'msg_abc123-t0',
      props: { text: 'hello', isFirstOfReply: true },
    })

    // The other copy's stamp is there, and this copy added no name tag of its own.
    expect([surface, (await ui.find({ type: 'Text', text: /\d\d:\d\d$/ }))?.text]).toEqual([
      surface,
      `Claude · ${local('41:00')}`,
    ])
    expect([surface, await ui.find({ type: 'Text', text: /^Claude$/ })]).toEqual([surface, undefined])
    await ui.unmount()
  }
})

test('a message drawn before the transcript held it is drawn again, stamped, once it does', async ($, on) => {
  const ASKED = '51515151-5151-4515-8515-515151515151'
  const rows = [
    prompt('30:00', ASKED),
    text('30:30', 'msg_early'),
    prompt('32:00'),
    call('32:10', 'msg_tools', 'toolu_early'),
    '',
  ].join('\n')
  let written = 0
  let redraws = 0

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: '/late.jsonl' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: written, mtimeMs: 0, isLink: false } }))
  on('fs.read', (_, e) => ({ value: rows.slice(e.offset ?? 0, written) }))
  on('ui.invalidate', () => {
    redraws++

    return { value: undefined }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  // No turn is known to be running (the app loads the mod anew when it gives
  // a session it started ahead of time its folder, the first prompt already
  // sent), and the rows are drawn before the transcript holds them: no stamp.
  expect(await ofReply($, 'desktop', 'msg_early')).toBe(undefined)
  expect(await ofRow($, 'desktop', 'toolu_early')).toBe(undefined)
  expect(redraws).toBe(0)

  // The next row drawn has the transcript read, which by now holds them all.
  written = rows.length
  expect(await ofPrompt($, 'desktop', ASKED)).toBe(you('30:00'))
  expect(redraws).toBe(1)
  expect(await ofReply($, 'desktop', 'msg_early')).toBe(claude('30:30'))
  expect(await ofRow($, 'desktop', 'toolu_early')).toBe(claude('32:10'))
})

test('the transcript is found again after the app moves the session to another folder', async ($, on) => {
  const ASKED = '21212121-2121-4212-8212-212121212121'
  const moved = [prompt('10:00', ASKED), text('10:30', 'msg_moved'), ''].join('\n')

  // The desktop app keeps a session ready in a folder of its own, and moves
  // it, transcript and all, to the folder the person works in at the first
  // prompt: only there is the transcript written.
  let folder = '/spare'

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.info', () => ({ value: { transcriptPath: `${folder}/s.jsonl` } }))
  on('fs.stat', (_, e) => ({
    value: { kind: 'file', size: isFile(e.path, '/work/s.jsonl') ? moved.length : 0, mtimeMs: 0, isLink: false },
  }))
  on('fs.read', () => ({ value: moved }))

  await $.session.start({ cwd: '/spare', surface: 'desktop', isInteractive: true })
  folder = '/work'

  for (const surface of SURFACES) {
    expect([surface, await ofPrompt($, surface, ASKED)]).toEqual([surface, you('10:00')])
    expect([surface, await ofReply($, surface, 'msg_moved')]).toEqual([surface, claude('10:30')])
  }
})

test("a moved transcript is read on from where the reading stopped, another conversation's from its start", async ($, on) => {
  const FIRST = '31313131-3131-4313-8313-313131313131'
  const NEXT = '41414141-4141-4414-8414-414141414141'
  const begun = [prompt('20:00'), text('20:30', 'msg_begun'), ''].join('\n')
  // The same conversation after a move, a prompt longer; Claude has not answered it.
  const grown = begun + [prompt('22:00', FIRST), ''].join('\n')
  // The person cleared the conversation and asked again within that minute.
  const cleared = [prompt('22:20', NEXT), text('22:40', 'msg_cleared'), text('23:00', 'msg_later'), ''].join('\n')
  const files: Record<string, string> = { '/one/a.jsonl': begun, '/two/a.jsonl': grown, '/two/b.jsonl': cleared }
  const written = (path: string) => Object.keys(files).find(file => isFile(path, file)) ?? path
  const reads: string[] = []
  let path = '/one/a.jsonl'

  on('session.info', () => ({ value: { transcriptPath: path } }))
  on('fs.stat', (_, e) => ({
    value: { kind: 'file', size: (files[written(e.path)] ?? '').length, mtimeMs: 0, isLink: false },
  }))
  on('fs.read', (_, e) => {
    const from = e.offset ?? 0

    reads.push(`${written(e.path)} from ${from === 0 ? 'its start' : from === begun.length ? 'where it stopped' : from}`)

    return { value: (files[written(e.path)] ?? '').slice(from, from + (e.length ?? Infinity)) }
  })

  expect(await ofReply($, 'desktop', 'msg_begun')).toBe(claude('20:30'))

  // Moved: the file kept its name, and no row is read a second time.
  path = '/two/a.jsonl'
  expect(await ofPrompt($, 'desktop', FIRST)).toBe(you('22:00'))

  // Another file: every row is new, and its first message is stamped though
  // the last conversation's last stamp was the same side's, the same minute.
  path = '/two/b.jsonl'
  expect(await ofPrompt($, 'desktop', NEXT)).toBe(you('22:20'))
  expect(await ofReply($, 'desktop', 'msg_cleared')).toBe(claude('22:40'))
  expect(await ofReply($, 'desktop', 'msg_begun')).toBe(undefined)

  expect(reads).toEqual(['/one/a.jsonl from its start', '/two/a.jsonl from where it stopped', '/two/b.jsonl from its start'])
})

test("a subagent's turn ending leaves Claude's own turn running", async ($, on) => {
  // No transcript on this machine: a message's time is the moment it is drawn,
  // while a turn runs.
  mock.clock(on, { now: Date.parse('2026-12-01T11:35:00.000Z') })
  on('session.info', () => ({ value: { transcriptPath: '' } }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.complete', () => ({ text: '' }))

  const ended = { answer: '', durationMs: 1, isAborted: false, turnId: 'turn-1', reason: 'answer' } as const

  await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'sdk' } })
  await $.turn.complete({ ...ended, agentId: 'agent-1' })
  expect(await ofReply($, 'desktop', 'msg_during')).toBe(claude('35:00'))

  await $.turn.complete(ended)
  expect(await ofReply($, 'desktop', 'msg_after')).toBe(undefined)
})

/**
 * What every drawing must hold, whatever it shows. The app lays its own row
 * out against the full width of the row's place: put inside a Box of its own,
 * padded, given margins, a width or a position, a prompt's bubble loses its
 * side and its width, and what is drawn past the row's edge is cut off. So a
 * drawing is the app's row alone, or ONE column Box holding the stamp's line
 * and then the app's row, with nothing anywhere that moves, sizes or clips.
 */
type Drawn = { type: string; props?: Record<string, unknown>; children?: unknown[] }

const MOVES_SIZES_OR_CLIPS =
  /^(margin|padding|gap$|rowGap$|columnGap$|position$|top$|left$|right$|bottom$|width$|height$|minWidth$|minHeight$|overflow|display$|alignItems$|alignSelf$|flexGrow$|flexShrink$|flexWrap$)/

const isElement = (node: unknown): node is Drawn => typeof node === 'object' && node !== null && 'type' in node
const isAppRow = (node: unknown) => isElement(node) && node.type === 'engine'

function faults(tree: unknown): string[] {
  if (isAppRow(tree)) {
    return []
  }

  if (!isElement(tree) || tree.type !== 'Box') {
    return ['the drawing is neither the app\'s row nor a Box']
  }

  const found: string[] = []
  const children = tree.children ?? []

  if (JSON.stringify(tree.props) !== JSON.stringify({ flexDirection: 'column' })) {
    found.push(`the outer Box has more than its direction: ${JSON.stringify(tree.props)}`)
  }

  if (children.filter(isAppRow).length !== 1 || !isAppRow(children[children.length - 1])) {
    found.push('the app\'s row is not the one last direct child of the outer Box')
  }

  const walk = (node: unknown, isOuter: boolean): void => {
    if (!isElement(node)) {
      return
    }

    if (!isOuter && isAppRow(node)) {
      found.push('the app\'s row is inside a Box of its own')
    }

    for (const [name, value] of Object.entries(node.props ?? {})) {
      if (MOVES_SIZES_OR_CLIPS.test(name)) {
        found.push(`${node.type} has ${name}`)
      }

      if (typeof value === 'number' && value < 0) {
        found.push(`${node.type} has a negative ${name}`)
      }
    }

    for (const child of node.children ?? []) {
      walk(child, false)
    }
  }

  for (const child of children.slice(0, -1)) {
    walk(child, false)
  }

  return found
}

test('no drawing moves, sizes, wraps or clips the app\'s own row', async ($, on) => {
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: ROWS.length, mtimeMs: 0, isLink: false } }))
  on('fs.read', () => ({ value: ROWS }))

  for (const surface of SURFACES) {
    const at = { plugin: 'promptime', surface } as const
    const drawings = {
      'a prompt': await $.ui.mount({
        ...at,
        component: 'UserMessage',
        requestId: PROMPT,
        props: { text: 'hi', origin: { kind: 'sdk' }, isExpanded: true },
      }),
      'a prompt with no time': await $.ui.mount({
        ...at,
        component: 'UserMessage',
        requestId: 'unknown-id',
        props: { text: 'hi', origin: { kind: 'sdk' }, isExpanded: true },
      }),
      'a notice': await $.ui.mount({
        ...at,
        component: 'UserMessage',
        requestId: NOTICE,
        props: { text: 'done', origin: { kind: 'task-notification' }, isExpanded: true },
      }),
      'a reply': await $.ui.mount({
        ...at,
        component: 'AssistantMessage',
        requestId: 'msg_abc123-t0',
        props: { text: 'hello', isFirstOfReply: true },
      }),
      'a folded tool line': await $.ui.mount({
        ...at,
        component: 'ToolGroup',
        requestId: 'group:toolu_first',
        props: {
          calls: ['toolu_first', 'toolu_second'].map(tool_use_id => ({ ...CALL, tool_use_id })),
          isActive: false,
          isExpanded: false,
        },
      }),
      'a tool row': await $.ui.mount({
        ...at,
        component: 'ToolUse',
        requestId: 'toolu_shown',
        props: { ...CALL, tool_use_id: 'toolu_shown' },
      }),
    }

    for (const [what, ui] of Object.entries(drawings)) {
      expect([surface, what, faults(await ui.drawn())]).toEqual([surface, what, []])
      await ui.unmount()
    }
  }
})

test('the safety check itself catches what broke the layout before', () => {
  const stampLine = { type: 'Box', props: { flexDirection: 'row', justifyContent: 'flex-end' }, children: ['x'] }
  const appRow = { type: 'engine', ref: 1 }
  const column = (...children: unknown[]) => ({ type: 'Box', props: { flexDirection: 'column' }, children })

  // Sound: the app's row alone, and the stamp's line above it.
  expect(faults(appRow)).toEqual([])
  expect(faults(column(stampLine, appRow))).toEqual([])
  // The app's row in a padded Box of its own (the bubble went left and narrow).
  expect(faults(column(stampLine, { type: 'Box', props: { paddingRight: 0.5 }, children: [appRow] })).length).toBeGreaterThan(0)
  // The stamp pushed past the row's edge (its end was cut off).
  expect(
    faults(column({ ...stampLine, props: { ...stampLine.props, marginRight: -0.5 } }, appRow)).length,
  ).toBeGreaterThan(0)
  // No app's row at all (the message would vanish), or the outer Box a row.
  expect(faults(column(stampLine)).length).toBeGreaterThan(0)
  expect(faults({ type: 'Box', props: {}, children: [stampLine, appRow] }).length).toBeGreaterThan(0)
})

/** Every piece of text in a drawing, in the order drawn. */
const texts = (node: unknown): string[] =>
  typeof node === 'string' ? [node] : isElement(node) ? (node.children ?? []).flatMap(texts) : []

test('a prompt another copy stamped, in this order or the earlier one, is left as it is', async ($, on) => {
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: ROWS.length, mtimeMs: 0, isLink: false } }))
  on('fs.read', () => ({ value: ROWS }))

  // What sits beneath the plugin here stands for a second copy of it, nearer
  // the app. It draws a prompt's stamp the way this version does, then the
  // way versions up to 1.0.2 did (the name first).
  let isEarlierOrder = false

  on('ui.render', { component: 'UserMessage' }, async ($$, e, next) => {
    const { Box, Text } = $$.ui.resolve(e)
    const row = await next(e)
    const time = local('39:00')

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="flex-end">
          {isEarlierOrder ? (
            <Text size="caption">
              <Text weight="medium">You</Text>
              <Text dimColor>{` · ${time}`}</Text>
            </Text>
          ) : (
            <Text size="caption">
              <Text dimColor>{time}</Text>
              <Text dimColor>{' · '}</Text>
              <Text weight="medium">You</Text>
            </Text>
          )}
        </Box>
        {row}
      </Box>
    )
  })

  for (const surface of SURFACES) {
    for (const earlier of [false, true]) {
      isEarlierOrder = earlier

      const ui = await $.ui.mount({
        plugin: 'promptime',
        surface,
        component: 'UserMessage',
        requestId: PROMPT,
        props: { text: 'hi', origin: { kind: 'sdk' }, isExpanded: true },
      })

      // The other copy's stamp is all the text there is: this copy added none.
      expect([surface, earlier, texts(await ui.drawn()).join('')]).toEqual([
        surface,
        earlier,
        earlier ? `You · ${local('39:00')}` : `${local('39:00')} · You`,
      ])
      await ui.unmount()
    }
  }
})
