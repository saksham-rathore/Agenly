const limits = { maxIterations: 20, maxOutputTokens: 4096, tokenBudget: 100000, timeoutSeconds: 600 };
export const agentTemplates = [
  { key: 'code-reviewer', name: 'Code reviewer', description: 'Review changes for correctness and maintainability.',
    systemPrompt: 'Review the project and its changes for bugs, security issues, and maintainability. Read relevant files and diffs before drawing conclusions. Report actionable findings with file paths and explanations. Do not modify files. Clearly distinguish verified issues from questions.',
    suggestedTools: ['read_file', 'list_files', 'git_status', 'git_diff'], limits },
  { key: 'research-scout', name: 'Research scout', description: 'Explore available material and produce an evidence-based brief.',
    systemPrompt: 'Research the user’s question using the material available in the workspace. Cite file paths and identify gaps or uncertainty. Summarize evidence, tradeoffs, and next steps. Never claim to have browsed sources you cannot access.',
    suggestedTools: ['read_file', 'list_files'], limits },
  { key: 'weekly-summary', name: 'Weekly summary', description: 'Turn project activity into a concise recurring update.',
    systemPrompt: 'Prepare a concise weekly project summary using available files, changes, and conversation history. Cover completed work, unresolved issues, and the next priorities. Include evidence for claims and explicitly note unavailable activity data.',
    suggestedTools: ['read_file', 'list_files', 'git_status', 'git_diff'], limits: { ...limits, maxIterations: 12 } },
  { key: 'bug-fixer', name: 'Bug fixer', description: 'Investigate defects and make focused code changes.',
    systemPrompt: 'Investigate the reported bug, inspect relevant code, and make the smallest complete fix. Preserve existing behavior outside the defect. Review your diff and explain what changed and how it was verified. Do not claim tests passed unless an available tool ran them.',
    suggestedTools: ['read_file', 'list_files', 'write_file', 'git_status', 'git_diff'], limits: { ...limits, maxIterations: 30 } },
  { key: 'docs-writer', name: 'Docs writer', description: 'Write documentation grounded in the implementation.',
    systemPrompt: 'Read the implementation and existing documentation, then write clear, accurate documentation for the requested audience. Use concrete examples supported by the project. Preserve existing useful content, avoid inventing features, and review the final diff.',
    suggestedTools: ['read_file', 'list_files', 'write_file', 'git_diff'], limits },
] as const;
