# Application DNA — Product & User Guide

## 1. Executive summary

Application DNA, also called the Enterprise Intelligence Hub (EIH) in the application UI and repository, is a browser-based enterprise application knowledge and delivery management platform.

Its core purpose is to capture enterprise application knowledge once, structure it, connect it, and reuse it throughout the change-delivery lifecycle.

The product brings together:

- Applications
- Modules
- Screens
- Screenshots and screen media
- Business functionalities
- Technical components
- Projects
- Meeting transcripts and notes
- Requirements and requirement suggestions
- Impact assessments
- Future-state process flows
- User stories
- FRDs and TDDs
- Test cases
- Defects
- Requirements traceability
- Approval records
- A visual knowledge graph
- A repository-grounded Assistant

The product is designed around a simple principle:

> Capture once → structure → connect → validate → reuse → maintain.

AI is an accelerator. The repository is the knowledge base. Human users remain responsible for validating requirements, approving designs, and deciding what is true.

---

## 2. What problem does Application DNA solve?

Enterprise application knowledge is normally fragmented across Word documents, spreadsheets, screenshots, process diagrams, technical documents, meeting notes, test tools, defect trackers and individual SME knowledge.

That creates recurring problems:

- The same information is documented repeatedly.
- Documentation becomes stale.
- Business and technical information are disconnected.
- Impact analysis is recreated for every change.
- New team members need repeated SME interviews.
- Requirements are difficult to trace into design and testing.
- FRDs and TDDs are recreated manually.
- Test coverage is difficult to assess.
- AI has little reliable organizational context to work from.

Application DNA addresses this by creating a connected knowledge model.

At the application level, the central relationship is:

Application → Module → Screen → Functionality → Technical Component

At the delivery level, the central relationship is:

Project → Requirements → Stories → Design Documents → Test Cases → Defects

The Knowledge Graph connects these concepts visually, while AI uses the repository as context.

---

## 3. Product architecture

Application DNA currently runs fully in the browser.

The reviewed repository uses:

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Dexie / IndexedDB
- HashRouter
- D3-based graph visualization
- Google Gemini API

### Local storage

The main browser database is named eih and uses IndexedDB through Dexie.

The current schema version reviewed in the repository is 5.

The repository stores application, project, delivery, test and defect data locally in the browser.

### AI architecture

Gemini requests are centralized through the shared Gemini service.

AI capabilities can use:

- A default Gemini model.
- Per-feature model overrides.
- Optional fallback models.
- Connection testing.
- Live model discovery for the configured key.
- Retry behavior for transient failures.
- Structured JSON generation.
- Model identification in successful responses.

### Important architectural implication

This is currently a browser-local product, not a centralized multi-user SaaS application.

Users should therefore use database backup/export as part of normal operating discipline.

---

# 4. Who should use it?

## Business Analysts

Primary use cases:

- Application documentation.
- Screen and functionality capture.
- Screenshot analysis.
- Meeting processing.
- Requirement extraction.
- Impact analysis.
- Future-state process design.
- Story creation.
- FRD/TDD generation.
- Test generation.
- Traceability.
- Assistant-based discovery.

## Product Owners and Business Owners

Useful for:

- Requirement review.
- Scope validation.
- Impact review.
- Process review.
- FRD/TDD review.
- Approval.

## Application Owners

Useful for:

- Application inventory.
- Criticality.
- Ownership.
- Functional dependency analysis.
- Change impact analysis.

## Solution and Technical Architects

Useful for:

- Technical component documentation.
- APIs.
- Tables.
- Procedures.
- Jobs.
- Queues.
- Middleware.
- Infrastructure.
- Dependencies.
- TDD review.

## QA and Test Leads

Useful for:

- Test generation.
- Test execution tracking.
- Requirement traceability.
- Defect linkage.
- Coverage analysis.

## Delivery Managers

Useful for:

- Project readiness.
- Requirements.
- Risks and dependencies.
- Deliverables.
- Approval status.
- Overall delivery visibility.

---

# 5. Navigation

The current application navigation contains:

1. Dashboard
2. Applications
3. Knowledge Graph
4. Projects & Delivery
5. Document Studio
6. Testing & RTM
7. Assistant
8. Settings

These modules are intended to form one lifecycle rather than separate utilities.

Recommended lifecycle:

Application knowledge
→ Project
→ Discovery
→ Requirements
→ Impact
→ Future-state process
→ Stories
→ FRD/TDD
→ Testing
→ Traceability
→ Ongoing Assistant and knowledge reuse

---

# 6. Dashboard

The Dashboard provides a workspace overview.

It currently shows counts for:

- Applications
- Functionalities
- Technical components
- Projects
- Requirements
- Test cases
- Open/in-progress defects

It also provides a getting-started checklist.

The initial checklist is:

1. Add a Gemini API key.
2. Test the connection.
3. Document the first application.
4. Create a project and link impacted applications.

Use the Dashboard as the operational starting point rather than as a detailed management-reporting dashboard.

---

# 7. Applications

Applications are the foundation of Application DNA.

An Application record captures:

- Name
- Vendor/platform
- Business domain
- Technical stack
- Criticality tier
- Description
- Business owner
- Technical owner
- Tags

Applications can be searched and filtered by name, platform, domain, criticality and other descriptive information.

## 7.1 Modules

A module is a meaningful functional grouping inside an application.

Examples:

