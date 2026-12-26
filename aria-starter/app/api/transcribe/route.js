export const runtime = "nodejs";

export async function POST(request) {
  try {
    const apiKey = process.env.DEEPGRAM_API_KEY;

    if (!apiKey) {
      return Response.json(
        { error: "Deepgram API key is missing" },
        { status: 500 }
      );
    }

    const formData = await request.formData();
    const audio = formData.get("audio");

    if (!audio || typeof audio.arrayBuffer !== "function") {
      return Response.json(
        { error: "Audio file is required" },
        { status: 400 }
      );
    }

    if (audio.size === 0 || audio.size > 4000000) {
      return Response.json(
        { error: "Invalid audio file size" },
        { status: 400 }
      );
    }

    const startTime = Date.now();
    const audioBuffer = await audio.arrayBuffer();

    const response = await fetch(
      "https://api.deepgram.com/v1/listen?model=nova-3&language=multi&smart_format=true&punctuate=true",
      {
        method: "POST",
        headers: {
          Authorization: `Token ${apiKey}`,
          "Content-Type": audio.type || "audio/webm",
        },
        body: audioBuffer,
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!response.ok) {
      console.error("Deepgram status:", response.status);

      return Response.json(
        { error: "Speech recognition service failed" },
        { status: 502 }
      );
    }

    const data = await response.json();

    const alternative =
      data.results?.channels?.[0]?.alternatives?.[0];

    return Response.json({
      success: true,
      transcript: alternative?.transcript || "",
      confidence: alternative?.confidence || 0,
      responseTime: Date.now() - startTime,
    });

  } catch (error) {
    console.error("Transcription failed:", error.name);

    return Response.json(
      { error: "Unable to process audio. Please try again." },
      { status: 500 }
    );
  }
}