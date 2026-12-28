const DIGIT_WORDS = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",

  "शून्य": "0",
  "जीरो": "0",
  "एक": "1",
  "दो": "2",
  "तीन": "3",
  "चार": "4",
  "पाँच": "5",
  "पांच": "5",
  "छह": "6",
  "सात": "7",
  "आठ": "8",
  "नौ": "9",

  ek: "1",
  teen: "3",
  chaar: "4",
  paanch: "5",
  che: "6",
  saat: "7",
  aath: "8",
  nau: "9",
};

export function normalizeDigits(value) {
  return String(value ?? "").replace(
    /[०-९]/g,
    digit => String(digit.charCodeAt(0) - 0x0966)
  );
}

export function extractSpokenDigits(value) {
  const cleaned = normalizeDigits(value)
    .toLowerCase()
    .replace(/[.,!?।:;]+/g, " ")
    .trim();

  const tokens = cleaned
    .split(/[\s-]+/)
    .filter(Boolean);

  if (!tokens.length) return null;

  let digits = "";

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      digits += token;
      continue;
    }

    if (
      Object.prototype.hasOwnProperty.call(
        DIGIT_WORDS,
        token
      )
    ) {
      digits += DIGIT_WORDS[token];
      continue;
    }

    // Never guess unclear digits.

    return null;
  }

  return digits;
}

export function normalizeOrderId(
  value,
  allowBareNumber = false
) {
  let text = normalizeDigits(value)
    .toLowerCase()
    .trim()
    .replace(/[–—]/g, "-")
    .replace(/[.!?।]+$/g, "")
    .trim();

  text = text.replace(
    /^(?:my\s+)?order\s*(?:id|number)?\s*(?:is\s+)?[:\-]?\s*/i,
    ""
  );

  text = text.replace(
    /^(?:मेरा\s+)?ऑर्डर\s*(?:आईडी|नंबर)?\s*/,
    ""
  );

  text = text.replace(
    /\s+(?:hai|है)$/i,
    ""
  );

  const fullPrefix =
    /^(?:o[\s.]*r[\s.]*d)(?=\s|[-:\d]|$)/i;

  const partialPrefix =
    /^(?:r[\s.]*d)(?=\s|[-:\d]|$)/i;

  if (fullPrefix.test(text)) {
    text = text.replace(fullPrefix, "");

  } else if (
    allowBareNumber &&
    partialPrefix.test(text)
  ) {
    text = text.replace(partialPrefix, "");

  } else if (!allowBareNumber) {
    return null;
  }

  text = text
    .replace(
      /^\s*(?:dash|hyphen|डैश)\s*/i,
      ""
    )
    .replace(/^[\s:-]+/, "");

  const digits = extractSpokenDigits(text);

  if (!digits || !/^\d{3}$/.test(digits)) {
    return null;
  }

  return `ORD-${digits}`;
}

export function normalizePhoneLast4(value) {
  let text = normalizeDigits(value)
    .toLowerCase()
    .trim();

  text = text.replace(
    /^(?:my\s+)?(?:last\s+(?:four|4)\s+digits|phone\s+digits|phone\s+number|digits)\s*(?:are|is)?\s*[:\-]?\s*/i,
    ""
  );

  text = text.replace(
    /^(?:it\s+is|it's|they\s+are)\s+/i,
    ""
  );

  text = text.replace(
    /^(?:मेरे\s+)?(?:फोन\s+के\s+)?(?:आखिरी|अंतिम)\s+चार\s+(?:अंक|डिजिट)\s*/,
    ""
  );

  text = text.replace(
    /\s+(?:hai|hain|है|हैं)[.!?।]*$/i,
    ""
  );

  const digits = extractSpokenDigits(text);

  if (!digits || !/^\d{4}$/.test(digits)) {
    return null;
  }

  return digits;
}

export function normalizeConfirmation(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[.,!?।]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isYes(value) {
  const text = normalizeConfirmation(value);

  return new Set([
    "yes",
    "yes please",
    "yes cancel it",
    "yes cancel my order",
    "yes cancel the order",
    "confirm",
    "i confirm",
    "please cancel it",
    "cancel it",
    "haan",
    "han",
    "ji haan",
    "haan cancel kar do",
    "हाँ",
    "हां",
    "जी हाँ",
    "जी हां",
    "हाँ कैंसल कर दो",
    "हां कैंसल कर दो",
    "हाँ cancel कर दो",
    "हां cancel कर दो",
    "हाँ कैंसल कर दीजिए",
    "हाँ रद्द कर दीजिए",
  ]).has(text);
}

export function isNo(value) {
  const text = normalizeConfirmation(value);

  return /^(no|no thanks|no thank you|no please|don't cancel|do not cancel|never mind|nevermind|stop|leave it|nahi|nahin|नहीं|नही|मत करो|कैंसल मत करो|रद्द मत करो)$/.test(
    text
  );
}

// Retained for compatibility with callHistory.js.

export function getCredentialContext(history = []) {
  const lastAssistant = [...history]
    .reverse()
    .find(entry => entry.role === "assistant");

  const text = String(
    lastAssistant?.content || ""
  ).toLowerCase();

  const asksQuestion =
    /[?？]|please|provide|share|tell|repeat|बताइ|दीजिए|बताएं|कृपया/.test(
      text
    );

  if (!asksQuestion) {
    return {
      expectsOrder: false,
      expectsPhone: false,
    };
  }

  return {
    expectsOrder:
      /order\s*(?:id|number)|ऑर्डर\s*(?:आईडी|नंबर)|order\s*आईडी/.test(
        text
      ),

    expectsPhone:
      /last\s*(?:four|4)|phone\s*digits|phone\s*number|चार\s*अंक|चार\s*डिजिट|फोन\s*नंबर|phone\s*के/.test(
        text
      ),
  };
}

export function normalizeCustomerMessage(
  message,
  history = []
) {
  const original = String(message ?? "").trim();

  const context = getCredentialContext(history);

  if (context.expectsOrder) {
    const orderId = normalizeOrderId(
      original,
      true
    );

    if (orderId) return orderId;
  }

  if (context.expectsPhone) {
    const phone = normalizePhoneLast4(original);

    if (phone) return phone;
  }

  return original;
}

export function normalizeConversationHistory(
  history = []
) {
  const normalized = [];

  for (const entry of history) {
    normalized.push({
      ...entry,

      content:
        entry.role === "user"
          ? normalizeCustomerMessage(
              entry.content,
              normalized
            )
          : entry.content,
    });
  }

  return normalized;
}