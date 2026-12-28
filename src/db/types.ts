export type ID = string;

export interface BaseEntity {
  id: ID;
  createdAt: string; // ISO 8601
  updatedAt: string;
}

export interface MediaRef {
  kind: 'screenshot' | 'wireframe' | 'recording';
  name: string;
  /** Data URL for now; moves to a Blob store when file upload lands. */
  dataUrl: string;
}

// ---------- Domain 1: Application Knowledge Repository ----------

export type CriticalTier = 'tier-1' | 'tier-2' | 'tier-3' | 'tier-4';

export interface Application extends BaseEntity {
  name: string;
  /** Platform, e.g. Salesforce, Oracle E-Business Suite, SAP, ServiceNow, Workday, Custom */
  vendor: string;
  /** Business domain, e.g. Finance, Procurement, HR */
  domain: string;
  technicalStack: string[];
  criticalTier: CriticalTier;
  description: string;
  businessOwner: string;
  technicalOwner: string;
  tags: string[];
}

export interface AppModule extends BaseEntity {
  applicationId: ID;
  name: string;
  description: string;
  owner: string;
}

export interface ScreenUiElement {
  name: string;
  type: 'field' | 'input' | 'button' | 'link' | 'table' | 'other';
  description: string;
  action: string;
  required: boolean;
}

export interface Screen extends BaseEntity {
  applicationId: ID;
  moduleId?: ID;
  name: string;
  purpose: string;
  description: string;
  businessProcess: string;
  businessOwner: string;
  functionalOwner: string;
  navigationPath: string;
  fieldDescriptions: Array<{ field: string; description: string }>;
  /** UI controls detected from screenshots/documents; editable after AI extraction. */
  uiElements: ScreenUiElement[];
  validationRules: string[];
  workflowSteps: string[];
  approvalLogic: string;
  exceptionHandling: string[];
  upstreamSystems: string[];
  downstreamSystems: string[];
  relatedScreenIds: ID[];
}

/** Screenshots and wireframes. Stored as data URLs so JSON backups stay self-contained. */
export interface ScreenMedia extends BaseEntity {
  screenId: ID;
  applicationId: ID;
  kind: 'screenshot' | 'wireframe';
  name: string;
  caption: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
}

export interface Functionality extends BaseEntity {
  applicationId: ID;
  moduleId?: ID;
  screenId?: ID;
  name: string;
  description: string;
  businessPurpose: string;
  processFlow: string; // Mermaid source
  userRoles: string[];
  triggers: string[];
  inputs: string[];
  outputs: string[];
  exceptions: {
    validation: string[];
    error: string[];
    business: string[];
    system: string[];
  };
  relatedFunctionalityIds: ID[];
  upstreamSystems: string[];
  downstreamSystems: string[];
}

export type TechnicalComponentKind =
  | 'class' | 'package' | 'method' | 'service' | 'api'
  | 'table' | 'view' | 'procedure' | 'trigger'
  | 'rest' | 'soap' | 'middleware' | 'queue' | 'integration'
  | 'server' | 'cloud' | 'job';

export interface ColumnDef {
  name: string;
  dataType: string;
  nullable: boolean;
  /** Primary or foreign key marker. */
  key: '' | 'PK' | 'FK';
  /** For FK columns: the referenced "TABLE.COLUMN". */
  references: string;
  description: string;
}

export interface TechnicalComponent extends BaseEntity {
  applicationId: ID;
  kind: TechnicalComponentKind;
  name: string;
  description: string;
  /** Source code, DDL, SQL, sample payload or notes, depending on kind. */
  definition: string;
  /** Functionalities powered by this component (any application). */
  functionalityIds: ID[];
  /** Screens that rely on this component directly (any application). */
  screenIds: ID[];
  /** Components this one depends on (e.g. an API depends on a procedure, a table on its FK parents). */
  relatedComponentIds: ID[];
  /** Kind-specific attributes; the keys per kind are defined in config/technical.ts. */
  metadata: Record<string, string>;
  /** Columns for tables and views. */
  columns: ColumnDef[];
}

// ---------- Domain 2: Project & Delivery Management ----------

export type ProjectStatus = 'draft' | 'active' | 'on-hold' | 'completed' | 'cancelled';

export interface ProjectNote {
  id: ID;
  kind: 'meeting-note' | 'decision' | 'assumption' | 'risk' | 'dependency' | 'change-request';
  text: string;
  createdAt: string;
}

export type ProjectPriority = 'low' | 'medium' | 'high';