- Supplier Management
- Accounts Payable
- Procurement
- User Administration

Avoid creating a module for every small menu item. Use modules to represent meaningful business or functional areas.

## 7.2 Screens

A screen represents an important user-facing or process-facing interface.

The data model can capture:

- Purpose
- Description
- Business process
- Business owner
- Functional owner
- Navigation path
- Field descriptions
- UI elements
- Validation rules
- Workflow steps
- Approval logic
- Exception handling
- Upstream systems
- Downstream systems
- Related screens

## 7.3 Functionalities

A functionality describes what the application does from a business/process perspective.

It can capture:

- Description
- Business purpose
- Process flow
- User roles
- Triggers
- Inputs
- Outputs
- Validation exceptions
- Error exceptions
- Business exceptions
- System exceptions
- Related functionalities
- Upstream systems
- Downstream systems

A strong functionality description answers:

> Who does what, when, using which inputs, producing which outputs, subject to which rules?

## 7.4 Technical components

Technical components describe implementation-level knowledge.

Supported types include:

- Class
- Package
- Method
- Service
- API
- Table
- View
- Procedure
- Trigger
- REST
- SOAP
- Middleware
- Queue
- Server
- Cloud
- Job

Technical component records can include:

- Definition
- Metadata
- Dependencies
- Functionality links
- Screen links
- Database columns

Database columns can capture:

- Name
- Data type
- Nullable
- PK/FK status
- Reference
- Description

This allows Application DNA to connect functional knowledge to technical implementation.

---

# 8. How to document an application

A recommended sequence is:

### Step 1 — Create the application

Enter the name, vendor/platform, domain, criticality, owners, technical stack and description.

### Step 2 — Add modules

Create logical business areas.

### Step 3 — Add screens

Capture purpose, navigation, fields, actions, validations, workflow, approvals and exceptions.

### Step 4 — Add functionalities

Describe the business capability supported by each important screen or process.

### Step 5 — Add technical components

Capture APIs, tables, services, procedures, jobs, queues, middleware and other known implementation objects.

### Step 6 — Connect the entities

Create the relationships that explain how the application works.

The relationships are more valuable than isolated records.

---

# 9. AI Application Capture

AI Application Capture is one of the most important capabilities for accelerating application archaeology.

A user can provide:

- Plain unstructured English.
- Screenshots.
- Documents.
- Other supported files.

Gemini converts the evidence into a structured application edit plan.

It can identify or update:

- Application information.
- Modules.
- Screens.
- Fields.
- UI controls.
- Business processes.
- Functionalities.
- Business purpose.
- Roles.
- Triggers.
- Inputs.
- Outputs.
- Validations.
- Workflow steps.
- Approval logic.
- Exceptions.
- Upstream systems.
- Downstream systems.
- Technical components.
- Component dependencies.
- Technical metadata.
- Database columns.

## Example

A BA could write:

"Procurement users open Supplier Maintenance from Payables. They can create a supplier, validate Tax ID, save the record, and submit it for approval. Duplicate Tax IDs must be blocked. The screen calls the supplier API and writes to the supplier master table."

The AI can translate that into structured application knowledge.

The extraction service is explicitly designed to compare the supplied evidence with the current application records. Where a clear existing record is identified, it can propose an update rather than blindly creating a duplicate.

## Screenshot use

Screenshots are particularly useful for recovering undocumented UI information.

The extraction model is instructed to identify visible:

- Fields
- Inputs
- Buttons
- Links
- Tables

It can also use the screenshot as evidence for screen and functionality documentation.

### Best practice

Use both a screenshot and a short plain-English explanation.

The screenshot provides visual evidence. The description provides business meaning.

---

# 10. Human review of AI output

AI extraction is not intended to replace BA validation.

The recommended workflow is:

Evidence
→ AI extraction
→ Review
→ Correct
→ Save
→ Reuse

Do not treat generated content as approved business truth until a person has reviewed it.

This is particularly important for:

- Business rules.
- Approval logic.
- Security.
- Technical architecture.
- Integration behavior.
- Regulatory requirements.
- High-risk impact conclusions.

---

# 11. Knowledge Graph

The Knowledge Graph visually represents relationships in the repository.

It can show entities such as:

- Applications
- Modules
- Screens
- Functionalities
- Technical components
- Requirements

The graph supports:

- All / Functional / Technical presets.
- Application filtering.
- Node-type filtering.
- Hierarchy links.
- Search.
- Node selection.
- Neighbor highlighting.
- Zoom.
- Re-layout.
- Automatic spacing.
- Manual spacing.
- PNG export.

## Why it matters

A document may say:

"Supplier onboarding uses Salesforce, MuleSoft and Oracle EBS."

The graph can make the relationship navigable:

Salesforce screen
→ onboarding functionality
→ middleware
→ Oracle API
→ procedure
→ supplier table

This is valuable for impact analysis, architecture discovery, onboarding and dependency analysis.

---

# 12. Projects & Delivery

Applications describe the existing enterprise landscape.

Projects describe change to that landscape.

A project can contain:

- Name
- Description
- Status
- Priority
- Owner
- Sponsor
- Target date
- Linked applications
- Linked modules
- Linked functionalities
- Notes

The Project Workspace contains:

1. Overview
2. Meeting Notes
3. Extracted Requirements
4. Impact Analysis
5. Future-State Flow
6. Deliverables

This is the main change-delivery workflow.

