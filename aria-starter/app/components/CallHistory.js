"use client";

import { useState } from "react";
import styles from "../aria.module.css";

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;

  return `${minutes}m ${remaining}s`;
}

function formatDate(value) {
  if (!value) return "—";

  return new Date(value).toLocaleString();
}

function getResolutionClass(status) {
  if (status === "Resolved") {
    return styles.historyResolved;
  }

  if (status === "Handed off") {
    return styles.historyHandoff;
  }

  return styles.historyPending;
}

export default function CallHistory({
  records = [],
  error = "",
  active = false,
  onClear,
}) {
  const [expanded, setExpanded] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");

  const filtered = records.filter(record => {
    const text = [
      record.call_id,
      record.customer_intent,
      record.order_id,
      record.resolution_status,
      record.call_summary,
    ].join(" ").toLowerCase();

    return (
      text.includes(search.toLowerCase()) &&
      (
        filter === "All" ||
        record.resolution_status === filter
      )
    );
  });

  function downloadRecord(record) {
    const blob = new Blob(
      [JSON.stringify(record, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);

    const anchor =
      document.createElement("a");

    anchor.href = url;
    anchor.download =
      `aria-call-${record.call_id}.json`;

    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    setTimeout(
      () => URL.revokeObjectURL(url),
      1000
    );
  }

  function handleClear() {
    if (
      window.confirm(
        "Delete all locally saved call records?"
      )
    ) {
      onClear?.();
      setSelectedId(null);
    }
  }

  return (
    <section className={styles.historyPanel}>
      <div className={styles.historyHeader}>
        <div>
          <div className={styles.historyEyebrow}>
            CONVERSATION INTELLIGENCE
          </div>

          <h2>Call history</h2>

          <p>
            Review completed conversations,
            customer requests and support outcomes.
          </p>
        </div>

        <button
          className={styles.historyButton}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Collapse" : "Expand"}
        </button>
      </div>

      {expanded && (
        <>
          <div className={styles.historyNotice}>
            Records are stored in this browser.
            Use fictional demo information only.
            Verification responses are redacted
            where detected.
          </div>

          {error && (
            <p className={styles.error}>
              {error}
            </p>
          )}

          <div className={styles.historyToolbar}>
            <input
              className={styles.historySearch}
              placeholder="Search call history..."
              value={search}
              onChange={event =>
                setSearch(event.target.value)
              }
              aria-label="Search call history"
            />

            <select
              className={styles.historyFilter}
              value={filter}
              onChange={event =>
                setFilter(event.target.value)
              }
              aria-label="Filter call resolution"
            >
              <option>All</option>
              <option>Resolved</option>
              <option>Handed off</option>
              <option>Pending confirmation</option>
              <option>Unconfirmed</option>
              <option>Interrupted</option>
              <option>No customer request</option>
            </select>

            <button
              className={styles.historyButton}
              disabled={active || !records.length}
              onClick={handleClear}
            >
              Clear history
            </button>
          </div>

          <p className={styles.historyCount}>
            {filtered.length} of {records.length}
            {" "}saved calls
          </p>

          {filtered.length === 0 && (
            <div className={styles.historyEmpty}>
              <h3>No call records found</h3>

              <p>
                Complete a conversation with Aria
                to generate your first call record.
              </p>
            </div>
          )}

          <div className={styles.historyList}>
            {filtered.map(record => {
              const selected =
                selectedId === record.call_id;

              return (
                <article
                  className={styles.historyCard}
                  key={record.call_id}
                >
                  <button
                    className={styles.historyCardHeader}
                    onClick={() =>
                      setSelectedId(
                        selected
                          ? null
                          : record.call_id
                      )
                    }
                    aria-expanded={selected}
                  >
                    <div>
                      <strong>
                        {record.customer_intent}
                      </strong>

                      <small>
                        {formatDate(record.started_at)}
                        {" · "}
                        {formatDuration(
                          record.duration_seconds
                        )}
                      </small>
                    </div>

                    <span
                      className={
                        getResolutionClass(
                          record.resolution_status
                        )
                      }
                    >
                      {record.resolution_status}
                    </span>

                    <span>
                      {selected ? "−" : "+"}
                    </span>
                  </button>

                  {selected && (
                    <div className={styles.historyBody}>
                      <div className={styles.historySummary}>
                        <h3>Call summary</h3>

                        <p>
                          {record.call_summary}
                        </p>
                      </div>

                      <dl className={styles.historyDetails}>
                        <dt>Call ID</dt>
                        <dd>{record.call_id}</dd>

                        <dt>Order ID</dt>
                        <dd>{record.order_id || "—"}</dd>

                        <dt>Customer verified</dt>
                        <dd>
                          {record.customer_verified
                            ? "Yes"
                            : "No"}
                        </dd>

                        <dt>Language</dt>
                        <dd>{record.language}</dd>

                        <dt>Estimated sentiment</dt>
                        <dd>
                          {record.customer_sentiment}
                        </dd>

                        <dt>Conversation turns</dt>
                        <dd>
                          {record.conversation_turns}
                        </dd>

                        <dt>Average response latency</dt>
                        <dd>
                          {record.average_latency_ms === null
                            ? "—"
                            : `${(
                                record.average_latency_ms /
                                1000
                              ).toFixed(2)}s`}
                        </dd>

                        <dt>Speaking speed</dt>
                        <dd>
                          {record.voice_settings.speed}x
                        </dd>

                        <dt>Manager tone</dt>
                        <dd>
                          {record.voice_settings.tone}
                        </dd>

                        <dt>Reply length</dt>
                        <dd>
                          {record.voice_settings.reply_length}
                        </dd>

                        <dt>Human handoff</dt>
                        <dd>
                          {record.handed_off_to_human
                            ? "Yes — simulated"
                            : "No"}
                        </dd>
                      </dl>

                      <h3>Tool activity</h3>

                      {record.tool_events.length === 0 && (
                        <p>No tools executed.</p>
                      )}

                      <div className={styles.historyTools}>
                        {record.tool_events.map(
                          (event, index) => (
                            <div
                              className={styles.historyTool}
                              key={index}
                            >
                              <strong>{event.tool}</strong>

                              <span>
                                {event.confirmation_required
                                  ? "Confirmation required"
                                  : event.success
                                    ? "Success"
                                    : "Not completed"}
                              </span>

                              <small>
                                {event.code || ""}
                                {" · "}
                                {formatDate(event.timestamp)}
                              </small>
                            </div>
                          )
                        )}
                      </div>

                      <h3>Conversation transcript</h3>

                      <div className={styles.historyTranscript}>
                        {record.transcript.map(
                          (message, index) => (
                            <div
                              key={index}
                              className={
                                message.role === "user"
                                  ? styles.historyUserMessage
                                  : styles.historyAriaMessage
                              }
                            >
                              <div className={styles.historyMessageMeta}>
                                <strong>
                                  {message.role === "user"
                                    ? "Customer"
                                    : "Aria"}
                                </strong>

                                <small>
                                  {formatDate(message.timestamp)}
                                </small>
                              </div>

                              <p>{message.content}</p>
                            </div>
                          )
                        )}
                      </div>

                      <button
                        className={styles.historyButton}
                        onClick={() =>
                          downloadRecord(record)
                        }
                      >
                        Export call record (JSON)
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}