export interface Project extends BaseEntity {
  name: string;
  description: string;
  status: ProjectStatus;
  priority: ProjectPriority;
  owner: string;
  sponsor: string;
  /** YYYY-MM-DD, or empty. */
  targetDate: string;
  applicationIds: ID[];
  moduleIds: ID[];
  functionalityIds: ID[];
  notes: ProjectNote[];
  /** The team that runs the project; decides which team templates it uses. */
  teamId?: ID;
}

export type RequirementKind =
  | 'functional' | 'non-functional' | 'reporting' | 'integration'
  | 'epic' | 'feature' | 'user-story' | 'business-rule';

export type ApprovalStatus = 'draft' | 'in-review' | 'approved' | 'rejected';

export interface Requirement extends BaseEntity {
  projectId: ID;
  kind: RequirementKind;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  status: ApprovalStatus;
  parentId?: ID;
  functionalityIds: ID[];
  source?: string; // e.g. transcript artifact id
  priority?: 'low' | 'medium' | 'high';
}

export type ArtifactKind =
  | 'transcript' | 'meeting-notes' | 'impact-assessment'
  | 'frd' | 'tdd' | 'diagram' | 'rtm' | 'delivery-pack' | 'other';

export interface ApprovalRecord {
  role: 'business-analyst' | 'business-owner' | 'application-owner' | 'technical-architect' | 'project-sponsor';
  approver?: string;
  decision: 'pending' | 'approved' | 'rejected';
  comment?: string;
  decidedAt?: string;
}

export interface Artifact extends BaseEntity {
  projectId?: ID;
  kind: ArtifactKind;
  title: string;
  /** Markdown (diagrams as Mermaid code blocks). */
  content: string;
  version: number;
  status: ApprovalStatus;
  approvals: ApprovalRecord[];
  generatedBy?: { model: string; at: string };
}

export type TestLevel = 'unit' | 'sit' | 'regression' | 'uat';
export type TestStatus = 'not-run' | 'passed' | 'failed' | 'blocked';

export interface TestCase extends BaseEntity {
  projectId: ID;
  requirementIds: ID[];
  level: TestLevel;
  scenario: string;
  steps: string[];
  expectedResult: string;
  actualResult?: string;
  status: TestStatus;
  priority: 'low' | 'medium' | 'high';
  /** Set for AI-generated cases. */
  caseType?: 'positive' | 'negative' | 'boundary';
  /** 1-based numbers of the acceptance criteria this case covers. */
  coversCriteria?: number[];
  /** The team's own test case number, when it came from their sheet. */
  code?: string;
  /** Columns of the team's own test case format that the app has no field for, by column title. */
  custom?: Record<string, string>;
}

export interface Defect extends BaseEntity {
  projectId: ID;
  title: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'in-progress' | 'resolved' | 'closed';
  assignedTo?: string;
  requirementId?: ID;
  testCaseId?: ID;
  /** Technical components implicated by the defect. */
  technicalComponentIds: ID[];
  screenshots: MediaRef[];
  aiAnalysis?: string;
}

// ---------- Change history and Assistant ----------

export interface ChangeEntry {
  id: ID;
  at: string;
  table: string;
  recordId: ID;
  action: 'created' | 'updated' | 'deleted';
  label: string;
  /** Changed field names, for updates. */
  fields: string[];
  actor: 'you' | 'assistant';
}

export interface AssistantTask {
  id: ID;
  createdAt: string;
  updatedAt: string;
  title: string;
  mode: string;
  turns: AssistantTurn[];
}

export interface AssistantTurn {
  id: ID;
  at: string;
  role: 'user' | 'assistant';
  text: string;
  /** What the Assistant looked at before answering. */
  steps?: string[];
  sources?: Array<{ id: ID; label: string; to: string }>;
  proposals?: AssistantProposal[];
  /** The specialist that answered, for assistant turns. */
  mode?: string;
  /** True when an image was sent with the question. The image itself is not stored. */
  hadImage?: boolean;
}

export interface AssistantProposal {
  id: ID;
  type: 'add_requirement' | 'add_test_cases' | 'log_defect' | 'save_impact' | 'save_pack' | 'create_ticket' | 'remember';
  summary: string;
  data: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
}

/** A specialist the user defined, on top of the built-in ones. */
export interface CustomAgent extends BaseEntity {
  name: string;
  instructions: string;
  /** Lookup actions this agent may use. */
  tools: string[];
  /** Kinds of change it may propose. */
  proposals: AssistantProposal['type'][];
}

/** One AI request, for the usage report and the monthly limit. */
export interface AiUsageEntry {
  id: ID;
  at: string;
  /** YYYY-MM */
  month: string;
  feature: string;
  provider: string;
  model: string;
  promptTokens: number;
  outputTokens: number;
  /** True when the provider did not report usage and the counts come from text length. */
  estimated: boolean;
}

