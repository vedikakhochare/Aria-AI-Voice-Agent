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

const SESSION_TIMEOUT = 30 * 60 * 1000;
const CONFIRMATION_TIMEOUT = 2 * 60 * 1000;

// ==========================================
// INPUT NORMALIZATION
// ==========================================

function normalizeDigits(value) {
  return String(value ?? "").replace(
    /[०-९]/g,
    (digit) => String(digit.charCodeAt(0) - 0x0966)
  );
}

function normalizeOrderId(value) {
  const cleaned = normalizeDigits(value)
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, "");

  const match = cleaned.match(/^(?:ORD)?(\d{3})$/);

  return match ? `ORD-${match[1]}` : "";
}

function normalizePhone(value) {
  return normalizeDigits(value)
    .trim()
    .replace(/[\s-]/g, "");
}

function publicOrder(order) {
  // Never expose phone verification digits.
  const { phoneLast4, ...details } = order;
  return structuredClone(details);
}

// ==========================================
// SESSION MANAGEMENT
// ==========================================

export function createSession() {
  const now = Date.now();

  // Remove expired sessions.

  for (const [id, session] of database.sessions) {
    if (session.expiresAt <= now) {
      database.sessions.delete(id);
    }
  }

  const sessionId = randomUUID();

  database.sessions.set(sessionId, {
    verifiedOrderId: null,
    pendingCancellation: null,
    failedAttempts: 0,
    toolsUsed: [],
    expiresAt: now + SESSION_TIMEOUT,
  });

  return sessionId;
}

function getSession(sessionId) {
  const session = database.sessions.get(sessionId);

  if (!session) return null;

  if (session.expiresAt <= Date.now()) {
    database.sessions.delete(sessionId);
    return null;
  }

  session.expiresAt = Date.now() + SESSION_TIMEOUT;

  return session;
}

export function endSession(sessionId) {
  database.sessions.delete(sessionId);
}

function recordTool(session, toolName) {
  session.toolsUsed.push(toolName);
}

// ==========================================
// TOOL 1: GET ORDER DETAILS
// ==========================================

export function getOrderDetails({
  sessionId,
  orderId,
  phoneLast4,
}) {
  const session = getSession(sessionId);

  if (!session) {
    return {
      success: false,
      code: "INVALID_SESSION",
      message: "Please start a new call.",
    };
  }

  recordTool(session, "get_order_details");

  const normalizedId = normalizeOrderId(orderId);
  const normalizedPhone = normalizePhone(phoneLast4);

  // Clear previous verification before a new attempt.

  session.verifiedOrderId = null;
  session.pendingCancellation = null;

  if (!normalizedId || !/^\d{4}$/.test(normalizedPhone)) {
    return {
      success: false,
      code: "MISSING_DETAILS",
      message:
        "Please provide a valid order ID and the last four digits of your phone number.",
    };
  }

  if (session.failedAttempts >= 5) {
    return {
      success: false,
      code: "VERIFICATION_LIMIT",
      message:
        "Too many unsuccessful verification attempts. Please contact human support.",
    };
  }

  const order = database.orders.find(
    (entry) =>
      entry.orderId === normalizedId &&
      entry.phoneLast4 === normalizedPhone
  );

  // Use the same error for incorrect ID and phone digits.

  if (!order) {
    session.failedAttempts += 1;

    return {
      success: false,
      code: "VERIFICATION_FAILED",
      message:
        "The order ID and phone digits could not be verified. Please check and try again.",
    };
  }

  session.verifiedOrderId = order.orderId;
  session.failedAttempts = 0;

  return {
    success: true,
    customerVerified: true,
    order: publicOrder(order),
    canCancel: order.status === "Processing",
  };
}

// ==========================================
// VERIFIED ORDER LOOKUP
// ==========================================

export function getVerifiedOrder(sessionId) {
  const session = getSession(sessionId);

  if (!session?.verifiedOrderId) {
    return null;
  }

  const order = database.orders.find(
    (entry) =>
      entry.orderId === session.verifiedOrderId
  );

  return order ? publicOrder(order) : null;
}

// ==========================================
// CANCELLATION POLICY
// ==========================================

