# llm2obsidian

A minimal Manifest V3 Chrome extension to export conversations from **ChatGPT**, **Claude**, and **Gemini** into **Obsidian** as formatted Markdown files with attachments and YAML metadata.

![](public/screenshots/screenshot_1.png)

## Features

- **Direct Obsidian Vault Writing**: Select your Obsidian vault folder once (via the File System Access API) and save `.md` notes and attachments straight into it—no local server or cloud sync required.
- **Download Fallback**: If no vault folder is connected, exports download cleanly as `.md` (or `.zip` when attachments are present).
- **Rich Metadata & Formatting**:
  - YAML frontmatter (`title`, `platform`, `model`, `chat_id`, `source`, `created`, `updated`, `exported`, `tags`)
  - LaTeX math normalization (`\[...\]` / `\(...\)` → `$$...$$` / `$...$`)
  - Optional collapsible thinking/reasoning callouts (`> [!abstract]- Thinking`)
  - Optional Obsidian callouts for messages or clean `## User` / `## Assistant` headings
  - Automatic attachment fetching using your active browser session, embedded as `![[filename]]`

## Build & Install

```bash
npm install
npm run build
```

1. Open `chrome://extensions` in Chrome (or Arc/Brave).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.
4. Click the extension icon → **Vault...** to connect your Obsidian vault folder.

## Publishing

```
cd dist && zip -r ../llm2obsidian-v0.1.0.zip . -x "*.DS_Store" -x "*/.DS_Store"
```