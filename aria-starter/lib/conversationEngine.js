import {
  parseOrderId,
  normalizePhoneLast4,
  isYes,
  isNo,
  normalizeConfirmation,
  classifyConfirmation,
} from "./inputNormalizer";

import {
  getOrderDetails,
  requestCancellation,
  cancelOrder,
  clearPendingCancellation,
  transferToHuman,
} from "./orderService";

// ==========================================
// CONFIGURATION
// ==========================================

const SESSION_TIMEOUT = 30 * 60 * 1000;
const MAX_RETRIES = 3;

const conversations =
  globalThis.__ariaConversations ??
  (globalThis.__ariaConversations = new Map());

// ==========================================
// SESSION MANAGEMENT
// ==========================================

function getConversation(sessionId) {
  const now = Date.now();

  for (const [id, state] of conversations) {
    if (state.expiresAt <= now) {
      clearPendingCancellation(id);
      conversations.delete(id);
    }
  }

  if (!conversations.has(sessionId)) {
    conversations.set(sessionId, {
      stage: "idle",
      intent: null,
      orderId: null,
      retries: 0,
      verificationFailures: 0,
      handoffOffered: false,
      verificationBlocked: false,
      verifiedOrder: null,
      pendingConfirmation: null,
      history: [],
      language: null,
      expiresAt: now + SESSION_TIMEOUT,
    });
  }

  const state = conversations.get(sessionId);

  state.expiresAt = now + SESSION_TIMEOUT;

  state.handoffOffered ??= false;
  state.verificationBlocked ??= false;
  state.verifiedOrder ??= null;
  state.pendingConfirmation ??= null;

  return state;
}

export function getConversationHistory(sessionId) {
  return [...getConversation(sessionId).history];
}

export function getConversationLanguage(sessionId) {
  return getConversation(sessionId).language;
}

export function getConversationStage(sessionId) {
  return getConversation(sessionId).stage;
}

// ==========================================
// CREDENTIAL CONTEXT
// ==========================================

export function getConversationCredentialContext(
  sessionId
) {
  const state = getConversation(sessionId);

  switch (state.stage) {
    case "awaiting_order":
      return "order";

    case "awaiting_phone":
      return "phone";

    case "confirming_order":
    case "awaiting_confirmation":
    case "offered_order_check":
    case "offered_cancellation":
    case "offered_handoff":
      return "confirmation";

    default:
      return "general";
  }
}

// ==========================================
// CONVERSATION MEMORY
// ==========================================

export function rememberConversation(
  sessionId,
  message,
  reply,
  language
) {
  const state = getConversation(sessionId);

  const safeMessage = normalizePhoneLast4(message)
    ? "[Verification digits supplied]"
    : String(message ?? "").replace(
        /\b(?:\d[\s-]*){4,}\b/g,
        "[Redacted digits]"
      );

  state.history.push(
    {
      role: "user",
      content: safeMessage,
    },
    {
      role: "assistant",
      content: reply,
    }
  );

  state.history = state.history.slice(-16);

  state.language = language;
}

// ==========================================
// WORKFLOW RESET
// ==========================================

function resetWorkflow(state) {
  state.stage = "idle";
  state.intent = null;
  state.orderId = null;
  state.retries = 0;
  state.verificationFailures = 0;
  state.handoffOffered = false;
  state.verifiedOrder = null;
  state.pendingConfirmation = null;

  // Preserve a verification block for the
  // remainder of the current session.
}

// ==========================================
// INTENT DETECTION
// ==========================================

