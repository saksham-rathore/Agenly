export type ProviderKind = 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'groq' | 'deepseek' | 'ollama' | 'custom';

export type ToolCall = { id: string; name: string; arguments: Record<string, unknown> };
export type Message = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
};
export type ToolDefinition = { name: string; description: string; parameters: Record<string, unknown> };
export type ModelResult = {
  content: string;
  toolCalls: ToolCall[];
  inputTokens: number;
  outputTokens: number;
  rateLimit?: Record<string, string>;
};
export type InvokeRequest = {
  model: string;
  messages: Message[];
  tools: ToolDefinition[];
  maxOutputTokens: number;
  signal: AbortSignal;
  onDelta: (text: string) => Promise<void>;
};
export interface ProviderAdapter {
  invoke(request: InvokeRequest): Promise<ModelResult>;
  models(): Promise<string[]>;
}
