// lib/analytics.js

export const DATE_FILTERS = [
  "All time",
  "Today",
  "Last 7 days",
  "Last 30 days",
];

function toNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) && number >= 0
    ? number
    : null;
}

function average(values) {
  const valid = values
    .map(toNumber)
    .filter(value => value !== null);

  if (!valid.length) return null;

  return valid.reduce((sum, value) => sum + value, 0)
    / valid.length;
}

function percentage(value, total) {
  return total > 0
    ? Math.round((value / total) * 100)
    : 0;
}

function distribution(values) {
  const counts = new Map();

  for (const value of values) {
    const label = String(value || "Unknown");

    counts.set(label, (counts.get(label) || 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([label, count]) => ({
      label,
      count,
      percentage: percentage(count, values.length),
    }))
    .sort((a, b) => b.count - a.count);
}

// ==========================================
// DATE FILTERING
// ==========================================

export function filterCalls(records, period = "All time") {
  const calls = Array.isArray(records)
    ? records.filter(Boolean)
    : [];

  if (period === "All time") {
    return calls;
  }

  const now = new Date();
  const start = new Date(now);

  start.setHours(0, 0, 0, 0);

  if (period === "Last 7 days") {
    start.setDate(start.getDate() - 6);
  }

  if (period === "Last 30 days") {
    start.setDate(start.getDate() - 29);
  }

  return calls.filter(call => {
    const date = new Date(
      call.ended_at || call.started_at
    );

    return (
      Number.isFinite(date.getTime()) &&
      date >= start &&
      date <= now
    );
  });
}

// ==========================================
// ANALYTICS CALCULATION
// ==========================================

export function calculateAnalytics(records) {
  const calls = Array.isArray(records)
    ? records.filter(Boolean)
    : [];

  const totalCalls = calls.length;

  const resolvedCalls = calls.filter(
    call => call.resolution_status === "Resolved"
  ).length;

  const handoffs = calls.filter(
    call =>
      call.handed_off_to_human === true ||
      call.resolution_status === "Handed off"
  ).length;

  const verifiedCalls = calls.filter(
    call => call.customer_verified === true
  ).length;

  const interruptedCalls = calls.filter(
    call => call.resolution_status === "Interrupted"
  ).length;

  const noRequestCalls = calls.filter(
    call =>
      call.resolution_status === "No customer request"
  ).length;

  const eligibleCalls = calls.filter(
    call =>
      call.resolution_status !== "No customer request"
  ).length;

  const averageLatency = average(
    calls.map(call => call.average_latency_ms)
  );

  const averageDuration = average(
    calls.map(call => call.duration_seconds)
  );

  const averageTurns = average(
    calls.map(call => call.conversation_turns)
  );

  // Customer intents

  const intents = distribution(
    calls.map(
      call => call.customer_intent || "Unknown"
    )
  );

  // Resolution status

  const resolutions = distribution(
    calls.map(
      call => call.resolution_status || "Unknown"
    )
  );

  // Customer sentiment

  const sentiments = distribution(
    calls.map(
      call => call.customer_sentiment || "Unknown"
    )
  );

  // Languages used per call

  const languages = distribution(
    calls.map(
      call => call.language || "Unknown"
    )
  );

  // Tool execution analytics

  const toolEvents = calls.flatMap(call =>
    Array.isArray(call.tool_events)
      ? call.tool_events
      : []
  );

  const successfulTools = toolEvents.filter(
    event => event.success === true
  ).length;

  const toolUsage = distribution(
    toolEvents.map(
      event => event.tool || "Unknown"
    )
  );

  // Follow-up queue

  const followUps = calls
    .filter(call =>
      [
        "Handed off",
        "Unconfirmed",
        "Pending confirmation",
        "Interrupted",
      ].includes(call.resolution_status)
    )
    .sort(
      (a, b) =>
        new Date(b.ended_at || b.started_at || 0) -
        new Date(a.ended_at || a.started_at || 0)
    );

  // Daily call volume

  const dailyMap = new Map();

  for (const call of calls) {
    const date = new Date(
      call.ended_at || call.started_at
    );

    if (!Number.isFinite(date.getTime())) {
      continue;
    }

    const year = date.getFullYear();

    const month = String(
      date.getMonth() + 1
    ).padStart(2, "0");

    const day = String(
      date.getDate()
    ).padStart(2, "0");

    const key = `${year}-${month}-${day}`;

    dailyMap.set(
      key,
      (dailyMap.get(key) || 0) + 1
    );
  }

  const dailyVolume = Array.from(
    dailyMap.entries()
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({
      date,
      count,
    }));

  return {
    totalCalls,
    resolvedCalls,
    handoffs,
    verifiedCalls,
    interruptedCalls,
    noRequestCalls,
    eligibleCalls,

    resolutionRate: percentage(
      resolvedCalls,
      eligibleCalls
    ),

    handoffRate: percentage(
      handoffs,
      totalCalls
    ),

    verificationRate: percentage(
      verifiedCalls,
      totalCalls
    ),

    averageLatency,
    averageDuration,
    averageTurns,

    totalToolEvents: toolEvents.length,
    successfulTools,

    toolSuccessRate: percentage(
      successfulTools,
      toolEvents.length
    ),

    intents,
    resolutions,
    sentiments,
    languages,
    toolUsage,
    followUps,
    dailyVolume,
  };
}

// ==========================================
// CSV EXPORT
// ==========================================

function escapeCSV(value) {
  let text = String(value ?? "");

  // Prevent spreadsheet formula injection.

  if (/^[\s]*[=+\-@]/.test(text)) {
    text = "'" + text;
  }

  return `"${text.replace(/"/g, '""')}"`;
}

export function exportAnalyticsCSV(records) {
  const columns = [
    "call_id",
    "started_at",
    "ended_at",
    "duration_seconds",
    "customer_intent",
    "order_id",
    "customer_verified",
    "resolution_status",
    "handed_off_to_human",
    "language",
    "customer_sentiment",
    "average_latency_ms",
    "conversation_turns",
    "end_reason",
  ];

  const rows = [
    columns.map(escapeCSV).join(","),
  ];

  for (const record of records) {
    rows.push(
      columns
        .map(column => escapeCSV(record[column]))
        .join(",")
    );
  }

  const csv = "\uFEFF" + rows.join("\r\n");

  const blob = new Blob([csv], {
    type: "text/csv;charset=utf-8;",
  });

  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");

  link.href = url;

  link.download =
    `aria-analytics-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;

  document.body.appendChild(link);

  link.click();

  link.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}