export function detectIntent(message) {
  const text = normalizeConfirmation(message);

  if (
    /don't cancel|dont cancel|do not cancel|never mind|nevermind|cancel mat|मत करो|मत करना|मत कीजिए|रद्द मत/.test(
      text
    )
  ) {
    return "withdraw";
  }

  if (
    /^(bye|bye bye|goodbye|good bye|see you|see you later|that's all|that is all|that's all thanks|that's all thank you|nothing else|nothing else thanks|i'm done|i am done|thanks bye|thank you bye|thank you goodbye|have a nice day|have a good day|end the call|end call|hang up|अलविदा|बस इतना ही|बस धन्यवाद|फिर मिलेंगे|कॉल बंद करो|call end karo|bas itna hi)$/.test(
      text
    )
  ) {
    return "goodbye";
  }

  const hypothetical =
    /^(what if|what happens if|if i|if my|suppose|अगर|यदि|agar)/.test(
      text
    );

  const policyQuestion =
    /policy|procedure|process|rules|steps|how to|how do i|how can i|can i|could i|what is|कैसे|नियम|तरीका|kaise/.test(
      text
    );

  if (
    !hypothetical &&
    !/^(what is|how does|what happens)/.test(text) &&
    /(?:speak|talk|connect|transfer).*(?:human|person|representative|agent|manager)|^(?:human agent|real person|human support)$|इंसान से बात|प्रतिनिधि से बात|agent se baat|human se baat/.test(
      text
    )
  ) {
    return "human_support";
  }

  if (
    !hypothetical &&
    /(?:received|arrived|got|my product|my bottle|my order|my item).*(?:damaged|broken|leaking)|(?:damaged|broken|leaking).*(?:product|bottle|order|item)|टूटा हुआ|टूटी हुई|damage ho gaya|broken mila/.test(
      text
    )
  ) {
    return "damaged_product";
  }

  const mentionsCancellation =
    /cancel|cancellation|कैंसल|कैंसिल|रद्द/.test(
      text
    );

  if (mentionsCancellation) {
    if (
      hypothetical ||
      policyQuestion ||
      /^(what|how|when|why|is it possible)/.test(text)
    ) {
      return "cancellation_policy";
    }

    if (
      /cancel.*order|order.*cancel|cancel it|^cancel$|^cancellation$|cancel karna|cancel kar do|cancel kar dijiye|कैंसल करना|कैंसल कर|कैंसिल कर|रद्द कर/.test(
        text
      )
    ) {
      return "cancel_order";
    }
  }

  if (
    /where is (?:my|the|this) order|track (?:my |the )?order|order status|status of my order|when will my order|has my order shipped|check my order|check order status|ऑर्डर.*कहा[ँं]?|order.*कहा[ँं]?|ऑर्डर.*कब|order.*कब|mera order kaha|mera order kab|order track karo/.test(
      text
    )
  ) {
    return "track_order";
  }

  return "general";
}

// ==========================================
// NEW TOPIC DETECTION
// ==========================================

function isNewTopic(message) {
  const text = normalizeConfirmation(message);

  // Credential responses should not be
  // mistaken for a new conversation topic.

  if (
    parseOrderId(message, true) ||
    normalizePhoneLast4(message)
  ) {
    return false;
  }

  if (
    isYes(message) ||
    isNo(message)
  ) {
    return false;
  }

  return (
    /^(what|how|why|when|where|can i|could i|tell me|show me|क्या|कैसे|कब|मुझे|बताइए|mujhe|batao)/.test(
      text
    ) ||
    /sunscreen|serum|cleanser|toner|face wash|moisturizer|moisturiser|ingredients|product price|shipping policy|return policy|refund policy|available products|product catalog|product catalogue|सनस्क्रीन|सीरम|क्लींजर/.test(
      text
    )
  );
}

// ==========================================
// LOCALIZED RESPONSES
// ==========================================

function localized(
  language,
  english,
  hindi,
  hinglish
) {
  if (language === "Hindi") return hindi;

  if (language === "Hinglish") return hinglish;

  return english;
}