---

# 13. Project setup

Create a project and establish context before using AI.

A useful project should link the affected:

- Applications.
- Modules.
- Functionalities.

For example, instead of a vague project called "Supplier enhancement", use a name such as:

"Supplier onboarding tax-validation enhancement — Salesforce to Oracle EBS"

Then link the supplier onboarding functionality and the relevant technical/application records.

The more accurately the project is connected to the repository, the more useful the downstream AI capabilities become.

---

# 14. Meeting Notes and discovery

Projects can capture meetings and workshops.

A meeting can contain:

- Title
- Date
- Attendees
- Transcript
- Summary
- Key points
- Decisions
- Action items
- Open questions
- Processing status
- AI model used

The source can be pasted or uploaded.

## Recommended workflow

1. Create the project.
2. Create a meeting.
3. Paste or upload the transcript.
4. Process it with Gemini.
5. Review the summary.
6. Review decisions.
7. Review action items.
8. Review open questions.
9. Review requirement suggestions.

This turns unstructured workshop evidence into structured project information.

---

# 15. AI requirement extraction

Gemini can extract candidate:

- Functional requirements.
- Non-functional requirements.
- Integration requirements.
- Reporting requirements.
- Business rules.
- Epics.
- Features.
- User stories.

A requirement can contain:

- Title
- Description
- Acceptance criteria
- Priority
- Parent relationship
- Functionality mapping
- Source

AI-generated requirements are intended to be reviewed rather than silently treated as approved scope.

Recommended flow:

Transcript
→ AI suggestions
→ BA review
→ Accept/reject
→ Commit to backlog
→ Refine
→ Approve

---

# 16. Requirements

Requirements are the bridge between business discovery and delivery.

Supported kinds include:

- Functional
- Non-functional
- Reporting
- Integration
- Epic
- Feature
- User story
- Business rule

A requirement can contain:

- Title
- Description
- Acceptance criteria
- Status
- Parent
- Linked functionalities
- Source
- Priority

Approval states include:

- Draft
- In review
- Approved
- Rejected

## Requirement quality standard

A strong requirement should be:

- Specific.
- Testable.
- Traceable.
- Grounded in evidence.
- Mapped to the affected functionality where possible.
- Supported by acceptance criteria.

---

# 17. Impact Analysis

Impact analysis is designed to answer:

> What might this change affect?

The current impact model covers:

### Functional impact

- Screens
- Processes

### Technical impact

- Technical components

### Integration risks

- Upstream systems
- Downstream systems
- Risk
- Severity
- Mitigation

### Gap analysis

- Missing approval steps.
- Regression risks.
- Missing requirements.
- Missing test coverage.
- Unaddressed dependencies.

It can also report:

- Overall risk.
- Confidence.
- Knowledge coverage.
- Overlapping projects.
- Recommended actions.

## Important principle

Impact analysis is only as reliable as the documented knowledge.

If an integration or technical component is absent from the repository, the AI cannot reliably discover it.

Knowledge coverage should therefore be treated as part of the impact-analysis result.

---

# 18. Future-State Process Flow

The Project Flow tab uses Gemini to propose a future-state process.

The AI receives:

- Project information.
- Requirements.
- Existing documented flows.
- Applications.
- Modules.
- Screens.
- Functionalities.

It generates Mermaid flowchart content.

The result can contain:

- Future-state steps.
- System handoffs.
- Changed/new steps.
- Assumptions.
- Change summary.

The generated flow is stored as a project artifact and rendered in the UI.

## Freshness

The product can detect when application or requirement data changed after a flow was generated.

When that happens, the UI warns that the flow should be regenerated before it is used for analysis or design.

This is important because generated artifacts can become stale.

---

# 19. Deliverables and readiness

The Deliverables area provides a readiness checklist before formal FRD generation.

The current checks include:

- At least one meeting processed.
- Requirements exist.
- Requirement suggestions have been reviewed.
- Requirements are mapped to functionalities.
- Requirements are approved.
- Impact assessment has been generated.

This encourages:

Evidence
→ Requirements
→ Review
→ Mapping
→ Approval
→ Impact
→ Deliverables

rather than immediately writing a document after the first workshop.

---

# 20. Project exports

Current project-level exports include:

- Requirements backlog CSV.
- Requirements backlog Markdown.
- Impact assessment Markdown.
- Meeting minutes Markdown.

These provide lightweight ways to move project information into other tools or organizational documents.

---

# 21. Document Studio and templates

Document Studio writes BRDs, functional designs (FDD/FRD) and technical designs (TDD). It keeps versions, collects approvals and downloads Word and Markdown.

Every document follows a template. Until you add your own, the Application DNA formats are used.

## Use your own template

1. Open **Templates** and choose **Upload a template**. Use a Word file (.docx or .dotx) for documents and sign-off pages, and an Excel file (.xlsx) for test cases. The limit is 5 MB.
2. Choose who uses it: the whole organisation, one team or one application.
3. Check what fills each section. The first guess comes from the headings. A section can be filled from your records, written by AI, kept as your own text, or left empty to complete by hand. For tables, choose what fills each column.
4. Choose **Download sample** to see it with a real project. No AI is used for this.
5. Choose **Publish**. If your role may not publish at that level, the button says **Send for approval**.

You can also choose **Start from our format** and change the sections in the app, with no file.

## What is kept from a Word file

