import { App, TFile, Notice } from 'obsidian';
import { ObsidianFlowSettings, MeetingEnrichmentResult, MemoryEntry } from './types';
import { AIService } from './ai-service';
import { MemoryEngine } from './memory-engine';
import { getMarkdownFilesUnderFolder } from './vault-utils';

export class IngestionProcessor {
  private app: App;
  private settings: ObsidianFlowSettings;
  private aiService: AIService;
  private memoryEngine: MemoryEngine;

  constructor(app: App, settings: ObsidianFlowSettings, aiService: AIService, memoryEngine: MemoryEngine) {
    this.app = app;
    this.settings = settings;
    this.aiService = aiService;
    this.memoryEngine = memoryEngine;
  }

  async processInbox(): Promise<number> {
    const inboxFolder = this.settings.inboxFolder || '00_Inbox';
    const folder = this.app.vault.getAbstractFileByPath(inboxFolder);

    if (!folder) {
      new Notice(`VaultFlow: Inbox folder "${inboxFolder}" does not exist.`);
      return 0;
    }

    const files = getMarkdownFilesUnderFolder(this.app.vault, inboxFolder);
    if (files.length === 0) {
      new Notice('VaultFlow: Inbox is clear. No notes to process.');
      return 0;
    }

    new Notice(`VaultFlow: Processing ${files.length} inbox notes...`);
    let count = 0;

    for (const file of files) {
      try {
        await this.processSingleNote(file);
        count++;
      } catch (err: unknown) {
        console.error(`Error processing note ${file.path}:`, err);
        new Notice(`Failed to process ${file.basename}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    new Notice(`VaultFlow: Successfully processed ${count} notes.`);
    return count;
  }

  private async processSingleNote(file: TFile): Promise<void> {
    const content = await this.app.vault.read(file);

    // Retrieve prior salient memories for MIRAS surprise scoring
    const priorMemories = this.settings.memoryEnabled
      ? await this.memoryEngine.retrieveContext(content)
      : [];

    const enriched: MeetingEnrichmentResult = await this.aiService.enrichMeeting(
      content,
      file.basename,
      priorMemories
    );

    // Format destination path
    const meetFolder = this.settings.meetingsFolder || 'raw/meetings';
    await this.ensureFolder(meetFolder);

    const destPath = `${meetFolder}/${file.name}`;

    // Record memory entry (computes topic momentum + surprise-gated tier)
    let memEntry: MemoryEntry | null = null;
    if (this.settings.memoryEnabled) {
      memEntry = await this.memoryEngine.recordMemory(destPath, enriched);
    }

    // Format synthesized note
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

    if (enriched.keyDecisions.length > 0) {
      body += `## Key Decisions\n${enriched.keyDecisions.map(d => `- ${d}`).join('\n')}\n\n`;
    }

    if (enriched.actionItems.length > 0) {
      body += `## Action Items\n${enriched.actionItems.map(a => `- [ ] ${a}`).join('\n')}\n\n`;
    }

    body += `## Original Source Transcript\n${content}\n`;

    const existing = this.app.vault.getAbstractFileByPath(destPath);
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, body);
    } else {
      await this.app.vault.create(destPath, body);
    }

    // Trash processed file from inbox respecting user deletion settings
    await this.app.fileManager.trashFile(file);
  }

  private async ensureFolder(path: string): Promise<void> {
    const parts = path.split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      const exists = this.app.vault.getAbstractFileByPath(current);
      if (!exists) {
        await this.app.vault.createFolder(current);
      }
    }
  }
}
