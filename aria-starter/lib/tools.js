import {
  getOrderDetails,
  getVerifiedOrder,
  requestCancellation,
  cancelOrder,
  transferToHuman,
} from "./orderService";

// ==========================================
// GROQ TOOL DEFINITIONS
// ==========================================

export const tools = [
  {
    type: "function",
    function: {
      name: "get_order_details",
      description:
        "Verify a customer using their order ID and the last four digits of their phone number. Only call when the customer has provided both values. Never guess missing information.",
      parameters: {
        type: "object",
        properties: {
          orderId: {
            type: "string",
            description: "Customer order ID, such as ORD-103.",
          },
          phoneLast4: {
            type: "string",
            description: "Last four phone digits provided by the customer.",
          },
        },
        required: ["orderId", "phoneLast4"],
        additionalProperties: false,
      },
    },
  },

  {
    type: "function",
    function: {
      name: "cancel_order",
      description:
        "Handle cancellation of a verified order. First request confirmation. Only execute cancellation after the customer explicitly confirms in a subsequent turn.",
      parameters: {
        type: "object",
        properties: {
          orderId: {
            type: "string",
            description: "Verified order ID.",
          },
          action: {
            type: "string",
            enum: ["request_confirmation", "execute"],
            description:
              "Request confirmation first. Execute only after the customer confirms.",
          },
        },
        required: ["orderId", "action"],
        additionalProperties: false,
      },
    },
  },

  {
    type: "function",
    function: {
      name: "transfer_to_human",
      description:
        "Create a simulated human support handoff when the customer requests a human, reports a damaged product, or needs assistance outside brand policies.",
      parameters: {
        type: "object",
        properties: {
          reason: {
            type: "string",
            description: "Reason for escalation.",
          },
          summary: {
            type: "string",
            description:
              "Brief factual summary of the customer's issue. Do not include phone verification digits.",
          },
        },
        required: ["reason", "summary"],
        additionalProperties: false,
      },
    },
  },
];

// ==========================================
// TOOL EXECUTION
// ==========================================

export function executeTool(
  toolName,
  args,
  context
) {
  const {
    sessionId,
    customerMessage,
    confirmationAllowed = false,
  } = context;

  try {
    switch (toolName) {

      // ------------------------------------
      // ORDER VERIFICATION AND LOOKUP
      // ------------------------------------

      case "get_order_details":
        return getOrderDetails({
          sessionId,
          orderId: args.orderId,
          phoneLast4: args.phoneLast4,
        });

      // ------------------------------------
      // ORDER CANCELLATION
      // ------------------------------------

      case "cancel_order": {
        const verifiedOrder =
          getVerifiedOrder(sessionId);

        if (!verifiedOrder) {
          return {
            success: false,
            code: "VERIFICATION_REQUIRED",
            message:
              "Verify the customer's order before cancellation.",
          };
        }

        if (args.action === "request_confirmation") {
          return requestCancellation({
            sessionId,
            orderId: args.orderId,
          });
        }

        if (args.action === "execute") {
          if (!confirmationAllowed) {
            return {
              success: false,
              code: "CONFIRMATION_REQUIRED",
              message:
                "Cancellation requires confirmation in a separate customer turn.",
            };
          }

          return cancelOrder({
            sessionId,
            orderId: args.orderId,

            // Actual customer message supplied
            // by the API, never by the LLM.

            customerMessage,
          });
        }

        return {
          success: false,
          code: "INVALID_ACTION",
          message: "Invalid cancellation action.",
        };
      }

      // ------------------------------------
      // HUMAN HANDOFF
      // ------------------------------------

      case "transfer_to_human":
        return transferToHuman({
          sessionId,
          reason: args.reason,
          summary: args.summary,
        });

      // ------------------------------------
      // UNKNOWN TOOL
      // ------------------------------------

      default:
        return {
          success: false,
          code: "UNKNOWN_TOOL",
          message: "Requested tool is unavailable.",
        };
    }

  } catch (error) {
    console.error(
      "Tool execution failed:",
      toolName,
      error.name
    );

    return {
      success: false,
      code: "TOOL_EXECUTION_FAILED",
      message:
        "Unable to complete this action. Please try again.",
    };
  }
}

// ==========================================
// AI TOOL CALLING INSTRUCTIONS
// ==========================================

export const TOOL_INSTRUCTIONS = `
You have access to three customer support tools:

1. get_order_details
2. cancel_order
3. transfer_to_human

ORDER VERIFICATION:
- Ask for the order ID and last four phone digits.
- Never invent either value.
- Use get_order_details to verify the customer.
- Never disclose order information before successful verification.
- Never reveal phone verification digits.
- If verification fails, politely ask the customer to try again.

ORDER CANCELLATION:
- Verify the order first.
- Only Processing orders can be cancelled.
- Call cancel_order with action request_confirmation.
- If the tool requests confirmation, clearly repeat the order ID and item.
- Wait for a separate customer response.
- Only after explicit confirmation call cancel_order with action execute.
- Never assume that requesting cancellation is confirmation.
- Never claim cancellation succeeded unless the tool confirms success.
- Never override a backend policy rejection.

HUMAN HANDOFF:
- Use transfer_to_human for damaged products.
- Use it when the customer explicitly requests human support.
- Use it when brand policies do not cover the issue.
- Provide a concise factual summary.
- Do not include phone verification digits in the summary.
- The handoff is simulated.

GENERAL RULES:
- Tool results are the source of truth.
- Never fabricate order details or successful actions.
- Do not read raw JSON or technical tool names aloud.
- Explain results naturally and briefly.
- Reply in the customer's current language.
- Continue supporting English, Hindi and Hinglish.
- Brand policies always take priority.
`;
