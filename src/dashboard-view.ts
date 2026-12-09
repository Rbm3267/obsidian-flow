import { ItemView, WorkspaceLeaf, setIcon } from 'obsidian';
import { ObsidianFlowSettings } from './types';
import { MemoryEngine } from './memory-engine';
import { getMarkdownFilesUnderFolder } from './vault-utils';

export const VIEW_TYPE_OBSIDIANFLOW_DASHBOARD = 'vaultflow-dashboard';

export class AccountDashboardView extends ItemView {
  private settings: ObsidianFlowSettings;
  private memoryEngine: MemoryEngine;

  constructor(leaf: WorkspaceLeaf, settings: ObsidianFlowSettings, memoryEngine: MemoryEngine) {
    super(leaf);
    this.settings = settings;
    this.memoryEngine = memoryEngine;
  }

  getViewType(): string {
    return VIEW_TYPE_OBSIDIANFLOW_DASHBOARD;
  }

  getDisplayText(): string {
    return 'VaultFlow Intelligence Hub';
  }

  getIcon(): string {
    return 'layout-grid';
  }

  async onOpen(): Promise<void> {
    await this.render();
  }

  async render(): Promise<void> {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass('of-dashboard-container');

    const [projects, meetings, memStats] = await Promise.all([
      this.getProjects(),
      this.getRecentMeetings(),
      this.memoryEngine.getStats(),
    ]);

    // Header
    const header = container.createDiv({ cls: 'of-dashboard-header' });
    const titleGroup = header.createDiv({ cls: 'of-header-title-group' });
    titleGroup.createEl('h1', { text: 'Project Intelligence' });
    titleGroup.createSpan({
      cls: 'of-header-subtitle',
      text: `${projects.length} active projects · ${memStats.total} indexed memories`,
    });

    const headerActions = header.createDiv({ cls: 'of-header-actions' });
    const refreshBtn = headerActions.createEl('button', {
      cls: 'of-refresh-btn',
      attr: { 'aria-label': 'Refresh dashboard', title: 'Refresh dashboard' },
    });
    setIcon(refreshBtn, 'refresh-cw');
    refreshBtn.addEventListener('click', () => {
      refreshBtn.addClass('of-spinning');
      void this.render();
    });

    // MIRAS Memory Pulse KPI Strip
    if (this.settings.memoryEnabled) {
      const mirasSection = container.createDiv({ cls: 'of-miras-section' });
      const sectionHeader = mirasSection.createDiv({ cls: 'of-section-header' });
      const headingWrap = sectionHeader.createDiv({ cls: 'of-section-heading' });
      const brainIcon = headingWrap.createSpan({ cls: 'of-section-icon' });
      setIcon(brainIcon, 'brain-circuit');
      headingWrap.createEl('h2', { text: 'MIRAS Memory Pulse' });
      sectionHeader.createSpan({
        cls: 'of-section-meta',
        text: `Threshold ${Math.round((this.settings.memorySurpriseThreshold ?? 0.6) * 100)}% · ${this.settings.memoryHalfLifeDays ?? 30}d half-life`,
      });

      const kpiGrid = mirasSection.createDiv({ cls: 'of-kpi-grid' });
      this.renderKpiCard(kpiGrid, 'Long-Term', String(memStats.longTerm), 'Surprise-promoted facts');
      this.renderKpiCard(kpiGrid, 'Episodic', String(memStats.episodic), 'Recent working captures');
      this.renderKpiCard(kpiGrid, 'Avg Surprise', `${Math.round(memStats.avgSurprise * 100)}%`, 'Mean novelty index');
      this.renderKpiCard(kpiGrid, 'Decayed', String(memStats.decayed), 'Low-salience archive');

      if (memStats.activeTopics.length > 0 || memStats.recentHighSurprise.length > 0) {
        const splitGrid = mirasSection.createDiv({ cls: 'of-miras-split' });

        // Left: High-Surprise Insights
        const insightsCard = splitGrid.createDiv({ cls: 'of-panel-card' });
        insightsCard.createEl('h3', { text: 'High-Surprise Insights' });
        if (memStats.recentHighSurprise.length === 0) {
          insightsCard.createSpan({ cls: 'of-empty-hint', text: 'Ingest notes from 00_Inbox to populate surprise-gated memories.' });
        } else {
          const list = insightsCard.createDiv({ cls: 'of-insight-list' });
          for (const entry of memStats.recentHighSurprise) {
            const item = list.createDiv({ cls: 'of-insight-row' });
            const rowMain = item.createDiv({ cls: 'of-insight-main' });
            rowMain.createSpan({ cls: 'of-insight-title', text: entry.title });
            if (entry.surpriseReason || entry.distilledFacts[0]) {
              rowMain.createSpan({
                cls: 'of-insight-desc',
                text: entry.surpriseReason || entry.distilledFacts[0],
              });
            }
            const badges = item.createDiv({ cls: 'of-insight-badges' });
            badges.createSpan({
              cls: `of-tier-badge of-tier-${entry.tier}`,
              text: `${Math.round(entry.effectiveSurprise * 100)}%`,
            });
            item.addEventListener('click', () => {
              void this.app.workspace.openLinkText(entry.path, '', false);
            });
          }
        }

        // Right: Active Topic Momentum
        const momentumCard = splitGrid.createDiv({ cls: 'of-panel-card' });
        momentumCard.createEl('h3', { text: 'Active Topic Momentum' });
        if (memStats.activeTopics.length === 0) {
          momentumCard.createSpan({ cls: 'of-empty-hint', text: 'Topics gain momentum when consecutive high-surprise notes land.' });
        } else {
          const topicList = momentumCard.createDiv({ cls: 'of-momentum-list' });
          for (const topic of memStats.activeTopics) {
            const row = topicList.createDiv({ cls: 'of-momentum-row' });
            const labelRow = row.createDiv({ cls: 'of-momentum-labels' });
            labelRow.createSpan({ cls: 'of-momentum-topic', text: topic.topic });
            labelRow.createSpan({ cls: 'of-momentum-val', text: `${Math.round(topic.momentum * 100)}%` });
            const barTrack = row.createDiv({ cls: 'of-momentum-track' });
            const barFill = barTrack.createDiv({ cls: 'of-momentum-fill' });
            barFill.style.width = `${Math.round(topic.momentum * 100)}%`;
          }
        }
      }
    }

    // Grid of Projects
    const projectsSection = container.createDiv({ cls: 'of-projects-section' });
    projectsSection.createEl('h2', { text: 'Active Projects' });
    const grid = projectsSection.createDiv({ cls: 'of-accounts-grid' });
    for (const proj of projects) {
      const card = grid.createDiv({ cls: 'of-account-card' });

      const cardTop = card.createDiv({ cls: 'of-card-top' });
      cardTop.createEl('h3', { text: proj.name });
      cardTop.createSpan({ cls: `of-health-badge of-health-${proj.health.toLowerCase()}`, text: proj.health });

      const statsRow = card.createDiv({ cls: 'of-card-stats' });
      statsRow.createSpan({ text: `${proj.meetingCount} meetings` });
      statsRow.createSpan({ text: '·' });
      statsRow.createSpan({ text: `${proj.taskCount} open tasks` });

      card.addEventListener('click', () => {
        void this.app.workspace.openLinkText(proj.path, '', false);
      });
    }

    // Recent Ingestion Activity
    const activitySection = container.createDiv({ cls: 'of-activity-section' });
    activitySection.createEl('h2', { text: 'Recent Synthesized Meetings' });

    const activityList = activitySection.createDiv({ cls: 'of-activity-list' });
    for (const mtg of meetings.slice(0, 10)) {
      const row = activityList.createDiv({ cls: 'of-activity-row' });
      row.createSpan({ cls: 'of-activity-date', text: mtg.date });
      row.createSpan({ cls: 'of-activity-title', text: mtg.title });
      if (mtg.memoryTier) {
        row.createSpan({
          cls: `of-tier-badge of-tier-${mtg.memoryTier}`,
          text: mtg.memoryTier === 'long-term' ? 'Long-Term' : mtg.memoryTier === 'episodic' ? 'Episodic' : 'Decayed',
        });
      }
      row.addEventListener('click', () => {
        void this.app.workspace.openLinkText(mtg.path, '', false);
      });
    }
  }

