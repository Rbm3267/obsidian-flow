import { App, TFile } from 'obsidian';
import {
  MeetingEnrichmentResult,
  MemoryEntry,
  MemoryIndex,
  MemoryStats,
  MemoryTier,
  ObsidianFlowSettings,
  RetrievedMemory,
  TopicMomentum,
} from './types';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'were', 'been',
  'will', 'would', 'could', 'should', 'about', 'into', 'over', 'after', 'before',
  'they', 'them', 'their', 'what', 'when', 'where', 'which', 'while', 'there',
  'here', 'some', 'more', 'most', 'only', 'just', 'also', 'than', 'then', 'very',
  'meeting', 'notes', 'note', 'summary', 'action', 'items', 'decisions',
]);

const DECAY_THRESHOLD = 0.15;
const MOMENTUM_DECAY_PER_HOUR = 0.05;
const REINFORCE_BOOST = 0.12;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export class MemoryEngine {
  private app: App;
  private settings: ObsidianFlowSettings;
  private index: MemoryIndex | null = null;

  constructor(app: App, settings: ObsidianFlowSettings) {
    this.app = app;
    this.settings = settings;
  }

  updateSettings(settings: ObsidianFlowSettings): void {
    this.settings = settings;
  }

  async load(): Promise<MemoryIndex> {
    if (this.index) return this.index;

    const indexPath = this.getIndexPath();
    const existing = this.app.vault.getAbstractFileByPath(indexPath);

    if (existing instanceof TFile) {
      try {
        const raw = await this.app.vault.read(existing);
        const parsed = JSON.parse(raw) as Partial<MemoryIndex>;
        if (parsed && parsed.entries && typeof parsed.entries === 'object') {
          this.index = {
            version: 1,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
            lastDecayPassAt: parsed.lastDecayPassAt || new Date().toISOString(),
            entries: parsed.entries,
            topicMomentum: parsed.topicMomentum || {},
          };
          return this.index;
        }
      } catch (err) {
        console.warn('VaultFlow MemoryEngine: failed to parse memory index, starting fresh.', err);
      }
    }

    const now = new Date().toISOString();
    this.index = {
      version: 1,
      updatedAt: now,
      lastDecayPassAt: now,
      entries: {},
      topicMomentum: {},
    };
    return this.index;
  }

  async save(): Promise<void> {
    if (!this.index) return;
    this.index.updatedAt = new Date().toISOString();

    const indexPath = this.getIndexPath();
    const folderPath = indexPath.includes('/')
      ? indexPath.slice(0, indexPath.lastIndexOf('/'))
      : '';
    if (folderPath) {
      await this.ensureFolder(folderPath);
    }

    const serialized = JSON.stringify(this.index, null, 2);
    const existing = this.app.vault.getAbstractFileByPath(indexPath);
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, serialized);
    } else {
      await this.app.vault.create(indexPath, serialized);
    }
  }

  /**
   * Retrieve top-K salient memories relevant to incoming text using lightweight
   * token overlap weighted by current MIRAS salience (zero external dependencies).
   */
  async retrieveContext(rawText: string, topK?: number): Promise<RetrievedMemory[]> {
    if (!this.settings.memoryEnabled) return [];
    const index = await this.load();
    const limit = topK ?? this.settings.memoryTopK ?? 5;

    const queryTokens = tokenize(rawText);
    if (queryTokens.size === 0) return [];

    const activeEntries: MemoryEntry[] = recordValues(index.entries).filter(e => e.tier !== 'decayed');
    if (activeEntries.length === 0) return [];

    // Compute inverse document frequency across active memory entries
    const docFreq = new Map<string, number>();
    const entryTokenSets = new Map<string, Set<string>>();

    for (const entry of activeEntries) {
      const text = [
        entry.title,
        entry.project || '',
        entry.entities.join(' '),
        entry.tags.join(' '),
        entry.distilledFacts.join(' '),
      ].join(' ');
      const tokens = tokenize(text);
      entryTokenSets.set(entry.id, tokens);
      for (const tok of tokens) {
        docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
      }
    }

    const totalDocs = activeEntries.length;
    const scored: RetrievedMemory[] = [];

    for (const entry of activeEntries) {
      const tokens = entryTokenSets.get(entry.id);
      if (!tokens || tokens.size === 0) continue;

      let overlapWeight = 0;
      let queryWeight = 0;
      for (const qTok of queryTokens) {
        const df = docFreq.get(qTok) || 0;
        const idf = Math.log(1 + totalDocs / (1 + df));
        queryWeight += idf;
        if (tokens.has(qTok)) {
          overlapWeight += idf;
        }
      }

      if (overlapWeight <= 0 || queryWeight <= 0) continue;

      const lexicalScore = overlapWeight / queryWeight;
      const tierBoost = entry.tier === 'long-term' ? 1.2 : 1.0;
      const finalScore = lexicalScore * (0.35 + 0.65 * entry.salience) * tierBoost;

      if (finalScore > 0.04) {
        scored.push({ entry, score: round3(finalScore) });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  /**
   * Record a newly synthesized note into the MIRAS memory index, applying
   * topic momentum and surprise-gated tier assignment.
   */
  async recordMemory(path: string, enriched: MeetingEnrichmentResult): Promise<MemoryEntry> {
    const index = await this.load();
    const now = new Date();
    const nowIso = now.toISOString();

    const topic = resolveTopic(enriched);
    const surpriseScore = clamp01(enriched.surpriseScore);

    // Update topic momentum
    const prior = index.topicMomentum[topic];
    let decayedPrior = 0;
    if (prior) {
      const hoursElapsed = Math.max(0, (now.getTime() - Date.parse(prior.lastUpdatedAt)) / HOUR_MS);
      decayedPrior = prior.momentum * Math.exp(-MOMENTUM_DECAY_PER_HOUR * hoursElapsed);
    }
    const nextMomentum = clamp01(0.65 * decayedPrior + 0.35 * surpriseScore);
    index.topicMomentum[topic] = {
      topic,
      momentum: round3(nextMomentum),
      lastUpdatedAt: nowIso,
    };

    // Effective surprise combines raw surprise + recent topic momentum
    const effectiveSurprise = clamp01(surpriseScore + 0.25 * decayedPrior);
    const threshold = clamp01(this.settings.memorySurpriseThreshold ?? 0.6);
    const tier: MemoryTier = effectiveSurprise >= threshold ? 'long-term' : 'episodic';
    const initialSalience = clamp01(0.45 + 0.55 * effectiveSurprise);

    const id = hashPath(path);
    const existing = index.entries[id];

    const entry: MemoryEntry = {
      id,
      path,
      title: enriched.title,
      project: enriched.project,
      entities: enriched.attendees,
      tags: enriched.tags,
      distilledFacts: enriched.distilledFacts.length > 0
        ? enriched.distilledFacts
        : enriched.keyDecisions.slice(0, 4),
      surpriseScore: round3(surpriseScore),
      effectiveSurprise: round3(effectiveSurprise),
      surpriseReason: enriched.surpriseReason,
      salience: round3(existing ? Math.max(existing.salience, initialSalience) : initialSalience),
      tier,
      accessCount: existing ? existing.accessCount + 1 : 1,
      createdAt: existing ? existing.createdAt : nowIso,
      lastAccessedAt: nowIso,
      lastDecayedAt: nowIso,
    };

    index.entries[id] = entry;
    await this.save();
    return entry;
  }

  /**
   * Gently reinforce salience whenever the user opens or references a tracked note.
   */
  async reinforceByPath(path: string): Promise<void> {
    if (!this.settings.memoryEnabled) return;
    const index = await this.load();
    const id = hashPath(path);
    const entry = index.entries[id];
    if (!entry) return;

    const nowIso = new Date().toISOString();
    entry.accessCount += 1;
    entry.lastAccessedAt = nowIso;
    entry.salience = round3(clamp01(entry.salience + REINFORCE_BOOST));
    if (entry.tier === 'decayed' && entry.salience >= DECAY_THRESHOLD) {
      entry.tier = entry.effectiveSurprise >= (this.settings.memorySurpriseThreshold ?? 0.6)
        ? 'long-term'
        : 'episodic';
    }

    await this.save();
  }

  /**
   * Apply non-destructive exponential salience decay across all memory entries.
   * Raw markdown notes are never modified or deleted.
   */
  async runDecayPass(force = false): Promise<{ decayedCount: number; updatedCount: number }> {
    const index = await this.load();
    const now = new Date();
    const nowIso = now.toISOString();

    if (!force && index.lastDecayPassAt) {
      const elapsed = now.getTime() - Date.parse(index.lastDecayPassAt);
      if (elapsed < DAY_MS) {
        return { decayedCount: 0, updatedCount: 0 };
      }
    }

    const halfLifeDays = Math.max(1, this.settings.memoryHalfLifeDays || 30);
    let decayedCount = 0;
    let updatedCount = 0;

    for (const entry of recordValues(index.entries)) {
      const lastRef = Date.parse(entry.lastDecayedAt || entry.lastAccessedAt || entry.createdAt);
      const daysElapsed = Math.max(0, (now.getTime() - lastRef) / DAY_MS);
      if (daysElapsed < 0.01 && !force) continue;

      const decayFactor = Math.pow(0.5, daysElapsed / halfLifeDays);
      // Long-term entries decay more gently than episodic ones
      const effectiveFactor = entry.tier === 'long-term'
        ? 0.5 + 0.5 * decayFactor
        : decayFactor;

      const nextSalience = round3(clamp01(entry.salience * effectiveFactor));
      entry.salience = nextSalience;
      entry.lastDecayedAt = nowIso;
      updatedCount += 1;

      if (nextSalience < DECAY_THRESHOLD && entry.tier !== 'decayed') {
        entry.tier = 'decayed';
        decayedCount += 1;
      }
    }

    // Decay topic momentum values as well
    for (const topicState of recordValues(index.topicMomentum)) {
      const hoursElapsed = Math.max(0, (now.getTime() - Date.parse(topicState.lastUpdatedAt)) / HOUR_MS);
      topicState.momentum = round3(topicState.momentum * Math.exp(-MOMENTUM_DECAY_PER_HOUR * hoursElapsed));
      topicState.lastUpdatedAt = nowIso;
    }

    index.lastDecayPassAt = nowIso;
    await this.save();
    return { decayedCount, updatedCount };
  }

  async getStats(): Promise<MemoryStats> {
    const index = await this.load();
    const entries: MemoryEntry[] = recordValues(index.entries);

    let longTerm = 0;
    let episodic = 0;
    let decayed = 0;
    let surpriseSum = 0;

    for (const e of entries) {
      surpriseSum += e.effectiveSurprise;
      if (e.tier === 'long-term') longTerm += 1;
      else if (e.tier === 'episodic') episodic += 1;
      else decayed += 1;
    }

    const recentHighSurprise = entries
      .filter(e => e.tier !== 'decayed')
      .sort((a, b) => b.effectiveSurprise - a.effectiveSurprise || Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 5);

    const staleCandidates = entries
      .filter(e => e.salience < 0.25)
      .sort((a, b) => a.salience - b.salience)
      .slice(0, 5);

    const activeTopics: TopicMomentum[] = recordValues(index.topicMomentum)
      .filter(t => t.momentum >= 0.2)
      .sort((a, b) => b.momentum - a.momentum)
      .slice(0, 6);

    return {
      total: entries.length,
      longTerm,
      episodic,
      decayed,
      avgSurprise: entries.length > 0 ? round3(surpriseSum / entries.length) : 0,
      activeTopics,
      recentHighSurprise,
      staleCandidates,
    };
  }

  private getIndexPath(): string {
    return (this.settings.memoryIndexPath || '_meta/memory-index.json').replace(/^\/+/, '');
  }

  private async ensureFolder(path: string): Promise<void> {
    const parts = path.split('/').filter(Boolean);
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!this.app.vault.getAbstractFileByPath(current)) {
        await this.app.vault.createFolder(current);
      }
    }
  }
}

function tokenize(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

function resolveTopic(enriched: MeetingEnrichmentResult): string {
  if (enriched.project && enriched.project.trim()) {
    return enriched.project.trim();
  }
  const nonGenericTag = enriched.tags.find(t => t.toLowerCase() !== 'meeting');
  return nonGenericTag ? nonGenericTag.trim() : 'general';
}

function hashPath(path: string): string {
  let hash = 2166136261;
  for (let i = 0; i < path.length; i++) {
    hash ^= path.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `mem_${(hash >>> 0).toString(16)}`;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0.5;
  return Math.max(0, Math.min(1, n));
}

function recordValues<T>(record: Record<string, T>): T[] {
  return Object.keys(record).map(key => record[key]);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
