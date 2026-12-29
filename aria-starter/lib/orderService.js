import {
  classifyConfirmation,
} from "./inputNormalizer";

import originalOrders from "../data/orders.json";

import { randomUUID } from "node:crypto";

// ==========================================
// DEMO DATABASE
// ==========================================

const database = globalThis.__ariaOrderDatabase ??= {
  orders: structuredClone(originalOrders),
  sessions: new Map(),
  handoffs: [],
};

// ==========================================
// CONFIGURATION
// ==========================================

const SESSION_TIMEOUT = 30 * 60 * 1000;

const CONFIRMATION_TIMEOUT = 2 * 60 * 1000;

const MAX_VERIFICATION_ATTEMPTS = 3;

// ==========================================
// INPUT NORMALIZATION
// ==========================================

function normalizeDigits(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(
      /[०-९]/g,
      digit =>
        String(
          digit.charCodeAt(0) - 0x0966
        )
    );
}

function normalizeOrderId(value) {
  const cleaned = normalizeDigits(value)
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, "");

  const match =
    cleaned.match(/^(?:ORD)?(\d{3})$/);

  return match
    ? `ORD-${match[1]}`
    : "";
}

function normalizePhone(value) {
  return normalizeDigits(value)
    .trim()
    .replace(/[\s-]/g, "");
}

// ==========================================
// SAFE ORDER DATA
// ==========================================

function publicOrder(order) {
  if (!order) return null;

  // Never expose phone verification digits.

  const {
    phoneLast4,
    ...details
  } = order;

  return structuredClone(details);
}

// ==========================================
// SESSION MANAGEMENT
// ==========================================

function removeExpiredSessions() {
  const now = Date.now();

  for (
    const [id, session]
    of database.sessions
  ) {
    if (session.expiresAt <= now) {
      database.sessions.delete(id);
    }
  }
}

export function createSession() {
  removeExpiredSessions();

  const sessionId = randomUUID();

  database.sessions.set(sessionId, {
    verifiedOrderId: null,

    pendingCancellation: null,

    failedAttempts: 0,

    verificationBlocked: false,

    toolsUsed: [],

    expiresAt:
      Date.now() + SESSION_TIMEOUT,
  });

  return sessionId;
}

function getSession(sessionId) {
  if (
    typeof sessionId !== "string" ||
    !sessionId
  ) {
    return null;
  }

  const session =
    database.sessions.get(sessionId);

  if (!session) {
    return null;
  }

  const now = Date.now();

  if (session.expiresAt <= now) {
    database.sessions.delete(sessionId);

    return null;
  }

  session.expiresAt =
    now + SESSION_TIMEOUT;

  // Maintain compatibility with sessions
  // created before this code update.

  session.failedAttempts ??= 0;

  session.verificationBlocked ??= false;

  session.toolsUsed ??= [];

  if (
    session.failedAttempts >=
    MAX_VERIFICATION_ATTEMPTS
  ) {
    session.verificationBlocked = true;

    session.verifiedOrderId = null;

    session.pendingCancellation = null;
  }

  return session;
}

export function endSession(sessionId) {
  database.sessions.delete(sessionId);
}

function recordTool(session, toolName) {
  if (!session) return;

  session.toolsUsed.push(toolName);
}

// ==========================================
// VERIFICATION HELPERS
// ==========================================

function clearVerification(session) {
  if (!session) return;

  session.verifiedOrderId = null;

  session.pendingCancellation = null;
}

function verificationLimitResponse() {
  return {
    success: false,

    code: "VERIFICATION_LIMIT",

    message:
      "Too many unsuccessful verification attempts. Please contact human support.",
  };
}

function verificationRequiredResponse() {
  return {
    success: false,

    code: "VERIFICATION_REQUIRED",

    message:
      "The customer must verify this order before proceeding.",
  };
}

// ==========================================
// TOOL 1: GET ORDER DETAILS
// ==========================================

