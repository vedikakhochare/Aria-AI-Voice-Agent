import { NextResponse } from "next/server";

import {
  parseOrderId,
  normalizePhoneLast4,
  extractSpokenDigits,
  normalizeConfirmation,
  classifyConfirmation,
} from "../../../lib/inputNormalizer";

export const runtime = "nodejs";

// ==========================================
// CONFIGURATION
// ==========================================

const MIN_CONFIDENCE = 0.75;

const CREDENTIAL_CONFIDENCE = 0.65;

const PARTIAL_CREDENTIAL_CONFIDENCE = 0.55;

const CONFIRMATION_CONFIDENCE = 0.85;

const AMBIGUOUS_CONFIDENCE = 0.55;

const MAX_AUDIO_SIZE = 4000000;

const REQUEST_TIMEOUT = 15000;

const VALID_CONTEXTS = new Set([
  "general",
  "order",
  "phone",
  "confirmation",
]);

// ==========================================
// LANGUAGE SCRIPT VALIDATION
// ==========================================

function hasUnsupportedScript(text) {
  return Array.from(String(text ?? "")).some(
    character =>
      /\p{L}/u.test(character) &&
      !/[\p{Script=Latin}\p{Script=Devanagari}]/u.test(
        character
      )
  );
}

// ==========================================
// CONFIDENCE VALIDATION
// ==========================================

function normalizeConfidence(value) {
  const confidence = Number(value);

  if (!Number.isFinite(confidence)) {
    return 0;
  }

  return Math.min(
    1,
    Math.max(0, confidence)
  );
}

// ==========================================
// TRANSCRIPTION CLEANING
// ==========================================

