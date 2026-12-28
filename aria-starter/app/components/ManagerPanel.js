"use client";

import { useState, useEffect, useRef } from "react";

import {
  DEFAULT_SETTINGS,
  TONES,
  LANGUAGES,
  REPLY_LENGTHS,
  sanitizeSettings,
} from "../../lib/voiceSettings";

import styles from "../aria.module.css";

// ==========================================
// VOICE PREVIEW SAMPLES
// ==========================================

const PREVIEW_TEXT = {
  Auto: "Hello! Welcome to Aura Skincare. I'm Aria, your personal support assistant.",

  English: "Hello! Welcome to Aura Skincare. I'm Aria, your personal support assistant.",

  Hindi: "नमस्ते! ऑरा स्किनकेयर में आपका स्वागत है। मैं आरिया हूँ। मैं आपकी कैसे मदद कर सकती हूँ?",

  Hinglish: "नमस्ते! Aura Skincare में आपका स्वागत है। मैं Aria हूँ। How can I help you today?",
};

const TONE_DESCRIPTIONS = {
  Friendly: "Warm, natural and approachable.",
  Formal: "Professional, respectful and precise.",
  Empathetic: "Patient, understanding and reassuring.",
};

// ==========================================
// MANAGER PANEL
// ==========================================

export default function ManagerPanel({
  settings = DEFAULT_SETTINGS,
  onChange,
  active = false,
}) {
  const [expanded, setExpanded] = useState(true);
  const [voices, setVoices] = useState([]);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState("");

  const previewRef = useRef(null);

  // ========================================
  // LOAD AVAILABLE BROWSER VOICES
  // ========================================

  useEffect(() => {
    if (!window.speechSynthesis) return;

    const synthesis = window.speechSynthesis;

    function updateVoices() {
      const available = synthesis.getVoices();

      const supported = available.filter(
        (voice) =>
          voice.lang.toLowerCase().startsWith("en") ||
          voice.lang.toLowerCase().startsWith("hi")
      );

      supported.sort((a, b) => {
        const aIndian =
          a.lang === "en-IN" ||
          a.lang === "hi-IN";

        const bIndian =
          b.lang === "en-IN" ||
          b.lang === "hi-IN";

        return Number(bIndian) - Number(aIndian);
      });

      setVoices(supported);
    }

    updateVoices();

    synthesis.addEventListener(
      "voiceschanged",
      updateVoices
    );

    return () => {
      synthesis.removeEventListener(
        "voiceschanged",
        updateVoices
      );

      if (previewRef.current) {
        previewRef.current = null;
        synthesis.cancel();
      }
    };
  }, []);

  // Stop preview when a call becomes active.

  useEffect(() => {
    if (active && previewRef.current) {
      previewRef.current = null;

      window.speechSynthesis?.cancel();

      setPreviewing(false);
    }
  }, [active]);

  // ========================================
  // UPDATE SETTINGS
  // ========================================

  function updateSetting(key, value) {
    onChange?.(
      sanitizeSettings({
        ...settings,
        [key]: value,
      })
    );
  }

  // ========================================
  // RESET DEFAULT SETTINGS
  // ========================================

  function handleReset() {
    if (active) return;

    stopPreview();

    onChange?.({
      ...DEFAULT_SETTINGS,
    });

    setPreviewError("");
  }

  // ========================================
  // STOP VOICE PREVIEW
  // ========================================

  function stopPreview() {
    if (previewRef.current) {
      previewRef.current = null;

      window.speechSynthesis?.cancel();
    }

    setPreviewing(false);
  }

  // ========================================
  // PLAY VOICE PREVIEW
  // ========================================

  function previewVoice() {
    if (active) return;

    setPreviewError("");

    if (!window.speechSynthesis) {
      setPreviewError(
        "Voice preview is unavailable in this browser."
      );

      return;
    }

    if (previewing) {
      stopPreview();
      return;
    }

    const synthesis = window.speechSynthesis;

    const isHindi =
      settings.language === "Hindi" ||
      settings.language === "Hinglish";

    const utterance = new SpeechSynthesisUtterance(
      PREVIEW_TEXT[settings.language] ||
        PREVIEW_TEXT.English
    );

    utterance.lang = isHindi
      ? "hi-IN"
      : "en-IN";

    utterance.rate = settings.speed;
    utterance.pitch = 1;
    utterance.volume = 1;

    const selectedVoice = voices.find(
      (voice) =>
        voice.voiceURI === settings.voice
    );

    const compatibleVoice =
      selectedVoice &&
      selectedVoice.lang
        .toLowerCase()
        .startsWith(isHindi ? "hi" : "en")
        ? selectedVoice
        : null;

    const fallbackVoice =
      voices.find(
        (voice) =>
          voice.lang === utterance.lang
      ) ||
      voices.find((voice) =>
        voice.lang
          .toLowerCase()
          .startsWith(isHindi ? "hi" : "en")
      );

    const finalVoice =
      compatibleVoice || fallbackVoice;

    if (finalVoice) {
      utterance.voice = finalVoice;
    }

    previewRef.current = utterance;

    setPreviewing(true);

    utterance.onend = () => {
      if (previewRef.current !== utterance) return;

      previewRef.current = null;

      setPreviewing(false);
    };

    utterance.onerror = (event) => {
      if (previewRef.current !== utterance) return;

      previewRef.current = null;

      setPreviewing(false);

      if (
        event.error !== "interrupted" &&
        event.error !== "canceled"
      ) {
        setPreviewError(
          "Voice preview failed: " +
            event.error
        );
      }
    };

    try {
      synthesis.speak(utterance);
    } catch {
      previewRef.current = null;

      setPreviewing(false);

      setPreviewError(
        "Unable to play the selected voice."
      );
    }
  }

  // ========================================
  // FILTER VOICES BY LANGUAGE
  // ========================================

  const visibleVoices = voices.filter(
    (voice) => {
      const lang = voice.lang.toLowerCase();

      if (
        settings.language === "Hindi" ||
        settings.language === "Hinglish"
      ) {
        return lang.startsWith("hi");
      }

      if (settings.language === "English") {
        return lang.startsWith("en");
      }

      return true;
    }
  );

  // ========================================
  // USER INTERFACE
  // ========================================

  return (
    <section className={styles.managerPanel}>

      {/* PANEL HEADER */}

      <div className={styles.managerHeader}>
        <div>
          <span className={styles.managerEyebrow}>
            CONFIGURATION WORKSPACE
          </span>

          <h2>Manager Control Panel</h2>

          <p>
            Personalize how Aria communicates
            with your customers.
          </p>
        </div>

        <button
          type="button"
          className={styles.managerToggle}
          onClick={() =>
            setExpanded(!expanded)
          }
          aria-expanded={expanded}
        >
          {expanded ? "Collapse −" : "Expand +"}
        </button>
      </div>

      {expanded && (
        <>

          {/* ACTIVE CALL INFORMATION */}

          <div className={styles.managerNotice}>
            {active
              ? "Call in progress. Speed and tone changes apply to the next response. Other preferences apply to the next call."
              : "Configure Aria before starting a call. Preferences are saved automatically in this browser."}
          </div>

          <div className={styles.managerGrid}>

            {/* SPEAKING SPEED */}

            <div className={styles.settingCard}>
              <div className={styles.settingHeading}>
                <h3>Speaking speed</h3>

                <span className={styles.speedValue}>
                  {settings.speed.toFixed(1)}x
                </span>
              </div>

              <p>
                Adjust how quickly Aria speaks.
              </p>

              <input
                type="range"
                className={styles.speedSlider}
                min="0.7"
                max="1.3"
                step="0.1"
                value={settings.speed}
                aria-label="Speaking speed"
                onChange={(event) =>
                  updateSetting(
                    "speed",
                    Number(event.target.value)
                  )
                }
              />

              <div className={styles.sliderLabels}>
                <span>0.7x Slow</span>
                <span>1.0x Natural</span>
                <span>1.3x Fast</span>
              </div>

              <span className={styles.liveLabel}>
                Applies to next response
              </span>
            </div>

            {/* CONVERSATION TONE */}

            <div className={styles.settingCard}>
              <h3>Conversation tone</h3>

              <p>
                Choose Aria's communication style.
              </p>

              <div className={styles.toneOptions}>
                {TONES.map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    aria-pressed={
                      settings.tone === tone
                    }
                    className={`${styles.toneOption} ${
                      settings.tone === tone
                        ? styles.selectedOption
                        : ""
                    }`}
                    onClick={() =>
                      updateSetting("tone", tone)
                    }
                  >
                    <strong>{tone}</strong>

                    <small>
                      {TONE_DESCRIPTIONS[tone]}
                    </small>
                  </button>
                ))}
              </div>

              <span className={styles.liveLabel}>
                Applies to next response
              </span>
            </div>

            {/* VOICE SELECTION */}

            <div className={styles.settingCard}>
              <h3>Voice selection</h3>

              <p>
                Select an available browser voice
                and listen to a sample.
              </p>

              <select
                className={styles.managerSelect}
                value={
                  visibleVoices.some(
                    (voice) =>
                      voice.voiceURI === settings.voice
                  )
                    ? settings.voice
                    : "default"
                }
                disabled={active}
                aria-label="Select voice"
                onChange={(event) =>
                  updateSetting(
                    "voice",
                    event.target.value
                  )
                }
              >
                <option value="default">
                  Automatic voice
                </option>

                {visibleVoices.map((voice) => (
                  <option
                    key={voice.voiceURI}
                    value={voice.voiceURI}
                  >
                    {voice.name} ({voice.lang})
                  </option>
                ))}
              </select>

              <button
                type="button"
                className={styles.previewButton}
                disabled={active}
                onClick={previewVoice}
              >
                {previewing
                  ? "■ Stop preview"
                  : "▶ Preview voice"}
              </button>

              {previewError && (
                <p className={styles.error}>
                  {previewError}
                </p>
              )}

              {visibleVoices.length < 2 && (
                <p className={styles.operationHint}>
                  Additional voices depend on
                  your browser and operating system.
                </p>
              )}

              <span className={styles.nextCallLabel}>
                Applies to next call
              </span>
            </div>

            {/* LANGUAGE PREFERENCE */}

            <div className={styles.settingCard}>
              <h3>Preferred language</h3>

              <p>
                Choose automatic detection or
                a fixed conversation language.
              </p>

              <div className={styles.choiceGroup}>
                {LANGUAGES.map((language) => (
                  <button
                    key={language}
                    type="button"
                    disabled={active}
                    aria-pressed={
                      settings.language === language
                    }
                    className={`${styles.choiceButton} ${
                      settings.language === language
                        ? styles.selectedOption
                        : ""
                    }`}
                    onClick={() => {
                      stopPreview();

                      onChange?.(
                        sanitizeSettings({
                          ...settings,
                          language,
                          voice: "default",
                        })
                      );
                    }}
                  >
                    {language === "Auto"
                      ? "Auto-detect"
                      : language}
                  </button>
                ))}
              </div>

              <span className={styles.nextCallLabel}>
                Applies to next call
              </span>
            </div>

            {/* RESPONSE LENGTH */}

            <div className={styles.settingCard}>
              <h3>Reply length</h3>

              <p>
                Control how much detail Aria
                provides in her responses.
              </p>

              <div className={styles.choiceGroup}>
                {REPLY_LENGTHS.map((length) => (
                  <button
                    key={length}
                    type="button"
                    disabled={active}
                    aria-pressed={
                      settings.replyLength === length
                    }
                    className={`${styles.choiceButton} ${
                      settings.replyLength === length
                        ? styles.selectedOption
                        : ""
                    }`}
                    onClick={() =>
                      updateSetting(
                        "replyLength",
                        length
                      )
                    }
                  >
                    {length}
                  </button>
                ))}
              </div>

              <p className={styles.settingDescription}>
                {settings.replyLength === "Short"
                  ? "Brief responses suitable for natural voice conversations."
                  : "More comprehensive explanations when appropriate."}
              </p>

              <span className={styles.nextCallLabel}>
                Applies to next call
              </span>
            </div>

            {/* CUSTOM INSTRUCTIONS */}

            <div className={styles.settingCard}>
              <h3>Custom instructions</h3>

              <p>
                Add business-specific communication
                preferences.
              </p>

              <textarea
                className={styles.instructionsInput}
                rows={4}
                maxLength={500}
                disabled={active}
                value={settings.customInstructions}
                aria-label="Custom instructions"
                placeholder="Example: Thank customers for their patience and explain delivery estimates clearly."
                onChange={(event) =>
                  updateSetting(
                    "customInstructions",
                    event.target.value
                  )
                }
              />

              <div className={styles.characterCount}>
                {settings.customInstructions.length}
                /500 characters
              </div>

              <span className={styles.nextCallLabel}>
                Applies to next call
              </span>
            </div>
          </div>

          {/* POLICY PROTECTION */}

          <div className={styles.policyNotice}>
            <strong>Brand policy protection</strong>

            <p>
              Manager preferences cannot override
              customer verification, cancellation
              rules, return policies or other
              mandatory brand restrictions.
            </p>
          </div>

          {/* PANEL FOOTER */}

          <div className={styles.managerFooter}>
            <span>
              Preferences saved automatically
            </span>

            <button
              type="button"
              className={styles.resetButton}
              disabled={active}
              onClick={handleReset}
            >
              Reset to defaults
            </button>
          </div>
        </>
      )}
    </section>
  );
}