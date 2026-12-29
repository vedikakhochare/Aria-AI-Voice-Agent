const DIGIT_WORDS = {
  zero: "0",
  oh: "0",
  o: "0",
  nought: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",

  shunya: "0",
  sunya: "0",
  ek: "1",
  do: "2",
  teen: "3",
  tin: "3",
  char: "4",
  chaar: "4",
  paanch: "5",
  panch: "5",
  che: "6",
  chhe: "6",
  chhah: "6",
  saat: "7",
  sat: "7",
  aath: "8",
  ath: "8",
  nau: "9",

  "शून्य": "0",
  "जीरो": "0",
  "ज़ीरो": "0",
  "सिफर": "0",
  "एक": "1",
  "दो": "2",
  "तीन": "3",
  "चार": "4",
  "पाँच": "5",
  "पांच": "5",
  "छह": "6",
  "छः": "6",
  "सात": "7",
  "आठ": "8",
  "नौ": "9",
};

const NUMBER_WORDS = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

// ==========================================
// BASIC TEXT NORMALIZATION
// ==========================================

export function normalizeDigits(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u0966-\u096F]/g, digit =>
      String(digit.charCodeAt(0) - 0x0966)
    );
}

function cleanText(value) {
  return normalizeDigits(value)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\\/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanCredentialText(value) {
  return cleanText(value)
    .replace(/[.,!?।:;()[\]{}"“”]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(
    object,
    key
  );
}

// ==========================================
// SPOKEN DIGIT EXTRACTION
// ==========================================

export function extractSpokenDigits(value) {
  const text = cleanCredentialText(value);

  const tokens = text
    .split(/[\s-]+/)
    .filter(Boolean);

  if (!tokens.length) return null;

  let digits = "";

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      digits += token;
      continue;
    }

    if (hasOwn(DIGIT_WORDS, token)) {
      digits += DIGIT_WORDS[token];
      continue;
    }

    // Reject unexpected words instead of
    // silently guessing customer credentials.

    return null;
  }

  return digits || null;
}

// ==========================================
// ENGLISH CARDINAL NUMBER PARSING
// ==========================================

function parseCardinalNumber(value) {
  const text = cleanCredentialText(value);

  const tokens = text
    .split(/[\s-]+/)
    .filter(Boolean);

  if (!tokens.length) return null;

  // Support expressions such as:
  // one hundred and three
  // one hundred twenty three
  // nine hundred ninety nine

  const hundredIndex = tokens.indexOf("hundred");

  if (hundredIndex !== 1) {
    return null;
  }

  const hundreds = NUMBER_WORDS[tokens[0]];

  if (
    !Number.isInteger(hundreds) ||
    hundreds < 1 ||
    hundreds > 9
  ) {
    return null;
  }

  let remaining = tokens.slice(2);

  if (remaining[0] === "and") {
    remaining = remaining.slice(1);

    if (!remaining.length) {
      return null;
    }
  }

  let remainder = 0;

  if (remaining.length === 1) {
    if (!hasOwn(NUMBER_WORDS, remaining[0])) {
      return null;
    }

    remainder = NUMBER_WORDS[remaining[0]];

  } else if (remaining.length === 2) {
    const tens = NUMBER_WORDS[remaining[0]];
    const units = NUMBER_WORDS[remaining[1]];

    if (
      !Number.isInteger(tens) ||
      tens < 20 ||
      tens > 90 ||
      tens % 10 !== 0 ||
      !Number.isInteger(units) ||
      units < 1 ||
      units > 9
    ) {
      return null;
    }

    remainder = tens + units;

  } else if (remaining.length > 2) {
    return null;
  }

  const result = hundreds * 100 + remainder;

  return String(result);
}

// ==========================================
// REMOVE CREDENTIAL SENTENCE WRAPPERS
// ==========================================

function stripCredentialWrappers(value) {
  let text = cleanText(value);

  text = text
    .replace(/^[\s,.:;!?।]+/, "")
    .replace(/[\s,.:;!?।]+$/, "")
    .trim();

  // Remove common introductory expressions.

  text = text.replace(
    /^(?:(?:yes|yeah|yep|okay|ok|sure|actually|well|please|haan|हाँ|हां|जी)[,\s]+)+/i,
    ""
  );

  text = text
    .replace(
      /^(?:it\s+is|it's|they\s+are|that\s+is|that's|this\s+is|the\s+number\s+is)\s+/i,
      ""
    )
    .replace(
      /(?:[\s,]+)(?:please|thank\s+you|thanks|hai|hain|है|हैं|जी)[.!?।]*$/i,
      ""
    )
    .trim();

  return text;
}