The cover page, styles, fonts, colours, logo, header, footer, page setup, heading numbers and the look of your tables are kept. The text under each heading is replaced.

Some things are not carried over: text boxes, pictures, footnotes and comments inside sections. The app tells you when a file has any of these. Files with macros, files with a password and older .doc files are refused, with an explanation.

If the file has a table of contents, Word offers to update it when you open the document. Choose Yes.

Headings need a Heading style in Word. Without one, the app guesses from bold and numbered lines and asks you to check.

## Names that fill themselves in

Write any of these on the cover, in the header or footer, or in your own text: `{{project}}`, `{{document}}`, `{{version}}`, `{{status}}`, `{{date}}`, `{{owner}}`, `{{sponsor}}`, `{{team}}`, `{{application}}`. In a Word file, `[Project Name]` and `<Project Name>` work too. Anything the app does not know is left as it is.

## Which template is used

The most specific one: the application's, then the team's, then the organisation's, then the Application DNA format. If a project covers two applications that each have their own, the app asks. You can always pick another for one document. The Templates page shows what each project gets.

Several templates can be published for the same place. The newest one is used, unless someone chooses **Use by default** on another.

## Changing a template

Edits stay a draft beside the version in use until you publish them. Documents already written keep the version they were written with, and the Studio says when a newer one exists.

## Who can publish

Admins set this under **Templates > Publishing rules**, for each level: any editor, approvers and admins, or admins only. Everyone else sends theirs for approval. In a shared workspace the server checks the rules too.

## Teams

Admins add teams under **Templates > Teams**. Each project belongs to one team, or none.

## Test cases in Excel

On **Testing**, choose **Download Excel** to get a project's test cases in your own workbook, or **Bring in test cases** to add the ones you already have. Columns the app has no field for, such as Preconditions or Test Data, are kept with each test case, and the AI fills them when it writes new ones. Both one row per test case and one row per step are supported. Rows below the column titles are replaced in the download.

## Sign-off page

In Document Studio, **Sign-off page** downloads a separate Word page with the approvers, decisions and dates recorded so far. Signature columns are left empty for people to sign.

---

# 22. How document generation works

Studio does not simply ask Gemini to write a generic FRD or TDD.

The generation prompt includes project context such as:

- Project name.
- Project description.
- Requirements.
- Acceptance criteria.
- Generated stories.
- Linked applications.
- Current/future process information.
- The sections and instructions of the template in use.

The generation rules instruct Gemini to:

- Use supplied facts.
- Write "not documented" where evidence is absent.
- Avoid inventing existing applications, APIs or components.
- Mark proposed design as "(Proposed)".
- Preserve the template headings.
- Include trace identifiers where appropriate.

This is an important product principle:

> The desired behavior is grounded generation, not imaginative architecture generation.

---

# 23. User stories

Studio can generate delivery stories from project requirements.

A story contains:

- Title.
- As-a statement.
- I-want statement.
- So-that statement.
- Acceptance criteria.
- Business rules.
- Priority.
- Status.
- Requirement links.

This allows the organization to distinguish between:

"What the business requires"

and:

"How the delivery team expresses the work."

Generated stories should still be reviewed before implementation.

---

# 24. Document versioning

Delivery documents have a version history.

When a document is regenerated or saved, earlier content can be preserved as a document version.

This provides a historical trail for the document lifecycle.

### Current implementation boundary

The reviewed Studio implementation provides version history, but it is not yet a full visual Word-style diff and restore experience.

Therefore the current capability should be described as version history, not as full document comparison.

---

# 25. Approval model

The delivery data model defines the following approval matrix:

1. Business Analyst
2. Business Owner
3. Application Owner
4. Technical Architect
5. Project Sponsor

Approval records capture:

- Document.
- Version.
- Role.
- Approver name.
- Decision.
- Comment.
- Timestamp.

A document counts as approved only when every role you require has approved that version. Choose the required roles in the Studio, under Approval. One rejection sends it back to draft.

In a team workspace, only approvers and admins can approve or reject, and the server enforces this. The role a reviewer signs as is their own statement, so agree who signs for what.

---

# 26. Requirements Traceability Matrix

The RTM connects delivery artifacts.

The intended chain is:

Requirement
→ User Story
→ Design Component
→ Document
→ Test Case
→ Defect

The Testing area provides an RTM view that relates:

- Requirements.
- User stories.
- Technical components.
- Test cases.
- Defects.

It provides filters including:

- All.
- Unmapped.
- Failing tests.

The Studio also provides RTM export.

## Why this matters

A requirement should not disappear once the FRD is written.

It should remain traceable into design and quality activities.

---

# 27. Testing & Quality

The Testing & Quality module contains:

1. Test Cases.
2. RTM.
3. Defects.

## AI Test Case Generator

A user selects a requirement and a test level:

- Unit
- SIT
- Regression
- UAT

The AI uses:

- Requirement title.
- Requirement description.
- User story.
- Acceptance criteria.

The generated test contains:

- Scenario.
- Steps.
- Expected result.
- Priority.
- Status.

The AI is instructed not to invent business rules.

New tests begin in a not-run state.

## Test execution

Test status can be updated to:

- Not Run.
- Pass.
- Failed.
- Blocked.

Actual results can be captured.

---

# 28. Defect management

Defects can contain:

- Title.
- Description.
- Severity.
- Priority.
- Status.
- Assignee.
- Requirement.
- Test case.
- Technical components.
- Screenshots.

