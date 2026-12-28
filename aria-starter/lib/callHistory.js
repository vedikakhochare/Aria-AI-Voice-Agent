import {
  normalizePhoneLast4,
  getCredentialContext,
} from "./inputNormalizer";

export const HISTORY_KEY = "aria-call-history-v1";

const MAX_RECORDS = 100;

// ==========================================
// PRIVACY AND TRANSCRIPT REDACTION
// ==========================================

function redactText(value) {
  return String(value || "")
    .replace(/[०-९]/g, digit =>
      String(digit.charCodeAt(0) - 0x0966)
    )
    .replace(
      /(?:\+?\d[\s-]*){4,}/g,
      "[digits redacted]"
    )
    .replace(
      /[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,
      "[email redacted]"
    );
}

function sanitizeTranscript(messages) {
  return messages.map((message, index) => {
    const context = getCredentialContext(
      messages.slice(0, index)
    );

    const containsVerification =
      message.role === "user" &&
      (
        context.expectsPhone ||
        Boolean(normalizePhoneLast4(message.content))
      );

    return {
      role: message.role,
      content: containsVerification
        ? "[Verification response redacted]"
        : redactText(message.content),
      timestamp: message.timestamp || null,
    };
  });
}

// ==========================================
// CUSTOMER INTENT
// ==========================================

function detectIntent(messages, events) {
  const text = messages
    .filter(message => message.role === "user")
    .map(message => message.content)
    .join(" ")
    .toLowerCase();

  if (
    /cancel|cancellation|कैंसल|कैंसिल|रद्द/.test(text) ||
    events.some(event => event.tool === "cancel_order")
  ) {
    return "Order cancellation";
  }

  if (
    /damaged|broken|leaking|damage|टूटा|खराब/.test(text)
  ) {
    return "Damaged product";
  }

  if (/return|refund|रिटर्न|वापस|रिफंड/.test(text)) {
    return "Return or refund";
  }

  if (
    /human|representative|agent|प्रतिनिधि/.test(text)
  ) {
    return "Human support";
  }

  if (
    /track|where is my order|order status|delivery|shipping|डिलीवरी|कब आएगा/.test(text)
  ) {
    return "Order or delivery enquiry";
  }

  if (
    /discount|offer|coupon|छूट/.test(text)
  ) {
    return "Discount enquiry";
  }

  if (
    /product|serum|cream|sunscreen|face wash|प्रोडक्ट/.test(text)
  ) {
    return "Product enquiry";
  }

  if (
    /payment|cod|cash|upi|भुगतान/.test(text)
  ) {
    return "Payment enquiry";
  }

  return text.trim()
    ? "General enquiry"
    : "No customer request";
}

// ==========================================
// CUSTOMER SENTIMENT
// ==========================================

function detectSentiment(messages) {
  const text = messages
    .filter(message => message.role === "user")
    .map(message => message.content)
    .join(" ")
    .toLowerCase();

  if (
    /angry|frustrated|disappointed|terrible|worst|upset|unhappy|गुस्सा|परेशान|नाराज़/.test(text)
  ) {
    return "Negative";
  }

  if (
    /thank you|thanks|great|excellent|happy|धन्यवाद|शुक्रिया/.test(text)
  ) {
    return "Positive";
  }

  return text.trim()
    ? "Neutral"
    : "Unknown";
}

// ==========================================
// RESOLUTION STATUS
// ==========================================

function detectResolution(call) {
  const events = call.events || [];

  if (
    events.some(event =>
      event.success &&
      event.result?.handedOffToHuman
    )
  ) {
    return "Handed off";
  }

  if (call.reason === "error") {
    return "Interrupted";
  }

  if (
    events.some(event =>
      event.success &&
      event.result?.code === "ORDER_CANCELLED"
    )
  ) {
    return "Resolved";
  }

  if (call.session?.pendingCancellation) {
    return "Pending confirmation";
  }

  if (
    !call.messages.some(
      message => message.role === "user"
    )
  ) {
    return "No customer request";
  }

  // A normal response does not automatically
  // prove that the customer's issue was resolved.

  return "Unconfirmed";
}

// ==========================================
// GENERATE FACTUAL CALL SUMMARY
// ==========================================

function generateSummary(record) {
  const parts = [
    `Customer intent: ${record.customer_intent}.`,
  ];

  if (record.customer_verified) {
    parts.push(
      `Order ${record.order_id} was verified.`
    );
  } else {
    parts.push(
      "No verified order was recorded at call end."
    );
  }

  if (record.handed_off_to_human) {
    parts.push(
      "A simulated human support handoff was created."
    );
  }

  if (record.resolution_status === "Resolved") {
    parts.push(
      "Order cancellation was confirmed by the backend."
    );
  }

  if (
    record.resolution_status === "Pending confirmation"
  ) {
    parts.push(
      "The call ended before cancellation confirmation."
    );
  }

  parts.push(
    `Resolution: ${record.resolution_status}.`
  );

  return parts.join(" ");
}

// ==========================================
// BUILD STRUCTURED CALL RECORD
// ==========================================

export function createCallRecord(call) {
  const endedAt = new Date().toISOString();

  const messages = Array.isArray(call.messages)
    ? call.messages
    : [];

  const events = Array.isArray(call.events)
    ? call.events
    : [];

  const languages = [
    ...new Set(call.languages || []),
  ];

  const latencies = (call.latencies || [])
    .filter(Number.isFinite);

  const handedOff = events.some(
    event =>
      event.success &&
      event.result?.handedOffToHuman
  );

  const record = {
    call_id: call.id,

    started_at: call.startedAt,

    ended_at: endedAt,

    duration_seconds: Math.max(
      0,
      Math.round(
        (
          new Date(endedAt).getTime() -
          new Date(call.startedAt).getTime()
        ) / 1000
      )
    ),

    customer_intent: detectIntent(
      messages,
      events
    ),

    order_id:
      call.session?.customerVerified
        ? call.session.orderId
        : null,

    customer_verified: Boolean(
      call.session?.customerVerified
    ),

    resolution_status: detectResolution({
      ...call,
      messages,
      events,
    }),

    tools_used: [
      ...new Set(
        events.map(event => event.tool)
      ),
    ],

    handed_off_to_human: handedOff,

    language:
      languages.length > 1
        ? languages.join(" / ")
        : languages[0] ||
          call.settings?.language ||
          "Unknown",

    customer_sentiment:
      detectSentiment(messages),

    voice_settings: {
      speed: call.settings?.speed ?? 1,
      tone: call.settings?.tone || "Friendly",
      voice: call.settings?.voice || "default",
      language: call.settings?.language || "Auto",
      reply_length:
        call.settings?.replyLength || "Short",
    },

    initial_voice_settings: {
      speed: call.initialSettings?.speed ?? 1,
      tone:
        call.initialSettings?.tone || "Friendly",
      reply_length:
        call.initialSettings?.replyLength || "Short",
    },

    average_latency_ms: latencies.length
      ? Math.round(
          latencies.reduce(
            (total, value) => total + value,
            0
          ) / latencies.length
        )
      : null,

    conversation_turns: messages.filter(
      message => message.role === "user"
    ).length,

    end_reason: call.reason || "ended",

    transcript: sanitizeTranscript(messages),

    tool_events: events.map(event => ({
      tool: event.tool,
      success: Boolean(event.success),
      code: event.code ||
        event.result?.code ||
        null,
      timestamp: event.timestamp || null,
      confirmation_required: Boolean(
        event.result?.confirmationRequired
      ),
      handed_off: Boolean(
        event.result?.handedOffToHuman
      ),
    })),

    summary_method: "Rule-based",

    call_summary: "",
  };

  record.call_summary =
    generateSummary(record);

  return record;
}

// ==========================================
// LOAD CALL HISTORY
// ==========================================

export function loadCallHistory() {
  if (typeof window === "undefined") {
    return [];
  }

  const stored =
    window.localStorage.getItem(HISTORY_KEY);

  if (!stored) return [];

  const parsed = JSON.parse(stored);

  return Array.isArray(parsed)
    ? parsed
    : [];
}

// ==========================================
// SAVE CALL RECORD
// ==========================================

export function saveCallHistory(record) {
  const previous = loadCallHistory();

  const updated = [
    record,
    ...previous.filter(
      item => item.call_id !== record.call_id
    ),
  ].slice(0, MAX_RECORDS);

  window.localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify(updated)
  );

  return updated;
}

// ==========================================
// CLEAR CALL HISTORY
// ==========================================

export function clearCallHistory() {
  window.localStorage.removeItem(HISTORY_KEY);

  return [];
}