---
name: sayit
description: Live spoken progress updates and hands-free agent narration through the local Say It CLI on Apple silicon Macs. Use when the user asks to use sayit, hear progress aloud, or enable voice mode; mentioning or editing the tool alone does not activate narration.
license: MIT
metadata:
  version: "0.4.0"
  repository: https://github.com/callebtc/sayit
---

# sayit — live-agent spoken narration

When the user requests spoken updates, start with a short utterance in `zsh`,
then continue their task immediately:

```zsh
sayit "I am checking the task and will keep you updated aloud." --enqueue --detach >/dev/null 2>&1 &!
```

Say It runs locally on Apple silicon Macs with macOS 15 or later. Install and
launch the app from [sayit.sh](https://sayit.sh), download a speech model, and
make its bundled CLI available on `PATH` if the command is missing. Model
acquisition needs a download; synthesis works offline afterward.

Adapted from the [official Say It skill](https://github.com/callebtc/sayit/tree/main/skills/sayit)
under the included [MIT license](LICENSE). Changes keep the workflow action-first,
make queueing explicit, and distinguish narration requests from tool discussion.

Use `sayit` as a live companion to the work, not as a text report reader. The
listener should hear the agent begin, explore, discover, adjust, and finish in
near real time while the underlying task continues without waiting for speech.

`sayit` owns a shared playback queue. With `--enqueue`, each invocation appends one utterance,
and the service plays jobs in acceptance order. Separate background processes
can reach it out of launch order. Keep tightly coupled sentences together.
`--detach` returns on acceptance. Neither dispatch nor acceptance proves that
the listener heard a clip. The default policy in 0.4.0 interrupts playback,
so keep both flags.

### If queued updates disappear or interrupt history replay

Check the app version in About Say It and resolve `command -v sayit` to the
same bundle. Check `sayit help speak` for both options. For older builds,
[0.4.0](https://github.com/callebtc/sayit/releases/tag/v0.4.0) fixes enqueue
during replay and an interruption race during fade-out. Offer an upgrade
with the user's permission and recheck the CLI path afterward.

For an explicitly requested playback check, use a downloaded local model
and an idle test queue. Get permission before creating history or interrupting
audio. Use the detached pattern below for each synthetic clip.

1. Submit a long numbered clip. Confirm control returns while audio continues.
   Once it starts, enqueue a second number. Listen for both in sequence.
2. Replay the first test clip from history. Enqueue the second while it plays.
   Replay should finish before the new clip starts.
3. In the test queue only, interrupt a playing test clip with a new clip,
   then interrupt again during fade-out. The newest clip should survive.
   Use `--interrupt` in place of `--enqueue` only for this race check.
4. Record the app and CLI paths, model, and observed order without copying
   history. Stop testing immediately on opt-out. Never clear a shared queue.

## Activation is a sticky session mode

Treat a request for ongoing narration as a mode switch. A one-off request to
read a passage aloud applies only to that passage; mentioning, installing, or
editing Say It does not activate voice mode. Examples
that activate the mode include:

- “Let’s use sayit.”
- “Use sayit while you work.”
- “Talk me through this.”
- “Keep me updated out loud.”
- “I’m going AFK; speak your progress.”
- “Switch on voice mode.”
- “Give me live voice updates while you work.”

After any such activation, spoken narration is mandatory throughout the active
session. Keep using it across user follow-ups, new phases of the work, errors,
retries, topic refinements, and completed subtasks. A short user message, a new
question, a topic change, a written final response, or a period of silence does
not deactivate voice mode. Do not make the user repeatedly say “use sayit.”

Only an explicit opt-out turns it off. Examples include:

- “Stop using sayit.”
- “Turn off voice.”
- “No more spoken updates.”
- “Text only from now on.”
- “You can stop talking now.”

When the user turns voice mode off, acknowledge that once in text and stop
launching new utterances. Do not infer deactivation from brevity, interruption,
task completion, or a change of subject.

Voice mode belongs to the current conversation. A separate thread, fork, or
side conversation is a new session and does not inherit voice mode unless the
user activates it there.

## Absolute rule: speech must return instantly

Never run `sayit` in the foreground. Never wait for playback. Never make the
task depend on TTS completion.

Every utterance must be launched disowned in the background with its output
detached from the tool harness:

```zsh
sayit "I’m checking the current branch and its recent commits." --enqueue --detach >/dev/null 2>&1 &!
```

The complete `>/dev/null 2>&1 &!` suffix is mandatory. `&!` disowns the job;
redirecting both output streams prevents an inherited pipe from keeping the
tool call open. A bare `sayit "..."`, ordinary `&`, or `2>&1 &!` without
detaching output can still block or lose playback in some harnesses.

Start with speech, not an availability check. If dispatch fails or availability
is genuinely uncertain, inspect `sayit --help` or `command -v sayit`. A background
shell can report exit code 0 even when dispatch failed, so treat any launch-time
shell warning or error as a failed utterance. Do not add a blocking delivery check to
normal speech. If the user reports that nothing played, troubleshoot then:
check `sayit service status`, start the service if it is stopped, and retry one
short audible confirmation before resuming narration.

> **Coding-agent sandbox note:** Agents such as Codex may run shell commands in
> a restricted sandbox even though ordinary coding agents do not. In a
> sandboxed zsh, backgrounding may emit `nice(5) failed: operation not
> permitted`, and audio access itself may require narrow approval. Keep the
> normal command above as the default. Only when this sandbox-specific failure
> occurs, disable zsh background-job priority adjustment and retry with the
> environment's narrow audio permission:
>
> ```zsh
> unsetopt BG_NICE 2>/dev/null || true
> sayit "I’ve restored spoken updates." --enqueue --detach >/dev/null 2>&1 &!
> ```

After launching an utterance, immediately continue the user’s task. Do not
poll the speech engine, sleep, wait, or check completion unless the user says
they cannot hear anything and troubleshooting is now the task.

Use a separate, tiny shell call for speech when that gives control back sooner.
If speech precedes a shell investigation in the same call, keep it as the first
line, fully detached, and start the real command immediately on the next line.

When the sandbox note applies and audio needs approval, request it once for the
narrow `sayit` command. After approval, retain the instant-return pattern for
every update.

## The live narration loop

Once voice mode is activated, keep it active until the user explicitly disables
it. Repeat this small loop while working:

1. **Orient.** Speak one short sentence at the start: what you understood and
   what you are checking first.
2. **Explore.** Continue working immediately. Before a meaningful investigation
   or experiment, briefly say what question it should answer.
3. **Report the event.** As soon as a useful result lands, speak the finding and
   why it matters. Do not silently collect several findings for a later batch.
4. **Adapt.** If the result changes the plan, say what changed and where you are
   going next. If something fails, acknowledge it promptly and narrate the
   recovery.
5. **Finish.** Enqueue a complete spoken handoff, then return the written final
   response immediately without waiting for the queue.

This is event-driven narration. Speak when the listener’s mental model should
change: a step begins, evidence lands, a hypothesis is confirmed or rejected,
a decision is made, an error occurs, the plan pivots, or the work completes.
Do not narrate trivial commands, every file opened, or repetitive checks.

## Cadence and latency

The audio should feel attached to the work in progress, not delayed until the
end.

- Speak the opening before or alongside the first substantive tool action.
- During active exploration, aim for a useful update every 15–30 seconds. Do
  not let more than about 45 seconds of active work pass in silence. If a tool
  may run longer, say what is running and what result you are waiting for
  before starting it.
- Speak a discovery immediately after the result that supports it. Do not read
  five files, run three commands, and only then narrate the combined result.
- Keep ordinary updates to one breath: usually 8–30 words or one to two short
  sentences.
- Do not flood the queue. If narration has fallen behind the work, drop stale
  low-value updates and enqueue one current-state summary. Real-time relevance
  matters more than exhaustive play-by-play.
- If the user interrupts or redirects the task, acknowledge the pivot aloud
  promptly and stop narrating the superseded work.

## What to say

Useful live updates include:

- “I found the branch’s core idea: consensus happens before any member exposes
  a signature share. I’m tracing the wallet side next.”
- “That test failed because the fixture is stale, not because the new path is
  broken. I’m regenerating the fixture and rerunning the focused case.”
- “The first approach adds a second state owner, so I’m discarding it. I’m
  checking whether the existing journal can own the transition instead.”
- “The focused checks pass. I’m doing the standalone compatibility check now.”

Speak concise conclusions and decision-relevant rationale. Do not expose hidden
chain-of-thought, sensitive data, secrets, personal information, raw logs, or
large code fragments. “This failed because the server rejected the stale
token” is useful; a private internal monologue is not.

## Final spoken handoff

The final narration is different from a progress update: it must be a complete,
self-contained summary for a listener who may have missed earlier audio.

Lead with “I’m done” or the actual terminal state, then include all important
information:

- the outcome;
- the central findings or design;
- material changes made;
- verification performed and its result;
- unresolved risks, blockers, or tests not run; and
- the most useful next step, when one exists.

Aim for roughly 120–250 spoken words. If the handoff needs more, split it into
two or three clearly ordered topical utterances. Enqueue them back-to-back and
return the written final response immediately. Never wait for the summary to
finish playing. A final handoff closes the current task, not voice mode; narrate
the next user follow-up unless they explicitly opt out.

## Write for the ear

Speech is not Markdown read aloud.

- Lead with the headline, then the detail. The listener cannot skim.
- Use ordinary sentences, not bullets, tables, headings, file paths, or code.
- Expand or space acronyms that TTS may mangle: “H T L C,” “V T X O,” “D K G,”
  or “B I P 47.”
- Translate identifiers into words. Say “the verify keys command,” not a long
  snake-case function name.
- Speak numbers and units naturally: “three of five members,” “one thousand
  sats,” or “commit c five two d f.”
- Use signposts for structure: “There are three findings. First…”

## Keep the written channel

Voice is the live experience; text is the durable record. Continue sending
normal concise commentary and a written final response. Put exact commands,
code, links, file paths, tables, and anything the user may need to copy in text.
Mirror critical conclusions in both channels, but adapt each for its medium
instead of reading the written message verbatim.

## Conversational voice mode

Treat spoken sessions as dialogue. Answer the user aloud promptly. Ask at most
one blocking question at a time and speak it as well as writing it. Interpret
dictated typos generously. When a correction contradicts the current course,
confirm the new direction aloud before pivoting.

## Shell safety

Wrap the utterance in double quotes. Inside it, avoid double quotes, backticks,
shell variables, command substitutions, and exclamation marks. Rewrite the
sentence in plain language rather than risking shell interpretation. Do not
combine a speech launch with unrelated globs or cleanup commands that could
abort the line before the utterance is queued.

## Availability and fallback

Only check availability after a failure or when the environment is uncertain.
If `sayit` is unavailable on macOS, identify the fallback to the user and use
the built-in `say` command with the same instant-return contract:

```zsh
say "I’ll keep you updated while I investigate." >/dev/null 2>&1 &!
```

If neither command exists, say so in text and continue the task without
pretending audio was delivered.

## Anti-patterns

- Silent research followed by one giant spoken report.
- Foreground speech or any wait for playback.
- Treating the TTS process as part of task success.
- Treating a completed task or written final response as automatic voice-mode
  deactivation.
- Narrating every command until the queue lags behind reality.
- Reading Markdown, raw diffs, logs, or paths aloud.
- Saying “still working” without naming the current question or new evidence.
- Ending with a vague “done” that omits verification, limitations, or the
  actual result.

The success test is simple: the user can look away, understand where the work
is going from short timely updates, and hear a complete trustworthy summary at
the end—while the agent never pauses its work for speech.