function cancellationPolicy(order) {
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
// PREPARE CANCELLATION
// ==========================================

export function requestCancellation({
  sessionId,
  orderId,
}) {
  const session = getSession(sessionId);
  const normalizedId = normalizeOrderId(orderId);

  if (
    !session ||
    !normalizedId ||
    session.verifiedOrderId !== normalizedId
  ) {
    return {
      success: false,
      code: "VERIFICATION_REQUIRED",
      message:
        "The customer must verify this order before cancellation.",
    };
  }

  session.pendingCancellation = null;

  const order = database.orders.find(
    (entry) => entry.orderId === normalizedId
  );

  if (!order) {
    return {
      success: false,
      code: "ORDER_NOT_FOUND",
      message: "Unable to locate the order.",
    };
  }

  const policyError = cancellationPolicy(order);

  if (policyError) {
    return {
      success: false,
      code: "CANCELLATION_NOT_ALLOWED",
      message: policyError,
      status: order.status,
    };
  }

  session.pendingCancellation = {
    orderId: order.orderId,
    expiresAt: Date.now() + CONFIRMATION_TIMEOUT,
  };

  return {
    success: true,
    confirmationRequired: true,
    orderId: order.orderId,
    item: order.item,
    amount: order.amount,
    message:
      `Please confirm cancellation of ${order.orderId}, ` +
      `${order.item}, worth Rs. ${order.amount}.`,
  };
}

// ==========================================
// EXPLICIT CONFIRMATION VALIDATION
// ==========================================

function isExplicitConfirmation(message) {
  const normalized = String(message ?? "")
    .toLowerCase()
    .trim()
    .replace(/[.,!?।]/g, "")
    .replace(/\s+/g, " ");

  const confirmations = new Set([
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
    "haan cancel kar do",
    "ji haan",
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
  ]);

  return confirmations.has(normalized);
}

export function clearPendingCancellation(sessionId) {
  const session = getSession(sessionId);

  if (session) {
    session.pendingCancellation = null;
  }
}

// ==========================================
// TOOL 2: CANCEL ORDER
// ==========================================

export function cancelOrder({
  sessionId,
  orderId,
  customerMessage,
}) {
  const session = getSession(sessionId);
  const normalizedId = normalizeOrderId(orderId);

  if (
    !session ||
    !normalizedId ||
    session.verifiedOrderId !== normalizedId
  ) {
    return {
      success: false,
      code: "VERIFICATION_REQUIRED",
      message: "Order verification is required.",
    };
  }

  recordTool(session, "cancel_order");

  const order = database.orders.find(
    (entry) => entry.orderId === normalizedId
  );

  if (!order) {
    return {
      success: false,
      code: "ORDER_NOT_FOUND",
      message: "Unable to locate the order.",
    };
  }

  // Enforce the policy in actual backend code.

  const policyError = cancellationPolicy(order);

  if (policyError) {
    session.pendingCancellation = null;

    return {
      success: false,
      code: "CANCELLATION_NOT_ALLOWED",
      message: policyError,
    };
  }

  const pending = session.pendingCancellation;

  if (
    !pending ||
    pending.orderId !== normalizedId ||
    pending.expiresAt <= Date.now()
  ) {
    session.pendingCancellation = null;

    return {
      success: false,
      code: "CONFIRMATION_REQUIRED",
      message:
        "Ask the customer to confirm this cancellation first.",
    };
  }

  // The actual customer message must be supplied
  // by the API route, not generated by the AI.

  if (!isExplicitConfirmation(customerMessage)) {
    session.pendingCancellation = null;

    return {
      success: false,
      code: "NOT_CONFIRMED",
      message:
        "Cancellation was not explicitly confirmed.",
    };
  }

  // Update the actual demo database.

  order.status = "Cancelled";
  order.notes = "Cancelled by customer through Aria.";
  order.cancelledAt = new Date().toISOString();

  session.pendingCancellation = null;

  return {
    success: true,
    code: "ORDER_CANCELLED",
    order: publicOrder(order),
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
  const session = getSession(sessionId);

  if (!session) {
    return {
      success: false,
      code: "INVALID_SESSION",
      message: "Please start a new call.",
    };
  }

  recordTool(session, "transfer_to_human");

  const order = getVerifiedOrder(sessionId);

  const handoff = {
    handoffId: `HND-${randomUUID().slice(0, 8).toUpperCase()}`,
    customerName: order?.customerName || "Unverified customer",
    orderId: order?.orderId || null,
    customerVerified: Boolean(order),
    reason: String(reason || "Human support requested").slice(0, 300),
    summary: String(summary || "Customer requires assistance.").slice(0, 1000),
    status: "Awaiting human agent",
    simulated: true,
    createdAt: new Date().toISOString(),
  };

  database.handoffs.push(handoff);
  session.pendingCancellation = null;

  return {
    success: true,
    handedOffToHuman: true,
    handoff: structuredClone(handoff),
    message:
      "A simulated human support handoff has been created.",
  };
}

// ==========================================
// CALL SESSION RECORD
// ==========================================

export function getSessionRecord(sessionId) {
  const session = getSession(sessionId);

  if (!session) return null;

  return {
    customerVerified: Boolean(session.verifiedOrderId),
    orderId: session.verifiedOrderId,
    toolsUsed: [...new Set(session.toolsUsed)],
    pendingCancellation: Boolean(
      session.pendingCancellation &&
      session.pendingCancellation.expiresAt > Date.now()
    ),
  };
}

// ==========================================
// DEMO DATA HELPERS
// ==========================================

export function getDemoOrders() {
  return structuredClone(database.orders);
}

export function getHandoffs() {
  return structuredClone(database.handoffs);
}

export function resetDemoData() {
  database.orders = structuredClone(originalOrders);
  database.handoffs = [];
  database.sessions.clear();

  return {
    success: true,
    message: "Original demo data restored.",
  };
}