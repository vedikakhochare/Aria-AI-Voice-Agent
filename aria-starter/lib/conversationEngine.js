import {
  normalizeOrderId,
  normalizePhoneLast4,
  isYes,
  isNo,
} from "./inputNormalizer";

import {
  getOrderDetails,
  getVerifiedOrder,
  requestCancellation,
  cancelOrder,
  clearPendingCancellation,
  transferToHuman,
} from "./orderService";

// ==========================================
// SERVER-SIDE CONVERSATION MEMORY
// ==========================================

const SESSION_TIMEOUT = 30 * 60 * 1000;

const conversations =
  globalThis.__ariaConversations ??
  (globalThis.__ariaConversations = new Map());

function getConversation(sessionId) {
  const now = Date.now();

  for (const [id, conversation] of conversations) {
    if (conversation.expiresAt < now) {
      conversations.delete(id);
    }
  }

  if (!conversations.has(sessionId)) {
    conversations.set(sessionId, {
      stage: "idle",
      intent: null,
      orderId: null,
      history: [],
      language: null,
      expiresAt: now + SESSION_TIMEOUT,
    });
  }

  const state = conversations.get(sessionId);

  state.expiresAt = now + SESSION_TIMEOUT;

  return state;
}

export function getConversationHistory(sessionId) {
  return [...getConversation(sessionId).history];
}

export function getConversationLanguage(sessionId) {
  return getConversation(sessionId).language;
}

