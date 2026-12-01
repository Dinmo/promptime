import { expect, test } from 'claude-code/testing'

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

const SURFACES = ['desktop', 'terminal', 'vscode', 'mobile'] as const
type Surface = (typeof SURFACES)[number]

const CALL = { tool: 'Bash', input: { command: 'ls' }, isRunning: false, isErrored: false, isInterrupted: false }

test('stamps say who and when, once a minute a side', async ($, on) => {
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: ROWS.length, mtimeMs: 0, isLink: false } }))
  on('fs.read', () => ({ value: ROWS }))

  /** The words of the stamp a mounted row drew, its name tag and its time. */
  const read = async (ui: { find: (q: { type: 'Text'; text: RegExp }) => Promise<{ text: string } | undefined>; unmount: () => Promise<void> }) => {
    const name = await ui.find({ type: 'Text', text: /^(You|Claude)$/ })
    const time = await ui.find({ type: 'Text', text: /\d{4}-\d\d-\d\d \d\d:\d\d$/ })

    await ui.unmount()

    return time === undefined ? undefined : `${name?.text ?? ''}|${time.text}`
  }

  const ofPrompt = async (surface: Surface, requestId: string, kind: 'sdk' | 'task-notification' = 'sdk') =>
    read(
      await $.ui.mount({
        plugin: 'promptime',
        surface,
        component: 'UserMessage',
        requestId,
        props: { text: 'hi', origin: { kind }, isExpanded: true },
      }),
    )

  const ofReply = async (surface: Surface, apiId: string) =>
    read(
      await $.ui.mount({
        plugin: 'promptime',
        surface,
        component: 'AssistantMessage',
        requestId: `${apiId}-t0`,
        props: { text: 'hello', isFirstOfReply: true },
      }),
    )

  const ofRow = async (surface: Surface, tool_use_id: string) =>
    read(
      await $.ui.mount({
        plugin: 'promptime',
        surface,
        component: 'ToolUse',
        requestId: tool_use_id,
        props: { ...CALL, tool_use_id },
      }),
    )

  const ofGroup = async (surface: Surface, ids: string[]) =>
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
  const you = (clock: string) => `You|You · ${local(clock)}`
  const claude = (clock: string) => `Claude|Claude · ${local(clock)}`

  for (const surface of SURFACES) {
    const at = <T,>(got: T) => [surface, got]

    // Who and when.
    expect(at(await ofPrompt(surface, PROMPT))).toEqual(at(you('39:00')))
    expect(at(await ofReply(surface, 'msg_abc123'))).toEqual(at(claude('41:00')))
    expect(at(await ofPrompt(surface, NOTICE, 'task-notification'))).toEqual(at(`|${local('43:00')}`))
    expect(at(await ofPrompt(surface, 'unknown-id'))).toEqual(at(undefined))

    // Several parts of one reply in one minute: the first alone is stamped.
    expect(at(await ofReply(surface, 'msg_jkl'))).toEqual(at(claude('52:30')))
    expect(at(await ofReply(surface, 'msg_mno'))).toEqual(at(undefined))
    expect(at(await ofReply(surface, 'msg_pqr'))).toEqual(at(claude('53:10')))

    // A prompt and its reply in that same minute each keep theirs.
    expect(at(await ofPrompt(surface, PROMPT_5))).toEqual(at(you('53:20')))
    expect(at(await ofReply(surface, 'msg_stu'))).toEqual(at(claude('53:40')))

    // Two prompts in one minute: one stamp.
    expect(at(await ofPrompt(surface, PROMPT_6))).toEqual(at(you('54:00')))
    expect(at(await ofPrompt(surface, PROMPT_7))).toEqual(at(undefined))
  }

  // A reply that opens with tool calls and has no text: its first row drawn
  // says when it began, and only that row.
  for (const surface of SURFACES) {
    const at = <T,>(got: T) => [surface, got]

    expect(at(await ofRow(surface, 'toolu_first'))).toEqual(at(claude('44:00')))
    expect(at(await ofRow(surface, 'toolu_second'))).toEqual(at(undefined))
    expect(at(await ofRow(surface, 'toolu_late'))).toEqual(at(undefined))
  }

  for (const surface of SURFACES) {
    const at = <T,>(got: T) => [surface, got]

    // Folded into one line: the line carries it, and its rows then do not.
    expect(at(await ofGroup(surface, ['toolu_first', 'toolu_second']))).toEqual(at(claude('44:00')))
    expect(at(await ofRow(surface, 'toolu_first'))).toEqual(at(undefined))

    // The first call is one the app hides, and the text comes minutes later:
    // the line that is drawn says when the reply began.
    expect(at(await ofGroup(surface, ['toolu_shown']))).toEqual(at(claude('48:00')))
    expect(at(await ofReply(surface, 'msg_ghi789'))).toEqual(at(claude('50:00')))
    expect(at(await ofGroup(surface, ['toolu_after_text']))).toEqual(at(undefined))

    // The text comes within the minute the reply began: its stamp says it.
    expect(at(await ofGroup(surface, ['toolu_quick']))).toEqual(at(undefined))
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