/** One timed piece of work, done by hand or with the app. */
export interface TimingEntry extends BaseEntity {
  activity: string;
  method: 'manual' | 'app';
  minutes: number;
  note: string;
}

// ---------- Connections to other tools ----------

export type ExternalSystem = 'jira' | 'azure' | 'servicenow' | 'confluence' | 'sharepoint' | 'github';

/** Ties one record here to its counterpart in another tool. */
export interface ExternalLink extends BaseEntity {
  entity: 'requirement' | 'defect' | 'document';
  entityId: ID;
  projectId: ID;
  system: ExternalSystem;
  key: string;
  url: string;
  title: string;
  status: string;
  syncedAt: string;
}

/** Ties a technical component to a file in a GitHub repository. */
export interface CodeLink extends BaseEntity {
  componentId: ID;
  applicationId: ID;
  /** owner/name */
  repo: string;
  branch: string;
  path: string;
  /** Newest commit that touched the file, as of `checkedAt`. */
  commitSha: string;
  commitAt: string;
  commitMessage: string;
  checkedAt: string;
  /** Commit the documentation was last confirmed against. */
  reviewedSha: string;
}

/** One automated test run or build, kept so traceability can show when a result was obtained. */
export interface TestRun extends BaseEntity {
  projectId: ID;
  source: 'junit' | 'github';
  name: string;
  url: string;
  commit: string;
  ranAt: string;
  outcome: 'passed' | 'failed' | 'running' | 'other';
  results: Array<{ testCaseId: ID; status: 'passed' | 'failed' }>;
  unmatched: number;
}

/** A local change waiting to be sent to the team workspace. */
export interface OutboxEntry {
  /** table|recordId */
  key: string;
  table: string;
  recordId: ID;
  at: string;
}

/** Server revision last seen for a record. */
export interface SyncRevision {
  key: string;
  rev: number;
}

export interface SettingRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

export type ChangeType = 'New' | 'Modify' | 'Remove' | 'Review';
export type Severity = 'Low' | 'Medium' | 'High';
export interface ImpactReport {
  summary: string; overallRisk: 'Low'|'Medium'|'High'|'Critical'; confidence: 'Low'|'Medium'|'High'; knowledgeCoverage: string;
  functionalImpact: { screens:{name:string;application:string;impact:string;changeType:ChangeType;sourceRefs:string[]}[]; processes:{name:string;impact:string;sourceRefs:string[]}[] };
  technicalImpact:{components:{type:string;name:string;impact:string;changeType:ChangeType;sourceRefs:string[]}[]};
  integrationRisks:{direction:'Upstream'|'Downstream';system:string;risk:string;severity:Severity;mitigation:string;sourceRefs:string[]}[];
  gapAnalysis:{missingApprovalSteps:string[];regressionRisks:string[];missingRequirements:string[];missingTestCoverage:string[];unaddressedDependencies:string[]};
  overlappingProjects:string[]; recommendedActions:string[];
}

// ---------- Delivery documents, traceability and approvals ----------

export type DeliveryDocumentType = 'brd' | 'frd' | 'tdd';
export type DeliveryApprovalRole = 'business-analyst' | 'business-owner' | 'application-owner' | 'technical-architect' | 'project-sponsor';
export type DeliveryApprovalDecision = 'pending' | 'approved' | 'rejected';

export interface DeliveryDocumentVersion {
  id: ID;
  documentId: ID;
  version: number;
  content: string;
  note: string;
  createdAt: string;
}

export interface DeliveryDocument extends BaseEntity {
  projectId: ID;
  type: DeliveryDocumentType;
  title: string;
  version: number;
  content: string;
  status: ApprovalStatus;
  generatedAt?: string;
  templateId: ID;
  /** The template as it was when the document was written, so later template changes never touch it. Absent for the built-in formats. */
  template?: TemplateUse;
}

export interface DeliveryApproval extends BaseEntity {
  documentId: ID;
  version: number;
  role: DeliveryApprovalRole;
  approverName: string;
  decision: DeliveryApprovalDecision;
  comment: string;
  decidedAt?: string;
}

// ------------------------------------------------------------------ templates and teams

export type TemplateKind = DeliveryDocumentType | 'testcases' | 'signoff';
export type TemplateScope = 'organisation' | 'team' | 'application';

/** Where the content of a section comes from. */
export type SectionSource =
  | 'ai' | 'text' | 'blank' | 'details'
  | 'requirements' | 'functional' | 'non-functional' | 'business-rules' | 'stories' | 'process-flow'
  | 'applications' | 'functionalities' | 'components' | 'test-cases' | 'defects' | 'meetings' | 'notes' | 'approvals' | 'versions';

