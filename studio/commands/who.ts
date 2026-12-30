// Who started a command. This is for the log only: nobody may do more or less because of a name.
import type { Who } from '../project/events.ts';

/** On the command line. Copilot first: its editor may have been started out of a terminal of the other assistant. CLAUDECODE alone says nothing, it can also be set in a terminal where the person types. */
export function whoFromEnv(env: NodeJS.ProcessEnv): Who {
  if (env.COPILOT_CLI || env.COPILOT_AGENT_SESSION_ID || env.AI_AGENT?.startsWith('github_copilot')) return 'copilot';
  if (env.CLAUDE_CODE_CHILD_SESSION || env.AI_AGENT?.startsWith('claude-code')) return 'claude-code';
  return env.AI_AGENT ? 'assistant' : 'you';
}

/** From the name that a program gives when it uses the tools. Never 'you': a person does not start a tool. */
export const whoFromClient = (name = ''): Who => (name === 'claude-code' ? 'claude-code' : /^(copilot|vscode|visual studio code|github)/i.test(name) ? 'copilot' : 'assistant');