function responseText(
  key,
  language,
  settings = {},
  data = {}
) {
  const introduction =
    settings.tone === "Formal"
      ? "Certainly."
      : settings.tone === "Empathetic"
        ? "I understand. I can help with that."
        : "Of course!";

  const responses = {
    ask_order: [
      `${introduction} Please tell me the three digits of your order ID, one digit at a time.`,

      "ज़रूर। कृपया अपने ऑर्डर नंबर के तीन अंक एक-एक करके बताइए।",

      "ज़रूर! अपने order ID के तीन digits एक-एक करके बताइए।",
    ],

    repeat_order: [
      "I didn't catch all three digits. Please say each digit separately. For example, one zero three.",

      "मुझे तीनों अंक स्पष्ट नहीं मिले। कृपया एक-एक अंक बताइए। जैसे एक शून्य तीन।",

      "मुझे तीनों digits clear नहीं मिले। कृपया एक-एक digit बताइए। जैसे one zero three.",
    ],

    confirm_order: [
      `Did you mean order ${data.orderId}? Please say yes or no.`,

      `क्या आपका ऑर्डर नंबर ${data.orderId} है? कृपया हाँ या नहीं कहें।`,

      `क्या आपका order ID ${data.orderId} है? Please yes या no कहें।`,
    ],

    repeat_order_confirmation: [
      `I couldn't clearly hear your response. Is your order ID ${data.orderId}? Please say yes, no, or repeat the correct order ID.`,

      `मुझे आपका जवाब स्पष्ट नहीं मिला। क्या आपका ऑर्डर नंबर ${data.orderId} है? कृपया हाँ, नहीं या सही ऑर्डर नंबर बताइए।`,

      `आपका response clear नहीं मिला। क्या आपका order ID ${data.orderId} है? Please yes, no या सही order ID बताइए।`,
    ],

    ask_phone: [
      "Thank you. Please tell me the last four digits of the phone number registered with your order.",

      "धन्यवाद। कृपया अपने पंजीकृत फोन नंबर के अंतिम चार अंक बताइए।",

      "धन्यवाद! Registered phone number के last four digits बताइए।",
    ],

    repeat_phone: [
      "Please repeat just the last four phone digits, one digit at a time.",

      "कृपया फोन नंबर के अंतिम चार अंक एक-एक करके बताइए।",

      "कृपया last four phone digits एक-एक करके बताइए।",
    ],

    verification_failed: [
      "Those details didn't match. Please check your order ID and phone digits. Could you repeat the order ID?",

      "ये जानकारी मेल नहीं खाती। कृपया अपना ऑर्डर नंबर दोबारा बताइए।",

      "ये details match नहीं हुईं। कृपया अपना order ID दोबारा बताइए।",
    ],

    retry_order_limit: [
      "I'm having trouble recognizing your order ID. You can repeat the three digits, or say yes if you would prefer human support.",

      "मुझे आपका ऑर्डर नंबर समझने में कठिनाई हो रही है। आप तीनों अंक दोबारा बता सकते हैं या सहायता प्रतिनिधि के लिए हाँ कह सकते हैं।",

      "मुझे आपका order ID समझने में परेशानी हो रही है। आप तीनों digits repeat कर सकते हैं या human support के लिए yes कह सकते हैं।",
    ],

    retry_phone_limit: [
      "I'm having trouble recognizing the phone digits. You can repeat the last four digits, or say yes if you would prefer human support.",

      "मुझे फोन नंबर के अंक समझने में कठिनाई हो रही है। आप अंतिम चार अंक दोबारा बता सकते हैं या सहायता प्रतिनिधि के लिए हाँ कह सकते हैं।",

      "मुझे phone digits समझने में परेशानी हो रही है। आप last four digits repeat कर सकते हैं या human support के लिए yes कह सकते हैं।",
    ],

    retry_limit: [
      "I'm having trouble recognizing those details. Would you like me to create a human support request?",

      "मुझे आपकी जानकारी समझने में कठिनाई हो रही है। क्या मैं सहायता प्रतिनिधि के लिए अनुरोध दर्ज करूँ?",

      "मुझे details समझने में परेशानी हो रही है। क्या मैं human support request बनाऊँ?",
    ],

    verification_blocked: [
      "For security reasons, I cannot continue verification in this call. Would you like me to create a human support request?",

      "सुरक्षा कारणों से मैं इस कॉल में आगे सत्यापन नहीं कर सकती। क्या मैं सहायता प्रतिनिधि के लिए अनुरोध दर्ज करूँ?",

      "Security reasons की वजह से मैं इस call में verification continue नहीं कर सकती। क्या मैं human support request बनाऊँ?",
    ],

    cancellation_policy: [
      "Orders can be cancelled while they are in Processing. Once shipped, cancellation is unavailable, but you may refuse delivery. Would you like me to check your order's eligibility?",

      "प्रोसेसिंग में मौजूद ऑर्डर रद्द किए जा सकते हैं। भेजे जाने के बाद ऑर्डर रद्द नहीं किया जा सकता, लेकिन आप डिलीवरी लेने से मना कर सकते हैं। क्या मैं आपके ऑर्डर की पात्रता जाँचूँ?",

      "Processing में मौजूद order cancel हो सकता है। Ship होने के बाद cancellation possible नहीं है, लेकिन आप delivery लेने से मना कर सकते हैं। क्या मैं eligibility check करूँ?",
    ],

    eligible: [
      `Your order ${data.orderId} is still in Processing and is eligible for cancellation. Would you like to cancel it?`,

      `आपका ऑर्डर ${data.orderId} अभी प्रोसेसिंग में है। क्या आप इसे रद्द करना चाहते हैं?`,

      `आपका order ${data.orderId} अभी Processing में है। क्या आप इसे cancel करना चाहते हैं?`,
    ],

    confirm_cancellation: [
      `Please confirm: should I cancel order ${data.orderId}, containing ${data.item}, worth ${data.amount} rupees? Please say yes, cancel my order, or no, keep my order.`,

      `कृपया पुष्टि करें। क्या मैं ${data.amount} रुपये का ऑर्डर ${data.orderId}, जिसमें ${data.item} है, रद्द कर दूँ? कृपया हाँ या नहीं कहें।`,

      `कृपया confirm करें। क्या मैं ${data.amount} रुपये का order ${data.orderId}, जिसमें ${data.item} है, cancel कर दूँ? Please yes या no कहें।`,
    ],

    repeat_confirmation: [
      `I couldn't clearly hear your confirmation. Should I cancel order ${data.orderId}? Please say yes, cancel my order, or no, keep my order.`,

      `मुझे आपकी पुष्टि स्पष्ट नहीं मिली। क्या मैं ऑर्डर ${data.orderId} रद्द कर दूँ? कृपया कहें, हाँ मेरा ऑर्डर रद्द कर दीजिए, या नहीं।`,

      `आपका confirmation clear नहीं मिला। क्या मैं order ${data.orderId} cancel कर दूँ? Please कहें yes cancel my order, या no keep my order.`,
    ],

    repeat_confirmation_limit: [
      `Your order ${data.orderId} has not been cancelled. I still need a clear confirmation. Please say yes, cancel my order, or no, keep my order. You can also ask for human support.`,

      `आपका ऑर्डर ${data.orderId} अभी रद्द नहीं हुआ है। कृपया स्पष्ट रूप से हाँ या नहीं कहें। आप सहायता प्रतिनिधि से बात करने का अनुरोध भी कर सकते हैं।`,

      `आपका order ${data.orderId} अभी cancel नहीं हुआ है। Please clear confirmation दें, yes या no। आप human support भी माँग सकते हैं।`,
    ],

    cancelled: [
      `Your order ${data.orderId} has been successfully cancelled. Is there anything else I can help with?`,

      `आपका ऑर्डर ${data.orderId} सफलतापूर्वक रद्द कर दिया गया है। क्या मैं आपकी और सहायता कर सकती हूँ?`,

      `आपका order ${data.orderId} successfully cancel हो गया है। और कैसे help कर सकती हूँ?`,
    ],

    cannot_cancel: [
      `Your order ${data.orderId} is currently ${data.status}, so it cannot be cancelled.${data.refuseDelivery ? " You may refuse delivery at your doorstep." : ""}`,

      `आपका ऑर्डर ${data.orderId} अभी ${data.status} स्थिति में है, इसलिए इसे रद्द नहीं किया जा सकता।${data.refuseDelivery ? " आप डिलीवरी लेने से मना कर सकते हैं।" : ""}`,

      `आपका order ${data.orderId} अभी ${data.status} है, इसलिए cancellation possible नहीं है।${data.refuseDelivery ? " आप delivery लेने से मना कर सकते हैं।" : ""}`,
    ],

    track_order: [
      `Your order ${data.orderId} is currently ${data.status}.${data.details || ""}`,

      `आपके ऑर्डर ${data.orderId} की वर्तमान स्थिति ${data.status} है।`,

      `आपका order ${data.orderId} अभी ${data.status} है।`,
    ],

    action_failed: [
      "I couldn't complete that action. No successful cancellation has been confirmed.",

      "मैं यह कार्रवाई पूरी नहीं कर सकी। ऑर्डर रद्द होने की पुष्टि नहीं हुई है।",

      "मैं यह action complete नहीं कर सकी। Cancellation confirm नहीं हुआ है।",
    ],

    withdrawn: [
      "No problem. I won't proceed with that request. How else can I help?",

      "कोई बात नहीं। मैं इस अनुरोध पर आगे कार्रवाई नहीं करूँगी। और कैसे मदद कर सकती हूँ?",

      "कोई बात नहीं। मैं यह request आगे proceed नहीं करूँगी। और कैसे help कर सकती हूँ?",
    ],

    cancellation_withdrawn: [
      `No problem. I have not cancelled order ${data.orderId}. Is there anything else I can help with?`,

      `कोई बात नहीं। मैंने आपका ऑर्डर ${data.orderId} रद्द नहीं किया है। क्या मैं आपकी और सहायता कर सकती हूँ?`,

      `कोई बात नहीं। मैंने आपका order ${data.orderId} cancel नहीं किया है। और कैसे help कर सकती हूँ?`,
    ],

    continue_order: [
      "No problem. We can continue here. Please tell me your three-digit order ID.",

      "कोई बात नहीं। हम यहीं जारी रख सकते हैं। कृपया अपना तीन अंकों का ऑर्डर नंबर बताइए।",

      "कोई बात नहीं। हम यहीं continue कर सकते हैं। Please अपना three-digit order ID बताइए।",
    ],

    continue_phone: [
      "No problem. We can continue here. Please repeat the last four digits of your registered phone number.",

      "कोई बात नहीं। कृपया अपने पंजीकृत फोन नंबर के अंतिम चार अंक दोबारा बताइए।",

      "कोई बात नहीं। Please registered phone number के last four digits repeat करें।",
    ],

    repeat_eligibility_offer: [
      "Would you like me to check whether your order is eligible for cancellation? Please say yes or no.",

      "क्या मैं जाँचूँ कि आपका ऑर्डर रद्द किया जा सकता है या नहीं? कृपया हाँ या नहीं कहें।",

      "क्या मैं आपके order की cancellation eligibility check करूँ? Please yes या no कहें।",
    ],

    handoff: [
      "I've created a human support request. This is a simulated handoff, so no live representative is connected.",

      "मैंने सहायता प्रतिनिधि के लिए अनुरोध दर्ज कर दिया है। यह एक डेमो है, इसलिए अभी कोई वास्तविक प्रतिनिधि जुड़ा नहीं है।",

      "मैंने human support request बना दी है। यह simulated handoff है, इसलिए कोई live agent connected नहीं है।",
    ],

    handoff_failed: [
      "I couldn't create the support request. Please try again.",

      "मैं सहायता अनुरोध दर्ज नहीं कर सकी। कृपया दोबारा कोशिश करें।",

      "Support request create नहीं हुई। कृपया दोबारा कोशिश करें।",
    ],

    damaged_handoff: [
      "I'm sorry your product arrived damaged. Please keep the packaging and photos of the damage. I've created a simulated human support request.",

      "मुझे खेद है कि आपका उत्पाद क्षतिग्रस्त पहुँचा। कृपया पैकेजिंग और नुकसान की तस्वीरें सुरक्षित रखें। मैंने सहायता के लिए एक डेमो अनुरोध दर्ज किया है।",

      "मुझे खेद है कि आपका product damaged पहुँचा। कृपया packaging और photos रखें। मैंने simulated human support request बना दी है।",
    ],

    goodbye: [
      "Thank you for contacting Aura Skincare. Have a lovely day!",

      "ऑरा स्किनकेयर से संपर्क करने के लिए धन्यवाद। आपका दिन शुभ हो!",

      "Aura Skincare से संपर्क करने के लिए धन्यवाद। आपका दिन अच्छा हो!",
    ],
  };

  const response = responses[key];

  return response
    ? localized(language, ...response)
    : "";
}

