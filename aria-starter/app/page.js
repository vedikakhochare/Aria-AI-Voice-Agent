"use client";

import { useState, useRef, useEffect } from "react";
import styles from "./aria.module.css";

// ==========================================
// CONFIGURATION
// ==========================================

const SILENCE_DURATION = 700;
const SPEECH_THRESHOLD = 0.018;
const MAX_RECORDING_TIME = 20000;

const BARGE_IN_THRESHOLD = 0.045;
const BARGE_IN_DURATION = 200;
const BARGE_IN_GRACE_PERIOD = 350;

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function Home() {
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Ready");
  const [messages, setMessages] = useState([]);
  const [latency, setLatency] = useState(null);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);

  const activeRef = useRef(false);
  const sessionRef = useRef(0);
  const streamRef = useRef(null);
  const contextRef = useRef(null);
  const analyserRef = useRef(null);
  const recorderRef = useRef(null);
  const frameRef = useRef(null);
  const historyRef = useRef([]);
  const abortRef = useRef(null);
  const bottomRef = useRef(null);
  const speechCancelRef = useRef(null);

  const bargeFrameRef = useRef(null);
  const interruptedRef = useRef(false);
  const lastSpeechEndRef = useRef(null);

  // ==========================================
  // SESSION VALIDATION
  // ==========================================

  function isCurrent(session) {
    return (
      activeRef.current &&
      sessionRef.current === session
    );
  }

  // ==========================================
  // EFFECTS
  // ==========================================

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, [messages]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      sessionRef.current++;
      releaseResources();
    };
  }, []);

  // ==========================================
  // RESOURCE CLEANUP
  // ==========================================

  function releaseResources() {
    cancelAnimationFrame(frameRef.current);
    cancelAnimationFrame(bargeFrameRef.current);

    frameRef.current = null;
    bargeFrameRef.current = null;

    abortRef.current?.abort();
    abortRef.current = null;

    speechCancelRef.current?.();
    speechCancelRef.current = null;

    if (typeof window !== "undefined") {
      window.speechSynthesis?.cancel();
    }

    if (recorderRef.current) {
      recorderRef.current.onstop = null;
      recorderRef.current.ondataavailable = null;
      recorderRef.current.onerror = null;

      if (recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    }

    streamRef.current?.getTracks().forEach(
      (track) => track.stop()
    );

    if (
      contextRef.current &&
      contextRef.current.state !== "closed"
    ) {
      contextRef.current.close().catch(() => {});
    }

    streamRef.current = null;
    contextRef.current = null;
    recorderRef.current = null;
    analyserRef.current = null;

    interruptedRef.current = false;
    lastSpeechEndRef.current = null;
  }

  // ==========================================
  // CONVERSATION MEMORY
  // ==========================================

  function addMessage(role, content) {
    const message = {
      role,
      content,
      time: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    historyRef.current = [
      ...historyRef.current,
      message,
    ];

    setMessages([...historyRef.current]);
  }

  // ==========================================
  // START CALL
  // ==========================================

  async function startCall() {
    if (activeRef.current) return;

    const session = ++sessionRef.current;

    activeRef.current = true;

    setActive(true);
    setError("");
    setLatency(null);
    setMessages([]);
    setLevel(0);
    setStatus("Connecting");

    historyRef.current = [];
    interruptedRef.current = false;
    lastSpeechEndRef.current = null;

    try {
      if (!window.speechSynthesis) {
        throw new Error(
          "Speech synthesis is unavailable."
        );
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Microphone access is unavailable."
        );
      }

      if (!window.MediaRecorder) {
        throw new Error(
          "Audio recording is not supported."
        );
      }

      const stream =
        await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

      if (!isCurrent(session)) {
        stream.getTracks().forEach(
          (track) => track.stop()
        );
        return;
      }

      streamRef.current = stream;

      const AudioContextClass =
        window.AudioContext ||
        window.webkitAudioContext;

      if (!AudioContextClass) {
        throw new Error(
          "Audio processing is not supported."
        );
      }

      const context = new AudioContextClass();

      contextRef.current = context;

      await context.resume();

      if (!isCurrent(session)) return;

      const source =
        context.createMediaStreamSource(stream);

      const analyser = context.createAnalyser();

      analyser.fftSize = 1024;

      source.connect(analyser);

      analyserRef.current = analyser;

      const greeting =
        "Hello! Welcome to Aura Skincare. I'm Aria. How can I help you today?";

      addMessage("assistant", greeting);

      await speak(greeting, session);

      if (isCurrent(session)) {
        listen(session);
      }
    } catch (err) {
      if (!isCurrent(session)) return;

      endCall();

      setError(
        err.message || "Unable to start call."
      );
    }
  }

  // ==========================================
  // END CALL
  // ==========================================

  function endCall() {
    activeRef.current = false;
    sessionRef.current++;

    releaseResources();

    setActive(false);
    setLevel(0);
    setStatus("Call ended");
  }

  // ==========================================
  // AUTOMATIC LISTENING AND SILENCE DETECTION
  // ==========================================

  function listen(session) {
    if (!isCurrent(session)) return;

    setStatus("Listening");
    setLevel(0);

    const stream = streamRef.current;
    const analyser = analyserRef.current;

    if (!stream || !analyser) {
      endCall();
      setError("Microphone connection was lost.");
      return;
    }

    let recorder;

    try {
      recorder = new MediaRecorder(stream);
    } catch (err) {
      endCall();
      setError("Unable to initialize recording.");
      return;
    }

    recorderRef.current = recorder;

    const chunks = [];

    const samples = new Float32Array(
      analyser.fftSize
    );

    let speechDetected = false;
    let speechFrames = 0;
    let lastSpeechTime = 0;

    const startedAt = performance.now();

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onstop = async () => {
      if (!isCurrent(session)) return;

      cancelAnimationFrame(frameRef.current);

      frameRef.current = null;

      setLevel(0);

      if (!speechDetected) {
        listen(session);
        return;
      }

      const audio = new Blob(chunks, {
        type: recorder.mimeType || "audio/webm",
      });

      if (audio.size === 0) {
        listen(session);
        return;
      }

      lastSpeechEndRef.current = lastSpeechTime;

      await processAudio(audio, session);
    };

    recorder.onerror = () => {
      if (isCurrent(session)) {
        endCall();
        setError("Microphone recording failed.");
      }
    };

    try {
      recorder.start(250);
    } catch (err) {
      endCall();
      setError("Unable to start recording.");
      return;
    }

    function detectSilence() {
      if (!isCurrent(session)) return;

      analyser.getFloatTimeDomainData(samples);

      let sum = 0;

      for (let i = 0; i < samples.length; i++) {
        sum += samples[i] * samples[i];
      }

      const rms = Math.sqrt(
        sum / samples.length
      );

      const now = performance.now();

      setLevel(Math.min(rms * 6, 1));

      if (rms > SPEECH_THRESHOLD) {
        speechFrames++;

        if (speechFrames >= 3) {
          speechDetected = true;
        }

        if (speechDetected) {
          lastSpeechTime = now;
        }
      } else {
        speechFrames = 0;
      }

      const silenceReached =
        speechDetected &&
        now - lastSpeechTime >= SILENCE_DURATION;

      const recordingLimitReached =
        now - startedAt >= MAX_RECORDING_TIME;

      if (
        silenceReached ||
        recordingLimitReached
      ) {
        if (recorder.state === "recording") {
          recorder.stop();
        }

        return;
      }

      frameRef.current =
        requestAnimationFrame(detectSilence);
    }

    detectSilence();
  }

  // ==========================================
  // SPEECH-TO-TEXT AND AI PROCESSING
  // ==========================================

  async function processAudio(audio, session) {
    if (!isCurrent(session)) return;

    setStatus("Understanding");
    setError("");

    const start =
      lastSpeechEndRef.current ||
      performance.now();

    const controller = new AbortController();

    abortRef.current = controller;

    const requestTimeout = setTimeout(() => {
      controller.abort();
    }, 30000);

    try {
      const formData = new FormData();

      formData.append(
        "audio",
        audio,
        audio.type.includes("mp4")
          ? "recording.mp4"
          : "recording.webm"
      );

      // --------------------------------------
      // DEEPGRAM SPEECH RECOGNITION
      // --------------------------------------

      const sttResponse = await fetch(
        "/api/transcribe",
        {
          method: "POST",
          body: formData,
          signal: controller.signal,
        }
      );

      const sttData = await sttResponse.json();

      if (!isCurrent(session)) return;

      if (!sttResponse.ok) {
        throw new Error(
          sttData.error ||
          "Transcription failed."
        );
      }

      const transcript =
        sttData.transcript?.trim();

      if (!transcript) {
        listen(session);
        return;
      }

      // Preserve previous conversation context.

      const previousHistory =
        historyRef.current
          .slice(-12)
          .map((item) => ({
            role: item.role,
            content: item.content,
          }));

      addMessage("user", transcript);

      setStatus("Thinking");

      // --------------------------------------
      // GROQ AI RESPONSE
      // --------------------------------------

      const aiResponse = await fetch(
        "/api/chat",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: transcript,
            history: previousHistory,
          }),
          signal: controller.signal,
        }
      );

      const aiData = await aiResponse.json();

      if (!isCurrent(session)) return;

      if (!aiResponse.ok) {
        throw new Error(
          aiData.error || "AI response failed."
        );
      }

      if (
        typeof aiData.reply !== "string" ||
        !aiData.reply.trim()
      ) {
        throw new Error(
          "Aria returned an empty response."
        );
      }

      clearTimeout(requestTimeout);

      addMessage("assistant", aiData.reply);

      // --------------------------------------
      // TEXT-TO-SPEECH
      // --------------------------------------

      await speak(
        aiData.reply,
        session,
        start
      );

      if (isCurrent(session)) {
        listen(session);
      }
    } catch (err) {
      if (!isCurrent(session)) return;

      endCall();

      setError(
        err.name === "AbortError"
          ? "The response timed out. Please start another call."
          : err.message ||
            "Something went wrong."
      );
    } finally {
      clearTimeout(requestTimeout);

      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  }

  // ==========================================
  // BARGE-IN / INTERRUPTION DETECTION
  // ==========================================

  function monitorInterruption(
    session,
    onInterrupt
  ) {
    const analyser = analyserRef.current;

    if (!analyser) return;

    cancelAnimationFrame(
      bargeFrameRef.current
    );

    const samples = new Float32Array(
      analyser.fftSize
    );

    let speechStartedAt = null;

    const monitoringStartedAt =
      performance.now();

    function detect() {
      if (!isCurrent(session)) return;

      analyser.getFloatTimeDomainData(samples);

      let sum = 0;

      for (let i = 0; i < samples.length; i++) {
        sum += samples[i] * samples[i];
      }

      const rms = Math.sqrt(
        sum / samples.length
      );

      const now = performance.now();

      if (
        now - monitoringStartedAt >
        BARGE_IN_GRACE_PERIOD
      ) {
        if (rms > BARGE_IN_THRESHOLD) {
          if (speechStartedAt === null) {
            speechStartedAt = now;
          }

          if (
            now - speechStartedAt >=
            BARGE_IN_DURATION
          ) {
            interruptedRef.current = true;

            onInterrupt();

            return;
          }
        } else {
          speechStartedAt = null;
        }
      }

      bargeFrameRef.current =
        requestAnimationFrame(detect);
    }

    bargeFrameRef.current =
      requestAnimationFrame(detect);
  }

  // ==========================================
  // MULTILINGUAL TEXT-TO-SPEECH
  // ==========================================

  function speak(
    text,
    session,
    start = null
  ) {
    return new Promise((resolve, reject) => {
      if (!isCurrent(session)) {
        resolve();
        return;
      }

      setStatus("Speaking");

      interruptedRef.current = false;

      const synthesis =
        window.speechSynthesis;

      const utterance =
        new SpeechSynthesisUtterance(text);

      // Detect Hindi responses.

      const isHindi =
        /[\u0900-\u097F]/.test(text);

      utterance.lang =
        isHindi ? "hi-IN" : "en-IN";

      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      const voices = synthesis.getVoices();

      const voice =
        voices.find(
          (v) => v.lang === utterance.lang
        ) ||
        voices.find((v) =>
          v.lang.startsWith(
            isHindi ? "hi" : "en"
          )
        );

      if (voice) {
        utterance.voice = voice;
      }

      let finished = false;

      function finish(error = null) {
        if (finished) return;

        finished = true;

        clearTimeout(timeout);

        cancelAnimationFrame(
          bargeFrameRef.current
        );

        bargeFrameRef.current = null;

        speechCancelRef.current = null;

        if (error) {
          reject(error);
        } else {
          resolve();
        }
      }

      const timeout = setTimeout(() => {
        finish(
          new Error(
            "Speech playback timed out."
          )
        );

        synthesis.cancel();
      }, 45000);

      speechCancelRef.current = () => {
        finish();
      };

      utterance.onstart = () => {
        if (
          !isCurrent(session) ||
          finished
        ) {
          return;
        }

        // Measure from the last detected
        // customer speech to audio playback.

        if (start !== null) {
          setLatency(
            Math.round(
              performance.now() - start
            )
          );
        }

        // Monitor the microphone while
        // Aria is speaking.

        monitorInterruption(
          session,
          () => {
            if (
              finished ||
              !isCurrent(session)
            ) {
              return;
            }

            console.log(
              "Customer interrupted Aria"
            );

            setStatus("Interrupted");

            finish();

            synthesis.cancel();
          }
        );
      };

      utterance.onend = () => {
        finish();
      };

      utterance.onerror = (event) => {
        if (
          finished ||
          interruptedRef.current ||
          !isCurrent(session)
        ) {
          finish();
          return;
        }

        finish(
          new Error(
            "Voice playback failed: " +
              event.error
          )
        );
      };

      try {
        synthesis.speak(utterance);
      } catch (err) {
        finish(err);
      }
    });
  }

  // ==========================================
  // USER INTERFACE
  // ==========================================

  return (
    <main className={styles.main}>
      {/* HEADER */}

      <header className={styles.header}>
        <div>
          <div className={styles.brand}>
            AURA SKINCARE
          </div>

          <span className={styles.subtitle}>
            AI-powered customer experience
          </span>
        </div>

        <span className={styles.connection}>
          {active
            ? "● Call active"
            : "● Standby"}
        </span>
      </header>

      {/* MAIN LAYOUT */}

      <section className={styles.layout}>
        {/* CALL PANEL */}

        <div className={styles.callPanel}>
          <div className={styles.eyebrow}>
            YOUR PERSONAL SUPPORT ASSISTANT
          </div>

          {/* ANIMATED VOICE ORB */}

          <div
            className={`${styles.orb} ${
              active
                ? styles.orbActive
                : ""
            }`}
          >
            <div className={styles.wave}>
              {[
                0.4,
                0.7,
                1,
                0.7,
                0.4,
              ].map((factor, i) => (
                <span
                  key={i}
                  style={{
                    height: `${
                      status === "Listening"
                        ? 12 +
                          level *
                            factor *
                            90
                        : status ===
                          "Speaking"
                        ? 20 + factor * 35
                        : 12 + factor * 15
                    }px`,
                  }}
                />
              ))}
            </div>
          </div>

          <h1>Meet Aria.</h1>

          <p className={styles.description}>
            A little more human. A little
            more helpful.
          </p>

          {/* CALL STATUS */}

          <div
            className={styles.status}
            role="status"
            aria-live="polite"
          >
            <span
              className={
                active
                  ? styles.dotActive
                  : styles.dot
              }
            />

            {status}

            {active ? "..." : ""}
          </div>

          {/* CALL CONTROLS */}

          <div className={styles.buttons}>
            <button
              className={
                styles.startButton
              }
              disabled={active}
              onClick={startCall}
            >
              Start Call
            </button>

            <button
              className={
                styles.endButton
              }
              disabled={!active}
              onClick={endCall}
            >
              End Call
            </button>
          </div>

          {/* ERROR MESSAGE */}

          {error && (
            <p
              className={styles.error}
              role="alert"
            >
              {error}
            </p>
          )}

          {/* PERFORMANCE METRICS */}

          <div className={styles.metrics}>
            <div>
              <small>
                Response latency
              </small>

              <strong>
                {latency === null
                  ? "—"
                  : `${(
                      latency / 1000
                    ).toFixed(2)}s`}
              </strong>
            </div>

            <div>
              <small>
                Conversation turns
              </small>

              <strong>
                {
                  messages.filter(
                    (m) =>
                      m.role === "user"
                  ).length
                }
              </strong>
            </div>
          </div>

          <p className={styles.note}>
            Microphone access is used
            during active calls.
          </p>

          <p className={styles.note}>
            You can interrupt Aria while
            she is speaking.
          </p>
        </div>

        {/* LIVE TRANSCRIPT PANEL */}

        <div
          className={
            styles.transcriptPanel
          }
        >
          <div
            className={
              styles.transcriptHeader
            }
          >
            <div>
              <h2>Live conversation</h2>

              <p>
                Real-time conversation
                transcript
              </p>
            </div>

            <span>
              {messages.length} messages
            </span>
          </div>

          <div
            className={styles.transcript}
          >
            {messages.length === 0 && (
              <div
                className={styles.empty}
              >
                Your conversation will
                appear here. Start a call
                to speak with Aria.
              </div>
            )}

            {messages.map(
              (message, index) => (
                <div
                  key={index}
                  className={`${
                    styles.message
                  } ${
                    message.role ===
                    "user"
                      ? styles.userMessage
                      : styles.ariaMessage
                  }`}
                >
                  <div
                    className={
                      styles.messageMeta
                    }
                  >
                    <strong>
                      {message.role ===
                      "user"
                        ? "You"
                        : "Aria"}
                    </strong>

                    <span>
                      {message.time}
                    </span>
                  </div>

                  <p>
                    {message.content}
                  </p>
                </div>
              )
            )}

            <div ref={bottomRef} />
          </div>
        </div>
      </section>

      {/* FOOTER */}

      <footer className={styles.footer}>
        ARIA · INTELLIGENT VOICE SUPPORT

        <span>
          English · Hindi · Hinglish
        </span>
      </footer>
    </main>
  );
}