/** One column of a table in a template and the field that fills it. "blank" stays empty, "custom" is a test case field of the team's own. */
export interface TemplateColumn {
  title: string;
  field: string;
  /** 0-based column in the uploaded spreadsheet. */
  col?: number;
}

export interface TemplateSection {
  id: ID;
  level: number;
  title: string;
  /** For AI sections: what to write. For text sections: the text itself. */
  guidance: string;
  source: SectionSource;
  required: boolean;
  columns: TemplateColumn[];
  /** This section and everything under it is written once for each functionality in scope. */
  repeat?: boolean;
  /** Position of the matching section in the uploaded Word file. */
  wordIndex?: number;
}

export interface SheetLayout {
  sheet: string;
  /** 1-based row that holds the column titles. */
  headerRow: number;
  /** One row for each step instead of one for each test case. */
  stepRows: boolean;
}

export interface TemplateContent {
  sections: TemplateSection[];
  /** Test case templates only. */
  columns: TemplateColumn[];
  sheet?: SheetLayout;
  fileId?: ID;
  fileName?: string;
  /** What in the uploaded file will not carry over. */
  notes: string[];
}

export interface PublishedTemplate extends TemplateContent {
  name: string;
  version: number;
  by: string;
  at: string;
  /** Among several published templates for the same place, the newest one here is used unless someone picks another. */
  defaultSince: string;
}

export interface TemplateUse extends TemplateContent {
  id: ID;
  name: string;
  version: number;
}

/** Records from before templates could be edited have no `kind` and are ignored. */
export interface OrganizationTemplate extends BaseEntity, TemplateContent {
  name: string;
  kind: TemplateKind;
  scope: TemplateScope;
  /** Team or application id; empty for the whole organisation. */
  scopeId: ID;
  state: 'draft' | 'pending' | 'published';
  /** Reason given when an approval was turned down. */
  reviewNote?: string;
  submittedBy?: string;
  published?: PublishedTemplate;
}

/** The uploaded file behind a template. Never changed after it is saved: a new upload is a new record. */
export interface TemplateFile extends BaseEntity {
  templateId: ID;
  name: string;
  size: number;
  /** Base64. */
  data: string;
}

export interface Team extends BaseEntity {
  name: string;
  description: string;
}

export type Publisher = 'editor' | 'approver' | 'admin';
/** The lowest role that may publish a template at each level. Everyone below it sends the template for approval. */
export interface TemplateRules extends BaseEntity, Record<TemplateScope, Publisher> {
  id: 'templates';
}

export interface DeliveryStory extends BaseEntity {
  projectId: ID;
  requirementIds: ID[];
  title: string;
  asA: string;
  iWant: string;
  soThat: string;
  acceptanceCriteria: string[];
  businessRules: string[];
  priority: 'low' | 'medium' | 'high';
  status: 'backlog' | 'ready' | 'in-progress' | 'done' | 'blocked';
}

export interface RequirementTrace extends BaseEntity {
  projectId: ID;
  requirementId: ID;
  storyId?: ID;
  designComponentId?: ID;
  documentId?: ID;
  testCaseIds: ID[];
}
 
// ---------- Project discovery: meetings and requirement suggestions ----------

export interface MeetingDecision {
  text: string;
  owner: string;
}

export interface MeetingAction {
  task: string;
  assignee: string;
  /** YYYY-MM-DD, or empty. */
  due: string;
  done: boolean;
}

export interface Meeting extends BaseEntity {
  projectId: ID;
  title: string;
  /** YYYY-MM-DD */
  meetingDate: string;
  attendees: string[];
  source: 'paste' | 'upload';
  fileName: string;
  transcript: string;
  status: 'draft' | 'processed' | 'error';
  error: string;
  summary: string;
  keyPoints: string[];
  decisions: MeetingDecision[];
  actionItems: MeetingAction[];
  openQuestions: string[];
  /** Model that produced the extraction. */
  model: string;
  processedAt: string;
}

export type CandidateDecision = 'pending' | 'accepted' | 'rejected' | 'committed';

/** A requirement suggested by the AI, waiting for the business analyst's review. */
export interface RequirementCandidate extends BaseEntity {
  projectId: ID;
  meetingId: ID;
  kind: RequirementKind;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  priority: 'low' | 'medium' | 'high';
  /** Short verbatim excerpt from the transcript supporting the suggestion. */
  sourceQuote: string;
  functionalityIds: ID[];
  decision: CandidateDecision;
  /** Set once committed to the backlog. */
  requirementId: ID | '';
}
