# Vibe QA Tester (`vibe-qa`)

Global Antigravity plugin providing an independent **QA Tester & Safety Reviewer** for vibe coding across Web apps (React / Next.js / Vite / HTML), Mobile apps (Expo / React Native), and Backend / API / Scripts.

## What's Included

- **Subagent (`agents/qa-tester.md`)**: Read-only / command-running QA tester that never edits source code. Runs builds, typechecks, tests, API probes, and regression/safety audits, then returns a plain-language verdict and fix-ready bug report.
- **Skill (`skills/qa-test/SKILL.md`)**: Orchestrates `qa-tester` plus live `browser` click-through testing for web apps, then presents a clear non-technical summary and offers to fix all found bugs immediately.

## How to Use

After finishing any feature or fix, just tell the main agent:
- "ช่วยเทสให้หน่อย" / "รัน QA test ให้หน่อย"
- "เช็กให้หน่อยว่ามีบั๊กหรือทำของเก่าพังไหม"
