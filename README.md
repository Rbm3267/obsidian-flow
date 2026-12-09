# VaultFlow

Structured note intake, meeting summaries, and project tracking for Obsidian.

[xdlabs.io/work/vaultflow](https://www.xdlabs.io/work/vaultflow) · [GitHub](https://github.com/Rbm3267/obsidian-flow) · Companion plugin: [VaultOS](https://github.com/Rbm3267/obsidian-vaultos)

[![Obsidian Plugin](https://img.shields.io/badge/Obsidian-Plugin-7C3AED?logo=obsidian&logoColor=white)](https://community.obsidian.md/plugins/vaultflow)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)

VaultFlow organizes meeting notes and transcripts in your vault. It reads incoming notes, drafts summaries and action items, connects attendees and projects, and maintains a **MIRAS-inspired long-term memory index** using your preferred language model.

![VaultFlow Intelligence Hub Overview](./screenshot-hub-light.png)

---

## Features

- **MIRAS Long-Term Memory Engine**:
  - **Surprise-Gated Promotion**: Compares incoming notes against prior salient memories in a single LLM pass and promotes high-novelty decisions to `long-term` memory.
  - **Topic Momentum**: Temporarily boosts retention for follow-up notes when a high-surprise event occurs on a project or topic.
  - **Non-Destructive Salience Decay**: Gently decays unreferenced entries in `_meta/memory-index.json` without ever modifying or deleting raw Markdown notes.
- **Inbox Processing**: Put raw notes or transcripts into `00_Inbox` and process them into `raw/meetings/` with one click.
- **Structured Notes**:
  - Concise summaries & distilled long-term memory facts
  - Attendees linked as `[[WikiLinks]]`
  - Key decisions and discussion points
  - Action items formatted as `- [ ]` tasks

![VaultFlow Synthesized Note & MIRAS Memory Inspector](./screenshot-memory-note.png)
- **Model Choice**:
  - **Google Gemini** (1.5 Flash, 1.5 Pro, 2.0)
  - **Anthropic Claude** (3.5 Sonnet, 3.5 Haiku, 3 Opus)
  - **OpenAI** (GPT-4o, GPT-4o-mini, o1-mini)
  - **Ollama** (Local models: Llama 3, Mistral, Qwen)
- **Project Intelligence**: Displays project notes, meeting history, and open tasks in a single view.
- **Theme Support**: Matches light and dark themes using Obsidian's standard CSS variables.

---

## Installation

### Community Plugins
1. Open **Settings** → **Community plugins**.
2. Turn off **Restricted mode**.
3. Search for **VaultFlow**.
4. Select **Install**, then **Enable**.

### Manual Installation
1. Download `manifest.json`, `main.js`, and `styles.css` from the latest [GitHub Release](https://github.com/Rbm3267/obsidian-flow/releases) (or build from source below).
2. Move them into `<vault>/.obsidian/plugins/vaultflow/`.
3. Reload Obsidian and turn on **VaultFlow** in **Community plugins**.

---

## Configuration

In **Settings** → **VaultFlow**:
- Choose your AI provider.
- Enter your API key or local Ollama address.
- Adjust folder paths (`00_Inbox`, `raw/meetings`, `Projects`).

---

## Development

```bash
git clone https://github.com/Rbm3267/obsidian-flow.git
cd vaultflow
npm install
npm run dev    # watch build
npm run build  # production build
```

---

## License

MIT License © 2026 [XD Labs](https://xdlabs.io) / Bennett Moore.
