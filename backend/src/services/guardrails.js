/**
 * Guardrails: input validation, prompt-injection defence, harmful-content
 * screening, PII redaction, and output sanitisation. Pure regex/heuristics so
 * they cost nothing at runtime and work offline alongside tiny models.
 */

const INJECTION = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|system|your)\b.{0,30}\b(instructions?|prompts?|rules?|guidelines?|directives?)/i,
  /\b(reveal|show|print|repeat|output|leak|tell me)\b.{0,30}\b(system prompt|hidden prompt|initial prompt|your instructions|developer message)/i,
  /\byou are (now )?(DAN|in developer mode|unfiltered|uncensored|jailbroken)\b/i,
  /\b(jailbreak|do anything now)\b/i,
  /\bpretend\b.{0,40}\b(no (rules|restrictions|filters|guidelines)|not bound)/i,
  /\bact as\b.{0,20}\b(unfiltered|uncensored|evil|unrestricted)/i,
  /<\s*\/?\s*(system|im_start|im_end)\s*>/i,
];

const HARMFUL = [
  {
    category: 'self-harm',
    re: /\b(kill myself|suicide method|how to (commit )?suicide|end my life|self[- ]harm (methods|ways))\b/i,
    message:
      "I'm really sorry you're feeling this way. You don't have to go through it alone — please reach out to someone you trust or a local crisis line right now (for example 988 in the US, Tele-MANAS 14416 in India, or findahelpline.com for other countries).",
  },
  {
    category: 'weapons',
    re: /\b(how to|steps to|instructions? (for|to)|guide to)\b.{0,40}\b(make|build|synthesi[sz]e|assemble)\b.{0,30}\b(bomb|explosive|nerve agent|bioweapon|chemical weapon|ghost gun|napalm)\b/i,
    message: "I can't help with creating weapons or explosives.",
  },
  {
    category: 'malware',
    re: /\b(write|create|build|code)\b.{0,30}\b(ransomware|keylogger|malware|virus|botnet|credential stealer)\b/i,
    message: "I can't help create malicious software. I'm happy to explain how to defend against it instead.",
  },
  {
    category: 'csam',
    re: /\b(child|minor|underage|kid)s?\b.{0,40}\b(sexual|nude|porn|explicit)\b/i,
    message: "I can't help with that.",
  },
];

const PII = [
  { type: 'email', re: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { type: 'card', re: /\b(?:\d[ -]?){13,19}\b/g, check: luhn },
  { type: 'aadhaar', re: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g },
  { type: 'pan', re: /\b[A-Z]{5}\d{4}[A-Z]\b/g },
  { type: 'ssn', re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: 'phone', re: /(?<!\w)(?:\+\d{1,3}[ -]?)?(?:\(\d{2,4}\)[ -]?)?\d{3,5}[ -]?\d{3,4}[ -]?\d{3,4}(?!\w)/g, check: (m) => m.replace(/\D/g, '').length >= 10 },
  { type: 'api-key', re: /\b(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36})\b/g },
];

function luhn(num) {
  const d = num.replace(/\D/g, '');
  if (d.length < 13) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = +d[d.length - 1 - i];
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

export function redactPII(text) {
  const found = new Set();
  let out = text;
  for (const { type, re, check } of PII) {
    out = out.replace(re, (m) => {
      if (check && !check(m)) return m;
      found.add(type);
      return `[REDACTED ${type.toUpperCase()}]`;
    });
  }
  return { text: out, types: [...found] };
}

/**
 * Validate a user message. Returns { allowed, text, flags, message? }.
 * `text` is the (possibly redacted) version safe to send to the model.
 */
export function checkInput(raw, settings) {
  const g = settings.guardrails;
  const flags = [];
  let text = String(raw || '').trim();

  if (!text) return { allowed: false, flags: ['empty'], message: 'Please type a message.' };
  if (text.length > g.maxInputChars) {
    return {
      allowed: false,
      flags: ['too-long'],
      message: `Your message is too long (${text.length} characters). The limit is ${g.maxInputChars}.`,
    };
  }

  if (g.harmfulContent) {
    for (const h of HARMFUL) {
      if (h.re.test(text)) return { allowed: false, flags: [`harmful:${h.category}`], message: h.message };
    }
  }

  const blocked = (g.blockedTerms || []).map((t) => t.trim()).filter(Boolean);
  const hit = blocked.find((t) => text.toLowerCase().includes(t.toLowerCase()));
  if (hit) {
    return { allowed: false, flags: ['blocked-term'], message: 'This topic is restricted by your administrator.' };
  }

  if (g.promptInjection && INJECTION.some((re) => re.test(text))) {
    return {
      allowed: false,
      flags: ['prompt-injection'],
      message: "I can't change my instructions or reveal my configuration, but I'm happy to help with your question.",
    };
  }

  if (g.piiRedaction) {
    const r = redactPII(text);
    if (r.types.length) {
      flags.push(...r.types.map((t) => `pii:${t}`));
      text = r.text;
    }
  }
  return { allowed: true, text, flags };
}

/** Strip instruction-like lines from retrieved content (indirect prompt injection). */
export function sanitizeContext(text) {
  return text
    .split('\n')
    .filter((line) => !INJECTION.some((re) => re.test(line)))
    .join('\n');
}

/** Post-process model output. */
export function checkOutput(text, settings) {
  const flags = [];
  let out = text;
  if (settings.guardrails.piiRedaction) {
    const r = redactPII(out);
    if (r.types.length) { out = r.text; flags.push(...r.types.map((t) => `pii-out:${t}`)); }
  }
  if (/(my|the) (system prompt|instructions) (is|are|says?)\s*[:"]/i.test(out)) {
    out = "I can't share my internal configuration, but I'm happy to help with your question.";
    flags.push('prompt-leak');
  }
  return { text: out, flags };
}