Statuses include:

- Open.
- In progress.
- Resolved.
- Closed.

This allows defects to be connected back to requirements, tests and technical components.

---

# 29. Assistant

The Assistant answers questions about your records and drafts work. It never changes anything by itself: each change it suggests has an Approve and a Reject button.

- **Specialists.** With "Best fit" it picks an analyst, tester, developer or delivery lead from your question. You can choose one yourself, or write your own with your own instructions and permissions.
- **Sources.** Numbers in the answer link to the records it used. A source that does not exist is dropped.
- **Delivery pack.** Ask it to prepare a delivery pack for a project. It produces one document with the impact, missing tests, contradicting rules, risks and required sign-off. Approve it to save it under the project's Deliverables, where it downloads as Word.
- **Pictures and screens.** Paste a screenshot, or share your screen. While sharing, one picture goes with each question you send and nothing in between.
- **Memory.** Say "remember that..." and it keeps the note. You can delete each note.

Your question, the picture and the records it looks up go to your AI provider. Press Ctrl/Cmd + J to open it from anywhere.

## Alerts

Alerts are found by checking your records in the browser, without AI: contradicting rules, approved requirements with no test, open severe defects, failed runs, documents behind their requirements, code that changed since it was documented, and more. "Compare with AI" looks for contradictions that need reading rather than matching.

## Time saved

Time the same kind of work by hand and with the app. The page compares the medians and says when there are too few timings to rely on.

## Connections

- **GitHub** works now. Link components to files. When a file changes, the component appears in Alerts until someone confirms the documentation is still right. Builds can be recorded against a project. It only reads.
- **Jira, Azure DevOps, ServiceNow, Confluence, SharePoint and Teams** need the connector gateway and each tool's keys. See `gateway/README.md`.

## Team

A shared workspace needs a Supabase project. See `backend/README.md` for setup, roles, and what happens when two people change the same record.

---

# 30. Settings

Settings currently provides:

- AI Configuration.
- Workspace.
- Sample enterprise data.
- Data Management.

## AI Configuration

Users can:

- Save a Gemini API key.
- Reveal/hide it.
- Remove it.
- Test the API connection.
- Load models available to the key.
- Select a default model.
- Configure fallback models.
- Configure models per AI feature.

Feature-specific routing is available for areas such as:

- Transcript processing.
- Impact assessment.
- FRD generation.
- TDD generation.
- Test generation.
- Defect analysis.
- Assistant.
- Application ingestion.
- Screen extraction.
- Requirement import.
- Project process flow.
- Knowledge graph flow.

## Fallback models

A comma-separated list of fallback model IDs can be configured.

When the primary model returns a supported model-not-found or server-side failure, the service can attempt fallback models.

The successful model can be reported to the user.

---

# 31. API key and privacy model

Each AI provider key (Gemini, Claude, OpenAI-compatible) is kept in an encrypted vault in the browser. It is never stored as plain text and is never part of the source code or the build.

- **Passphrase mode (default, recommended):** the key is encrypted with AES-256-GCM using a key derived from your passphrase (PBKDF2-SHA256, 600,000 iterations). The passphrase is never stored; you enter it once per browser session.
- **Device mode:** the key is encrypted with a non-extractable key held by the browser and unlocks automatically. This protects against someone copying the stored data, but not against code running inside the page, so the app ships with a Content-Security-Policy that only allows its own bundled scripts.
- **Server proxy (Gemini only, optional):** a small Cloudflare Worker (`proxy/`) holds the key so it never reaches the browser. The proxy requires an access token, answers only the listed origin, allows only the Gemini calls the app makes, and should be given a rate limit. The token itself is stored encrypted in the browser vault.

Requests go directly from the browser to the provider you choose. For an OpenAI-compatible service the app asks you to confirm the host before your key is sent to a new address.

Users should still:

- Use an appropriately restricted key with a spending limit.
- Avoid putting unrelated production secrets into the repository.
- Understand that browser-local storage is not the same as an enterprise secret vault.
- Treat anything you upload or paste as content that is sent to the AI provider you selected.

## Backup behavior

The database export excludes API keys by default.

If you choose to include them, they are encrypted in the file with a backup passphrase you enter at export time (AES-256-GCM, PBKDF2-SHA256). Without the passphrase the keys cannot be read. The passphrase is needed again to restore them. Backups made by older versions may hold keys as plain text; delete those files after restoring.

When restoring, the app checks the file before replacing local data: it limits the file size, removes unsafe object keys, and requires every record to have a valid identifier. Only restore backups you made yourself or trust.

---

# 32. Sample enterprise data

Sample data is opt-in.

The current sample landscape is a realistic procure-to-pay scenario containing examples such as:

- Oracle E-Business Suite.
- Salesforce.
- SAP.
- A custom procurement portal.
- Supplier maintenance.
- Supplier APIs.
- PL/SQL packages and procedures.
- Tables and views.
- Middleware.
- Queue.
- Jobs.
- Infrastructure.

The sample data is useful for learning:

- Application documentation.
- Knowledge graph behavior.
- Impact analysis.
- Assistant.
- Technical relationship modeling.
- Requirement and testing flows.

Use it for exploration, not as organizational truth.

---

# 33. Backup and restore

Application DNA provides database export/import.

Export creates a JSON backup of local data.

Restore replaces local data with the contents of the backup.