export function rememberConversation(
  sessionId,
  message,
  reply,
  language
) {
  const state = getConversation(sessionId);

  // Avoid retaining standalone verification digits.

  const safeMessage = normalizePhoneLast4(message)
    ? "[Verification digits supplied]"
    : message;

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

function resetWorkflow(state) {
  state.stage = "idle";
  state.intent = null;
  state.orderId = null;
}

// ==========================================
// CUSTOMER INTENT DETECTION
// ==========================================

export function detectIntent(message) {
  const text = String(message || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  const clean = text
    .replace(/[.!?।]+$/g, "")
    .trim();

  // ========================================
  // WITHDRAWAL OR CHANGE OF MIND
  // ========================================

  if (
    /don't cancel|do not cancel|never mind|nevermind|cancel mat|मत करो|मत करना|रद्द मत/.test(
      clean
    )
  ) {
    return "withdraw";
  }

  // ========================================
  // GOODBYE
  // ========================================

  if (
    /^(bye|bye bye|goodbye|good bye|see you|see you later|that's all|that is all|that's all thanks|that's all thank you|nothing else|nothing else thanks|i'm done|i am done|thanks bye|thank you bye|thank you goodbye|have a nice day|have a good day|end the call|end call|hang up|अलविदा|बस इतना ही|बस धन्यवाद|फिर मिलेंगे|कॉल बंद करो|call end karo|bas itna hi)$/.test(
      clean
    )
  ) {
    return "goodbye";
  }

  // ========================================
  // HUMAN SUPPORT
  // ========================================

  if (
    /(?:speak|talk|connect|transfer).*(?:human|person|representative|agent|manager)|human agent|real person|इंसान से बात|प्रतिनिधि से बात|agent se baat|human se baat/.test(
      clean
    )
  ) {
    return "human_support";
  }

  // ========================================
  // DAMAGED PRODUCT COMPLAINT
  // ========================================

  const hypotheticalQuestion =
    /^(what if|what happens if|if i receive|if my|suppose|अगर|यदि|agar)/.test(
      clean
    );

  const actualDamageComplaint =
    /(?:received|arrived|got|my product|my bottle|my order|my item).*(?:damaged|broken|leaking)|(?:damaged|broken|leaking).*(?:product|bottle|order|item)|टूटा हुआ|टूटी हुई|damage ho gaya|broken mila/.test(
      clean
    );

  if (
    actualDamageComplaint &&
    !hypotheticalQuestion
  ) {
    return "damaged_product";
  }

  // ========================================
  // CANCELLATION
  // ========================================

  const mentionsCancellation =
    /cancel|cancellation|कैंसल|कैंसिल|रद्द/.test(
      clean
    );

  const generalPolicyQuestion =
    /^(what|how|when|why|is it possible|can i|could i|am i allowed)|procedure|process|policy|steps|rules|कैसे|क्या प्रक्रिया|नियम|तरीका|kaise|kya process/.test(
      clean
    );

  if (
    mentionsCancellation &&
    generalPolicyQuestion
  ) {
    return "cancellation_policy";
  }

  const cancellationRequest =
    /^(cancel|please cancel|i want to cancel|i would like to cancel|i need to cancel|can you cancel|could you cancel)|cancel kar do|cancel karna hai|कैंसल कर दो|रद्द कर दीजिए/.test(
      clean
    );

  if (
    mentionsCancellation &&
    cancellationRequest
  ) {
    return "cancel_order";
  }

  // ========================================
  // ORDER TRACKING
  // ========================================

  if (
    /where is my order|track my order|track order|my order status|status of my order|when will my order|has my order shipped|check my order|check order status|मेरा ऑर्डर कहाँ|मेरा ऑर्डर कब|mera order kaha|mera order kab|order track karo/.test(
      clean
    )
  ) {
    return "track_order";
  }

  // ========================================
  // GENERAL CONVERSATION
  // ========================================

  return "general";
}

// ==========================================
// MULTILINGUAL RESPONSE TEMPLATES
// ==========================================

function localized(language, english, hindi, hinglish) {
  if (language === "Hindi") return hindi;

  if (language === "Hinglish") {
    return hinglish;
  }

  return english;
}

function responseText(
  key,
  language,
  settings,
  data = {}
) {
  const tone = settings.tone;

  const introduction =
    tone === "Formal"
      ? "Certainly."
      : tone === "Empathetic"
        ? "I understand. I can help with that."
        : "Of course!";

  const responses = {
    ask_order: localized(
      language,
      `${introduction} Could you share your order ID?`,
      "ज़रूर। कृपया अपना ऑर्डर नंबर बताइए।",
      "ज़रूर! कृपया अपना order ID बताइए।"
    ),

    repeat_order: localized(
      language,
      "Could you repeat just the three digits of your order ID, one digit at a time?",
      "कृपया अपने ऑर्डर नंबर के तीन अंक एक-एक करके बताइए।",
      "कृपया order ID के तीन digits एक-एक करके बताइए।"
    ),

    ask_phone: localized(
      language,
      "Thank you. What are the last four digits of the phone number registered with your order?",
      "धन्यवाद। कृपया ऑर्डर से जुड़े फोन नंबर के अंतिम चार अंक बताइए।",
      "धन्यवाद! Registered phone number के last four digits बताइए।"
    ),

    repeat_phone: localized(
      language,
      "Could you repeat the last four phone digits, one digit at a time?",
      "कृपया फोन नंबर के अंतिम चार अंक एक-एक करके बताइए।",
      "कृपया last four phone digits एक-एक करके बताइए।"
    ),

    verification_failed: localized(
      language,
      "Those details don't match. Let's check them again. Could you confirm your order ID?",
      "ये जानकारी मेल नहीं खाती। कृपया अपना ऑर्डर नंबर दोबारा बताइए।",
      "ये details match नहीं हुईं। कृपया अपना order ID दोबारा बताइए।"
    ),

    cancellation_policy: localized(
      language,
      "You can cancel your order while it's still being processed. Once it has shipped, cancellation is no longer possible, but you may refuse the delivery. Would you like me to check your order's eligibility?",
      "आप अपना ऑर्डर तब तक रद्द कर सकते हैं, जब तक वह प्रोसेसिंग में है। भेजे जाने के बाद उसे रद्द नहीं किया जा सकता, लेकिन आप डिलीवरी लेने से मना कर सकते हैं। क्या मैं आपके ऑर्डर की पात्रता जाँचूँ?",
      "अगर आपका order अभी Processing में है, तो उसे cancel कर सकते हैं। Ship होने के बाद cancellation possible नहीं है, लेकिन आप delivery लेने से मना कर सकते हैं। क्या मैं आपका order check करूँ?"
    ),

    confirm_cancellation: localized(
      language,
      `Your order is eligible for cancellation. Should I cancel ${data.orderId}, containing ${data.item}, worth ${data.amount} rupees?`,
      `आपका ऑर्डर रद्द किया जा सकता है। क्या मैं ${data.amount} रुपये का ऑर्डर ${data.orderId}, जिसमें ${data.item} है, रद्द कर दूँ?`,
      `आपका order cancellation के लिए eligible है। क्या मैं ${data.amount} रुपये का order ${data.orderId}, जिसमें ${data.item} है, cancel कर दूँ?`
    ),

    cancelled: localized(
      language,
      `Your order ${data.orderId} has been successfully cancelled. Is there anything else I can help you with?`,
      `आपका ऑर्डर ${data.orderId} सफलतापूर्वक रद्द कर दिया गया है। क्या मैं आपकी किसी और चीज़ में मदद कर सकती हूँ?`,
      `आपका order ${data.orderId} successfully cancel हो गया है। क्या मैं किसी और चीज़ में help कर सकती हूँ?`
    ),

    cannot_cancel: localized(
      language,
      `Your order ${data.orderId} is currently ${data.status}, so it cannot be cancelled.${data.refuseDelivery ? " You may refuse the delivery at your doorstep." : ""}`,
      `आपका ऑर्डर ${data.orderId} अभी ${data.status} स्थिति में है, इसलिए इसे रद्द नहीं किया जा सकता।${data.refuseDelivery ? " आप डिलीवरी लेने से मना कर सकते हैं।" : ""}`,
      `आपका order ${data.orderId} अभी ${data.status} है, इसलिए cancellation possible नहीं है।${data.refuseDelivery ? " आप doorstep पर delivery लेने से मना कर सकते हैं।" : ""}`
    ),

    action_failed: localized(
      language,
      "I couldn't complete that action. Your order has not been confirmed as cancelled.",
      "मैं यह कार्रवाई पूरी नहीं कर सकी। आपका ऑर्डर रद्द होने की पुष्टि नहीं हुई है।",
      "मैं यह action complete नहीं कर सकी। आपका order cancellation confirm नहीं हुआ है।"
    ),

    withdrawn: localized(
      language,
      "No problem. I won't proceed with the cancellation. How else can I help?",
      "कोई बात नहीं। मैं ऑर्डर रद्द करने की कार्रवाई आगे नहीं बढ़ाऊँगी। बताइए, मैं और कैसे मदद कर सकती हूँ?",
      "कोई बात नहीं। मैं cancellation proceed नहीं करूँगी। और कैसे help कर सकती हूँ?"
    ),

    handoff: localized(
      language,
      "I've created a request for human support. This is a simulated handoff, so no live representative is connected.",
      "मैंने सहायता प्रतिनिधि के लिए अनुरोध दर्ज कर दिया है। यह एक डेमो है, इसलिए अभी कोई वास्तविक प्रतिनिधि जुड़ा नहीं है।",
      "मैंने human support request create कर दी है। यह simulated handoff है, इसलिए कोई live agent connected नहीं है।"
    ),

    goodbye: localized(
      language,
      "Thank you for contacting Aura Skincare. Have a lovely day!",
      "ऑरा स्किनकेयर से संपर्क करने के लिए धन्यवाद। आपका दिन शुभ हो!",
      "Aura Skincare से संपर्क करने के लिए धन्यवाद। आपका दिन अच्छा हो!"
    ),
  };

  return responses[key] || "";
}

// ==========================================
// TOOL EVENT RECORDING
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

// ==========================================
// VERIFIED ORDER OPERATIONS
// ==========================================

function handleVerifiedOrder(
  state,
  sessionId,
  order,
  language,
  settings,
  events
) {
  if (state.intent === "track_order") {
    const notes =
      settings.replyLength === "Detailed" &&
      order.notes
        ? ` ${order.notes}`
        : "";

    const reply = localized(
      language,

      `Your order ${order.orderId} is currently ${order.status}.${notes}`,

      `आपके ऑर्डर ${order.orderId} की वर्तमान स्थिति ${order.status} है।`,

      `आपका order ${order.orderId} अभी ${order.status} है।`
    );

    resetWorkflow(state);

    return output(reply, events);
  }

  if (order.status !== "Processing") {
    const reply = responseText(
      "cannot_cancel",
      language,
      settings,
      {
        orderId: order.orderId,
        status: order.status,

        refuseDelivery: [
          "Shipped",
          "Out for Delivery",
        ].includes(order.status),
      }
    );

    resetWorkflow(state);

    return output(reply, events);
  }

  const result = requestCancellation({
    sessionId,
    orderId: order.orderId,
  });

  events.push(
    createToolEvent("cancel_order", result)
  );

  if (!result.confirmationRequired) {
    resetWorkflow(state);

    return output(
      responseText(
        "action_failed",
        language,
        settings
      ),
      events
    );
  }

  state.stage = "awaiting_confirmation";
  state.orderId = order.orderId;

  return output(
    responseText(
      "confirm_cancellation",
      language,
      settings,
      {
        orderId: order.orderId,
        item: order.item,
        amount: order.amount,
      }
    ),
    events
  );
}

// ==========================================
// MAIN CONVERSATION ENGINE
// ==========================================

export function handleConversation({
  sessionId,
  message,
  language,
  settings,
}) {
  const state = getConversation(sessionId);

  const intent = detectIntent(message);

  const events = [];

  const say = (key, data = {}) =>
    responseText(
      key,
      language,
      settings,
      data
    );

  // ----------------------------------------
  // HUMAN SUPPORT / DAMAGED PRODUCT
  // ----------------------------------------

  if (
    intent === "human_support" ||
    intent === "damaged_product"
  ) {
    clearPendingCancellation(sessionId);

    const reason =
      intent === "damaged_product"
        ? "Customer reported a damaged product"
        : "Customer requested human support";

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

    return output(
      result.success && result.handedOffToHuman
        ? say("handoff")
        : say("action_failed"),
      events
    );
  }

  // ----------------------------------------
  // CUSTOMER WANTS TO STOP
  // ----------------------------------------

  if (
    intent === "withdraw" ||
    (
      state.stage !== "idle" &&
      isNo(message)
    )
  ) {
    clearPendingCancellation(sessionId);

    resetWorkflow(state);

    return output(say("withdrawn"));
  }

  if (intent === "goodbye") {
    clearPendingCancellation(sessionId);

    resetWorkflow(state);

    return output(
      say("goodbye"),
      [],
      { endCallRequested: true }
    );
  }

  // ----------------------------------------
  // GENERAL CANCELLATION POLICY QUESTION
  // ----------------------------------------

  if (intent === "cancellation_policy") {
    clearPendingCancellation(sessionId);

    resetWorkflow(state);

    state.stage = "offered_order_check";
    state.intent = "cancel_order";

    return output(say("cancellation_policy"));
  }

  // ----------------------------------------
  // EXPLICIT CANCELLATION CONFIRMATION
  // ----------------------------------------

  if (state.stage === "awaiting_confirmation") {
    if (isYes(message)) {
      const result = cancelOrder({
        sessionId,
        orderId: state.orderId,
        customerMessage: message,
      });

      events.push(
        createToolEvent(
          "cancel_order",
          result
        )
      );

      const orderId = state.orderId;

      resetWorkflow(state);

      if (
        result.success &&
        result.code === "ORDER_CANCELLED"
      ) {
        return output(
          say("cancelled", { orderId }),
          events
        );
      }

      return output(
        say("action_failed"),
        events
      );
    }

    // Any other response invalidates the
    // pending cancellation confirmation.

    clearPendingCancellation(sessionId);

    resetWorkflow(state);
  }

  // ----------------------------------------
  // CUSTOMER ACCEPTS ORDER ELIGIBILITY CHECK
  // ----------------------------------------

  if (
    state.stage === "offered_order_check" &&
    isYes(message)
  ) {
    state.stage = "awaiting_order";
    state.intent = "cancel_order";

    return output(say("ask_order"));
  }

  // ----------------------------------------
  // START A NEW ORDER REQUEST
  // ----------------------------------------

  if (
    intent === "cancel_order" ||
    intent === "track_order"
  ) {
    clearPendingCancellation(sessionId);

    resetWorkflow(state);

    state.intent = intent;
    state.stage = "awaiting_order";

    const verifiedOrder =
      getVerifiedOrder(sessionId);

    // Reuse an already verified order only
    // when the customer explicitly refers to it.

    const refersToVerifiedOrder =
      /same order|that order|this order|इसी ऑर्डर|उसी ऑर्डर/.test(
        message.toLowerCase()
      );

    if (
      verifiedOrder &&
      refersToVerifiedOrder
    ) {
      return handleVerifiedOrder(
        state,
        sessionId,
        verifiedOrder,
        language,
        settings,
        events
      );
    }

    return output(say("ask_order"));
  }

  // ----------------------------------------
  // COLLECT ORDER ID
  // ----------------------------------------

  if (state.stage === "awaiting_order") {
    const orderId = normalizeOrderId(
      message,
      true
    );

    if (orderId) {
      state.orderId = orderId;

      state.stage = "awaiting_phone";

      return output(say("ask_phone"));
    }

    // A clear new question can interrupt
    // credential collection.

    if (
      /^(what|how|why|when|where|can i|क्या|कैसे|कब)/i.test(
        message.trim()
      )
    ) {
      resetWorkflow(state);

      return {
        handled: false,
        toolEvents: [],
      };
    }

    return output(say("repeat_order"));
  }

  // ----------------------------------------
  // COLLECT PHONE VERIFICATION DIGITS
  // ----------------------------------------

  if (state.stage === "awaiting_phone") {
    // Customer may correct their order ID.

    const correctedOrder = normalizeOrderId(
      message,
      false
    );

    if (correctedOrder) {
      state.orderId = correctedOrder;

      return output(say("ask_phone"));
    }

    const phoneLast4 =
      normalizePhoneLast4(message);

    if (!phoneLast4) {
      if (
        /^(what|how|why|when|where|can i|क्या|कैसे|कब)/i.test(
          message.trim()
        )
      ) {
        resetWorkflow(state);

        return {
          handled: false,
          toolEvents: [],
        };
      }

      return output(say("repeat_phone"));
    }

    // Verification is performed directly
    // using customer-supplied credentials.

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

    if (!result.success || !result.order) {
      state.orderId = null;
      state.stage = "awaiting_order";

      return output(
        say("verification_failed"),
        events
      );
    }

    return handleVerifiedOrder(
      state,
      sessionId,
      result.order,
      language,
      settings,
      events
    );
  }

  // ----------------------------------------
  // GENERAL CONVERSATION
  // ----------------------------------------

  if (state.stage === "offered_order_check") {
    resetWorkflow(state);
  }

  // General questions are delegated to Groq.
  // Groq does not receive order execution tools.

  return {
    handled: false,
    toolEvents: [],
  };
}