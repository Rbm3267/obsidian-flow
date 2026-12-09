export type AIProvider = 'gemini' | 'claude' | 'openai' | 'ollama';

export type MemoryTier = 'long-term' | 'episodic' | 'decayed';

export interface ObsidianFlowSettings {
  aiProvider: AIProvider;
  geminiApiKey: string;
  geminiModel: string;
  claudeApiKey: string;
  claudeModel: string;
  openaiApiKey: string;
  openaiModel: string;
  ollamaEndpoint: string;
  ollamaModel: string;
  inboxFolder: string;
  meetingsFolder: string;
  projectsFolder: string;
  accountsFolder?: string;
  templatesFolder: string;
  autoLinkEntities: boolean;
  autoExtractTasks: boolean;
  // MIRAS Long-Term Memory settings
  memoryEnabled: boolean;
  memoryIndexPath: string;
  memorySurpriseThreshold: number;
  memoryHalfLifeDays: number;
  memoryTopK: number;
}

export const DEFAULT_SETTINGS: ObsidianFlowSettings = {
  aiProvider: 'gemini',
  geminiApiKey: '',
  geminiModel: 'gemini-1.5-flash',
  claudeApiKey: '',
  claudeModel: 'claude-3-5-sonnet-20241022',
  openaiApiKey: '',
  openaiModel: 'gpt-4o-mini',
  ollamaEndpoint: 'http://localhost:11434',
  ollamaModel: 'llama3',
  inboxFolder: '00_Inbox',
  meetingsFolder: 'raw/meetings',
  projectsFolder: 'Projects',
  templatesFolder: 'Templates',
  autoLinkEntities: true,
  autoExtractTasks: true,
  memoryEnabled: true,
  memoryIndexPath: '_meta/memory-index.json',
  memorySurpriseThreshold: 0.6,
  memoryHalfLifeDays: 30,
  memoryTopK: 5,
};

export interface MeetingEnrichmentResult {
  title: string;
  date: string;
  project?: string;
  attendees: string[];
  summary: string;
  actionItems: string[];
  keyDecisions: string[];
  tags: string[];
  distilledFacts: string[];
  surpriseScore: number;
  surpriseReason?: string;
}

export interface MemoryEntry {
  id: string;
  path: string;
  title: string;
  project?: string;
  entities: string[];
  tags: string[];
  distilledFacts: string[];
  surpriseScore: number;
  effectiveSurprise: number;
  surpriseReason?: string;
  salience: number;
  tier: MemoryTier;
  accessCount: number;
  createdAt: string;
  lastAccessedAt: string;
  lastDecayedAt: string;
}

export interface TopicMomentum {
  topic: string;
  momentum: number;
  lastUpdatedAt: string;
}

export interface MemoryIndex {
  version: 1;
  updatedAt: string;
  lastDecayPassAt: string;
  entries: Record<string, MemoryEntry>;
  topicMomentum: Record<string, TopicMomentum>;
}

export interface RetrievedMemory {
  entry: MemoryEntry;
  score: number;
}

export interface MemoryStats {
  total: number;
  longTerm: number;
  episodic: number;
  decayed: number;
  avgSurprise: number;
  activeTopics: TopicMomentum[];
  recentHighSurprise: MemoryEntry[];
  staleCandidates: MemoryEntry[];
}