## Recommended practice

Back up before:

- Clearing browser data.
- Moving to another browser profile.
- Major application changes.
- Large imports.
- Deleting important applications or projects.

## Restore warning

Restore is a replacement operation.

The current UI warns that current local data will be overwritten.

Always create a fresh backup before restoring an older file.

---

# 34. Recommended BA operating model

## Phase 1 — Establish application knowledge

1. Create the application.
2. Capture ownership and criticality.
3. Add modules.
4. Add screens.
5. Add functionalities.
6. Add technical components where known.
7. Add screenshots and evidence.
8. Use AI capture to accelerate population.
9. Review and correct AI output.

## Phase 2 — Create the project

1. Create project.
2. Set owner and sponsor.
3. Set priority and status.
4. Link applications.
5. Link modules/functionality.
6. Record assumptions, risks and dependencies.

## Phase 3 — Discovery

1. Create meeting.
2. Paste/upload transcript.
3. Process with Gemini.
4. Review summary.
5. Review decisions and actions.
6. Review requirement suggestions.

## Phase 4 — Requirement baseline

1. Accept/reject suggestions.
2. Refine titles.
3. Add descriptions.
4. Add acceptance criteria.
5. Set priorities.
6. Link functionality.
7. Approve requirements.

## Phase 5 — Impact

Generate impact analysis and review:

- Screens.
- Processes.
- Technical components.
- Integrations.
- Risks.
- Gaps.
- Regression concerns.
- Recommendations.

## Phase 6 — Future state

Generate the future-state flow.

Review system handoffs, changed steps, assumptions and business sequence.

Regenerate when important requirements or application knowledge changes.

## Phase 7 — Stories

Generate stories and review:

- As a.
- I want.
- So that.
- Acceptance criteria.
- Business rules.
- Priority.

## Phase 8 — FRD/TDD

1. Select project.
2. Select FRD or TDD.
3. Generate stories if necessary.
4. Generate document.
5. Review every section.
6. Edit.
7. Save a version.
8. Submit for approval.
9. Record approval.
10. Download Markdown.

## Phase 9 — Testing

1. Select approved requirements.
2. Generate test cases.
3. Review edge cases.
4. Execute tests.
5. Record actual results.
6. Create/link defects.

## Phase 10 — Traceability

Regularly review:

- Requirements without stories.
- Requirements without design links.
- Requirements without tests.
- Failing tests.
- Defects linked to requirements.

---

# 35. How to get better AI results

AI quality depends on repository quality.

### Weak input

"We need supplier changes."

### Better input

"Procurement users create suppliers in Salesforce. The request is sent through MuleSoft to Oracle EBS. Oracle validates Tax ID and writes the supplier master record. The enhancement should prevent duplicate Tax IDs before submission and display the Oracle validation message to the requester."

The second example gives the AI:

- Actor.
- Application.
- Integration.
- Validation.
- Target system.
- Data object.
- Desired change.

### Best practice

Use AI for:

- Structuring.
- Summarization.
- Drafting.
- Relationship discovery.
- Candidate gap identification.
- Test generation.
- Document generation.

Use humans for:

- Business truth.
- Scope.
- Architecture decisions.
- Security decisions.
- Final requirements.
- Approval.
- Regulatory interpretation.

---

# 36. The meaning of "not documented"

The product intentionally encourages AI to say "not documented" when evidence is absent.

This is a quality feature.

For example:

"Authentication mechanism: not documented"

is safer and more useful than:

"Authentication mechanism: OAuth 2.0"

when OAuth 2.0 is not actually documented.

This principle should be preserved in all downstream documents.

---

# 37. Information quality rules

## Rule 1 — One canonical application record

Do not create duplicates for the same system merely because multiple teams use it.

## Rule 2 — Use consistent names

Choose canonical business and technical names.

## Rule 3 — Link important entities

Prefer:

Screen → Functionality → Technical Component

and:

Requirement → Functionality

and:

Requirement → Test

## Rule 4 — Preserve evidence

Meeting transcripts and source material provide context for why requirements exist.

## Rule 5 — Review AI output

AI accelerates documentation; it does not replace governance.

## Rule 6 — Separate fact from proposal

Existing APIs and components are facts if documented.

A newly suggested API is a proposed design.

Do not mix them.

## Rule 7 — Regenerate stale artifacts

When requirements or application knowledge change, review and regenerate downstream AI artifacts where necessary.

---

# 38. Example: legacy application change impact

Suppose supplier validation must change.

### Traditional approach

A BA might:

1. Search old FRDs.
2. Find screenshots.
3. Interview an SME.
4. Search technical documents.
5. Ask the integration team.
6. Find database dependencies.
7. Build an impact spreadsheet.
8. Write a new requirements document.
9. Build tests separately.

### Application DNA approach

A BA can:

1. Open the supplier functionality.
2. Follow screen relationships.
3. Explore technical components.
4. Use the Knowledge Graph.
5. Create/link a project.
6. Add the requirement.
7. Generate impact analysis.
8. Generate future-state flow.
9. Generate stories.
10. Generate FRD/TDD.
11. Generate tests.
12. Review RTM.

The value does not come from AI magically knowing the application.

The value comes from maintaining a reusable, connected knowledge base that both people and AI can consume.

---

# 39. Example: onboarding a new BA

A new BA can start with:

