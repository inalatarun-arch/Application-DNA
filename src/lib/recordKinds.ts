/** Plain names for the kinds of record people see in history and sharing messages. */
export const RECORD_KIND: Record<string, string> = {
  applications: 'Application', modules: 'Module', screens: 'Screen', screenMedia: 'Screen image', functionalities: 'Functionality',
  technicalComponents: 'Component', projects: 'Project', requirements: 'Requirement', artifacts: 'Saved analysis', testCases: 'Test case',
  defects: 'Defect', meetings: 'Meeting', candidates: 'Suggestion', deliveryDocuments: 'Document', deliveryDocumentVersions: 'Document version',
  deliveryApprovals: 'Approval', organizationTemplates: 'Template', deliveryStories: 'Story', requirementTraces: 'Trace link',
  agents: 'Specialist', externalLinks: 'Ticket link', codeLinks: 'Code link', testRuns: 'Test run', teams: 'Team', templateFiles: 'Template file', workspaceRules: 'Publishing rules',
};
export const kindOf = (table: string) => RECORD_KIND[table] ?? table;