// ==========================================
// ORDER ID PARSING
// ==========================================

export function parseOrderId(
  value,
  allowBareNumber = false
) {
  let text = stripCredentialWrappers(value);

  if (!text) return null;

  let ambiguous = false;
  let explicitPrefix = false;

  // English order introductions.

  const englishOrderPrefix =
    /^(?:(?:my|the|our)\s+)?order\s*(?:id|number|no\.?|reference|code)?\s*(?:is|would\s+be|was)?\s*[:=-]?\s*/i;

  if (englishOrderPrefix.test(text)) {
    text = text.replace(
      englishOrderPrefix,
      ""
    );

    explicitPrefix = true;
  }

  // Hindi and Hinglish order introductions.

  const hindiOrderPrefix =
    /^(?:(?:मेरा|मेरे|हमारा|mera|mere)\s+)?(?:ऑर्डर|आर्डर|order)\s*(?:का\s+)?(?:आईडी|आइडी|नंबर|नम्बर|संख्या|id|number|no\.?)?\s*(?:है|hai|is)?\s*[:=-]?\s*/i;

  if (hindiOrderPrefix.test(text)) {
    text = text.replace(
      hindiOrderPrefix,
      ""
    );

    explicitPrefix = true;
  }

  text = text
    .replace(
      /^(?:number|id|reference|नंबर|नम्बर|आईडी)\s*(?:is|hai|है)?\s*[:=-]?\s*/i,
      ""
    )
    .replace(
      /^(?:it\s+is|it's)\s+/i,
      ""
    )
    .trim();

  // Recognise ORD, O R D and O.R.D.

  const standardPrefix =
    /^o[\s.-]*r[\s.-]*d(?=\s|[-:\d.]|$)/i;

  const distortedPrefix =
    /^(?:0[\s.-]*r[\s.-]*d|r[\s.-]*d|d)(?=\s|[-:\d.]|$)/i;

  if (standardPrefix.test(text)) {
    text = text.replace(
      standardPrefix,
      ""
    );

    explicitPrefix = true;

  } else if (
    allowBareNumber &&
    distortedPrefix.test(text)
  ) {
    text = text.replace(
      distortedPrefix,
      ""
    );

    explicitPrefix = true;
    ambiguous = true;
  }

  if (!allowBareNumber && !explicitPrefix) {
    return null;
  }

  // Remove separators and spoken hyphens.

  text = text
    .replace(
      /^[\s.:-]+/,
      ""
    )
    .replace(
      /^(?:dash|hyphen|डैश|हाइफन)\s*/i,
      ""
    )
    .replace(
      /^[\s.:-]+/,
      ""
    )
    .replace(
      /\s+(?:hai|है|please|thanks)[.!?।]*$/i,
      ""
    )
    .replace(
      /[.!?।]+$/,
      ""
    )
    .trim();

  if (!text) return null;

  // Deepgram may format a spoken ID
  // such as 103 as 01:03.
  // Such corrections require confirmation.

  const timeMatch = text.match(
    /^0(\d):(\d{2})$/
  );

  if (timeMatch) {
    text = timeMatch[1] + timeMatch[2];
    ambiguous = true;
  }

  let digits = extractSpokenDigits(text);

  // Support natural cardinal expressions.

  if (!digits) {
    digits = parseCardinalNumber(text);
  }

  if (!digits) return null;

  // Handle repeated transcription such as
  // 103103 without silently trusting it.

  if (
    digits.length === 6 &&
    digits.slice(0, 3) === digits.slice(3)
  ) {
    digits = digits.slice(0, 3);
    ambiguous = true;
  }

  // Never remove extra digits or invent
  // missing digits to make an ID valid.

  if (!/^\d{3}$/.test(digits)) {
    return null;
  }

  return {
    orderId: `ORD-${digits}`,
    ambiguous,
  };
}

// ==========================================
// NORMALIZE ORDER ID
// ==========================================

export function normalizeOrderId(
  value,
  allowBareNumber = false
) {
  const parsed = parseOrderId(
    value,
    allowBareNumber
  );

  // Ambiguous credentials must be confirmed
  // through the conversation engine.

  if (!parsed || parsed.ambiguous) {
    return null;
  }

  return parsed.orderId;
}

// ==========================================
// PHONE NUMBER NORMALIZATION
// ==========================================

export function normalizePhoneLast4(value) {
  let text = stripCredentialWrappers(value);

  if (!text) return null;

  // English phone credential introductions.

  text = text.replace(
    /^(?:(?:my|the|registered|my\s+registered)\s+)?(?:last\s+(?:four|4)\s+digits(?:\s+of\s+(?:my|the)\s+(?:registered\s+)?phone\s+number)?|phone\s+digits|phone\s+number|mobile\s+number|last\s+(?:four|4)|digits)\s*(?:are|is|would\s+be)?\s*[:=-]?\s*/i,
    ""
  );

  // Hindi and Hinglish introductions.

  text = text
    .replace(
      /^(?:(?:मेरे|मेरा|mere|mera)\s+)?(?:(?:फोन|फ़ोन|मोबाइल|phone|mobile)\s*(?:नंबर|नम्बर|number)?\s*(?:के|का|ke|ka)?\s*)?(?:आखिरी|आख़िरी|अंतिम|last)\s*(?:चार|four|4)\s*(?:अंक|डिजिट|डिजिट्स|digits)?\s*(?:है|हैं|hai|hain|are|is)?\s*[:=-]?\s*/i,
      ""
    )
    .replace(
      /^(?:it\s+is|it's|they\s+are)\s+/i,
      ""
    )
    .replace(
      /\s+(?:hai|hain|है|हैं|please|thanks)[.!?।]*$/i,
      ""
    )
    .replace(
      /[.!?।]+$/,
      ""
    )
    .trim();

  const digits = extractSpokenDigits(text);

  // Require exactly four digits.
  // Never truncate a longer phone number.

  if (!digits || !/^\d{4}$/.test(digits)) {
    return null;
  }

  return digits;
}

// ==========================================
// CONFIRMATION NORMALIZATION
// ==========================================

export function normalizeConfirmation(value) {
  return cleanText(value)
    .replace(/[.,!?।:;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ==========================================
// EXPLICIT POSITIVE CONFIRMATION
// ==========================================

const YES_RESPONSES = new Set([
  "yes",
  "yes please",
  "yes cancel",
  "yes cancel it",
  "yes cancel my order",
  "yes cancel the order",
  "yes please cancel",
  "yes please cancel it",
  "yes please cancel my order",
  "yes please cancel the order",
  "yes i confirm",
  "yes i confirm cancellation",
  "yes i want to cancel",
  "yes i want to cancel my order",
  "yes go ahead",
  "yes go ahead and cancel it",

  "confirm",
  "confirmed",
  "i confirm",
  "i confirm cancellation",
  "confirm cancellation",
  "i confirm the cancellation",

  "please cancel",
  "please cancel it",
  "please cancel my order",
  "please cancel the order",
  "cancel it",
  "cancel my order",
  "cancel the order",

  "haan",
  "han",
  "haa",
  "ji haan",
  "ji han",
  "haan please",
  "haan cancel kar do",
  "haan cancel kardo",
  "haan cancel kar dijiye",
  "haan order cancel kar do",
  "haan mera order cancel kar do",
  "haan mera order cancel kar dijiye",
  "haan cancel karna hai",

  "हाँ",
  "हां",
  "जी हाँ",
  "जी हां",
  "हाँ जी",
  "हां जी",

  "हाँ कैंसल कर दो",
  "हां कैंसल कर दो",
  "हाँ कैंसिल कर दो",
  "हां कैंसिल कर दो",
  "हाँ cancel कर दो",
  "हां cancel कर दो",

  "हाँ कैंसल कर दीजिए",
  "हां कैंसल कर दीजिए",
  "हाँ कैंसिल कर दीजिए",
  "हाँ cancel कर दीजिए",
  "हाँ रद्द कर दीजिए",

  "हाँ मेरा ऑर्डर कैंसल कर दो",
  "हाँ मेरा ऑर्डर कैंसल कर दीजिए",
  "हां मेरा ऑर्डर कैंसल कर दीजिए",
  "हाँ मेरा ऑर्डर कैंसिल कर दीजिए",
  "हाँ मेरा order cancel कर दो",
  "हाँ मेरा order cancel कर दीजिए",
  "हां मेरा order cancel कर दीजिए",
  "हाँ मेरा ऑर्डर रद्द कर दीजिए",
]);

// ==========================================
// EXPLICIT NEGATIVE CONFIRMATION
// ==========================================

const NO_RESPONSES = new Set([
  "no",
  "no thanks",
  "no thank you",
  "no please",
  "no don't cancel",
  "no do not cancel",
  "no don't cancel it",
  "no don't cancel my order",
  "no do not cancel my order",

  "don't cancel",
  "dont cancel",
  "do not cancel",
  "don't cancel it",
  "dont cancel it",
  "do not cancel it",
  "don't cancel my order",
  "do not cancel my order",
  "don't cancel the order",

  "no keep it",
  "no keep my order",
  "no keep the order",
  "keep it",
  "keep my order",
  "keep the order",
  "please keep my order",
  "never mind",
  "nevermind",
  "stop",
  "leave it",
  "i changed my mind",
  "i don't want to cancel",
  "i do not want to cancel",
  "i don't want to cancel my order",

  "nahi",
  "nahin",
  "nahi please",
  "ji nahi",
  "nahi cancel mat karo",
  "nahi cancel mat karna",
  "cancel mat karo",
  "cancel mat karna",
  "order cancel mat karo",
  "mera order cancel mat karo",

  "नहीं",
  "नही",
  "जी नहीं",
  "नहीं जी",
  "मत करो",
  "मत करना",
  "कैंसल मत करो",
  "कैंसिल मत करो",
  "रद्द मत करो",
  "cancel मत करो",

  "नहीं कैंसल मत करो",
  "नहीं कैंसिल मत करो",
  "नहीं cancel मत करो",
  "नहीं कैंसल मत करना",
  "नहीं कैंसल मत कीजिए",
  "नहीं कैंसल मत करिए",
  "नहीं मेरा ऑर्डर कैंसल मत करो",
  "नहीं मेरा ऑर्डर कैंसल मत कीजिए",
  "नहीं मेरा order cancel मत करो",
  "मेरा ऑर्डर कैंसल मत करो",
  "मेरा ऑर्डर रद्द मत करो",
]);

export function isYes(value) {
  const text = normalizeConfirmation(value);

  return YES_RESPONSES.has(text);
}

export function isNo(value) {
  const text = normalizeConfirmation(value);

  return NO_RESPONSES.has(text);
}

// ==========================================
// AMBIGUOUS CONFIRMATION DETECTION
// ==========================================

export function isAmbiguousConfirmation(value) {
  const text = normalizeConfirmation(value);

  if (!text) return true;

  if (isYes(text) || isNo(text)) {
    return false;
  }

  const ambiguousResponses = new Set([
    "s",
    "y",
    "n",
    "es",
    "ys",
    "yeah",
    "yep",
    "yup",
    "okay",
    "ok",
    "sure",
    "right",
    "correct",
    "fine",
    "hmm",
    "hm",
    "uh",
    "um",
    "to cancel",
    "maybe",
    "i think so",
    "probably",
    "जी",
    "हम्म",
    "ठीक है",
    "अच्छा",
    "शायद",
  ]);

  return (
    ambiguousResponses.has(text) ||
    text.length <= 2
  );
}

// ==========================================
// CONFIRMATION CLASSIFICATION
// ==========================================

export function classifyConfirmation(value) {
  if (isNo(value)) {
    return "no";
  }

  if (isYes(value)) {
    return "yes";
  }

  if (isAmbiguousConfirmation(value)) {
    return "ambiguous";
  }

  return "unknown";
}

// ==========================================
// CONVERSATION CREDENTIAL CONTEXT
// ==========================================

export function getCredentialContext(history = []) {
  const safeHistory = Array.isArray(history)
    ? history
    : [];

  const lastAssistant = [...safeHistory]
    .reverse()
    .find(
      entry => entry?.role === "assistant"
    );

  const text = cleanText(
    lastAssistant?.content || ""
  );

  if (!text) {
    return {
      expectsOrder: false,
      expectsPhone: false,
      expectsConfirmation: false,
      context: "general",
    };
  }

  const asksQuestion =
    /[?？]|please|provide|share|tell|repeat|confirm|say|enter|give|बताइए|दीजिए|बताएं|बताएँ|कृपया|पुष्टि/.test(
      text
    );

  if (!asksQuestion) {
    return {
      expectsOrder: false,
      expectsPhone: false,
      expectsConfirmation: false,
      context: "general",
    };
  }

  // Check confirmation first because
  // confirmation prompts can contain an order ID.

  const expectsConfirmation =
    /please\s+confirm|confirm\s+(?:the\s+)?cancellation|should\s+i\s+cancel|shall\s+i\s+cancel|would\s+you\s+like\s+me\s+to\s+cancel|do\s+you\s+confirm|are\s+you\s+sure|say\s+yes\s+or\s+no|पुष्टि|कैंसल\s+कर\s+दूँ|कैंसल\s+कर\s+दूं|रद्द\s+कर\s+दूँ|cancel\s+कर\s+दूँ/.test(
      text
    );

  if (expectsConfirmation) {
    return {
      expectsOrder: false,
      expectsPhone: false,
      expectsConfirmation: true,
      context: "confirmation",
    };
  }

  const expectsPhone =
    /last\s*(?:four|4)|phone\s*digits|phone\s*number|mobile\s*number|four\s*digits|चार\s*अंक|चार\s*डिजिट|फोन\s*नंबर|फ़ोन\s*नंबर|phone\s*के|मोबाइल\s*नंबर/.test(
      text
    );

  if (expectsPhone) {
    return {
      expectsOrder: false,
      expectsPhone: true,
      expectsConfirmation: false,
      context: "phone",
    };
  }

  const expectsOrder =
    /order\s*(?:id|number|reference|no\.?)|three[\s-]*digits?|three[\s-]*digit|3[\s-]*digits?|ऑर्डर\s*(?:आईडी|नंबर|नम्बर)|आर्डर\s*(?:आईडी|नंबर)|तीन\s*अंक|तीन\s*डिजिट|order\s*आईडी|order\s*के\s*तीन/.test(
      text
    );

  if (expectsOrder) {
    return {
      expectsOrder: true,
      expectsPhone: false,
      expectsConfirmation: false,
      context: "order",
    };
  }

  return {
    expectsOrder: false,
    expectsPhone: false,
    expectsConfirmation: false,
    context: "general",
  };
}

// ==========================================
// RESOLVE EXPLICIT BACKEND CONTEXT
// ==========================================

function resolveCredentialContext(
  history = [],
  explicitContext = null
) {
  // Backend conversation state should take
  // priority over inferred transcript context.

  if (typeof explicitContext === "string") {
    const context = explicitContext
      .toLowerCase()
      .trim();

    if (
      [
        "order",
        "phone",
        "confirmation",
        "general",
      ].includes(context)
    ) {
      return {
        expectsOrder: context === "order",
        expectsPhone: context === "phone",
        expectsConfirmation:
          context === "confirmation",
        context,
      };
    }
  }

  return getCredentialContext(history);
}

// ==========================================
// CUSTOMER MESSAGE NORMALIZATION
// ==========================================

export function normalizeCustomerMessage(
  message,
  history = [],
  explicitContext = null
) {
  const original = String(
    message ?? ""
  ).trim();

  if (!original) return "";

  const context = resolveCredentialContext(
    history,
    explicitContext
  );

  // Preserve confirmation wording so that
  // the conversation engine can distinguish
  // explicit approval from ambiguous speech.

  if (context.expectsConfirmation) {
    return original;
  }

  // Order verification stage.

  if (context.expectsOrder) {
    const parsed = parseOrderId(
      original,
      true
    );

    if (parsed && !parsed.ambiguous) {
      return parsed.orderId;
    }

    // Preserve ambiguous or invalid inputs.
    // The conversation engine decides whether
    // clarification is necessary.

    return original;
  }

  // Phone verification stage.

  if (context.expectsPhone) {
    const phone = normalizePhoneLast4(
      original
    );

    return phone || original;
  }

  // Recognise explicitly labelled order IDs
  // even when the previous assistant message
  // was a human support offer.

  const explicitOrder = parseOrderId(
    original,
    false
  );

  if (
    explicitOrder &&
    !explicitOrder.ambiguous
  ) {
    return explicitOrder.orderId;
  }

  return original;
}

// ==========================================
// CONVERSATION HISTORY NORMALIZATION
// ==========================================

export function normalizeConversationHistory(
  history = []
) {
  if (!Array.isArray(history)) {
    return [];
  }

  const normalized = [];

  for (const entry of history) {
    if (
      !entry ||
      typeof entry !== "object"
    ) {
      continue;
    }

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