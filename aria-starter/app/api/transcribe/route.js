import { NextResponse } from "next/server";

export const runtime = "nodejs";

// ==========================================
// CONFIGURATION
// ==========================================

const MIN_CONFIDENCE = 0.75;
const MAX_AUDIO_SIZE = 4000000;
const REQUEST_TIMEOUT = 15000;

// ==========================================
// UNSUPPORTED SCRIPT DETECTION
// ==========================================

function hasUnsupportedScript(text) {
  return Array.from(text).some(
    (character) =>
      /\p{L}/u.test(character) &&
      !/[\p{Script=Latin}\p{Script=Devanagari}]/u.test(
        character
      )
  );
}

// ==========================================
// TRANSCRIPTION API
// ==========================================

export async function POST(request) {
  const startTime = Date.now();

  try {
    const apiKey = process.env.DEEPGRAM_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Deepgram API key is missing." },
        { status: 500 }
      );
    }

    // --------------------------------------
    // AUDIO VALIDATION
    // --------------------------------------

    const formData = await request.formData();
    const audio = formData.get("audio");

    if (
      !audio ||
      typeof audio.arrayBuffer !== "function"
    ) {
      return NextResponse.json(
        { error: "No audio received." },
        { status: 400 }
      );
    }

    if (
      audio.size === 0 ||
      audio.size > MAX_AUDIO_SIZE
    ) {
      return NextResponse.json(
        { error: "Invalid audio file size." },
        { status: 400 }
      );
    }

    const audioBuffer = await audio.arrayBuffer();

    // --------------------------------------
    // DEEPGRAM CONFIGURATION
    // --------------------------------------

    const params = new URLSearchParams({
      model: "nova-3",
      language: "multi",
      smart_format: "true",
      punctuate: "true",
      filler_words: "false",
    });

    // --------------------------------------
    // SPEECH RECOGNITION
    // --------------------------------------

    const response = await fetch(
      `https://api.deepgram.com/v1/listen?${params}`,
      {
        method: "POST",

        headers: {
          Authorization: `Token ${apiKey}`,
          "Content-Type": audio.type || "audio/webm",
        },

        body: audioBuffer,

        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(REQUEST_TIMEOUT),
        ]),
      }
    );

    if (!response.ok) {
      console.error(
        "Deepgram status:",
        response.status
      );

      return NextResponse.json(
        { error: "Speech recognition service failed." },
        { status: 502 }
      );
    }

    const data = await response.json();

    const alternative =
      data.results?.channels?.[0]?.alternatives?.[0];

    const transcript =
      alternative?.transcript?.trim() || "";

    const confidence =
      alternative?.confidence || 0;

    const responseTime = Date.now() - startTime;

    // --------------------------------------
    // REJECT EMPTY OR LOW-CONFIDENCE SPEECH
    // --------------------------------------

    if (
      !transcript ||
      confidence < MIN_CONFIDENCE
    ) {
      return NextResponse.json({
        success: true,
        transcript: "",
        confidence,
        accepted: false,
        responseTime,
        reason: "Low confidence or empty speech",
      });
    }

    // --------------------------------------
    // REJECT UNSUPPORTED SCRIPTS
    // --------------------------------------

    if (hasUnsupportedScript(transcript)) {
      return NextResponse.json({
        success: true,
        transcript: "",
        confidence,
        accepted: false,
        responseTime,
        reason: "Unsupported language script",
      });
    }

    // --------------------------------------
    // REJECT NON-SPEECH TRANSCRIPTS
    // --------------------------------------

    if (!/[\p{L}\p{N}]/u.test(transcript)) {
      return NextResponse.json({
        success: true,
        transcript: "",
        confidence,
        accepted: false,
        responseTime,
        reason: "No meaningful speech",
      });
    }

    // --------------------------------------
    // SUCCESSFUL TRANSCRIPTION
    // --------------------------------------

    return NextResponse.json({
      success: true,
      transcript,
      confidence,
      accepted: true,
      responseTime,
    });

  } catch (error) {
    console.error(
      "Transcription failed:",
      error.name
    );

    if (error.name === "TimeoutError") {
      return NextResponse.json(
        { error: "Speech recognition timed out." },
        { status: 504 }
      );
    }

    return NextResponse.json(
      {
        error: "Unable to process audio. Please try again.",
      },
      { status: 500 }
    );
  }
}