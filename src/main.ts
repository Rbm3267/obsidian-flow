import { Plugin, WorkspaceLeaf, Notice, TFile } from 'obsidian';
import { ObsidianFlowSettings, DEFAULT_SETTINGS } from './types';
import { AIService } from './ai-service';
import { MemoryEngine } from './memory-engine';
import { IngestionProcessor } from './processor';
import { AccountDashboardView, VIEW_TYPE_OBSIDIANFLOW_DASHBOARD } from './dashboard-view';
import { ObsidianFlowSettingTab } from './settings';

export default class ObsidianFlowPlugin extends Plugin {
  settings: ObsidianFlowSettings;
  aiService: AIService;
  memoryEngine: MemoryEngine;
  processor: IngestionProcessor;

  async onload() {
    await this.loadSettings();
    this.aiService = new AIService(this.settings);
    this.memoryEngine = new MemoryEngine(this.app, this.settings);
    this.processor = new IngestionProcessor(this.app, this.settings, this.aiService, this.memoryEngine);

    // Register custom view
    this.registerView(
      VIEW_TYPE_OBSIDIANFLOW_DASHBOARD,
      (leaf: WorkspaceLeaf) => new AccountDashboardView(leaf, this.settings, this.memoryEngine)
    );

    // Reinforce salience gently whenever a tracked note is opened
    this.registerEvent(
      this.app.workspace.on('file-open', (file: TFile | null) => {
        if (file && file.extension === 'md') {
          void this.memoryEngine.reinforceByPath(file.path);
        }
      })
    );

    // Run non-destructive decay pass lazily once per 24h after layout ready
    this.app.workspace.onLayoutReady(() => {
      if (this.settings.memoryEnabled) {
        void this.memoryEngine.runDecayPass(false);
      }
    });

    // Ribbon icon: quick ingest
    this.addRibbonIcon('git-pull-request', 'VaultFlow: Ingest Inbox', () => {
      void this.processor.processInbox();
    });

    // Commands (Command ID does not repeat plugin ID)
    this.addCommand({
      id: 'ingest-inbox',
      name: 'Ingest and Synthesize Inbox',
      callback: () => {
        void this.processor.processInbox();
      },
    });

    this.addCommand({
      id: 'open-hub',
      name: 'Open Project Intelligence Hub',
      callback: () => {
        void this.activateDashboard();
      },
    });

    this.addCommand({
      id: 'run-memory-decay',
      name: 'Run MIRAS Memory Decay Pass',
      callback: async () => {
        const res = await this.memoryEngine.runDecayPass(true);
        new Notice(`VaultFlow MIRAS: Updated ${res.updatedCount} memories (${res.decayedCount} moved to decayed tier).`);
      },
    });

    this.addCommand({
      id: 'synthesize-active-note',
      name: 'Synthesize Active Note with AI',
      checkCallback: (checking: boolean) => {
        const activeFile = this.app.workspace.getActiveFile();
        if (activeFile) {
          if (!checking) {
            void this.synthesizeActiveFile(activeFile);
          }
          return true;
        }
        return false;
      },
    });

    // Codeblock processor for embedded card
    this.registerMarkdownCodeBlockProcessor('vaultflow-dashboard', async (_source, el) => {
      el.empty();
      const wrap = el.createDiv({ cls: 'of-embedded-card' });
      const stats = await this.memoryEngine.getStats();
      wrap.createEl('h4', { text: 'VaultFlow Intelligence' });
      wrap.createSpan({
        text: `${stats.longTerm} long-term memories · ${stats.activeTopics.length} active momentum topics · ${stats.decayed} decayed`,
      });
    });

    // Settings
    this.addSettingTab(new ObsidianFlowSettingTab(this.app, this));
  }

  onunload() {
    // Leave leaves in place to preserve layout location when reloaded
  }

  async activateDashboard() {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = null;
    const leaves = workspace.getLeavesOfType(VIEW_TYPE_OBSIDIANFLOW_DASHBOARD);

    if (leaves.length > 0) {
      leaf = leaves[0];
    } else {
      leaf = workspace.getLeaf(false);
      await leaf.setViewState({
        type: VIEW_TYPE_OBSIDIANFLOW_DASHBOARD,
        active: true,
      });
    }

    if (leaf) {
      workspace.setActiveLeaf(leaf, { focus: true });
    }
  }

  async synthesizeActiveFile(file: TFile) {
    new Notice(`VaultFlow: Synthesizing ${file.basename}...`);
    try {
      const content = await this.app.vault.read(file);
      const priorMemories = this.settings.memoryEnabled
        ? await this.memoryEngine.retrieveContext(content)
        : [];
      const enriched = await this.aiService.enrichMeeting(content, file.basename, priorMemories);
      const memEntry = this.settings.memoryEnabled
        ? await this.memoryEngine.recordMemory(file.path, enriched)
        : null;

      const frontmatter = [
        '---',
        `title: "${enriched.title.replace(/"/g, '\\"')}"`,
        `date: "${enriched.date}"`,
        enriched.project ? `project: "[[${enriched.project}]]"` : null,
        `attendees: [${enriched.attendees.map(a => `"${a}"`).join(', ')}]`,
        `tags: [${enriched.tags.join(', ')}]`,
        memEntry ? `surprise_score: ${memEntry.effectiveSurprise}` : null,
        memEntry ? `memory_tier: "${memEntry.tier}"` : null,
        '---',
      ].filter(Boolean).join('\n');

      let body = `${frontmatter}\n\n## Summary\n${enriched.summary}\n\n`;
      if (enriched.distilledFacts.length > 0) {
        body += `## Distilled Memory Facts\n${enriched.distilledFacts.map(f => `- ${f}`).join('\n')}\n\n`;
      }
      body += `## Key Decisions\n${enriched.keyDecisions.map(d => `- ${d}`).join('\n')}\n\n## Action Items\n${enriched.actionItems.map(a => `- [ ] ${a}`).join('\n')}\n`;

      await this.app.vault.modify(file, body);
      new Notice(`VaultFlow: Successfully enriched ${file.basename}!`);
    } catch (err: unknown) {
      new Notice(`VaultFlow Synthesis Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async loadSettings() {
    const loaded: unknown = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, (loaded && typeof loaded === 'object') ? (loaded as Partial<ObsidianFlowSettings>) : {});
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.aiService?.updateSettings(this.settings);
    this.memoryEngine?.updateSettings(this.settings);
  }
}