// ==========================================
// TOOL EVENTS
// ==========================================

function createToolEvent(tool, result) {
  return {
    tool,
    success: Boolean(result?.success),
    code: result?.code || null,
    result,
    timestamp: new Date().toISOString(),
  };
}

function output(reply, events = [], extra = {}) {
  return {
    handled: true,
    reply,
    toolEvents: events,
    ...extra,
  };
}

function generalOutput() {
  return {
    handled: false,
    toolEvents: [],
  };
}

// ==========================================
// MAIN CONVERSATION ENGINE
// ==========================================

export function handleConversation({
  sessionId,
  message,
  language,
  settings = {},
}) {
  const state = getConversation(sessionId);

  const customerMessage = String(
    message ?? ""
  ).trim();

  const activeLanguage =
    language ||
    state.language ||
    "English";

  const intent = detectIntent(customerMessage);

  const confirmation =
    classifyConfirmation(customerMessage);

  const events = [];

  const say = (key, data = {}) =>
    responseText(
      key,
      activeLanguage,
      settings,
      data
    );

  state.language = activeLanguage;

  // ========================================
  // LOCAL WORKFLOW HELPERS
  // ========================================

  function reset() {
    clearPendingCancellation(sessionId);

    resetWorkflow(state);
  }

  function clearRetryState() {
    state.retries = 0;
    state.handoffOffered = false;
  }

  function withdrawCancellation() {
    const orderId = state.orderId;

    reset();

    return output(
      orderId
        ? say("cancellation_withdrawn", {
            orderId,
          })
        : say("withdrawn"),
      events
    );
  }

  function offerBlockedVerification() {
    clearPendingCancellation(sessionId);

    state.verificationBlocked = true;
    state.stage = "offered_handoff";
    state.orderId = null;
    state.verifiedOrder = null;
    state.pendingConfirmation = null;
    state.handoffOffered = true;
    state.retries = 0;

    return output(
      say("verification_blocked"),
      events
    );
  }

  // ========================================
  // NON-DESTRUCTIVE RETRY HANDLING
  // ========================================

  function retry(key) {
    state.retries =
      (state.retries || 0) + 1;

    if (
      state.stage === "awaiting_confirmation"
    ) {
      if (state.retries >= MAX_RETRIES) {
        state.retries = 0;

        return output(
          say("repeat_confirmation_limit", {
            orderId: state.orderId,
          }),
          events
        );
      }

      return output(
        say("repeat_confirmation", {
          orderId: state.orderId,
        }),
        events
      );
    }

    if (
      state.stage === "confirming_order"
    ) {
      if (state.retries >= MAX_RETRIES) {
        state.retries = 0;
      }

      return output(
        say("repeat_order_confirmation", {
          orderId: state.orderId,
        }),
        events
      );
    }

    if (state.retries >= MAX_RETRIES) {
      state.retries = 0;

      // Offer human support without clearing
      // the active verification workflow.

      state.handoffOffered = true;

      if (
        state.stage === "awaiting_order"
      ) {
        return output(
          say("retry_order_limit"),
          events
        );
      }

      if (
        state.stage === "awaiting_phone"
      ) {
        return output(
          say("retry_phone_limit"),
          events
        );
      }

      return output(
        say("retry_limit"),
        events
      );
    }

    return output(
      say(key),
      events
    );
  }

  // ========================================
  // HUMAN SUPPORT
  // ========================================

  function handoff(reason, damaged = false) {
    clearPendingCancellation(sessionId);

    const result = transferToHuman({
      sessionId,
      reason,
      summary: reason,
    });

    events.push(
      createToolEvent(
        "transfer_to_human",
        result
      )
    );

    resetWorkflow(state);

    if (
      result.success &&
      result.handedOffToHuman
    ) {
      return output(
        say(
          damaged
            ? "damaged_handoff"
            : "handoff"
        ),
        events
      );
    }

    return output(
      say("handoff_failed"),
      events
    );
  }

  // ========================================
  // ACCEPT ORDER ID
  // ========================================

  function acceptOrder(parsed) {
    if (state.verificationBlocked) {
      return offerBlockedVerification();
    }

    clearPendingCancellation(sessionId);

    state.orderId = parsed.orderId;
    state.verifiedOrder = null;
    state.pendingConfirmation = null;

    clearRetryState();

    if (parsed.ambiguous) {
      state.stage = "confirming_order";

      return output(
        say("confirm_order", {
          orderId: parsed.orderId,
        }),
        events
      );
    }

    state.stage = "awaiting_phone";

    return output(
      say("ask_phone"),
      events
    );
  }

  // ========================================
  // PREPARE CANCELLATION
  // ========================================

  function prepareCancellation(order) {
    if (state.verificationBlocked) {
      return offerBlockedVerification();
    }

    // Cancellation must refer to an order
    // that has already passed verification.

    if (
      !state.verifiedOrder ||
      state.verifiedOrder.orderId !==
        order.orderId
    ) {
      reset();

      return output(
        say("action_failed"),
        events
      );
    }

    const result = requestCancellation({
      sessionId,
      orderId: order.orderId,
    });

    events.push(
      createToolEvent(
        "cancel_order",
        result
      )
    );

    if (
      !result.success ||
      !result.confirmationRequired
    ) {
      reset();

      return output(
        say("action_failed"),
        events
      );
    }

    state.stage = "awaiting_confirmation";
    state.orderId = order.orderId;

    state.pendingConfirmation = {
      orderId: order.orderId,
      item:
        result.item ??
        order.item,
      amount:
        result.amount ??
        order.amount,
    };

    clearRetryState();

    return output(
      say(
        "confirm_cancellation",
        state.pendingConfirmation
      ),
      events
    );
  }

  // ========================================
  // GLOBAL INTENTS
  // ========================================

  if (intent === "goodbye") {
    reset();

    return output(
      say("goodbye"),
      events,
      {
        endCallRequested: true,
      }
    );
  }

  if (intent === "human_support") {
    return handoff(
      "Customer requested human support"
    );
  }

  if (intent === "damaged_product") {
    return handoff(
      "Customer reported a damaged product",
      true
    );
  }

  if (intent === "withdraw") {
    if (
      state.stage === "awaiting_confirmation" ||
      state.stage === "offered_cancellation"
    ) {
      return withdrawCancellation();
    }

    reset();

    return output(
      say("withdrawn"),
      events
    );
  }

  // ========================================
  // SECURITY BLOCK
  // ========================================

  if (
    state.verificationBlocked &&
    state.stage === "offered_handoff"
  ) {
    if (confirmation === "yes") {
      return handoff(
        "Customer accepted support after verification limit"
      );
    }

    if (confirmation === "no") {
      reset();

      return output(
        say("withdrawn"),
        events
      );
    }

    if (
      isNewTopic(customerMessage) &&
      intent === "general"
    ) {
      reset();

      return generalOutput();
    }

    return offerBlockedVerification();
  }

  // ========================================
  // CONFIRM AMBIGUOUS ORDER ID
  // ========================================

  if (
    state.stage === "confirming_order"
  ) {
    if (confirmation === "yes") {
      if (!state.orderId) {
        state.stage = "awaiting_order";

        return output(
          say("ask_order"),
          events
        );
      }

      state.stage = "awaiting_phone";

      clearRetryState();

      return output(
        say("ask_phone"),
        events
      );
    }

    if (confirmation === "no") {
      state.orderId = null;
      state.verifiedOrder = null;
      state.stage = "awaiting_order";

      clearRetryState();

      return output(
        say("repeat_order"),
        events
      );
    }

    const corrected = parseOrderId(
      customerMessage,
      true
    );

    if (corrected) {
      return acceptOrder(corrected);
    }

    if (
      intent === "cancellation_policy" ||
      intent === "track_order" ||
      isNewTopic(customerMessage)
    ) {
      reset();

      // Allow the new request to be
      // processed by the remaining engine.
    } else {
      return retry(
        "repeat_order_confirmation"
      );
    }
  }

  // ========================================
  // EXPLICIT CANCELLATION CONFIRMATION
  // ========================================

  if (
    state.stage === "awaiting_confirmation"
  ) {
    if (confirmation === "yes") {
      const orderId = state.orderId;

      // Never execute cancellation unless
      // the order and confirmation state match.

      if (
        !orderId ||
        !state.verifiedOrder ||
        !state.pendingConfirmation ||
        state.verifiedOrder.orderId !== orderId ||
        state.pendingConfirmation.orderId !== orderId
      ) {
        reset();

        return output(
          say("action_failed"),
          events
        );
      }

      const result = cancelOrder({
        sessionId,
        orderId,
        customerMessage,
      });

      events.push(
        createToolEvent(
          "cancel_order",
          result
        )
      );

      reset();

      if (
        result.success &&
        result.code === "ORDER_CANCELLED"
      ) {
        return output(
          say("cancelled", {
            orderId,
          }),
          events
        );
      }

      return output(
        say("action_failed"),
        events
      );
    }

    if (confirmation === "no") {
      return withdrawCancellation();
    }

    // A clear new order ID requires
    // fresh customer verification.

    const correctedOrder = parseOrderId(
      customerMessage,
      false
    );

    if (
      correctedOrder &&
      correctedOrder.orderId !== state.orderId
    ) {
      state.intent = "cancel_order";

      return acceptOrder(correctedOrder);
    }

    // A genuinely different request clears
    // the pending cancellation.

    if (
      intent === "track_order" ||
      intent === "cancellation_policy" ||
      isNewTopic(customerMessage)
    ) {
      reset();
    } else {
      // Preserve the verified order and
      // pending cancellation when speech
      // recognition returns unclear input.
      //
      // Examples:
      // "S"
      // "To cancel"
      // "Okay"
      // "Hmm"
      //
      // None of these executes cancellation.

      return retry(
        "repeat_confirmation"
      );
    }
  }

  // ========================================
  // HUMAN SUPPORT OFFER RECOVERY
  // ========================================

  if (
    state.handoffOffered &&
    (
      state.stage === "awaiting_order" ||
      state.stage === "awaiting_phone"
    )
  ) {
    if (confirmation === "yes") {
      return handoff(
        "Customer accepted support after credential recognition difficulties"
      );
    }

    if (confirmation === "no") {
      state.handoffOffered = false;
      state.retries = 0;

      return output(
        say(
          state.stage === "awaiting_phone"
            ? "continue_phone"
            : "continue_order"
        ),
        events
      );
    }

    // Do not reset the workflow.
    // Valid credentials can still be
    // processed below.
  }

  // ========================================
  // LEGACY HANDOFF STATE RECOVERY
  // ========================================

  if (
    state.stage === "offered_handoff" &&
    !state.verificationBlocked
  ) {
    if (confirmation === "yes") {
      return handoff(
        "Customer accepted human support"
      );
    }

    if (
      state.intent === "cancel_order" ||
      state.intent === "track_order" ||
      state.intent === "check_eligibility"
    ) {
      state.stage = "awaiting_order";

      clearRetryState();

      if (confirmation === "no") {
        return output(
          say("continue_order"),
          events
        );
      }

      const recoveredOrder = parseOrderId(
        customerMessage,
        true
      );

      if (recoveredOrder) {
        return acceptOrder(recoveredOrder);
      }
    } else {
      reset();
    }
  }

  // ========================================
  // ELIGIBILITY CHECK OFFER
  // ========================================

  if (
    state.stage === "offered_order_check"
  ) {
    if (confirmation === "yes") {
      if (state.verificationBlocked) {
        return offerBlockedVerification();
      }

      state.intent = "check_eligibility";
      state.stage = "awaiting_order";

      clearRetryState();

      return output(
        say("ask_order"),
        events
      );
    }

    if (confirmation === "no") {
      reset();

      return output(
        say("withdrawn"),
        events
      );
    }

    const suppliedOrder = parseOrderId(
      customerMessage,
      true
    );

    if (suppliedOrder) {
      state.intent = "check_eligibility";

      return acceptOrder(suppliedOrder);
    }

    if (
      intent === "cancel_order" ||
      intent === "track_order" ||
      intent === "cancellation_policy" ||
      isNewTopic(customerMessage)
    ) {
      reset();
    } else {
      return output(
        say("repeat_eligibility_offer"),
        events
      );
    }
  }

  // ========================================
  // CANCELLATION AFTER ELIGIBILITY CHECK
  // ========================================

  if (
    state.stage === "offered_cancellation"
  ) {
    if (
      confirmation === "yes" ||
      intent === "cancel_order"
    ) {
      return prepareCancellation({
        orderId: state.orderId,
      });
    }

    if (confirmation === "no") {
      return withdrawCancellation();
    }

    if (
      intent === "track_order" ||
      intent === "cancellation_policy" ||
      isNewTopic(customerMessage)
    ) {
      reset();
    } else {
      return output(
        say("eligible", {
          orderId: state.orderId,
        }),
        events
      );
    }
  }

  // ========================================
  // CANCELLATION POLICY
  // ========================================

  if (intent === "cancellation_policy") {
    reset();

    state.stage = "offered_order_check";
    state.intent = "check_eligibility";

    return output(
      say("cancellation_policy"),
      events
    );
  }

  // ========================================
  // NEW ORDER ACTION
  // ========================================

  if (
    intent === "cancel_order" ||
    intent === "track_order"
  ) {
    if (state.verificationBlocked) {
      return offerBlockedVerification();
    }

    const sameWorkflow =
      state.intent === intent &&
      (
        state.stage === "awaiting_order" ||
        state.stage === "awaiting_phone"
      );

    if (sameWorkflow) {
      // Repeating the request should not
      // erase the collected credentials.

      state.handoffOffered = false;

      if (
        state.stage === "awaiting_phone" &&
        state.orderId
      ) {
        return output(
          say("ask_phone"),
          events
        );
      }

      return output(
        say("ask_order"),
        events
      );
    }

    reset();

    state.intent = intent;
    state.stage = "awaiting_order";

    return output(
      say("ask_order"),
      events
    );
  }

  // ========================================
  // ORDER ID COLLECTION
  // ========================================

  if (
    state.stage === "awaiting_order"
  ) {
    if (state.verificationBlocked) {
      return offerBlockedVerification();
    }

    const parsed = parseOrderId(
      customerMessage,
      true
    );

    if (parsed) {
      return acceptOrder(parsed);
    }

    if (confirmation === "no") {
      reset();

      return output(
        say("withdrawn"),
        events
      );
    }

    if (isNewTopic(customerMessage)) {
      reset();

      return generalOutput();
    }

    return retry("repeat_order");
  }

  // ========================================
  // PHONE VERIFICATION
  // ========================================

  if (
    state.stage === "awaiting_phone"
  ) {
    if (state.verificationBlocked) {
      return offerBlockedVerification();
    }

    if (!state.orderId) {
      state.stage = "awaiting_order";

      return output(
        say("ask_order"),
        events
      );
    }

    // Allow the customer to correct an
    // explicitly stated order ID.

    const correctedOrder = parseOrderId(
      customerMessage,
      false
    );

    if (correctedOrder) {
      return acceptOrder(correctedOrder);
    }

    const phoneLast4 =
      normalizePhoneLast4(customerMessage);

    if (!phoneLast4) {
      if (confirmation === "no") {
        reset();

        return output(
          say("withdrawn"),
          events
        );
      }

      if (isNewTopic(customerMessage)) {
        reset();

        return generalOutput();
      }

      return retry("repeat_phone");
    }

    // Recognition succeeded.
    // This is different from successful
    // customer verification.

    clearRetryState();

    const result = getOrderDetails({
      sessionId,
      orderId: state.orderId,
      phoneLast4,
    });

    events.push(
      createToolEvent(
        "get_order_details",
        result
      )
    );

    // ======================================
    // FAILED CUSTOMER VERIFICATION
    // ======================================

    if (
      !result.success ||
      !result.order
    ) {
      state.verificationFailures =
        (state.verificationFailures || 0) + 1;

      state.orderId = null;
      state.verifiedOrder = null;
      state.pendingConfirmation = null;

      clearPendingCancellation(sessionId);

      clearRetryState();

      // Actual authentication failures
      // remain subject to security limits.
      //
      // Speech recognition retries do not
      // bypass authentication restrictions.

      if (
        result.code === "VERIFICATION_LIMIT" ||
        state.verificationFailures >= MAX_RETRIES
      ) {
        return offerBlockedVerification();
      }

      state.stage = "awaiting_order";

      return output(
        say("verification_failed"),
        events
      );
    }

    // ======================================
    // SUCCESSFUL CUSTOMER VERIFICATION
    // ======================================

    const order = result.order;

    state.orderId = order.orderId;
    state.verifiedOrder = {
      ...order,
    };

    state.verificationFailures = 0;

    clearRetryState();

    // ======================================
    // ORDER TRACKING
    // ======================================

    if (
      state.intent === "track_order"
    ) {
      const details =
        settings.replyLength === "Detailed"
          ? [
              order.courier
                ? ` Courier: ${order.courier}.`
                : "",

              order.trackingId
                ? ` Tracking ID: ${order.trackingId}.`
                : "",

              order.notes
                ? ` ${order.notes}`
                : "",
            ].join("")
          : "";

      const reply = say(
        "track_order",
        {
          orderId: order.orderId,
          status: order.status,
          details,
        }
      );

      reset();

      return output(
        reply,
        events
      );
    }

    // ======================================
    // CANCELLATION ELIGIBILITY
    // ======================================

    if (
      order.status !== "Processing"
    ) {
      const reply = say(
        "cannot_cancel",
        {
          orderId: order.orderId,
          status: order.status,

          refuseDelivery: [
            "Shipped",
            "Out for Delivery",
          ].includes(order.status),
        }
      );

      reset();

      return output(
        reply,
        events
      );
    }

    // ======================================
    // ELIGIBILITY CHECK ONLY
    // ======================================

    if (
      state.intent === "check_eligibility"
    ) {
      state.stage = "offered_cancellation";

      return output(
        say("eligible", {
          orderId: order.orderId,
        }),
        events
      );
    }

    // ======================================
    // CANCELLATION REQUEST
    // ======================================

    if (
      state.intent === "cancel_order"
    ) {
      return prepareCancellation(order);
    }

    // Unknown workflow must not
    // automatically cancel an order.

    reset();

    return output(
      say("action_failed"),
      events
    );
  }

  // ========================================
  // GENERAL AI CONVERSATION
  // ========================================

  return generalOutput();
}