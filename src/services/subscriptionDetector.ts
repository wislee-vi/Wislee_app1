import type { AccountPlansSnapshot, DetectedAiPlan } from '../types/studio';

interface GmailMessageRef {
  id: string;
  threadId?: string;
}

interface GmailHeader {
  name: string;
  value: string;
}

interface GmailMessageMeta {
  id: string;
  internalDate?: string;
  snippet?: string;
  payload?: {
    headers?: GmailHeader[];
  };
}

interface ParsedEmail {
  id: string;
  timestampMs: number;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  combined: string;
}

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

function getHeader(headers: GmailHeader[] | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  return headers.find((h) => h.name.toLowerCase() === target)?.value || '';
}

async function gmailFetch<T>(accessToken: string, pathAndQuery: string): Promise<T> {
  const res = await fetch(`${GMAIL_API_BASE}${pathAndQuery}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const detail = errBody.error?.message || `Gmail API error (${res.status})`;
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Gmail permission required: ${detail}`);
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

async function searchGmailEmails(
  accessToken: string,
  query: string,
  maxResults = 12
): Promise<ParsedEmail[]> {
  const listRes = await gmailFetch<{ messages?: GmailMessageRef[] }>(
    accessToken,
    `/messages?maxResults=${maxResults}&q=${encodeURIComponent(query)}`
  );

  const refs = listRes.messages || [];
  if (refs.length === 0) return [];

  const details = await Promise.all(
    refs.slice(0, maxResults).map((ref) =>
      gmailFetch<GmailMessageMeta>(
        accessToken,
        `/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`
      ).catch(() => null)
    )
  );

  return details
    .filter((m): m is GmailMessageMeta => Boolean(m))
    .map((m) => {
      const subject = getHeader(m.payload?.headers, 'Subject');
      const from = getHeader(m.payload?.headers, 'From');
      const date = getHeader(m.payload?.headers, 'Date');
      const snippet = m.snippet || '';
      const timestampMs = Number(m.internalDate) || Date.parse(date) || 0;
      return {
        id: m.id,
        timestampMs,
        subject,
        from,
        date,
        snippet,
        combined: `${subject} ${from} ${snippet}`.toLowerCase(),
      };
    })
    .sort((a, b) => b.timestampMs - a.timestampMs);
}

const CANCELLED_REGEX =
  /\b(cancel(?:ed|led|lation)?|subscription (?:has )?ended|expired|no longer active|turned off auto[- ]?renew|membership ended)\b/i;

const ACTIVE_BILLING_REGEX =
  /\b(receipt|invoice|order|payment|renewed|welcome to|subscribed|subscription|plan|billing|thank you for|upgrade|active|confirmed)\b/i;

function classifyGeminiEmails(emails: ParsedEmail[]): DetectedAiPlan {
  for (const email of emails) {
    const text = email.combined;

    // Ignore purely promotional/marketing emails that lack subscription/billing indicators unless they state a direct welcome/upgrade
    const isRelevantSender =
      text.includes('google') || text.includes('gemini') || text.includes('google one');
    if (!isRelevantSender) continue;

    const isCancellation = CANCELLED_REGEX.test(text);
    const hasBillingSignal = ACTIVE_BILLING_REGEX.test(text);

    if (/\bgoogle\s*ai\s*ultra\b|\bgemini\s*ultra\b/i.test(text) && (hasBillingSignal || isCancellation)) {
      return isCancellation
        ? {
            provider: 'gemini',
            planName: 'Gemini Free (AI Ultra Ended)',
            shortLabel: 'Free (Ended)',
            status: 'cancelled',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          }
        : {
            provider: 'gemini',
            planName: 'Google AI Ultra',
            shortLabel: 'AI Ultra',
            status: 'active',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          };
    }

    if (
      /\bgoogle\s*ai\s*pro\b|\bgoogle\s*one\s*ai\s*premium\b|\bgemini\s*advanced\b|\bgemini\s*pro\b|\bai\s*premium\s*\(2\s*tb\)/i.test(
        text
      ) &&
      (hasBillingSignal || isCancellation)
    ) {
      const matchedName = /\bgoogle\s*ai\s*pro\b/i.test(text)
        ? 'Google AI Pro'
        : /\bgemini\s*advanced\b|\bai\s*premium\b/i.test(text)
          ? 'Google One AI Premium (Gemini Pro)'
          : 'Gemini Pro';

      return isCancellation
        ? {
            provider: 'gemini',
            planName: `Gemini Free (${matchedName} Ended)`,
            shortLabel: 'Free (Ended)',
            status: 'cancelled',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          }
        : {
            provider: 'gemini',
            planName: matchedName,
            shortLabel: 'AI Pro',
            status: 'active',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          };
    }

    if (/\bgoogle\s*workspace\b.*\bgemini\b|\bgemini\s*(?:for|business|enterprise)\s*google\s*workspace\b/i.test(text) && hasBillingSignal) {
      return {
        provider: 'gemini',
        planName: 'Gemini for Workspace',
        shortLabel: 'Workspace',
        status: isCancellation ? 'cancelled' : 'active',
        emailSubject: email.subject,
        emailDate: email.date,
        emailFrom: email.from,
        snippet: email.snippet,
      };
    }
  }

  // Secondary check: standard Google One storage plan (non-AI tier)
  const googleOneEmail = emails.find(
    (e) => /\bgoogle\s*one\b/i.test(e.combined) && ACTIVE_BILLING_REGEX.test(e.combined)
  );
  if (googleOneEmail) {
    return {
      provider: 'gemini',
      planName: 'Google One (Gemini Free)',
      shortLabel: 'Free (G1)',
      status: 'free',
      emailSubject: googleOneEmail.subject,
      emailDate: googleOneEmail.date,
      emailFrom: googleOneEmail.from,
      snippet: googleOneEmail.snippet,
    };
  }

  return {
    provider: 'gemini',
    planName: 'Gemini Free (No Paid Receipt)',
    shortLabel: 'Free',
    status: 'free',
  };
}

function classifyChatGptEmails(emails: ParsedEmail[]): DetectedAiPlan {
  for (const email of emails) {
    const text = email.combined;
    const isOpenAiSender = text.includes('openai') || text.includes('chatgpt');
    if (!isOpenAiSender) continue;

    const isCancellation = CANCELLED_REGEX.test(text);
    const hasBillingSignal = ACTIVE_BILLING_REGEX.test(text);

    if (/\bchatgpt\s*pro\b/i.test(text) && (hasBillingSignal || isCancellation)) {
      return isCancellation
        ? {
            provider: 'chatgpt',
            planName: 'ChatGPT Free (Pro Ended)',
            shortLabel: 'Free (Ended)',
            status: 'cancelled',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          }
        : {
            provider: 'chatgpt',
            planName: 'ChatGPT Pro',
            shortLabel: 'Pro',
            status: 'active',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          };
    }

    if (/\bchatgpt\s*(?:team|business|enterprise)\b/i.test(text) && (hasBillingSignal || isCancellation)) {
      const label = /\benterprise\b/i.test(text)
        ? 'Enterprise'
        : /\bbusiness\b/i.test(text)
          ? 'Business'
          : 'Team';
      return {
        provider: 'chatgpt',
        planName: isCancellation ? `ChatGPT Free (${label} Ended)` : `ChatGPT ${label}`,
        shortLabel: isCancellation ? 'Free (Ended)' : label,
        status: isCancellation ? 'cancelled' : 'active',
        emailSubject: email.subject,
        emailDate: email.date,
        emailFrom: email.from,
        snippet: email.snippet,
      };
    }

    if (/\bchatgpt\s*plus\b/i.test(text) && (hasBillingSignal || isCancellation)) {
      return isCancellation
        ? {
            provider: 'chatgpt',
            planName: 'ChatGPT Free (Plus Ended)',
            shortLabel: 'Free (Ended)',
            status: 'cancelled',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          }
        : {
            provider: 'chatgpt',
            planName: 'ChatGPT Plus',
            shortLabel: 'Plus',
            status: 'active',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          };
    }

    if (/\bchatgpt\s*go\b/i.test(text) && (hasBillingSignal || isCancellation)) {
      return isCancellation
        ? {
            provider: 'chatgpt',
            planName: 'ChatGPT Free (Go Ended)',
            shortLabel: 'Free (Ended)',
            status: 'cancelled',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          }
        : {
            provider: 'chatgpt',
            planName: 'ChatGPT Go',
            shortLabel: 'Go',
            status: 'active',
            emailSubject: email.subject,
            emailDate: email.date,
            emailFrom: email.from,
            snippet: email.snippet,
          };
    }

    // Generic OpenAI subscription receipt (e.g. "$20.00" from OpenAI / Stripe)
    if (
      (text.includes('receipt from openai') || text.includes('invoice from openai')) &&
      !text.includes('api')
    ) {
      const inferredPlus = /\$20\b|₹1,999|₹1999/i.test(text);
      const inferredPro = /\$200\b/i.test(text);
      const planName = inferredPro ? 'ChatGPT Pro' : inferredPlus ? 'ChatGPT Plus' : 'ChatGPT Paid Plan';
      const shortLabel = inferredPro ? 'Pro' : inferredPlus ? 'Plus' : 'Paid';
      return {
        provider: 'chatgpt',
        planName,
        shortLabel,
        status: 'active',
        emailSubject: email.subject,
        emailDate: email.date,
        emailFrom: email.from,
        snippet: email.snippet,
      };
    }
  }

  // Check if OpenAI API billing exists even without a ChatGPT Plus/Pro plan
  const apiEmail = emails.find(
    (e) => /\bopenai\b/i.test(e.combined) && /\bapi\b/i.test(e.combined) && ACTIVE_BILLING_REGEX.test(e.combined)
  );
  if (apiEmail) {
    return {
      provider: 'chatgpt',
      planName: 'ChatGPT Free (OpenAI API)',
      shortLabel: 'Free · API',
      status: 'free',
      emailSubject: apiEmail.subject,
      emailDate: apiEmail.date,
      emailFrom: apiEmail.from,
      snippet: apiEmail.snippet,
    };
  }

  return {
    provider: 'chatgpt',
    planName: 'ChatGPT Free (No Paid Receipt)',
    shortLabel: 'Free',
    status: 'free',
  };
}

export async function detectSubscriptionsFromGmail(
  accessToken: string,
  fallbackEmail?: string | null
): Promise<AccountPlansSnapshot> {
  const [profile, geminiEmails, chatgptEmails] = await Promise.all([
    gmailFetch<{ emailAddress?: string }>(accessToken, '/profile').catch(() => ({
      emailAddress: fallbackEmail || '',
    })),
    searchGmailEmails(
      accessToken,
      '("Google AI Pro" OR "Google AI Ultra" OR "Google One" OR "AI Premium" OR "Gemini Advanced" OR "Gemini Pro") (receipt OR order OR subscription OR billing OR plan OR welcome OR renewed OR canceled OR cancelled OR payment)',
      12
    ),
    searchGmailEmails(
      accessToken,
      '(OpenAI OR ChatGPT) (receipt OR invoice OR subscription OR billing OR "ChatGPT Plus" OR "ChatGPT Pro" OR "ChatGPT Go" OR "ChatGPT Team" OR payment OR renewed OR canceled OR cancelled)',
      12
    ),
  ]);

  return {
    gmailAddress: profile.emailAddress || fallbackEmail || 'Connected Gmail',
    checkedAt: new Date().toISOString(),
    gemini: classifyGeminiEmails(geminiEmails),
    chatgpt: classifyChatGptEmails(chatgptEmails),
  };
}