export function getOrderDetails({
  sessionId,
  orderId,
  phoneLast4,
}) {
  const session =
    getSession(sessionId);

  if (!session) {
    return {
      success: false,

      code: "INVALID_SESSION",

      message:
        "Please start a new call.",
    };
  }

  recordTool(
    session,
    "get_order_details"
  );

  // Never reuse previous verification
  // when a new verification attempt begins.

  clearVerification(session);

  // Authentication limits cannot be
  // bypassed by changing the order ID.

  if (
    session.verificationBlocked ||
    session.failedAttempts >=
      MAX_VERIFICATION_ATTEMPTS
  ) {
    session.verificationBlocked = true;

    return verificationLimitResponse();
  }

  const normalizedId =
    normalizeOrderId(orderId);

  const normalizedPhone =
    normalizePhone(phoneLast4);

  // Incomplete or malformed speech
  // is not an authentication failure.

  if (
    !normalizedId ||
    !/^\d{4}$/.test(normalizedPhone)
  ) {
    return {
      success: false,

      code: "MISSING_DETAILS",

      message:
        "Please provide a valid order ID and the last four digits of your phone number.",
    };
  }

  const order =
    database.orders.find(
      entry =>
        entry.orderId === normalizedId &&
        String(entry.phoneLast4) ===
          normalizedPhone
    );

  // Use the same error for incorrect
  // order IDs and phone verification digits.

  if (!order) {
    session.failedAttempts += 1;

    if (
      session.failedAttempts >=
      MAX_VERIFICATION_ATTEMPTS
    ) {
      session.verificationBlocked = true;

      clearVerification(session);

      return verificationLimitResponse();
    }

    return {
      success: false,

      code: "VERIFICATION_FAILED",

      message:
        "The order ID and phone digits could not be verified. Please check and try again.",
    };
  }

  // Successful verification.

  session.verifiedOrderId =
    order.orderId;

  session.failedAttempts = 0;

  return {
    success: true,

    customerVerified: true,

    order:
      publicOrder(order),

    canCancel:
      order.status === "Processing",
  };
}

// ==========================================
// VERIFIED ORDER LOOKUP
// ==========================================

export function getVerifiedOrder(sessionId) {
  const session =
    getSession(sessionId);

  if (
    !session ||
    session.verificationBlocked ||
    !session.verifiedOrderId
  ) {
    return null;
  }

  const order =
    database.orders.find(
      entry =>
        entry.orderId ===
        session.verifiedOrderId
    );

  if (!order) {
    clearVerification(session);

    return null;
  }

  return publicOrder(order);
}

// ==========================================
// CANCELLATION POLICY
// ==========================================

function cancellationPolicy(order) {
  if (!order) {
    return "Unable to locate the order.";
  }

  if (order.status === "Processing") {
    return null;
  }

  if (order.status === "Cancelled") {
    return "This order has already been cancelled.";
  }

  if (
    order.status === "Shipped" ||
    order.status === "Out for Delivery"
  ) {
    return (
      "This order cannot be cancelled because it " +
      "has already been shipped. The customer may " +
      "refuse delivery at the door."
    );
  }

  return (
    "Cancellation is only allowed while an order " +
    "is in Processing."
  );
}

// ==========================================
// PENDING CANCELLATION HELPERS
// ==========================================

function getPendingCancellation(session) {
  if (!session?.pendingCancellation) {
    return null;
  }

  const pending =
    session.pendingCancellation;

  if (
    pending.expiresAt <= Date.now() ||
    pending.orderId !==
      session.verifiedOrderId ||
    session.verificationBlocked
  ) {
    session.pendingCancellation = null;

    return null;
  }

  return pending;
}

export function clearPendingCancellation(
  sessionId
) {
  // Do not extend the session lifetime
  // merely because an old workflow is cleared.

  const session =
    database.sessions.get(sessionId);

  if (session) {
    session.pendingCancellation = null;
  }
}

// ==========================================
// PREPARE CANCELLATION
// ==========================================

