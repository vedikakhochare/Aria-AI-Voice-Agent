// ==========================================
// ARIA STRUCTURED SPEECH NORMALIZATION
// ==========================================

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
};

// ==========================================
// NORMALIZE DEVANAGARI DIGITS
// ==========================================

export function normalizeDigits(value) {
  return String(value ?? "").replace(
    /[०-९]/g,
    (digit) =>
      String(digit.charCodeAt(0) - 0x0966)
  );
}

// ==========================================
// CONVERT SPOKEN DIGITS
// ==========================================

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

    // Do not guess unknown or ambiguous words.

    return null;
  }

  return digits;
}

// ==========================================
// NORMALIZE ORDER ID
// ==========================================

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

  // Remove common introductory phrases.

  text = text.replace(
    /^(?:my\s+)?order\s*(?:id|number)?\s*(?:is\s+)?[:\-]?\s*/i,
    ""
  );

  // Recognize common Deepgram variations:
  // ORD, O R D, RD, ORD dash.

  const prefix =
    /^(?:o[\s.]*r[\s.]*d|r[\s.]*d)(?=\s|[-:\d]|$)/i;

  const hasPrefix = prefix.test(text);

  if (hasPrefix) {
    text = text
      .replace(prefix, "")
      .replace(/^\s*(?:dash|hyphen)\s*/i, "")
      .replace(/^[\s:-]+/, "");
  } else if (!allowBareNumber) {
    return null;
  }

  const digits = extractSpokenDigits(text);

  if (!digits || !/^\d{3}$/.test(digits)) {
    return null;
  }

  return `ORD-${digits}`;
}

// ==========================================
// NORMALIZE PHONE VERIFICATION DIGITS
// ==========================================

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

  const digits = extractSpokenDigits(text);

  if (!digits || !/^\d{4}$/.test(digits)) {
    return null;
  }

  return digits;
}

// ==========================================
// DETECT EXPECTED CREDENTIAL
// ==========================================

export function getCredentialContext(history = []) {
  const lastAssistant = [...history]
    .reverse()
    .find((entry) => entry.role === "assistant");

  const text = String(
    lastAssistant?.content || ""
  ).toLowerCase();

  const asksQuestion =
    /[?？]|please|provide|share|tell|repeat|बताइ|दीजिए|बताएं|बता सकते|साझा|कृपया/.test(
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
      /order\s*(?:id|number)|ऑर्डर\s*(?:आईडी|नंबर|संख्या)|order\s*आईडी/.test(
        text
      ),

    expectsPhone:
      /last\s*(?:four|4)|phone\s*digits|phone\s*number|चार\s*अंक|चार\s*डिजिट|फोन\s*नंबर|phone\s*के/.test(
        text
      ),
  };
}

// ==========================================
// NORMALIZE CURRENT CUSTOMER MESSAGE
// ==========================================

export function normalizeCustomerMessage(
  message,
  history = []
) {
  const original = String(message ?? "").trim();

  const context =
    getCredentialContext(history);

  // Only repair credentials when the assistant
  // is collecting order verification details.

  if (
    !context.expectsOrder &&
    !context.expectsPhone
  ) {
    return original;
  }

  // Try order ID normalization.

  if (context.expectsOrder) {
    const orderId = normalizeOrderId(
      original,
      true
    );

    if (orderId) {
      return orderId;
    }
  }

  // Try phone digit normalization.

  if (context.expectsPhone) {
    const phoneLast4 =
      normalizePhoneLast4(original);

    if (phoneLast4) {
      return phoneLast4;
    }
  }

  // Preserve ordinary conversation and
  // ambiguous credentials without guessing.

  return original;
}

// ==========================================
// NORMALIZE CONVERSATION HISTORY
// ==========================================

export function normalizeConversationHistory(
  history = []
) {
  const normalized = [];

  for (const entry of history) {
    if (entry.role === "user") {
      normalized.push({
        ...entry,

        content: normalizeCustomerMessage(
          entry.content,
          normalized
        ),
      });
    } else {
      normalized.push({
        ...entry,
      });
    }
  }

  return normalized;
}