  private renderKpiCard(parent: HTMLElement, label: string, value: string, hint: string): void {
    const card = parent.createDiv({ cls: 'of-kpi-card' });
    card.createSpan({ cls: 'of-kpi-label', text: label });
    card.createSpan({ cls: 'of-kpi-value', text: value });
    card.createSpan({ cls: 'of-kpi-hint', text: hint });
  }

  private async getProjects(): Promise<{ name: string; path: string; health: string; meetingCount: number; taskCount: number }[]> {
    const projFolder = this.settings.projectsFolder || this.settings.accountsFolder || 'Projects';
    const files = getMarkdownFilesUnderFolder(this.app.vault, projFolder);

    const result: { name: string; path: string; health: string; meetingCount: number; taskCount: number }[] = [];
    for (const file of files) {
      const cache = this.app.metadataCache.getFileCache(file);
      const fm = (cache?.frontmatter && typeof cache.frontmatter === 'object') ? cache.frontmatter : {};
      result.push({
        name: String(fm.project || fm.name || fm.company || file.basename),
        path: file.path,
        health: String(fm.health || 'GREEN'),
        meetingCount: 0,
        taskCount: 0,
      });
    }
    return result;
  }

  private async getRecentMeetings(): Promise<{ title: string; date: string; path: string; memoryTier?: string }[]> {
    const meetFolder = this.settings.meetingsFolder || 'raw/meetings';
    const files = getMarkdownFilesUnderFolder(this.app.vault, meetFolder);

    return files.slice(0, 15).map(f => {
      const cache = this.app.metadataCache.getFileCache(f);
      const fm = (cache?.frontmatter && typeof cache.frontmatter === 'object') ? cache.frontmatter : {};
      return {
        title: String(fm.title || f.basename),
        date: String(fm.date || new Date(f.stat.mtime).toISOString().slice(0, 10)),
        path: f.path,
        memoryTier: typeof fm.memory_tier === 'string' ? fm.memory_tier : undefined,
      };
    });
  }
}
