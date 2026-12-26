"use client";

import { useState, useRef } from "react";

export default function VoiceTest() {
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [latency, setLatency] = useState(null);

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  async function startRecording() {
    let stream;

    try {
      setError("");
      setTranscript("");
      setReply("");
      setLatency(null);

      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());

        const audio = new Blob(chunksRef.current, {
          type: recorder.mimeType,
        });

        await processAudio(audio);
      };

      recorder.start();
      setRecording(true);

    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop());
      setError("Microphone unavailable. Check Chrome permissions.");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
      setRecording(false);
    }
  }

  async function processAudio(audio) {
    setProcessing(true);
    const start = performance.now();

    try {
      const formData = new FormData();
      formData.append("audio", audio, "recording.webm");

      const sttResponse = await fetch("/api/transcribe", {
        method: "POST",
        body: formData,
      });

      const sttData = await sttResponse.json();

      if (!sttResponse.ok) {
        throw new Error(sttData.error);
      }

      if (!sttData.transcript?.trim()) {
        throw new Error("No speech detected. Please try again.");
      }

      setTranscript(sttData.transcript);

      const aiResponse = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: sttData.transcript,
        }),
      });

      const aiData = await aiResponse.json();

      if (!aiResponse.ok) {
        throw new Error(aiData.error);
      }

      setReply(aiData.reply);

if (!("speechSynthesis" in window)) {
  throw new Error("Speech synthesis is not supported.");
}

const synthesis = window.speechSynthesis;

synthesis.cancel();

const utterance = new SpeechSynthesisUtterance(
  aiData.reply
);

const isHindi = /[\u0900-\u097F]/.test(aiData.reply);

utterance.lang = isHindi ? "hi-IN" : "en-IN";
utterance.rate = 1.0;
utterance.pitch = 1.0;
utterance.volume = 1.0;

const voices = synthesis.getVoices();

const preferredVoice =
  voices.find(v => v.lang === utterance.lang) ||
  voices.find(v =>
    v.lang.startsWith(isHindi ? "hi" : "en")
  );

if (preferredVoice) {
  utterance.voice = preferredVoice;
}

await new Promise((resolve, reject) => {
  utterance.onstart = () => {
    setLatency(Math.round(performance.now() - start));
  };

  utterance.onend = resolve;

  utterance.onerror = (event) => {
    reject(new Error("Voice playback failed: " + event.error));
  };

  synthesis.speak(utterance);
});

    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <main style={{
      minHeight: "100vh",
      background: "#f4f6f0",
      color: "#263d32",
      padding: "50px 20px",
      fontFamily: "Arial, sans-serif",
    }}>
      <div style={{
        maxWidth: 700,
        margin: "auto",
        background: "white",
        borderRadius: 24,
        padding: 32,
        boxShadow: "0 10px 40px #0000000a",
      }}>
        <p style={{ letterSpacing: 3, fontSize: 12 }}>
          AURA SKINCARE
        </p>

        <h1>Aria — Voice Lab</h1>
        <p>Speech recognition and AI integration test</p>

        <div style={{
          padding: 20,
          background: "#e9f1e8",
          borderRadius: 12,
          margin: "24px 0",
        }}>
          Status: {recording
            ? "Listening..."
            : processing
            ? "Thinking..."
            : "Ready"}
        </div>

        <button
          disabled={processing}
          onClick={recording ? stopRecording : startRecording}
          style={{
            background: recording ? "#b45353" : "#365d47",
            color: "white",
            padding: "15px 25px",
            border: "none",
            borderRadius: 30,
            cursor: "pointer",
            fontSize: 16,
          }}
        >
          {recording
            ? "Stop Recording"
            : processing
            ? "Processing..."
            : "Start Recording"}
        </button>

        {error && (
          <p style={{ color: "#b91c1c" }}>{error}</p>
        )}

        <h3 style={{ marginTop: 32 }}>Customer transcript</h3>
        <p>{transcript || "Your speech will appear here."}</p>

        <hr />

        <h3>Aria's response</h3>
        <p>{reply || "Aria's response will appear here."}</p>

        {latency !== null && (
          <p style={{ color: "#52775d" }}>
            Processing time: {(latency / 1000).toFixed(2)} seconds
          </p>
        )}
      </div>
    </main>
  );
}
