import assert from "node:assert/strict";

import {
  normalizeOrderId,
  normalizePhoneLast4,
  normalizeCustomerMessage,
} from "./lib/inputNormalizer.js";

const orderHistory = [
  {
    role: "assistant",
    content: "Please provide your order ID.",
  },
];

const phoneHistory = [
  {
    role: "assistant",
    content:
      "Please provide the last four digits of your phone number.",
  },
];

const tests = [
  [
    "Separated order letters",
    normalizeOrderId("O r d 105"),
    "ORD-105",
  ],
  [
    "Missing O",
    normalizeOrderId("RD105"),
    "ORD-105",
  ],
  [
    "Spoken dash",
    normalizeOrderId("ORD dash 105"),
    "ORD-105",
  ],
  [
    "Spoken numbers",
    normalizeOrderId("ORD one zero five"),
    "ORD-105",
  ],
  [
    "Separated phone digits",
    normalizePhoneLast4("7 345"),
    "7345",
  ],
  [
    "Spoken phone digits",
    normalizePhoneLast4(
      "seven three four five"
    ),
    "7345",
  ],
  [
    "Hindi digits",
    normalizePhoneLast4("७३४५"),
    "7345",
  ],
  [
    "Ambiguous order ID",
    normalizeOrderId(
      "O r d one not one"
    ),
    null,
  ],
  [
    "Order context",
    normalizeCustomerMessage(
      "one zero five",
      orderHistory
    ),
    "ORD-105",
  ],
  [
    "Phone context",
    normalizeCustomerMessage(
      "7 345",
      phoneHistory
    ),
    "7345",
  ],
  [
    "Ordinary conversation",
    normalizeCustomerMessage(
      "I received my order 3 days ago.",
      []
    ),
    "I received my order 3 days ago.",
  ],
  [
    "Invalid phone length",
    normalizePhoneLast4("73456"),
    null,
  ],
];

let passed = 0;

for (const [name, actual, expected] of tests) {
  try {
    assert.equal(actual, expected);

    console.log("PASS:", name);

    passed++;
  } catch {
    console.error("FAIL:", name);
    console.error("Expected:", expected);
    console.error("Actual:", actual);
  }
}

console.log(
  `\n${passed}/${tests.length} tests passed.`
);

if (passed !== tests.length) {
  process.exitCode = 1;
}
