"use client";

import { useState, useRef, useEffect } from "react";
import styles from "./aria.module.css";
import ManagerPanel from "./components/ManagerPanel";
import CallHistory from "./components/CallHistory";

import {
  createCallRecord,
  loadCallHistory,
  saveCallHistory,
  clearCallHistory,
} from "../lib/callHistory";

import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  sanitizeSettings,
} from "../lib/voiceSettings";

// ==========================================
// CONFIGURATION
// ==========================================

const SILENCE_DURATION = 700;
const SPEECH_THRESHOLD = 0.018;
const MAX_RECORDING_TIME = 20000;

const BARGE_IN_THRESHOLD = 0.045;
const BARGE_IN_DURATION = 200;
const BARGE_IN_GRACE_PERIOD = 350;

const GREETINGS = {
  Auto: "Hello! Welcome to Aura Skincare. I'm Aria. How can I help you today?",

  English: "Hello! Welcome to Aura Skincare. I'm Aria. How can I help you today?",

  Hindi: "नमस्ते! ऑरा स्किनकेयर में आपका स्वागत है। मैं आरिया हूँ। मैं आपकी कैसे मदद कर सकती हूँ?",

  Hinglish: "नमस्ते! Aura Skincare में आपका स्वागत है। मैं Aria हूँ। बताइए, मैं आपकी कैसे help कर सकती हूँ?",
};

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function Home() {

  // Voice conversation states

  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Ready");
  const [messages, setMessages] = useState([]);
  const [latency, setLatency] = useState(null);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);

  // Persistent call history

  const [callHistory, setCallHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");

  const callRef = useRef(null);

  // Manager settings

  const [voiceSettings, setVoiceSettings] = useState({
    ...DEFAULT_SETTINGS,
  });

  const [settingsReady, setSettingsReady] = useState(false);

  const settingsRef = useRef({
    ...DEFAULT_SETTINGS,
  });

  const callSettingsRef = useRef({
    ...DEFAULT_SETTINGS,
  });

  // Order management states

  const [toolEvents, setToolEvents] = useState([]);
  const [verifiedOrder, setVerifiedOrder] = useState(null);
  const [sessionRecord, setSessionRecord] = useState(null);
  const [handoff, setHandoff] = useState(null);
  const [demoOrders, setDemoOrders] = useState([]);
  const [demoError, setDemoError] = useState("");
  const [resetting, setResetting] = useState(false);

  // Session references

  const serverSessionRef = useRef(null);
  const activeRef = useRef(false);
  const sessionRef = useRef(0);

  // Audio references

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
  // INITIALIZATION
  // ==========================================

  useEffect(() => {
    const savedSettings = loadSettings();

    settingsRef.current = savedSettings;

    setVoiceSettings(savedSettings);
    setSettingsReady(true);

    try {
      setCallHistory(loadCallHistory());
    } catch {
      setHistoryError(
        "Saved call history could not be loaded."
      );
    }
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  }, [messages]);

  useEffect(() => {
    loadDemoOrders();

    return () => {
      activeRef.current = false;
      sessionRef.current++;

      releaseResources();
    };
  }, []);

  // ==========================================
  // MANAGER SETTINGS
  // ==========================================

  function handleSettingsChange(updatedSettings) {
    const validated = sanitizeSettings({
      ...settingsRef.current,
      ...updatedSettings,
    });

    if (activeRef.current) {
      // Only speed and tone can change
      // during an active call.

      callSettingsRef.current = {
        ...callSettingsRef.current,
        speed: validated.speed,
        tone: validated.tone,
      };

      settingsRef.current = saveSettings({
        ...settingsRef.current,
        speed: validated.speed,
        tone: validated.tone,
      });
    } else {
      settingsRef.current = saveSettings(validated);
    }

    setVoiceSettings({
      ...settingsRef.current,
    });
  }

  // ==========================================
  // CALL HISTORY MANAGEMENT
  // ==========================================

  function finalizeCallRecord(reason = "ended") {
    const currentCall = callRef.current;

    if (!currentCall) return;

    // Prevent duplicate call records.

    callRef.current = null;

    // Do not save failed connection attempts
    // that never produced a conversation.

    if (historyRef.current.length === 0) {
      return;
    }

    try {
      const record = createCallRecord({
        ...currentCall,

        messages: [...historyRef.current],

        settings: {
          ...callSettingsRef.current,
        },

        reason,
      });

      const updatedHistory = saveCallHistory(record);

      setCallHistory(updatedHistory);
      setHistoryError("");

    } catch {
      setHistoryError(
        "Unable to save the completed call record."
      );
    }
  }

  function handleClearHistory() {
    if (activeRef.current) return;

    try {
      setCallHistory(clearCallHistory());
      setHistoryError("");

    } catch {
      setHistoryError(
        "Unable to clear saved call history."
      );
    }
  }

  // ==========================================
  // DEMO ORDER MANAGEMENT
  // ==========================================

  async function loadDemoOrders() {
    try {
      const response = await fetch("/api/orders", {
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(
          "Unable to load demo orders."
        );
      }

      const data = await response.json();

      setDemoOrders(
        Array.isArray(data.orders)
          ? data.orders
          : []
      );

      setDemoError("");

    } catch (err) {
      setDemoError(err.message);
    }
  }

  async function resetDemo() {
    if (activeRef.current || resetting) return;

    setResetting(true);

    try {
      const response = await fetch("/api/reset", {
        method: "POST",
      });

      if (!response.ok) {
        throw new Error(
          "Unable to reset demo data."
        );
      }

      setToolEvents([]);
      setVerifiedOrder(null);
      setSessionRecord(null);
      setHandoff(null);
      setMessages([]);
      setLatency(null);
      setError("");
      setStatus("Ready");

      historyRef.current = [];
      serverSessionRef.current = null;
      callRef.current = null;

      // Saved call history is preserved.

      await loadDemoOrders();

    } catch (err) {
      setDemoError(err.message);

    } finally {
      setResetting(false);
    }
  }

  // ==========================================
  // SERVER SESSION CLEANUP
  // ==========================================

  function closeServerSession() {
    const sessionId = serverSessionRef.current;

    serverSessionRef.current = null;

    if (sessionId) {
      fetch("/api/session", {
        method: "DELETE",

        headers: {
          "Content-Type": "application/json",
        },

        body: JSON.stringify({
          sessionId,
        }),

        keepalive: true,
      }).catch(() => {});
    }
  }

  // ==========================================
  // RESOURCE CLEANUP
  // ==========================================

  function releaseResources() {
    closeServerSession();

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

      if (
        recorderRef.current.state !== "inactive"
      ) {
        recorderRef.current.stop();
      }
    }

    streamRef.current?.getTracks().forEach(
      track => track.stop()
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
    const now = new Date();

    const message = {
      role,
      content,

      timestamp: now.toISOString(),

      time: now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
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
    if (
      activeRef.current ||
      resetting ||
      !settingsReady
    ) {
      return;
    }

    callSettingsRef.current = sanitizeSettings(
      settingsRef.current
    );

    window.speechSynthesis?.cancel();

    const session = ++sessionRef.current;

    // Create a unique structured call session.

    callRef.current = {
      id: crypto.randomUUID(),

      startedAt: new Date().toISOString(),

      events: [],

      session: null,

      languages: [],

      latencies: [],

      initialSettings: {
        ...callSettingsRef.current,
      },
    };

    activeRef.current = true;

    setActive(true);
    setError("");
    setLatency(null);
    setMessages([]);
    setLevel(0);
    setStatus("Connecting");

    // Reset order management state.

    setToolEvents([]);
    setVerifiedOrder(null);
    setSessionRecord(null);
    setHandoff(null);

    serverSessionRef.current = null;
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
          track => track.stop()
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

      const analyser =
        context.createAnalyser();

      analyser.fftSize = 1024;

      source.connect(analyser);

      analyserRef.current = analyser;

      // Select greeting according to manager
      // language preferences.

      const greeting =
        GREETINGS[
          callSettingsRef.current.language
        ] || GREETINGS.English;

      addMessage("assistant", greeting);

      await speak(greeting, session);

      if (isCurrent(session)) {
        listen(session);
      }

    } catch (err) {
      if (!isCurrent(session)) return;

      endCall("error");

      setError(
        err.message || "Unable to start call."
      );
    }
  }

  // ==========================================
  // END CALL
  // ==========================================

  function endCall(reason = "ended") {
    if (!activeRef.current) return;

    activeRef.current = false;

    sessionRef.current++;

    // Save the call before clearing server state.

    finalizeCallRecord(reason);

    releaseResources();

    setActive(false);
    setLevel(0);
    setStatus("Call ended");

    setSessionRecord(previous =>
      previous
        ? {
            ...previous,
            pendingCancellation: false,
          }
        : null
    );

    loadDemoOrders();
  }

  // ==========================================
  // AUTOMATIC LISTENING
  // ==========================================

  function listen(session) {
    if (!isCurrent(session)) return;

    setStatus("Listening");
    setLevel(0);

    const stream = streamRef.current;
    const analyser = analyserRef.current;

    if (!stream || !analyser) {
      endCall("error");

      setError(
        "Microphone connection was lost."
      );

      return;
    }

    let recorder;

    try {
      recorder = new MediaRecorder(stream);

    } catch {
      endCall("error");

      setError(
        "Unable to initialize recording."
      );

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

    recorder.ondataavailable = event => {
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
        type:
          recorder.mimeType || "audio/webm",
      });

      if (audio.size === 0) {
        listen(session);
        return;
      }

      lastSpeechEndRef.current =
        lastSpeechTime;

      await processAudio(audio, session);
    };

    recorder.onerror = () => {
      if (isCurrent(session)) {
        endCall("error");

        setError(
          "Microphone recording failed."
        );
      }
    };

    try {
      recorder.start(250);

    } catch {
      endCall("error");

      setError(
        "Unable to start recording."
      );

      return;
    }

    // ========================================
    // SILENCE DETECTION
    // ========================================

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
        now - lastSpeechTime >=
          SILENCE_DURATION;

      const recordingLimitReached =
        now - startedAt >=
        MAX_RECORDING_TIME;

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
  // PROCESS TOOL RESULTS
  // ==========================================

  function processToolResults(aiData) {
    if (aiData.sessionId) {
      serverSessionRef.current =
        aiData.sessionId;
    }

    if (aiData.sessionRecord) {
      setSessionRecord(aiData.sessionRecord);

      // Store latest server session state
      // in the structured call record.

      if (callRef.current) {
        callRef.current.session = {
          ...aiData.sessionRecord,
        };
      }

      if (
        !aiData.sessionRecord.customerVerified
      ) {
        setVerifiedOrder(null);

      } else {
        setVerifiedOrder(previous =>
          previous?.orderId ===
          aiData.sessionRecord.orderId
            ? previous
            : null
        );
      }
    }

    const events =
      Array.isArray(aiData.toolEvents)
        ? aiData.toolEvents
        : [];

    setToolEvents(previous => [
      ...previous,
      ...events,
    ]);

    // Record actual backend tool executions.

    if (callRef.current) {
      callRef.current.events.push(...events);

      if (
        typeof aiData.language === "string" &&
        aiData.language
      ) {
        callRef.current.languages.push(
          aiData.language
        );
      }
    }

    for (const event of events) {
      const result = event.result;

      if (
        result?.order &&
        aiData.sessionRecord?.customerVerified &&
        result.order.orderId ===
          aiData.sessionRecord.orderId
      ) {
        setVerifiedOrder(result.order);
      }

      if (result?.handoff) {
        setHandoff(result.handoff);
      }
    }

    const orderCancelled = events.some(
      event =>
        event.result?.code ===
        "ORDER_CANCELLED"
    );

    if (orderCancelled) {
      loadDemoOrders();
    }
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

    const controller =
      new AbortController();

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

      const sttData =
        await sttResponse.json();

      if (!isCurrent(session)) return;

      if (!sttResponse.ok) {
        throw new Error(
          sttData.error ||
          "Transcription failed."
        );
      }

      const transcript =
        sttData.transcript?.trim();

      // Reject empty or low-confidence speech.

      if (
        !transcript ||
        sttData.accepted === false
      ) {
        listen(session);
        return;
      }

      const previousHistory =
        historyRef.current
          .slice(-12)
          .map(item => ({
            role: item.role,
            content: item.content,
          }));

      addMessage("user", transcript);

      setStatus("Thinking");

      // --------------------------------------
      // GROQ CHAT AND TOOL CALLING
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

            sessionId:
              serverSessionRef.current,

            settings: {
              ...callSettingsRef.current,
            },
          }),

          signal: controller.signal,
        }
      );

      const aiData =
        await aiResponse.json();

      if (!isCurrent(session)) return;

      if (!aiResponse.ok) {
        throw new Error(
          aiData.error ||
          "AI response failed."
        );
      }

      processToolResults(aiData);

      if (aiData.accepted === false) {
        listen(session);
        return;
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

      addMessage(
        "assistant",
        aiData.reply
      );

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

      endCall("error");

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

      const isHindi =
        /[\u0900-\u097F]/.test(text);

      utterance.lang =
        isHindi ? "hi-IN" : "en-IN";

      // --------------------------------------
      // LIVE MANAGER SPEAKING SPEED
      // --------------------------------------

      const currentSettings =
        callSettingsRef.current;

      utterance.rate = currentSettings.speed;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      // --------------------------------------
      // MANAGER VOICE SELECTION
      // --------------------------------------

      const voices = synthesis.getVoices();

      const languagePrefix =
        isHindi ? "hi" : "en";

      const selectedVoice = voices.find(
        voice =>
          voice.voiceURI === currentSettings.voice
      );

      const compatibleVoice =
        selectedVoice &&
        selectedVoice.lang
          .toLowerCase()
          .startsWith(languagePrefix)
          ? selectedVoice
          : null;

      const fallbackVoice =
        voices.find(
          voice =>
            voice.lang.toLowerCase() ===
            utterance.lang.toLowerCase()
        ) ||
        voices.find(voice =>
          voice.lang
            .toLowerCase()
            .startsWith(languagePrefix)
        );

      const finalVoice =
        compatibleVoice || fallbackVoice;

      if (finalVoice) {
        utterance.voice = finalVoice;
      }

      // --------------------------------------
      // SPEECH PLAYBACK MANAGEMENT
      // --------------------------------------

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

        // Measure end-to-end response latency.

        if (start !== null) {
          const measuredLatency = Math.round(
            performance.now() - start
          );

          setLatency(measuredLatency);

          // Store each measured latency
          // for the completed call record.

          if (callRef.current) {
            callRef.current.latencies.push(
              measuredLatency
            );
          }
        }

        // Allow customer interruptions.

        monitorInterruption(
          session,
          () => {
            if (
              finished ||
              !isCurrent(session)
            ) {
              return;
            }

            setStatus("Interrupted");

            finish();

            synthesis.cancel();
          }
        );
      };

      utterance.onend = () => {
        finish();
      };

      utterance.onerror = event => {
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
  // TOOL STATUS LABEL
  // ==========================================

  function getToolStatus(event) {
    if (event.result?.confirmationRequired) {
      return "Awaiting confirmation";
    }

    if (
      event.result?.code === "ORDER_CANCELLED"
    ) {
      return "Order cancelled";
    }

    if (event.result?.handedOffToHuman) {
      return "Handoff created";
    }

    if (event.success) {
      return "Success";
    }

    return "Not completed";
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

      {/* MAIN VOICE INTERFACE */}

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
              {[0.4, 0.7, 1, 0.7, 0.4].map(
                (factor, i) => (
                  <span
                    key={i}
                    style={{
                      height: `${
                        status === "Listening"
                          ? 12 + level * factor * 90
                          : status === "Speaking"
                          ? 20 + factor * 35
                          : 12 + factor * 15
                      }px`,
                    }}
                  />
                )
              )}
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
              className={styles.startButton}
              disabled={
                active ||
                resetting ||
                !settingsReady
              }
              onClick={startCall}
            >
              Start Call
            </button>

            <button
              className={styles.endButton}
              disabled={!active}
              onClick={() => endCall("ended")}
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
              <small>Response latency</small>

              <strong>
                {latency === null
                  ? "—"
                  : `${(
                      latency / 1000
                    ).toFixed(2)}s`}
              </strong>
            </div>

            <div>
              <small>Conversation turns</small>

              <strong>
                {
                  messages.filter(
                    m => m.role === "user"
                  ).length
                }
              </strong>
            </div>
          </div>

          {/* CURRENT VOICE SETTINGS */}

          {settingsReady && (
            <div className={styles.metrics}>
              <div>
                <small>Speaking speed</small>

                <strong>
                  {voiceSettings.speed.toFixed(1)}x
                </strong>
              </div>

              <div>
                <small>Conversation tone</small>

                <strong
                  style={{
                    fontSize: "18px",
                  }}
                >
                  {voiceSettings.tone}
                </strong>
              </div>
            </div>
          )}

          <p className={styles.note}>
            Microphone access is used
            during active calls.
          </p>

          <p className={styles.note}>
            You can interrupt Aria while
            she is speaking.
          </p>

          <p className={styles.note}>
            Completed calls are saved locally.
            Please use fictional demo information.
          </p>
        </div>

        {/* LIVE TRANSCRIPT PANEL */}

        <div className={styles.transcriptPanel}>
          <div className={styles.transcriptHeader}>
            <div>
              <h2>Live conversation</h2>

              <p>
                Real-time conversation transcript
              </p>
            </div>

            <span>
              {messages.length} messages
            </span>
          </div>

          <div className={styles.transcript}>
            {messages.length === 0 && (
              <div className={styles.empty}>
                Your conversation will appear
                here. Start a call to speak
                with Aria.
              </div>
            )}

            {messages.map((message, index) => (
              <div
                key={index}
                className={`${styles.message} ${
                  message.role === "user"
                    ? styles.userMessage
                    : styles.ariaMessage
                }`}
              >
                <div className={styles.messageMeta}>
                  <strong>
                    {message.role === "user"
                      ? "You"
                      : "Aria"}
                  </strong>

                  <span>
                    {message.time}
                  </span>
                </div>

                <p>{message.content}</p>
              </div>
            ))}

            <div ref={bottomRef} />
          </div>
        </div>
      </section>

      {/* =====================================
          ORDER MANAGEMENT SECTION
          ===================================== */}

      <section className={styles.operations}>

        {/* TOOL ACTIVITY */}

        <div className={styles.operationCard}>
          <h2>Tool activity</h2>

          <p className={styles.operationHint}>
            Actual backend actions performed
            during this call.
          </p>

          {toolEvents.length === 0 && (
            <p className={styles.operationHint}>
              No tools executed yet.
            </p>
          )}

          <div
            className={styles.eventList}
            aria-live="polite"
          >
            {toolEvents.map((event, index) => (
              <div
                className={styles.event}
                key={index}
              >
                <strong>
                  {event.tool}
                </strong>

                <span>
                  {getToolStatus(event)}
                </span>

                <small>
                  {event.timestamp
                    ? new Date(
                        event.timestamp
                      ).toLocaleTimeString()
                    : ""}

                  {" · "}

                  {event.code || ""}
                </small>
              </div>
            ))}
          </div>
        </div>

        {/* VERIFIED ORDER DETAILS */}

        <div className={styles.operationCard}>
          <h2>Verified order</h2>

          {!verifiedOrder ? (
            <p className={styles.operationHint}>
              Verify an order to view customer
              and order details.
            </p>
          ) : (
            <dl className={styles.details}>
              <dt>Order ID</dt>
              <dd>{verifiedOrder.orderId}</dd>

              <dt>Customer</dt>
              <dd>{verifiedOrder.customerName}</dd>

              <dt>Product</dt>
              <dd>{verifiedOrder.item}</dd>

              <dt>Amount</dt>
              <dd>₹{verifiedOrder.amount}</dd>

              <dt>Payment</dt>
              <dd>{verifiedOrder.paymentMethod}</dd>

              <dt>Status</dt>
              <dd>
                <strong>
                  {verifiedOrder.status}
                </strong>
              </dd>

              <dt>Courier</dt>
              <dd>
                {verifiedOrder.courier ||
                  "Not assigned"}
              </dd>

              <dt>Tracking ID</dt>
              <dd>
                {verifiedOrder.trackingId ||
                  "Not assigned"}
              </dd>

              <dt>Notes</dt>
              <dd>
                {verifiedOrder.notes || "—"}
              </dd>
            </dl>
          )}

          {active &&
            sessionRecord?.pendingCancellation && (
              <p className={styles.pending}>
                Awaiting explicit cancellation
                confirmation from the customer.
              </p>
            )}
        </div>

        {/* HUMAN HANDOFF */}

        {handoff && (
          <div className={styles.operationCard}>
            <h2>Human support handoff</h2>

            <p className={styles.operationHint}>
              Simulation only — no live agent
              is connected.
            </p>

            <dl className={styles.details}>
              <dt>Handoff ID</dt>
              <dd>{handoff.handoffId}</dd>

              <dt>Customer</dt>
              <dd>{handoff.customerName}</dd>

              <dt>Order</dt>
              <dd>
                {handoff.orderId ||
                  "Not verified"}
              </dd>

              <dt>Reason</dt>
              <dd>{handoff.reason}</dd>

              <dt>Summary</dt>
              <dd>{handoff.summary}</dd>

              <dt>Status</dt>
              <dd>
                <strong>
                  {handoff.status}
                </strong>
              </dd>
            </dl>
          </div>
        )}

        {/* DEMO ORDER DATABASE */}

        <div
          className={`${styles.operationCard} ${styles.demoCard}`}
        >
          <div className={styles.demoHeader}>
            <div>
              <h2>Demo orders</h2>

              <p className={styles.operationHint}>
                Fictional test data only.
                Use these sample credentials
                to test order verification.
              </p>
            </div>

            <button
              className={styles.resetButton}
              disabled={active || resetting}
              onClick={resetDemo}
            >
              {resetting
                ? "Resetting..."
                : "Reset demo data"}
            </button>
          </div>

          {demoError && (
            <p className={styles.error}>
              {demoError}
            </p>
          )}

          <div className={styles.tableScroll}>
            <table className={styles.orderTable}>
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Customer</th>
                  <th>Last 4 digits</th>
                  <th>Product</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {demoOrders.map(order => (
                  <tr key={order.orderId}>
                    <td>{order.orderId}</td>

                    <td>{order.customerName}</td>

                    <td>{order.phoneLast4}</td>

                    <td>{order.item}</td>

                    <td>₹{order.amount}</td>

                    <td>
                      <strong>
                        {order.status}
                      </strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {demoOrders.length === 0 && (
              <p className={styles.operationHint}>
                No demo orders loaded.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* =====================================
          MANAGER CONTROL PANEL
          ===================================== */}

      {settingsReady && (
        <ManagerPanel
          settings={voiceSettings}
          onChange={handleSettingsChange}
          active={active}
        />
      )}

      {/* =====================================
          PERSISTENT CALL HISTORY
          ===================================== */}

      <CallHistory
        records={callHistory}
        error={historyError}
        active={active}
        onClear={handleClearHistory}
      />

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