import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function createGeminiClient(apiKey: string): GoogleGenAI {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new Error('Gemini API 키가 입력되지 않았습니다.');
  }
  return new GoogleGenAI({ apiKey: trimmed });
}

/**
 * Extracts text output from an Interactions API response object.
 * Prefers `interaction.output_text`, with fallback scanning of `steps`.
 */
export function extractInteractionOutputText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') {
    return '';
  }

  const record = interaction as Record<string, unknown>;
  if (typeof record.output_text === 'string' && record.output_text.trim().length > 0) {
    return record.output_text.trim();
  }

  const steps = Array.isArray(record.steps) ? record.steps : [];
  const textChunks: string[] = [];
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as Record<string, unknown>;
    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const part of s.content) {
        if (
          part &&
          typeof part === 'object' &&
          (part as Record<string, unknown>).type === 'text' &&
          typeof (part as Record<string, unknown>).text === 'string'
        ) {
          textChunks.push((part as Record<string, unknown>).text as string);
        }
      }
    }
  }

  return textChunks.join('\n').trim();
}

/**
 * Extracts Python code execution trace (code + stdout) from Interaction steps for transparent verification display.
 */
export function extractCodeExecutionLog(interaction: unknown): string | undefined {
  if (!interaction || typeof interaction !== 'object') return undefined;
  const record = interaction as Record<string, unknown>;
  const steps = Array.isArray(record.steps) ? record.steps : [];
  const logs: string[] = [];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as Record<string, unknown>;
    if (s.type === 'code_execution_call') {
      const args = s.arguments as Record<string, unknown> | undefined;
      const code = typeof args?.code === 'string' ? args.code : '';
      if (code) {
        logs.push(`# Python CSP Code\n${code.slice(0, 1200)}${code.length > 1200 ? '\n# ...(생략)' : ''}`);
      }
    } else if (s.type === 'code_execution_result') {
      const result = typeof s.result === 'string' ? s.result : JSON.stringify(s.result ?? '');
      if (result) {
        logs.push(`# Execution Output\n${result.slice(0, 800)}`);
      }
    }
  }

  return logs.length > 0 ? logs.join('\n\n') : undefined;
}

/**
 * Parses a JSON string that might be wrapped in markdown code fences.
 */
export function parseJsonLenient(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonStr = fencedMatch ? fencedMatch[1].trim() : trimmed;
  return JSON.parse(jsonStr);
}