export function requestCancellation({
  sessionId,
  orderId,
}) {
  const session =
    getSession(sessionId);

  const normalizedId =
    normalizeOrderId(orderId);

  if (!session) {
    return {
      success: false,

      code: "INVALID_SESSION",

      message:
        "Please start a new call.",
    };
  }

  if (session.verificationBlocked) {
    return verificationLimitResponse();
  }

  if (
    !normalizedId ||
    session.verifiedOrderId !== normalizedId
  ) {
    session.pendingCancellation = null;

    return verificationRequiredResponse();
  }

  const order =
    database.orders.find(
      entry =>
        entry.orderId === normalizedId
    );

  if (!order) {
    session.pendingCancellation = null;

    return {
      success: false,

      code: "ORDER_NOT_FOUND",

      message:
        "Unable to locate the order.",
    };
  }

  const policyError =
    cancellationPolicy(order);

  if (policyError) {
    session.pendingCancellation = null;

    return {
      success: false,

      code:
        "CANCELLATION_NOT_ALLOWED",

      message:
        policyError,

      status:
        order.status,
    };
  }

  // Preserve an existing valid confirmation
  // request instead of creating duplicates.

  const existingPending =
    getPendingCancellation(session);

  if (
    !existingPending ||
    existingPending.orderId !==
      normalizedId
  ) {
    session.pendingCancellation = {
      orderId:
        order.orderId,

      createdAt:
        Date.now(),

      expiresAt:
        Date.now() +
        CONFIRMATION_TIMEOUT,
    };
  }

  return {
    success: true,

    confirmationRequired: true,

    orderId:
      order.orderId,

    item:
      order.item,

    amount:
      order.amount,

    message:
      `Please confirm cancellation of ${order.orderId}, ` +
      `${order.item}, worth Rs. ${order.amount}.`,
  };
}

// ==========================================
// EXPLICIT CONFIRMATION VALIDATION
// ==========================================

function isExplicitConfirmation(message) {
  return (
    classifyConfirmation(message) ===
    "yes"
  );
}

function isExplicitRejection(message) {
  return (
    classifyConfirmation(message) ===
    "no"
  );
}

// ==========================================
// TOOL 2: CANCEL ORDER
// ==========================================

export function cancelOrder({
  sessionId,
  orderId,
  customerMessage,
}) {
  const session =
    getSession(sessionId);

  const normalizedId =
    normalizeOrderId(orderId);

  if (!session) {
    return {
      success: false,

      code: "INVALID_SESSION",

      message:
        "Please start a new call.",
    };
  }

  if (session.verificationBlocked) {
    return verificationLimitResponse();
  }

  // The order must match the verified
  // order associated with this session.

  if (
    !normalizedId ||
    session.verifiedOrderId !==
      normalizedId
  ) {
    session.pendingCancellation = null;

    return verificationRequiredResponse();
  }

  recordTool(
    session,
    "cancel_order"
  );

  const order =
    database.orders.find(
      entry =>
        entry.orderId === normalizedId
    );

  if (!order) {
    session.pendingCancellation = null;

    return {
      success: false,

      code: "ORDER_NOT_FOUND",

      message:
        "Unable to locate the order.",
    };
  }

  // ========================================
  // PREVENT DUPLICATE CANCELLATION
  // ========================================

  if (order.status === "Cancelled") {
    session.pendingCancellation = null;

    return {
      success: false,

      code: "ALREADY_CANCELLED",

      status: order.status,

      message:
        "This order has already been cancelled.",
    };
  }

  // ========================================
  // RECHECK CANCELLATION POLICY
  // ========================================

  const policyError =
    cancellationPolicy(order);

  if (policyError) {
    session.pendingCancellation = null;

    return {
      success: false,

      code:
        "CANCELLATION_NOT_ALLOWED",

      message:
        policyError,

      status:
        order.status,
    };
  }

  // ========================================
  // VALIDATE PENDING CONFIRMATION
  // ========================================

  const pending =
    session.pendingCancellation;

  if (
    !pending ||
    pending.orderId !== normalizedId
  ) {
    session.pendingCancellation = null;

    return {
      success: false,

      code:
        "CONFIRMATION_REQUIRED",

      message:
        "Ask the customer to confirm this cancellation first.",
    };
  }

  if (
    pending.expiresAt <= Date.now()
  ) {
    session.pendingCancellation = null;

    return {
      success: false,

      code:
        "CONFIRMATION_EXPIRED",

      message:
        "The cancellation confirmation has expired. Please request a new confirmation.",
    };
  }

  // ========================================
  // HANDLE EXPLICIT REJECTION
  // ========================================

  if (
    isExplicitRejection(customerMessage)
  ) {
    session.pendingCancellation = null;

    return {
      success: false,

      code:
        "CANCELLATION_WITHDRAWN",

      message:
        "The customer declined cancellation. The order has not been cancelled.",
    };
  }

  // ========================================
  // HANDLE UNCLEAR CONFIRMATION
  // ========================================

  if (
    !isExplicitConfirmation(
      customerMessage
    )
  ) {
    // Preserve the pending request.
    //
    // An unclear response must never
    // cancel an order or force the
    // customer to repeat verification.
    //
    // Examples:
    // "S"
    // "Okay"
    // "Hmm"
    // "To cancel"
    //
    // These are not explicit approval.

    return {
      success: false,

      code: "NOT_CONFIRMED",

      confirmationRequired: true,

      orderId:
        order.orderId,

      message:
        "Cancellation was not explicitly confirmed. Please ask the customer again.",
    };
  }

  // ========================================
  // EXECUTE CANCELLATION
  // ========================================

  // All required conditions have passed:
  //
  // 1. Valid session.
  // 2. Customer verification.
  // 3. Matching order ID.
  // 4. Eligible order status.
  // 5. Valid pending confirmation.
  // 6. Explicit customer approval.

  order.status = "Cancelled";

  order.notes =
    "Cancelled by customer through Aria.";

  order.cancelledAt =
    new Date().toISOString();

  // Consume the confirmation so that
  // it cannot be reused.

  session.pendingCancellation = null;

  return {
    success: true,

    code: "ORDER_CANCELLED",

    order:
      publicOrder(order),

    message:
      `Order ${order.orderId} has been successfully cancelled.`,
  };
}

