"use client";

import { useState, useRef, useEffect } from "react";
import styles from "./aria.module.css";

import ManagerPanel from "./components/ManagerPanel";
import CallHistory from "./components/CallHistory";
import AnalyticsDashboard from "./components/AnalyticsDashboard";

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

// AUDIO CONFIGURATION

// AUDIO CONFIGURATION

const SILENCE_DURATION = 900;
const CREDENTIAL_SILENCE_DURATION = 2200;

const SPEECH_THRESHOLD = 0.012;
const CREDENTIAL_SPEECH_THRESHOLD = 0.008;

const MAX_RECORDING_TIME = 25000;

const INACTIVITY_TIMEOUT = 12000;
const CREDENTIAL_INACTIVITY_TIMEOUT = 18000;

const MIN_SPEECH_DURATION = 100;
const CREDENTIAL_MIN_SPEECH_DURATION = 60;

const BARGE_IN_THRESHOLD = 0.055;
const BARGE_IN_DURATION = 250;
const BARGE_IN_GRACE_PERIOD = 650;

const DEBUG_AUDIO = true;

const VALID_CONTEXTS = new Set([
  "general",
  "order",
  "phone",
  "confirmation",
]);

// MULTILINGUAL GREETINGS

const GREETINGS = {
  Auto: "Hello! Welcome to Aura Skincare. I'm Aria. How can I help you today?",

  English: "Hello! Welcome to Aura Skincare. I'm Aria. How can I help you today?",

  Hindi: "नमस्ते! ऑरा स्किनकेयर में आपका स्वागत है। मैं आरिया हूँ। मैं आपकी कैसे मदद कर सकती हूँ?",

  Hinglish: "नमस्ते! Aura Skincare में आपका स्वागत है। मैं Aria हूँ। बताइए, मैं आपकी कैसे help कर सकती हूँ?",
};

// MULTILINGUAL SILENCE PROMPTS

const SILENCE_PROMPTS = {
  English: {
    check: "Are you still there? I'm here if you need any help.",
    goodbye: "It seems you're unavailable right now. Thank you for contacting Aura Skincare. Have a lovely day!",
  },

  Hindi: {
    check: "क्या आप अभी भी कॉल पर हैं? अगर आपको मदद चाहिए तो बताइए।",
    goodbye: "लगता है आप अभी उपलब्ध नहीं हैं। ऑरा स्किनकेयर से संपर्क करने के लिए धन्यवाद। आपका दिन शुभ हो!",
  },

  Hinglish: {
    check: "क्या आप अभी भी call पर हैं? अगर आपको कोई help चाहिए तो बताइए।",
    goodbye: "लगता है आप अभी available नहीं हैं। Aura Skincare से संपर्क करने के लिए धन्यवाद। आपका दिन अच्छा हो!",
  },
};

// CREDENTIAL CLARIFICATION PROMPTS

const RETRY_PROMPTS = {
  English: {
    general: "Sorry, I couldn't hear you clearly. Could you please repeat that?",
    order: "Sorry, I couldn't hear the complete order number. Please repeat all three digits.",
    phone: "Sorry, I couldn't hear all four digits. Please repeat the last four digits of your phone number.",
    confirmation: "Sorry, I couldn't hear your confirmation clearly. Please say yes to cancel your order, or no to keep it.",
  },

  Hindi: {
    general: "माफ़ कीजिए, मैं आपकी बात ठीक से सुन नहीं पाई। कृपया दोबारा बताइए।",
    order: "माफ़ कीजिए, ऑर्डर नंबर ठीक से सुनाई नहीं दिया। कृपया तीनों अंक दोबारा बताइए।",
    phone: "कृपया अपने फोन नंबर के आखिरी चार अंक दोबारा बताइए।",
    confirmation: "माफ़ कीजिए, आपकी पुष्टि स्पष्ट नहीं थी। ऑर्डर रद्द करने के लिए हाँ कहिए, या ऑर्डर रखने के लिए नहीं कहिए।",
  },

  Hinglish: {
    general: "Sorry, आपकी बात clearly सुनाई नहीं दी। कृपया दोबारा बताइए।",
    order: "Sorry, पूरा order number सुनाई नहीं दिया। कृपया तीनों digits दोबारा बताइए।",
    phone: "कृपया अपने phone number के last four digits दोबारा बताइए।",
    confirmation: "Sorry, confirmation clearly सुनाई नहीं दिया। Order cancel करने के लिए yes कहिए, या order रखने के लिए no कहिए।",
  },
};

