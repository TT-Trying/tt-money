---
name: design
description: All-in-one design & Anti-AI-Slop workflow using the designer subagent (plus image-generator for raster images and browser for web visual checks). Use for ANY design task — UI/UX (web & Expo/React Native), branding, logos/SVG, wireframes, landing pages, slides, banners, or fixing AI slop ("แก้ ai slop", "ทำให้ไม่ดูเหมือน AI ทำ", "ออกแบบ", "แต่งหน้าตา", "ปรับดีไซน์", "เช็ก UX").
---

# Vibe Design & Anti-AI-Slop Workflow

Single entry point for all design work and Anti-AI-Slop cleanup — no need to manually pick between separate UI/UX or design skills.

## Step 1: Delegate to `designer`

Invoke the `designer` subagent via `invoke_subagent`:
- `TypeName`: `"designer"`
- `Role`: `"Product & Visual Designer"`
- `Prompt`: Include the workspace path, what needs to be designed or de-slopped (UI screen, landing page, brand/theme, SVG logo, wireframe, slide deck, banner, etc.), the target vibe/audience if known, and whether the user wants a **critique/proposal first** or **direct implementation**.

## Step 2: Raster Image Generation (Only When Needed)

If the design requires real raster artwork (photos, posters, PNG logos, custom illustrations that shouldn't be SVG), take the art-direction brief from `designer` and invoke `image-generator` (`invoke_subagent` with `TypeName: "image-generator"`), then wire the saved asset into the project.

## Step 3: Visual Verification (Web Pages, Optional)

If `designer` modified a runnable web page or HTML slide/banner, optionally use the `browser` subagent (`Model: "flash"`) to check desktop and mobile layouts for clipping, overlap, contrast, or console errors.

## Step 4: Plain-Language Summary

Report back in friendly, non-technical language:
- What design direction was applied
- Which AI-slop issues were cleaned up (if applicable)
- Which files/assets were created or updated, and offer quick follow-up tweaks.
