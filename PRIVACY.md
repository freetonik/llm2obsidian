# Privacy Policy — llm2obsidian

**Last updated:** December 7, 2026

**llm2obsidian** is a local-first browser extension designed with zero telemetry and zero external servers.

## Data Collection

We do **not** collect, store, transmit, sell, or share any personal data, browsing history, conversation content, or usage analytics.

## How Your Data Is Handled

All processing happens **100% locally** inside your browser:

- **Conversation & Attachment Extraction:** When you click **Export to Obsidian** or **Copy**, the extension reads the active conversation from the currently open ChatGPT, Claude, or Gemini tab using your existing browser session.
- **Local Storage (`chrome.storage.local` & `IndexedDB`):** Used solely to save your preferences (attachments folder name, extra tags, formatting toggles), a local index of exported chat IDs to detect updates, and your selected local folder handle.
- **File Writing:** Exported Markdown notes and attachments are written directly to the local folder you choose via the browser's File System Access API, or downloaded locally in your browser if no folder is connected.
- **No External Network Requests:** The extension never sends your chats, metadata, or attachments to any third-party server or API.

## Permissions Used

- **`activeTab`**: Grants temporary access only to the currently active tab when you click the extension icon, allowing it to detect supported AI chats and extract the open conversation on demand.
- **`scripting`**: Injects the extraction script on demand into the active tab only when you click Export or Copy (no persistent background site access).
- **`storage`**: Persists your extension settings and exported-note index locally.

## Contact

If you have questions about this privacy policy, please open an issue in the project repository.