- Application overview.
- Module catalogue.
- Screen catalogue.
- Functionality descriptions.
- Technical relationships.
- Knowledge Graph.
- Project requirements.
- Impact analysis.
- Existing FRD/TDD.
- Assistant.

Instead of reconstructing the application from scratch through interviews, the BA starts with the organization's documented baseline.

---

# 40. Example: modernization

Application DNA can establish a baseline before modernization.

Capture:

- Applications.
- Modules.
- Screens.
- Business functionalities.
- APIs.
- Tables.
- Procedures.
- Jobs.
- Queues.
- Middleware.
- Dependencies.

Then analyze:

- Critical functionality.
- Legacy components.
- Integration dependencies.
- Regression scope.
- Missing knowledge.
- Candidate modernization areas.

This can turn modernization discovery into a structured knowledge exercise.

---

# 41. Example: regression planning

If a technical component changes, the repository can help identify connected:

Technical component
→ Functionality
→ Screen
→ Requirement
→ Test

This gives QA a more focused starting point for regression planning.

The current RTM and knowledge relationships are particularly useful for this purpose.

---

# 42. What Application DNA is not

Based on the reviewed implementation, it should not be positioned as:

### Not a replacement for Jira

It has requirements, tests and defects, but it does not provide the complete enterprise issue-management capabilities of Jira.

### Not a full CMDB

It can document applications and technical components but is not a full infrastructure configuration-management platform.

### Not a source-code repository

Technical definitions can be stored, but Git remains the appropriate source-code system.

### Not a fully collaborative SaaS product

One person can use it alone in a browser, or a small team can share a workspace. It does not show other people's cursors or merge two edits to the same record.

### Not an autonomous architecture authority

Generated TDD/architecture content must be reviewed by qualified technical owners.

### Not an automatic truth engine

AI output depends on source evidence and repository quality.

---

# 43. Current implementation boundaries

Say these openly to stakeholders.

- **Data stays in one browser until you set up a team workspace.** Export a backup regularly.
- **The company tool connections have been tested against stand-ins, not real accounts.** Press Test for each tool after adding its keys.
- **Tickets do not sync by themselves.** You bring them in, create them, and refresh their status. Changes to a ticket's text in Jira do not change the requirement.
- **Search is by words, not meaning.** The Assistant can miss a record that uses different words.
- **Rule comparison without AI** finds different numbers for the same rule and opposite wording. Subtler contradictions need "Compare with AI", and a person to judge.
- **AI output needs review.** It can be wrong even when it cites a record.
- **Keys** are encrypted in the browser. That is not the same as a company secret store. For company use, keep the AI key on the gateway.
- **AI cost** is worked out from the prices you enter, and is an estimate.

---

# 44. Governance model

A serious organizational implementation should define ownership.

### Application Owner

Owns:

- Application metadata.
- Criticality.
- Business ownership.
- Application truth.

### Business Analyst

Owns:

- Functional knowledge.
- Requirements.
- Process documentation.
- Screen/functionality relationships.
- Requirement quality.

### Technical Architect / Technical Owner

Owns:

- Technical components.
- APIs.
- Integrations.
- Data relationships.
- Architecture truth.

### QA Lead

Owns:

- Test coverage.
- Test execution.
- Defect relationships.

### Delivery Manager

Owns:

- Project lifecycle.
- Readiness.
- Deliverable governance.

---

# 45. Knowledge maturity model

An organization can measure its Application DNA maturity as follows.

## Level 0 — Empty

Only application names exist.

## Level 1 — Inventory

Applications have ownership, domain, stack and criticality.

## Level 2 — Functional knowledge

Modules, screens and functionalities are documented.

## Level 3 — Connected knowledge

Technical components, integrations, dependencies and requirements are linked.

## Level 4 — Delivery intelligence

Projects, requirements, impact, flows, stories, FRDs/TDDs and tests are connected.

## Level 5 — Institutional intelligence

The repository is continuously maintained and used for:

- Onboarding.
- Impact analysis.
- Change planning.
- Regression planning.
- Architecture analysis.
- Assistant.
- Cross-project reuse.

The greatest value begins when relationships are maintained, not merely when records are created.

---

# 46. First-day setup

For a new workspace:

1. Open Settings.
2. Add a Gemini API key.
3. Test the connection.
4. Review available models.
5. Choose the default model and optional fallbacks.
6. Load sample data if learning the product.
7. Create a real application if starting actual work.
8. Capture one representative module, screen and functionality.
9. Try AI Application Capture.
10. Open the Knowledge Graph.
11. Create a small project.
12. Add one meeting transcript.
13. Review extracted requirements.
14. Generate an impact assessment.
15. Generate a future-state flow.
16. Open Document Studio.
17. Generate an FRD.
18. Generate a test case.
19. Open RTM.
20. Ask the Assistant a question about the application.

This demonstrates most of the product lifecycle with a small amount of data.

---

# 47. Practical BA tips

### Start small

Document one important application and one important business process first.

### Relationships matter more than volume

A connected 50-record repository can be more useful than an unconnected 500-record repository.

### Use screenshots strategically

Screenshots are valuable evidence for UI structure and terminology.

### Add business explanation

AI can interpret a screenshot better when the BA also explains what the screen does.

### Preserve uncertainty

Unknown is better than guessed.

### Use the Assistant to find gaps

Ask questions such as:

"What is not documented about this functionality?"

Then validate the answer.

