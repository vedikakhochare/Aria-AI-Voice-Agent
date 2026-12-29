import assert from "node:assert/strict";

import {
  parseOrderId,
  normalizePhoneLast4,
  isYes,
  isNo,
} from "./lib/inputNormalizer.js";

const orderTests = [
  ["ORD-103", "ORD-103", false],
  ["103.", "ORD-103", false],
  ["103\\.", "ORD-103", false],
  ["one zero three", "ORD-103", false],
  ["O R D 103", "ORD-103", false],
  ["0RD 01:03", "ORD-103", true],
  ["D 01:03", "ORD-103", true],
  ["RD 103", "ORD-103", true],
  ["103103", "ORD-103", true],
  ["01:03", "ORD-103", true],
  ["१०३", "ORD-103", false],
  ["एक शून्य तीन", "ORD-103", false],
  ["03", null, false],
  ["1177", null, false],
  ["0 3 01:03", null, false],
  ["hello", null, false],
];

let passed = 0;

for (const [input, expected, ambiguous] of orderTests) {
  const result = parseOrderId(input, true);

  assert.equal(
    result?.orderId || null,
    expected,
    `Incorrect order ID for ${input}`
  );

  if (result) {
    assert.equal(
      result.ambiguous,
      ambiguous,
      `Incorrect ambiguity flag for ${input}`
    );
  }

  console.log(`PASS: ${input}`);

  passed++;
}

const phoneTests = [
  ["1177", "1177"],
  ["1 1 7 7", "1177"],
  ["one one seven seven", "1177"],
  ["११७७", "1177"],
  ["last four digits are 1177", "1177"],
  ["177", null],
  ["11771177", null],
  ["hello", null],
];

for (const [input, expected] of phoneTests) {
  assert.equal(
    normalizePhoneLast4(input),
    expected
  );

  console.log(`PASS: ${input}`);

  passed++;
}

assert.equal(isYes("Yes, cancel it."), true);
assert.equal(isYes("हाँ"), true);
assert.equal(isYes("Yes, don't cancel it"), false);
assert.equal(isNo("Don't cancel."), true);

passed += 4;

console.log(
  `\nAll ${passed} tests passed successfully.`
);