function cleanTranscript(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ==========================================
// CREDENTIAL RECOGNITION
// ==========================================

function isRecognizableCredential(
  transcript,
  context
) {
  if (context === "order") {
    return Boolean(
      parseOrderId(transcript, true)
    );
  }

  if (context === "phone") {
    return Boolean(
      normalizePhoneLast4(transcript)
    );
  }

  return false;
}

// ==========================================
// PARTIAL CREDENTIAL DETECTION
// ==========================================

function isPartialCredential(
  transcript,
  context
) {
  if (
    context !== "order" &&
    context !== "phone"
  ) {
    return false;
  }

  const digits =
    extractSpokenDigits(transcript);

  if (!digits) {
    return false;
  }

  if (context === "order") {
    return (
      digits.length > 0 &&
      digits.length !== 3
    );
  }

  if (context === "phone") {
    return (
      digits.length > 0 &&
      digits.length !== 4
    );
  }

  return false;
}

// ==========================================
// WORD CONFIDENCE
// ==========================================

function getWordConfidence(words = []) {
  if (!Array.isArray(words)) {
    return {
      average: null,
      minimum: null,
      count: 0,
    };
  }

  const confidenceValues = words
    .filter(
      word =>
        typeof word?.confidence === "number" &&
        Number.isFinite(word.confidence)
    )
    .map(
      word =>
        normalizeConfidence(word.confidence)
    );

  if (!confidenceValues.length) {
    return {
      average: null,
      minimum: null,
      count: 0,
    };
  }

  const total = confidenceValues.reduce(
    (sum, value) => sum + value,
    0
  );

  return {
    average:
      total / confidenceValues.length,

    minimum:
      Math.min(...confidenceValues),

    count:
      confidenceValues.length,
  };
}

// ==========================================
// DEEPGRAM REQUEST PARAMETERS
// ==========================================

function buildDeepgramParams(context) {
  const params = new URLSearchParams({
    model: "nova-3",

    language: "multi",

    smart_format: "false",

    punctuate: "true",

    filler_words: "false",

    numerals: "false",
  });

  // Preserve spoken digit sequences instead
  // of formatting them as dates or times.

  if (
    context === "order" ||
    context === "phone"
  ) {
    params.set(
      "punctuate",
      "false"
    );
  }

  // Context-specific recognition hints.
  //
  // These are not credential values.
  // Never bias recognition toward a particular
  // customer's order ID or phone number.

  const keyterms = {
    general: [
      "Aura Skincare",
      "Hydrating Sunscreen",
      "Vitamin C Serum",
      "Green Tea Face Wash",
      "Night Repair Cream",
      "Rose Toner",
      "Skincare Gift Box",
    ],

    order: [
      "order ID",
      "order number",
      "order reference",
      "ऑर्डर नंबर",
      "ऑर्डर आईडी",
    ],

    phone: [
      "last four digits",
      "phone number",
      "registered phone number",
      "फोन नंबर",
      "अंतिम चार अंक",
    ],

    // Avoid biasing recognition toward yes
    // or no during sensitive confirmations.

    confirmation: [],
  };

  for (
    const keyterm of keyterms[context] || []
  ) {
    params.append(
      "keyterm",
      keyterm
    );
  }

  return params;
}

// ==========================================
// CONFIDENCE THRESHOLD SELECTION
// ==========================================

function getRequiredConfidence({
  context,
  transcript,
  credentialRecognized,
  partialCredential,
}) {
  const confirmation =
    classifyConfirmation(transcript);

  // Explicit confirmations receive a
  // stricter threshold than normal speech.

  if (
    context === "confirmation" &&
    (
      confirmation === "yes" ||
      confirmation === "no"
    )
  ) {
    return CONFIRMATION_CONFIDENCE;
  }

  // Ambiguous confirmation responses
  // should reach the conversation engine
  // so Aria can request clarification.

  if (
    context === "confirmation" &&
    confirmation === "ambiguous"
  ) {
    return AMBIGUOUS_CONFIDENCE;
  }

  if (credentialRecognized) {
    return CREDENTIAL_CONFIDENCE;
  }

  if (partialCredential) {
    return PARTIAL_CREDENTIAL_CONFIDENCE;
  }

  // Keep support-offer confirmations
  // reasonably strict during verification.

  if (
    (
      context === "order" ||
      context === "phone"
    ) &&
    (
      confirmation === "yes" ||
      confirmation === "no"
    )
  ) {
    return CONFIRMATION_CONFIDENCE;
  }

  return MIN_CONFIDENCE;
}

// ==========================================
// MAIN TRANSCRIPTION API
// ==========================================

export async function POST(request) {
  const startTime = Date.now();

  try {
    const apiKey =
      process.env.DEEPGRAM_API_KEY;

    // ======================================
    // API KEY VALIDATION
    // ======================================

    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,

          error:
            "Deepgram API key is missing.",
        },
        {
          status: 500,
        }
      );
    }

    // ======================================
    // FORM DATA VALIDATION
    // ======================================

    let formData;

    try {
      formData =
        await request.formData();

    } catch {
      return NextResponse.json(
        {
          success: false,

          error:
            "Invalid audio request.",
        },
        {
          status: 400,
        }
      );
    }

    const audio =
      formData.get("audio");

    const requestedContext = String(
      formData.get("context") ||
      "general"
    )
      .toLowerCase()
      .trim();

    const context =
      VALID_CONTEXTS.has(requestedContext)
        ? requestedContext
        : "general";

    // ======================================
    // AUDIO VALIDATION
    // ======================================

    if (
      !audio ||
      typeof audio.arrayBuffer !== "function"
    ) {
      return NextResponse.json(
        {
          success: false,

          error:
            "No audio received.",
        },
        {
          status: 400,
        }
      );
    }

    if (
      audio.size === 0 ||
      audio.size > MAX_AUDIO_SIZE
    ) {
      return NextResponse.json(
        {
          success: false,

          error:
            "Invalid audio file size.",
        },
        {
          status: 400,
        }
      );
    }

    const audioBuffer =
      await audio.arrayBuffer();

    if (!audioBuffer.byteLength) {
      return NextResponse.json(
        {
          success: false,

          error:
            "Empty audio recording.",
        },
        {
          status: 400,
        }
      );
    }

    console.debug(
      "[Aria STT] Context:",
      context
    );

    console.debug(
      "[Aria STT] Audio size:",
      audioBuffer.byteLength
    );

    // ======================================
    // BUILD DEEPGRAM REQUEST
    // ======================================

    const params =
      buildDeepgramParams(context);

    const endpoint =
      `https://api.deepgram.com/v1/listen?${params.toString()}`;

    const timeoutSignal =
      AbortSignal.timeout(
        REQUEST_TIMEOUT
      );

    const response = await fetch(
      endpoint,
      {
        method: "POST",

        headers: {
          Authorization:
            `Token ${apiKey}`,

          "Content-Type":
            audio.type ||
            "audio/webm",
        },

        body:
          audioBuffer,

        signal:
          AbortSignal.any([
            request.signal,
            timeoutSignal,
          ]),
      }
    );

    // ======================================
    // DEEPGRAM ERROR HANDLING
    // ======================================

    if (!response.ok) {
      console.error(
        "[Aria STT] Deepgram status:",
        response.status
      );

      return NextResponse.json(
        {
          success: false,

          error:
            "Speech recognition service failed.",
        },
        {
          status: 502,
        }
      );
    }

    // ======================================
    // EXTRACT TRANSCRIPTION
    // ======================================

    const data =
      await response.json();

    const alternative =
      data.results?.channels?.[0]
        ?.alternatives?.[0];

    const transcript =
      cleanTranscript(
        alternative?.transcript
      );

    const confidence =
      normalizeConfidence(
        alternative?.confidence
      );

    const words =
      Array.isArray(alternative?.words)
        ? alternative.words
        : [];

    const wordConfidence =
      getWordConfidence(words);

    const responseTime =
      Date.now() - startTime;

    // ======================================
    // RESPONSE HELPERS
    // ======================================

    function reject(reason) {
      console.debug(
        "[Aria STT] Rejected:",
        {
          context,
          confidence,
          reason,
        }
      );

      return NextResponse.json({
        success: true,

        transcript: "",

        confidence,

        accepted: false,

        responseTime,

        reason,

        context,
      });
    }

    function accept(
      acceptedTranscript,
      extra = {}
    ) {
      console.debug(
        "[Aria STT] Accepted:",
        {
          context,
          confidence,

          wordCount:
            wordConfidence.count,

          minimumWordConfidence:
            wordConfidence.minimum,

          ...extra,
        }
      );

      return NextResponse.json({
        success: true,

        transcript:
          acceptedTranscript,

        confidence,

        accepted: true,

        responseTime,

        context,

        ...extra,
      });
    }

    // ======================================
    // BASIC TRANSCRIPT VALIDATION
    // ======================================

    if (!transcript) {
      return reject(
        "Empty speech"
      );
    }

    if (
      hasUnsupportedScript(transcript)
    ) {
      return reject(
        "Unsupported language script"
      );
    }

    if (
      !/[\p{L}\p{N}]/u.test(transcript)
    ) {
      return reject(
        "No meaningful speech"
      );
    }

    // ======================================
    // CLASSIFY TRANSCRIPTION
    // ======================================

    const credentialRecognized =
      isRecognizableCredential(
        transcript,
        context
      );

    const partialCredential =
      isPartialCredential(
        transcript,
        context
      );

    const confirmation =
      classifyConfirmation(
        transcript
      );

    const normalizedText =
      normalizeConfirmation(
        transcript
      );

    const requiredConfidence =
      getRequiredConfidence({
        context,

        transcript,

        credentialRecognized,

        partialCredential,
      });

    console.debug(
      "[Aria STT] Recognition assessment:",
      {
        context,

        confidence,

        requiredConfidence,

        credentialRecognized,

        partialCredential,

        confirmation,

        averageWordConfidence:
          wordConfidence.average,

        minimumWordConfidence:
          wordConfidence.minimum,
      }
    );

    // ======================================
    // CONFIRMATION SAFETY
    // ======================================

    const explicitConfirmation =
      confirmation === "yes" ||
      confirmation === "no";

    const sensitiveContext =
      context === "confirmation" ||
      context === "order" ||
      context === "phone";

    if (
      sensitiveContext &&
      explicitConfirmation
    ) {
      const weakWordConfidence =
        wordConfidence.minimum !== null &&
        wordConfidence.minimum <
          MIN_CONFIDENCE;

      if (
        confidence <
          CONFIRMATION_CONFIDENCE ||
        weakWordConfidence
      ) {
        // Never forward uncertain approval
        // as a valid cancellation response.
        //
        // A neutral clarification marker
        // lets the deterministic engine
        // request confirmation again.

        if (
          confidence >=
          AMBIGUOUS_CONFIDENCE
        ) {
          return accept(
            "Unclear response",
            {
              needsClarification: true,

              recognitionType:
                "uncertain_confirmation",
            }
          );
        }

        return reject(
          "Low confidence confirmation"
        );
      }
    }

    // ======================================
    // AMBIGUOUS CONFIRMATION HANDLING
    // ======================================

    if (
      context === "confirmation" &&
      confirmation === "ambiguous"
    ) {
      if (
        confidence <
        AMBIGUOUS_CONFIDENCE
      ) {
        return reject(
          "Unclear speech"
        );
      }

      // Preserve the actual transcription.
      //
      // "S" remains "S".
      // "Okay" remains "Okay".
      //
      // Never convert ambiguous speech
      // into an explicit yes.

      return accept(
        transcript,
        {
          needsClarification: true,

          recognitionType:
            "ambiguous_confirmation",
        }
      );
    }

    // ======================================
    // PARTIAL CREDENTIAL HANDLING
    // ======================================

    if (
      partialCredential &&
      confidence >=
        PARTIAL_CREDENTIAL_CONFIDENCE
    ) {
      // Forward incomplete credentials
      // so Aria can ask the customer
      // to repeat the missing information.
      //
      // Do not guess missing digits.

      return accept(
        transcript,
        {
          needsClarification: true,

          recognitionType:
            "partial_credential",
        }
      );
    }

    // ======================================
    // GENERAL CONFIDENCE VALIDATION
    // ======================================

    if (
      confidence <
      requiredConfidence
    ) {
      return reject(
        "Low confidence speech"
      );
    }

    // ======================================
    // AMBIGUOUS ORDER ID HANDLING
    // ======================================

    if (context === "order") {
      const parsedOrder =
        parseOrderId(
          transcript,
          true
        );

      if (parsedOrder?.ambiguous) {
        // Preserve the original input.
        // The conversation engine will
        // explicitly confirm the proposed ID.

        return accept(
          transcript,
          {
            needsClarification: true,

            recognitionType:
              "ambiguous_order_id",
          }
        );
      }
    }

    // ======================================
    // RECOGNITION TYPE
    // ======================================

    let recognitionType =
      "general_speech";

    if (credentialRecognized) {
      recognitionType =
        "credential";

    } else if (
      sensitiveContext &&
      explicitConfirmation
    ) {
      recognitionType =
        "explicit_confirmation";
    }

    // ======================================
    // FINAL VALID TRANSCRIPTION
    // ======================================

    return accept(
      transcript,
      {
        needsClarification: false,

        recognitionType,
      }
    );

  } catch (error) {
    console.error(
      "[Aria STT] Transcription failed:",
      error?.name || "Error"
    );

    // ======================================
    // TIMEOUT HANDLING
    // ======================================

    if (
      error?.name === "TimeoutError"
    ) {
      return NextResponse.json(
        {
          success: false,

          error:
            "Speech recognition timed out.",
        },
        {
          status: 504,
        }
      );
    }

    // ======================================
    // CANCELLED REQUEST
    // ======================================

    if (
      error?.name === "AbortError"
    ) {
      return NextResponse.json(
        {
          success: false,

          error:
            "Audio request was cancelled.",
        },
        {
          status: 408,
        }
      );
    }

    // ======================================
    // UNEXPECTED ERROR
    // ======================================

    return NextResponse.json(
      {
        success: false,

        error:
          "Unable to process audio. Please try again.",
      },
      {
        status: 500,
      }
    );
  }
}