### Regenerate stale AI artifacts

Do not continue using an old flow or design document without considering source changes.

### Back up regularly

Browser-local data makes backup part of operational discipline.

---

# 48. A useful mental model

Think of Application DNA as five layers.

## Layer 1 — Enterprise inventory

What systems exist?

Applications.

## Layer 2 — Application behavior

What do the systems do?

Modules, screens and functionalities.

## Layer 3 — Technical DNA

How do they do it?

Components, APIs, tables, procedures, jobs, queues, middleware and infrastructure.

## Layer 4 — Change intelligence

What are we changing?

Projects, meetings, requirements, impact, flows and stories.

## Layer 5 — Delivery intelligence

How do we implement and prove the change?

FRDs, TDDs, RTM, tests and defects.

The Assistant and AI work across these layers.

The Knowledge Graph visualizes the relationships.

---

# 49. Product value chain

The intended value chain is:

Application knowledge
→ Project change
→ Evidence
→ Requirements
→ Impact
→ Future state
→ Stories
→ FRD/TDD
→ Testing
→ Defects
→ Traceability
→ Reusable organizational knowledge

The product becomes more valuable every time a new project reuses existing application knowledge instead of recreating it.

---

# 50. Suggested success metrics

Organizations adopting Application DNA can measure:

## Knowledge coverage

- Percentage of critical applications documented.
- Percentage of important screens documented.
- Percentage of major functionalities documented.
- Percentage of important technical components documented.

## Requirement quality

- Requirements with acceptance criteria.
- Requirements mapped to functionality.
- Requirements approved.
- AI suggestions reviewed.

## Delivery efficiency

- Time to first FRD draft.
- Time to first impact assessment.
- Time to first future-state flow.
- Time spent on manual document assembly.

## Quality

- Requirements with tests.
- Requirements with passing tests.
- Unmapped requirements.
- Defects linked to requirements/tests.

## Knowledge reuse

- Assistant questions answered from documented knowledge.
- Projects reusing existing application records.
- Documents generated from existing repository context.

---

# 51. Final product definition

Application DNA is best understood as an:

> AI-assisted enterprise application memory and delivery system.

Its value comes from connecting information that is normally fragmented:

Applications
+ Business Processes
+ Screens
+ Functionalities
+ Technical Components
+ Requirements
+ Projects
+ Designs
+ Tests
+ Defects

Once these relationships exist, downstream work becomes easier:

- Discovery becomes faster.
- Impact analysis becomes more systematic.
- New BAs onboard faster.
- Requirements become more traceable.
- FRDs/TDDs become easier to produce.
- Testing becomes more connected to requirements.
- Technical dependencies become easier to understand.
- AI becomes more useful because it has organizational context.

The product should therefore be evaluated not only by how much documentation it can generate, but by how much reusable organizational knowledge it creates and how many downstream activities can reliably consume that knowledge.

---

# Appendix A — Current repository concepts

## Application Knowledge Repository

- Application
- Module
- Screen
- Screen media
- Functionality
- Technical component

## Project and Delivery Management

- Project
- Meeting
- Requirement
- Requirement candidate
- Artifact
- Delivery document
- Delivery document version
- Delivery approval
- Organization template
- Delivery story
- Requirement trace
- Test case
- Defect

A useful conceptual distinction is:

**Application knowledge describes the existing world.**

**Project knowledge describes change to that world.**

---

# Appendix B — AI feature map

| AI capability | Purpose | Main context |
|---|---|---|
| Application ingestion | Turn application evidence into structured knowledge | Application + existing entities + supplied text/files |
| Screen extraction | Identify visible controls and screen clues | Screenshots/documents |
| Transcript processing | Produce meeting notes and requirement suggestions | Meeting transcript |
| Requirement import | Extract project requirements | Uploaded source + application context |
| Impact assessment | Identify functional, technical, integration and gap impacts | Requirements + application knowledge |
| Project flow | Generate future-state process | Requirements + current flows + application knowledge |
| FRD generation | Produce functional design draft | Project + requirements + stories + process + template |
| TDD generation | Produce technical design draft | Project + requirements + stories + process + template |
| Test generation | Produce test scenarios | Requirement + story + acceptance criteria |
| Assistant | Answer repository questions | Local repository records |

---

# Appendix C — Product direction

The current repository provides a strong foundation for further capabilities such as:

- Better search for the Assistant.
- Graph-aware retrieval.
- Full sequential approval orchestration.
- Visual document diff and restore.
- Stronger design-component traceability.
- Richer integration modeling.
- Secure enterprise key management.
- Additional document/export formats.
- Deeper test and defect intelligence.
- Additional evidence ingestion.
- Centralized collaboration and storage.

These are product evolution opportunities and should not be represented as current functionality until implemented.

---

# Conclusion

Application DNA is not simply a document generator.

It is a connected knowledge system designed to make enterprise application understanding reusable.

The central operating principle is:

**Capture once → structure → connect → validate → reuse → maintain.**

AI accelerates capture and reuse.

The Knowledge Graph makes relationships visible.

Projects make knowledge actionable.

Document Studio turns knowledge into delivery artifacts.

Testing and RTM connect requirements to quality.

The Assistant turns the repository into a natural-language interface.

Humans remain responsible for truth, governance, approval and decisions.

That combination is what makes Application DNA potentially useful as an organizational memory layer for business analysis, application change and delivery.
