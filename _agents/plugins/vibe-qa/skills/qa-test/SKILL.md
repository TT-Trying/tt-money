---
name: qa-test
description: Run an independent QA test pass on the current project (web apps, Expo/React Native apps, or backend/API scripts) using the qa-tester subagent and live browser checks when applicable. Use whenever the user asks to test, QA, check for bugs, verify changes, check if anything broke, or asks in Thai to "ตรวจความเรียบร้อย", "เช็กความเรียบร้อย", or "เทสให้ด้วย" after generating or editing code.
---

# Vibe QA Test Workflow

Use this workflow whenever the user wants to test their project, check for bugs, or verify that recent changes did not break existing features.

## Step 1: Delegate Automated & Code-Level QA to `qa-tester`

Invoke the `qa-tester` subagent using `invoke_subagent`:
- `TypeName`: `"qa-tester"`
- `Role`: `"QA Tester"`
- `Prompt`: Include the active workspace path, what the user just built or changed (if known), and any specific flows they want tested. Ask `qa-tester` to run stack-appropriate checks (build, typecheck, tests, API/script probes, and safety/regression audit) and return a plain-language verdict plus a fix-ready bug report.

## Step 2: Live Browser Verification (Web Apps Only)

If the project is a web app (or Expo web) and can be run locally:
1. Start the local dev server if it is not already running (outside the sandbox only if the user also wants to open it, or let `browser` inspect the local URL).
2. Delegate a real click-through test to the `browser` subagent (`Model: "flash"`):
   - Open the app URL.
   - Check for console errors or broken renders.
   - Click through the main user flow (happy path) plus at least one edge case (empty form submit, invalid input, or navigating back/forth).
   - Report any visual glitches, broken buttons, or console/network errors.

Skip Step 2 for pure backend/CLI scripts or native-only mobile flows that cannot run in a web browser.

## Step 3: Present Plain-Language Results & Offer Immediate Fixes

Combine the findings from `qa-tester` (and `browser`, if used) and present them to the user in clear, friendly, non-jargon language:
1. **Overall Status:** PASS / PASS WITH WARNINGS / FAIL.
2. **What Passed:** Short list of what was tested and confirmed working.
3. **Bugs Found:** Plain-language explanation of each bug (grouped by Blocker / Major / Minor) — avoid dumping raw stack traces unless helpful.
4. **Next Step:** If any bugs were found, immediately ask if the user wants you to fix them all now (and re-run QA after fixing).
