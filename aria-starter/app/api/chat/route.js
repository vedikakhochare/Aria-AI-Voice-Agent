import Groq from "groq-sdk";

export async function POST(request) {
  try {
    if (!process.env.GROQ_API_KEY) {
      return Response.json(
        { error: "Groq API key is missing" },
        { status: 500 }
      );
    }

    const groq = new Groq({
      apiKey: process.env.GROQ_API_KEY,
    });

    const { message } = await request.json();

    if (typeof message !== "string" || !message.trim()) {
      return Response.json(
        { error: "Message is required" },
        { status: 400 }
      );
    }

    const startTime = Date.now();

    const completion = await groq.chat.completions.create({
      model: "openai/gpt-oss-20b",
      messages: [
        {
          role: "system",
          content: `
You are Aria, the customer support voice assistant
for Aura Skincare.

You are warm, professional, clear and brief.

Understand English, Hindi and Hinglish.
Reply in the language used by the customer.

Do not invent information.
Do not provide medical advice.
Do not answer unrelated questions.

Order tools and brand policies are not connected yet.
Do not claim to verify, cancel or modify any order.

Keep responses natural and suitable for speaking.
          `,
        },
        {
          role: "user",
          content: message.slice(0, 2000),
        },
      ],
      temperature: 0.3,
      max_completion_tokens: 512,
    });

    return Response.json({
      success: true,
      reply: completion.choices[0].message.content,
      responseTime: Date.now() - startTime,
    });

  } catch (error) {
    console.error("Groq request failed:", error.status);

    return Response.json(
      { error: "AI service unavailable. Please try again." },
      { status: 502 }
    );
  }
}