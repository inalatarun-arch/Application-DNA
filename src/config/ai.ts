import { FEATURES } from './features';

export interface GeminiModelOption {
  id: string;
  label: string;
  hint: string;
}

/** Google-maintained alias that follows the current Flash release. */
export const DEFAULT_MODEL = 'gemini-flash-latest';

export type AiFeature = 'transcript' | 'impact' | 'frd' | 'tdd' | 'testcases' | 'defects' | 'copilot' | 'assistant' | 'application-ingestion' | 'screen-extraction' | 'requirement-import' | 'project-flow' | 'knowledge-flow' | 'flow-edit' | 'document-revise' | 'extraction-revise' | 'user-stories';

const ALL_AI_FEATURES: Array<{ id: AiFeature; label: string; description: string }> = [
  { id: 'transcript', label: 'Transcript processing', description: 'Meeting notes and requirement extraction' },
  { id: 'impact', label: 'Impact assessment', description: 'Functional, technical and gap analysis' },
  { id: 'frd', label: 'FRD generation', description: 'Functional Requirements Documents' },
  { id: 'tdd', label: 'TDD generation', description: 'Technical Design Documents' },
  { id: 'testcases', label: 'Test case generation', description: 'Unit, SIT, regression and UAT cases' },
  { id: 'defects', label: 'Defect analysis', description: 'Root cause and similar-defect suggestions' },
  { id: 'copilot', label: 'Copilot', description: 'Natural-language search across the repository' },
  { id: 'assistant', label: 'Assistant', description: 'Answers questions and proposes changes for your approval' },
  { id: 'application-ingestion', label: 'Application ingestion', description: 'Build and update application knowledge from text and files' },
  { id: 'screen-extraction', label: 'Screen extraction', description: 'Extract screen controls and business clues from screenshots' },
  { id: 'requirement-import', label: 'Requirement import', description: 'Extract project requirements from uploaded files' },
  { id: 'project-flow', label: 'Project process flow', description: 'Generate future-state flows from requirements' },
  { id: 'knowledge-flow', label: 'Knowledge graph flow', description: 'Generate Mermaid flows from application evidence' },
  { id: 'flow-edit', label: 'Flow edits', description: 'Apply text instructions to a process flow as small changes' },
  { id: 'document-revise', label: 'Document revision', description: 'Revise sections of an FDD or TDD from reviewer comments' },
  { id: 'extraction-revise', label: 'Extraction review', description: 'Adjust staged application knowledge from reviewer comments' },
  { id: 'user-stories', label: 'User stories', description: 'Turn approved requirements into user stories' },
];

/** Features shown in Settings. Switched-off features are left out, but their saved model choice is kept. */
export const AI_FEATURES = ALL_AI_FEATURES.filter((f) => f.id !== 'copilot' || FEATURES.copilot);

export interface AiSettings {
  /** Model used when a feature has no override. */
  defaultModel: string;
  /** Per-feature model overrides. */
  featureModels: Partial<Record<AiFeature, string>>;
  /** Models tried after the primary when Google returns 404 or 503. */
  fallbackModels: string[];
  temperature: number;
  /**
   * Stored shape only: model settings for providers other than Gemini. The top-level model fields above stay the
   * Gemini ones so data saved by older versions keeps working. Use getAiSettings/useAiSettings, which return the
   * fields for the active provider.
   */
  providerConfigs?: Partial<Record<'anthropic' | 'openai', { defaultModel: string; featureModels: Record<string, string>; fallbackModels: string[] }>>;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  defaultModel: DEFAULT_MODEL,
  featureModels: { impact: DEFAULT_MODEL, frd: DEFAULT_MODEL, tdd: DEFAULT_MODEL },
  fallbackModels: [],
  temperature: 0.3,
};
