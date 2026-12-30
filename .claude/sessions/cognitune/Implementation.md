# Implementation (in progress) — cognitune

## Phase 17 / Step 3 [build] — An honest API helper
Repo: .
Status: REVIEW

### Approach
The API conversation has no tools, but its instructions tell it to search the project. An addition to those instructions, for the API only, takes that back: answer from what was sent, cite only lines that were shown, and say what to open when it is not enough.

### Code
- `src/core/agent/live.ts` `NO_TOOLS`, `SdkLive` (agent)

### Edge cases
- a project question with nothing open → only file names are sent; it must not say what is in them

### Tests
- 3.1 `test/helper.test.ts`: a local stand-in for the API gets the addition at the end of the instructions, no tools, and the earlier turns

### Report
**What you get:** with an Anthropic API key as the agent, an answer says when it was not sent enough code, instead of guessing.
**Know this:** tested against a local stand-in for the API; what the real model does with the words is not checked (no key here). CLI agents (Claude Code, Copilot) are unchanged: they do have tools.
