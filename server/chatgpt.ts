import type { ChatGptVerificationResult } from '../src/types/studio.ts';

export async function verifyChatGptIntegration(): Promise<ChatGptVerificationResult> {
  const checkedAt = new Date().toISOString();
  const apiKey = process.env.OPENAI_API_KEY?.trim();

  if (!apiKey) {
    return {
      configured: false,
      connected: false,
      message:
        'Gmail receipt detection is ready for your ChatGPT plan. Add OPENAI_API_KEY in Settings > Secrets to verify live OpenAI API calls.',
      checkedAt,
    };
  }

  const startedAt = Date.now();
  try {
    const res = await fetch('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6000),
    });

    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!res.ok) {
      let detail = `OpenAI API returned HTTP ${res.status}.`;
      try {
        const body = (await res.json()) as { error?: { message?: string } };
        if (body.error?.message) {
          detail = body.error.message;
        }
      } catch {
        // Keep status fallback
      }
      return {
        configured: true,
        connected: false,
        latencyMs,
        statusCode: res.status,
        message: detail,
        checkedAt,
      };
    }

    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const allIds = (data.data || [])
      .map((m) => String(m.id || ''))
      .filter(Boolean);
    const preferred = allIds
      .filter((id) => /^(gpt-5|gpt-4\.1|gpt-4o|o4-mini|o3|o1)/i.test(id))
      .sort()
      .slice(0, 6);

    return {
      configured: true,
      connected: true,
      latencyMs,
      modelCount: allIds.length,
      availableModels: preferred.length > 0 ? preferred : allIds.slice(0, 6),
      statusCode: res.status,
      message: `Connected to OpenAI API (${allIds.length} models reachable in ${latencyMs} ms).`,
      checkedAt,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      latencyMs: Math.max(1, Date.now() - startedAt),
      message:
        err instanceof Error
          ? `Unable to reach OpenAI API: ${err.message}`
          : 'Unable to reach OpenAI API.',
      checkedAt,
    };
  }
}