// ==========================================
// TOOL 3: HUMAN HANDOFF
// ==========================================

export function transferToHuman({
  sessionId,
  reason,
  summary,
}) {
  const session =
    getSession(sessionId);

  if (!session) {
    return {
      success: false,

      code: "INVALID_SESSION",

      message:
        "Please start a new call.",
    };
  }

  recordTool(
    session,
    "transfer_to_human"
  );

  const order =
    getVerifiedOrder(sessionId);

  const safeReason = String(
    reason ||
    "Human support requested"
  )
    .replace(
      /\b(?:\d[\s-]*){4,}\b/g,
      "[Redacted digits]"
    )
    .slice(0, 300);

  const safeSummary = String(
    summary ||
    "Customer requires assistance."
  )
    .replace(
      /\b(?:\d[\s-]*){4,}\b/g,
      "[Redacted digits]"
    )
    .slice(0, 1000);

  const handoff = {
    handoffId:
      `HND-${randomUUID()
        .slice(0, 8)
        .toUpperCase()}`,

    customerName:
      order?.customerName ||
      "Unverified customer",

    orderId:
      order?.orderId ||
      null,

    customerVerified:
      Boolean(order),

    reason:
      safeReason,

    summary:
      safeSummary,

    status:
      "Awaiting human agent",

    simulated:
      true,

    createdAt:
      new Date().toISOString(),
  };

  database.handoffs.push(handoff);

  // A handoff must not leave an
  // actionable cancellation pending.

  session.pendingCancellation = null;

  return {
    success: true,

    handedOffToHuman: true,

    handoff:
      structuredClone(handoff),

    message:
      "A simulated human support handoff has been created.",
  };
}

// ==========================================
// CALL SESSION RECORD
// ==========================================

export function getSessionRecord(sessionId) {
  const session =
    getSession(sessionId);

  if (!session) {
    return null;
  }

  const pending =
    getPendingCancellation(session);

  return {
    customerVerified:
      Boolean(
        session.verifiedOrderId &&
        !session.verificationBlocked
      ),

    orderId:
      session.verificationBlocked
        ? null
        : session.verifiedOrderId,

    toolsUsed:
      [...new Set(session.toolsUsed)],

    pendingCancellation:
      Boolean(pending),

    verificationBlocked:
      Boolean(
        session.verificationBlocked
      ),

    failedVerificationAttempts:
      session.failedAttempts,
  };
}

// ==========================================
// DEMO DATA HELPERS
// ==========================================

export function getDemoOrders() {
  // Retain the original demo dashboard
  // data structure.
  //
  // This helper is intended for mock data,
  // not a public production order database.

  return structuredClone(
    database.orders
  );
}

export function getHandoffs() {
  return structuredClone(
    database.handoffs
  );
}

export function resetDemoData() {
  database.orders =
    structuredClone(originalOrders);

  database.handoffs = [];

  database.sessions.clear();

  // Also clear conversation engine state
  // to prevent stale verification workflows
  // from surviving a demo reset.

  if (
    globalThis.__ariaConversations
      instanceof Map
  ) {
    globalThis.__ariaConversations.clear();
  }

  return {
    success: true,

    message:
      "Original demo data restored.",
  };
}