export default function Home() {

  // CONVERSATION STATES

  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("Ready");
  const [messages, setMessages] = useState([]);
  const [latency, setLatency] = useState(null);
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);

  // CALL HISTORY

  const [callHistory, setCallHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");

  const callRef = useRef(null);

  // MANAGER SETTINGS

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

  // ORDER MANAGEMENT

  const [toolEvents, setToolEvents] = useState([]);
  const [verifiedOrder, setVerifiedOrder] = useState(null);
  const [sessionRecord, setSessionRecord] = useState(null);
  const [handoff, setHandoff] = useState(null);
  const [demoOrders, setDemoOrders] = useState([]);
  const [demoError, setDemoError] = useState("");
  const [resetting, setResetting] = useState(false);

  // SESSION REFERENCES

  const serverSessionRef = useRef(null);
  const credentialContextRef = useRef("general");

  const activeRef = useRef(false);
  const sessionRef = useRef(0);

  const closingRef = useRef(false);
  const processingRef = useRef(false);

  // AUDIO REFERENCES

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

  // SILENCE MANAGEMENT

  const silenceCountRef = useRef(0);
  const inactivityStartedRef = useRef(null);
  const currentLanguageRef = useRef("English");

  const rejectedSpeechRef = useRef(0);
  const lastDebugTimeRef = useRef(0);

  // SESSION VALIDATION

  function isCurrent(session) {
    return (
      activeRef.current &&
      sessionRef.current === session
    );
  }

  function isCredentialMode() {
    return credentialContextRef.current !== "general";
  }

  function getInactivityTimeout() {
    return isCredentialMode()
      ? CREDENTIAL_INACTIVITY_TIMEOUT
      : INACTIVITY_TIMEOUT;
  }

  // INITIALIZATION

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

  // MANAGER SETTINGS

  function handleSettingsChange(updatedSettings) {
    const validated = sanitizeSettings({
      ...settingsRef.current,
      ...updatedSettings,
    });

    if (activeRef.current) {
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

  // CALL HISTORY MANAGEMENT

  function finalizeCallRecord(reason = "ended") {
    const currentCall = callRef.current;

    if (!currentCall) return;

    callRef.current = null;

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

  // DEMO ORDER MANAGEMENT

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
      credentialContextRef.current = "general";
      callRef.current = null;

      closingRef.current = false;
      processingRef.current = false;

      silenceCountRef.current = 0;
      inactivityStartedRef.current = null;

      rejectedSpeechRef.current = 0;
      lastDebugTimeRef.current = 0;

      await loadDemoOrders();
    } catch (err) {
      setDemoError(err.message);
    } finally {
      setResetting(false);
    }
  }

  // SERVER SESSION CLEANUP

  function closeServerSession() {
    const sessionId = serverSessionRef.current;

    serverSessionRef.current = null;
    credentialContextRef.current = "general";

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

  // RESOURCE CLEANUP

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

      if (recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // Recorder may already have stopped.
        }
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

    processingRef.current = false;

    silenceCountRef.current = 0;
    inactivityStartedRef.current = null;

    rejectedSpeechRef.current = 0;
    lastDebugTimeRef.current = 0;

    if (DEBUG_AUDIO) {
      console.log("[Aria] Audio resources released.");
    }
  }

  // CONVERSATION MEMORY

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

  // START CALL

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

    closingRef.current = false;
    processingRef.current = false;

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

    setToolEvents([]);
    setVerifiedOrder(null);
    setSessionRecord(null);
    setHandoff(null);

    serverSessionRef.current = null;
    credentialContextRef.current = "general";
    historyRef.current = [];

    interruptedRef.current = false;
    lastSpeechEndRef.current = null;

    silenceCountRef.current = 0;
    inactivityStartedRef.current = null;

    rejectedSpeechRef.current = 0;
    lastDebugTimeRef.current = 0;

    currentLanguageRef.current =
      callSettingsRef.current.language === "Auto"
        ? "English"
        : callSettingsRef.current.language;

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
            channelCount: 1,
          },
        });

      if (!isCurrent(session)) {
        stream.getTracks().forEach(
          track => track.stop()
        );

        return;
      }

      streamRef.current = stream;

      if (DEBUG_AUDIO) {
        const track = stream.getAudioTracks()[0];

        console.log("[Aria] Microphone connected.", {
          enabled: track?.enabled,
          muted: track?.muted,
          readyState: track?.readyState,

          autoGainControl:
            track?.getSettings()?.autoGainControl,

          echoCancellation:
            track?.getSettings()?.echoCancellation,

          noiseSuppression:
            track?.getSettings()?.noiseSuppression,
        });
      }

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

      if (DEBUG_AUDIO) {
        console.log("[Aria] Audio context:", {
          state: context.state,
          sampleRate: context.sampleRate,
        });
      }

      const greeting =
        GREETINGS[
          callSettingsRef.current.language
        ] || GREETINGS.English;

      addMessage("assistant", greeting);

      await speak(greeting, session);

      if (
        isCurrent(session) &&
        !closingRef.current
      ) {
        inactivityStartedRef.current = null;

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

  // END CALL

  function endCall(reason = "ended") {
    if (!activeRef.current) return;

    closingRef.current = true;
    activeRef.current = false;

    sessionRef.current++;

    if (DEBUG_AUDIO) {
      console.log("[Aria] Ending call:", reason);
    }

    finalizeCallRecord(reason);

    releaseResources();

    setActive(false);
    setLevel(0);

    if (reason === "silence_timeout") {
      setStatus("Call ended — inactivity");
    } else if (reason === "customer_goodbye") {
      setStatus("Call completed");
    } else if (reason === "error") {
      setStatus("Call interrupted");
    } else {
      setStatus("Call ended");
    }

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

  // AUTOMATIC SILENCE HANDLING

  async function handleInactivity(session) {
    if (
      !isCurrent(session) ||
      closingRef.current
    ) {
      return;
    }

    const language =
      currentLanguageRef.current || "English";

    const prompts =
      SILENCE_PROMPTS[language] ||
      SILENCE_PROMPTS.English;

    inactivityStartedRef.current = null;

    processingRef.current = false;

    try {
      if (silenceCountRef.current === 0) {
        silenceCountRef.current = 1;

        setStatus("Checking availability");

        if (DEBUG_AUDIO) {
          console.log(
            "[Aria] First inactivity timeout."
          );
        }

        addMessage(
          "assistant",
          prompts.check
        );

        await speak(
          prompts.check,
          session
        );

        if (
          isCurrent(session) &&
          !closingRef.current
        ) {
          inactivityStartedRef.current = null;

          listen(session);
        }

        return;
      }

      closingRef.current = true;

      setStatus("Closing call");

      if (DEBUG_AUDIO) {
        console.log(
          "[Aria] Second inactivity timeout. Closing call."
        );
      }

      cancelAnimationFrame(frameRef.current);
      cancelAnimationFrame(bargeFrameRef.current);

      frameRef.current = null;
      bargeFrameRef.current = null;

      addMessage(
        "assistant",
        prompts.goodbye
      );

      await speak(
        prompts.goodbye,
        session,
        null,
        false
      );

      if (isCurrent(session)) {
        endCall("silence_timeout");
      }
    } catch (err) {
      if (!isCurrent(session)) return;

      endCall("error");

      setError(
        err.message ||
          "Unable to complete the call."
      );
    }
  }

  // RESUME LISTENING

  function resumeListening(session) {
    if (!isCurrent(session)) return;

    processingRef.current = false;

    if (closingRef.current) return;

    if (
      inactivityStartedRef.current !== null &&
      performance.now() -
        inactivityStartedRef.current >=
        getInactivityTimeout()
    ) {
      handleInactivity(session);
      return;
    }

    listen(session);
  }

  // AUTOMATIC LISTENING

  function listen(session) {
    if (
      !isCurrent(session) ||
      closingRef.current ||
      processingRef.current
    ) {
      return;
    }

    if (
      recorderRef.current &&
      recorderRef.current.state !== "inactive"
    ) {
      return;
    }

    const stream = streamRef.current;
    const analyser = analyserRef.current;

    if (!stream || !analyser) {
      endCall("error");

      setError(
        "Microphone connection was lost."
      );

      return;
    }

    const credentialMode = isCredentialMode();

    const speechThreshold =
      credentialMode
        ? CREDENTIAL_SPEECH_THRESHOLD
        : SPEECH_THRESHOLD;

    const minimumSpeechDuration =
      credentialMode
        ? CREDENTIAL_MIN_SPEECH_DURATION
        : MIN_SPEECH_DURATION;

    const requiredSilenceDuration =
      credentialMode
        ? CREDENTIAL_SILENCE_DURATION
        : SILENCE_DURATION;

    const inactivityTimeout =
      getInactivityTimeout();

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
    let speechStartedAt = null;
    let lastSpeechTime = 0;

    let inactivityReached = false;
    let stopping = false;

    let startedAt = performance.now();

    // SAFE RECORDER STOP

    function stopRecording() {
      if (stopping) return;

      stopping = true;

      cancelAnimationFrame(frameRef.current);

      frameRef.current = null;

      if (recorder.state === "recording") {
        try {
          recorder.stop();
        } catch {
          if (isCurrent(session)) {
            endCall("error");

            setError(
              "Unable to complete recording."
            );
          }
        }
      }
    }

    // COLLECT AUDIO CHUNKS

    recorder.ondataavailable = event => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    // RECORDING COMPLETED

    recorder.onstop = async () => {
      if (
        !isCurrent(session) ||
        closingRef.current
      ) {
        return;
      }

      cancelAnimationFrame(frameRef.current);

      frameRef.current = null;

      if (recorderRef.current === recorder) {
        recorderRef.current = null;
      }

      setLevel(0);

      if (inactivityReached) {
        await handleInactivity(session);
        return;
      }

      if (!speechDetected) {
        if (DEBUG_AUDIO) {
          console.log(
            "[Aria] Recording ended without detected speech."
          );
        }

        resumeListening(session);

        return;
      }

      const audio = new Blob(chunks, {
        type:
          recorder.mimeType || "audio/webm",
      });

      if (audio.size === 0) {
        resumeListening(session);
        return;
      }

      lastSpeechEndRef.current =
        lastSpeechTime || performance.now();

      if (DEBUG_AUDIO) {
        console.log("[Aria] Recording completed.", {
          audioSize: audio.size,
          mimeType: audio.type,

          durationMs: Math.round(
            performance.now() - startedAt
          ),

          context:
            credentialContextRef.current,
        });
      }

      await processAudio(audio, session);
    };

    // RECORDING ERROR

    recorder.onerror = () => {
      if (isCurrent(session)) {
        endCall("error");

        setError(
          "Microphone recording failed."
        );
      }
    };

    // SPEECH DETECTION

    function detectSilence() {
      if (
        !isCurrent(session) ||
        closingRef.current ||
        stopping
      ) {
        return;
      }

      analyser.getFloatTimeDomainData(samples);

      let sum = 0;

      for (let i = 0; i < samples.length; i++) {
        sum += samples[i] * samples[i];
      }

      const rms = Math.sqrt(
        sum / samples.length
      );

      const now = performance.now();

      setLevel(
        Math.min(rms * 6, 1)
      );

      if (rms > speechThreshold) {
        if (speechStartedAt === null) {
          speechStartedAt = now;
        }

        lastSpeechTime = now;

        if (
          now - speechStartedAt >=
          minimumSpeechDuration
        ) {
          if (!speechDetected && DEBUG_AUDIO) {
            console.log(
              "[Aria] Customer speech detected."
            );
          }

          speechDetected = true;
        }
      } else {
        speechStartedAt = null;
      }

      if (
        DEBUG_AUDIO &&
        now - lastDebugTimeRef.current >= 1000
      ) {
        lastDebugTimeRef.current = now;

        console.log("[Aria] Microphone RMS:", {
          rms: Number(rms.toFixed(5)),
          threshold: speechThreshold,
          speechDetected,

          context:
            credentialContextRef.current,

          audioContextState:
            contextRef.current?.state,
        });
      }

      const silenceReached =
        speechDetected &&
        now - lastSpeechTime >=
          requiredSilenceDuration;

      inactivityReached =
        !speechDetected &&
        speechStartedAt === null &&
        inactivityStartedRef.current !== null &&
        now - inactivityStartedRef.current >=
          inactivityTimeout;

      const recordingLimitReached =
        now - startedAt >=
          MAX_RECORDING_TIME;

      if (
        silenceReached ||
        inactivityReached ||
        recordingLimitReached
      ) {
        if (DEBUG_AUDIO) {
          console.log("[Aria] Recording stop:", {
            silenceReached,
            inactivityReached,
            recordingLimitReached,
            speechDetected,

            context:
              credentialContextRef.current,
          });
        }

        stopRecording();

        return;
      }

      frameRef.current =
        requestAnimationFrame(detectSilence);
    }

    // Start listening only after the recorder
    // has actually started.

    recorder.onstart = () => {
      if (
        !isCurrent(session) ||
        closingRef.current
      ) {
        return;
      }

      startedAt = performance.now();

      if (inactivityStartedRef.current === null) {
        inactivityStartedRef.current =
          startedAt;
      }

      setStatus("Listening");
      setLevel(0);

      if (DEBUG_AUDIO) {
        console.log("[Aria] Listening started.", {
          context:
            credentialContextRef.current,

          speechThreshold,
          requiredSilenceDuration,
          inactivityTimeout,
        });
      }

      detectSilence();
    };

    try {
      recorder.start(100);
    } catch {
      endCall("error");

      setError(
        "Unable to start recording."
      );
    }
  }

  // HANDLE REJECTED TRANSCRIPTIONS

  async function handleRejectedSpeech(session) {
    if (
      !isCurrent(session) ||
      closingRef.current
    ) {
      return;
    }

    rejectedSpeechRef.current += 1;

    const context =
      credentialContextRef.current;

    const language =
      currentLanguageRef.current || "English";

    const prompts =
      RETRY_PROMPTS[language] ||
      RETRY_PROMPTS.English;

    // Avoid responding to every background noise.
    // Credential inputs receive immediate clarification.

    const shouldClarify =
      rejectedSpeechRef.current <= 2 &&
      (
        context !== "general" ||
        rejectedSpeechRef.current === 2
      );

    if (!shouldClarify) {
      resumeListening(session);
      return;
    }

    const prompt =
      prompts[context] ||
      prompts.general;

    setStatus("Clarifying");

    // Local clarification does not change
    // the backend conversation stage.

    addMessage("assistant", prompt);

    await speak(prompt, session);

    if (
      !isCurrent(session) ||
      closingRef.current
    ) {
      return;
    }

    inactivityStartedRef.current = null;

    resumeListening(session);
  }

  // PROCESS TOOL RESULTS

  function processToolResults(aiData) {
    if (
      VALID_CONTEXTS.has(
        aiData.credentialContext
      )
    ) {
      credentialContextRef.current =
        aiData.credentialContext;
    }

    if (DEBUG_AUDIO) {
      console.log(
        "[Aria] Credential context:",
        credentialContextRef.current
      );

      console.log(
        "[Aria] Conversation stage:",
        aiData.conversationStage
      );
    }

    if (aiData.sessionId) {
      serverSessionRef.current =
        aiData.sessionId;
    }

    if (aiData.sessionRecord) {
      setSessionRecord(aiData.sessionRecord);

      if (callRef.current) {
        callRef.current.session = {
          ...aiData.sessionRecord,
        };
      }

      if (!aiData.sessionRecord.customerVerified) {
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

    if (
      ["English", "Hindi", "Hinglish"].includes(
        aiData.language
      )
    ) {
      currentLanguageRef.current =
        aiData.language;
    }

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
        event.result?.code === "ORDER_CANCELLED"
    );

    if (orderCancelled) {
      loadDemoOrders();
    }
  }

  // SPEECH-TO-TEXT AND AI PROCESSING

  async function processAudio(audio, session) {
    if (
      !isCurrent(session) ||
      closingRef.current ||
      processingRef.current
    ) {
      return;
    }

    processingRef.current = true;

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
        "context",
        credentialContextRef.current
      );

      formData.append(
        "audio",
        audio,
        audio.type.includes("mp4")
          ? "recording.mp4"
          : "recording.webm"
      );

      if (DEBUG_AUDIO) {
        console.log(
          "[Aria] Transcription context:",
          credentialContextRef.current
        );

        console.log(
          "[Aria] Sending audio to Deepgram."
        );
      }

      const sttResponse = await fetch(
        "/api/transcribe",
        {
          method: "POST",
          body: formData,
          signal: controller.signal,
        }
      );

      const sttData = await sttResponse.json();

      if (DEBUG_AUDIO) {
        console.log(
          "[Aria] Transcription diagnostics:",
          {
            httpStatus: sttResponse.status,
            audioSize: audio.size,
            confidence: sttData.confidence,
            accepted: sttData.accepted,

            reason:
              sttData.reason,

            hasTranscript:
              Boolean(sttData.transcript),

            transcriptLength:
              sttData.transcript?.length || 0,

            responseTime:
              sttData.responseTime,
          }
        );
      }

      if (!isCurrent(session)) return;

      if (!sttResponse.ok) {
        throw new Error(
          sttData.error ||
          "Transcription failed."
        );
      }

      const transcript =
        typeof sttData.transcript === "string"
          ? sttData.transcript.trim()
          : "";

      if (
        !transcript ||
        sttData.accepted === false
      ) {
        if (DEBUG_AUDIO) {
          console.log(
            "[Aria] Transcription rejected:",
            sttData.reason
          );
        }

        clearTimeout(requestTimeout);

        await handleRejectedSpeech(session);

        return;
      }

      // Valid speech resets inactivity.

      rejectedSpeechRef.current = 0;
      silenceCountRef.current = 0;
      inactivityStartedRef.current = null;

      const previousHistory =
        historyRef.current
          .slice(-12)
          .map(item => ({
            role: item.role,
            content: item.content,
          }));

      addMessage("user", transcript);

      setStatus("Thinking");

      // GROQ CHAT AND CONVERSATION ENGINE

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

      const aiData = await aiResponse.json();

      if (!isCurrent(session)) {
        // Clean up a session created after
        // the customer ended the call.

        if (aiData.sessionId) {
          fetch("/api/session", {
            method: "DELETE",

            headers: {
              "Content-Type": "application/json",
            },

            body: JSON.stringify({
              sessionId: aiData.sessionId,
            }),

            keepalive: true,
          }).catch(() => {});
        }

        return;
      }

      if (!aiResponse.ok) {
        throw new Error(
          aiData.error ||
          "AI response failed."
        );
      }

      processToolResults(aiData);

      if (DEBUG_AUDIO) {
        console.log("[Aria] AI response received.", {
          accepted: aiData.accepted,
          language: aiData.language,

          conversationStage:
            aiData.conversationStage,

          credentialContext:
            credentialContextRef.current,

          endCallRequested:
            aiData.endCallRequested,

          responseTime:
            aiData.responseTime,
        });
      }

      if (aiData.accepted === false) {
        clearTimeout(requestTimeout);

        await handleRejectedSpeech(session);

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

      silenceCountRef.current = 0;
      inactivityStartedRef.current = null;

      const shouldEndCall =
        aiData.endCallRequested === true;

      if (shouldEndCall) {
        closingRef.current = true;

        setStatus("Closing call");
      }

      addMessage(
        "assistant",
        aiData.reply
      );

      // TEXT-TO-SPEECH

      await speak(
        aiData.reply,
        session,
        start,
        !shouldEndCall
      );

      if (!isCurrent(session)) {
        return;
      }

      if (shouldEndCall) {
        endCall("customer_goodbye");

        return;
      }

      inactivityStartedRef.current = null;

      resumeListening(session);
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

        if (isCurrent(session)) {
          processingRef.current = false;
        }
      }
    }
  }

  // BARGE-IN / INTERRUPTION DETECTION

  function monitorInterruption(
    session,
    onInterrupt
  ) {
    if (
      !isCurrent(session) ||
      closingRef.current
    ) {
      return;
    }

    const analyser = analyserRef.current;

    if (!analyser) return;

    cancelAnimationFrame(bargeFrameRef.current);

    const samples = new Float32Array(
      analyser.fftSize
    );

    let speechStartedAt = null;

    const monitoringStartedAt =
      performance.now();

    function detect() {
      if (
        !isCurrent(session) ||
        closingRef.current
      ) {
        return;
      }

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

            if (DEBUG_AUDIO) {
              console.log(
                "[Aria] Interruption detected."
              );
            }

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

  // MULTILINGUAL TEXT-TO-SPEECH

  function speak(
    text,
    session,
    start = null,
    allowInterruptions = true
  ) {
    return new Promise((resolve, reject) => {
      if (!isCurrent(session)) {
        resolve();
        return;
      }

      setStatus(
        closingRef.current
          ? "Closing call"
          : "Speaking"
      );

      interruptedRef.current = false;

      const synthesis =
        window.speechSynthesis;

      const utterance =
        new SpeechSynthesisUtterance(text);

      const isHindi =
        /[\u0900-\u097F]/.test(text);

      utterance.lang =
        isHindi ? "hi-IN" : "en-IN";

      const currentSettings =
        callSettingsRef.current;

      utterance.rate = currentSettings.speed;
      utterance.pitch = 1.0;
      utterance.volume = 1.0;

      // MANAGER VOICE SELECTION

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

      // SPEECH PLAYBACK MANAGEMENT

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

      // SPEECH STARTED

      utterance.onstart = () => {
        if (
          !isCurrent(session) ||
          finished
        ) {
          return;
        }

        if (DEBUG_AUDIO) {
          console.log("[Aria] Speaking.", {
            language: utterance.lang,
            allowInterruptions,
            closing: closingRef.current,
          });
        }

        if (start !== null) {
          const measuredLatency = Math.round(
            performance.now() - start
          );

          setLatency(measuredLatency);

          if (callRef.current) {
            callRef.current.latencies.push(
              measuredLatency
            );
          }
        }

        // Do not interrupt important credential
        // and cancellation confirmation prompts.

        if (
          allowInterruptions &&
          !closingRef.current &&
          !isCredentialMode()
        ) {
          monitorInterruption(
            session,
            () => {
              if (
                finished ||
                !isCurrent(session) ||
                closingRef.current
              ) {
                return;
              }

              setStatus("Interrupted");

              finish();

              synthesis.cancel();
            }
          );
        }
      };

      // SPEECH COMPLETED

      utterance.onend = () => {
        if (DEBUG_AUDIO) {
          console.log(
            "[Aria] Speech completed."
          );
        }

        finish();
      };

      // SPEECH ERROR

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

  // TOOL STATUS LABEL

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

    if (
      event.result?.code ===
      "CANCELLATION_WITHDRAWN"
    ) {
      return "Cancellation withdrawn";
    }

    if (
      event.result?.code ===
      "VERIFICATION_LIMIT"
    ) {
      return "Verification limit reached";
    }

    if (event.success) {
      return "Success";
    }

    return "Not completed";
  }

  // USER INTERFACE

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
                          : status === "Speaking" ||
                            status === "Closing call"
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
            You can interrupt Aria during
            normal conversation.
          </p>

          <p className={styles.note}>
            For order verification and cancellation
            confirmation, please wait until Aria
            finishes speaking.
          </p>

          <p className={styles.note}>
            Unanswered calls are automatically
            closed after an availability check.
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

      {/* ORDER MANAGEMENT SECTION */}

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

      {/* MANAGER CONTROL PANEL */}

      {settingsReady && (
        <ManagerPanel
          settings={voiceSettings}
          onChange={handleSettingsChange}
          active={active}
        />
      )}

      {/* MANAGER ANALYTICS DASHBOARD */}

      {settingsReady && (
        <AnalyticsDashboard
          records={callHistory}
        />
      )}

      {/* PERSISTENT CALL HISTORY */}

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