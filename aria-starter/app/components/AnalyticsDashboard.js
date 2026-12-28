"use client";

import { useMemo, useState } from "react";

import styles from "../aria.module.css";

import {
  DATE_FILTERS,
  filterCalls,
  calculateAnalytics,
  exportAnalyticsCSV,
} from "../../lib/analytics";

// ==========================================
// CHART COLORS
// ==========================================

const COLORS = [
  "#52765e",
  "#83a58c",
  "#b1c6b5",
  "#c8a77a",
  "#a3aeb8",
  "#b7a5c9",
  "#d1b4ad",
];

const RESOLUTION_COLORS = {
  Resolved: "#52765e",
  "Handed off": "#c8a77a",
  Unconfirmed: "#a3aeb8",
  "Pending confirmation": "#b7a5c9",
  Interrupted: "#c58d85",
  "No customer request": "#d6dfd7",
  Unknown: "#c5c5c5",
};

const SENTIMENT_COLORS = {
  Positive: "#638b6e",
  Neutral: "#b1c6b5",
  Negative: "#c58d85",
  Unknown: "#a3aeb8",
};

// ==========================================
// FORMATTING
// ==========================================

function formatDuration(seconds) {
  if (seconds === null) return "—";

  const total = Math.round(seconds);

  const minutes = Math.floor(total / 60);

  const remaining = total % 60;

  return minutes > 0
    ? `${minutes}m ${remaining}s`
    : `${remaining}s`;
}

function formatLatency(milliseconds) {
  if (milliseconds === null) return "—";

  return `${(milliseconds / 1000).toFixed(2)}s`;
}

function formatDate(value) {
  if (!value) return "Unknown date";

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "Unknown date";
  }

  return date.toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ==========================================
// KPI CARD
// ==========================================

function MetricCard({
  label,
  value,
  description,
  symbol,
}) {
  return (
    <div className={styles.analyticsMetric}>

      <div className={styles.analyticsMetricTop}>
        <span>{label}</span>

        <span className={styles.analyticsSymbol}>
          {symbol}
        </span>
      </div>

      <strong className={styles.analyticsValue}>
        {value}
      </strong>

      <small>{description}</small>

    </div>
  );
}

// ==========================================
// HORIZONTAL BAR CHART
// ==========================================

function BarChart({
  title,
  description,
  data,
  colorMap = {},
}) {
  const max = Math.max(
    1,
    ...data.map(item => item.count)
  );

  return (
    <div className={styles.analyticsChartCard}>

      <h3>{title}</h3>

      <p>{description}</p>

      {!data.length ? (
        <div className={styles.analyticsEmpty}>
          No data available yet.
        </div>
      ) : (
        <div className={styles.analyticsBars}>

          {data.map((item, index) => (
            <div
              key={item.label}
              className={styles.analyticsBarItem}
            >

              <div className={styles.analyticsBarLabel}>
                <span>{item.label}</span>

                <strong>
                  {item.count} · {item.percentage}%
                </strong>
              </div>

              <div className={styles.analyticsBarTrack}>

                <div
                  className={styles.analyticsBarFill}
                  style={{
                    width:
                      `${(item.count / max) * 100}%`,

                    background:
                      colorMap[item.label] ||
                      COLORS[index % COLORS.length],
                  }}
                />

              </div>

            </div>
          ))}

        </div>
      )}

    </div>
  );
}

// ==========================================
// DONUT CHART
// ==========================================

function DonutChart({
  title,
  description,
  data,
  colorMap = {},
}) {
  const total = data.reduce(
    (sum, item) => sum + item.count,
    0
  );

  let position = 0;

  const segments = data.map((item, index) => {
    const start = position;

    const size = total
      ? (item.count / total) * 100
      : 0;

    position += size;

    const color =
      colorMap[item.label] ||
      COLORS[index % COLORS.length];

    return {
      ...item,
      color,
      gradient:
        `${color} ${start}% ${position}%`,
    };
  });

  const gradient = total
    ? `conic-gradient(${segments
        .map(item => item.gradient)
        .join(",")})`
    : "#e4ebe4";

  return (
    <div className={styles.analyticsChartCard}>

      <h3>{title}</h3>

      <p>{description}</p>

      <div className={styles.analyticsDonutLayout}>

        <div
          className={styles.analyticsDonut}
          style={{ background: gradient }}
          role="img"
          aria-label={`${title}: ${total} calls`}
        >

          <div className={styles.analyticsDonutCenter}>

            <strong>{total}</strong>

            <span>Calls</span>

          </div>

        </div>

        <div className={styles.analyticsLegend}>

          {segments.length === 0 && (
            <span>No recorded calls</span>
          )}

          {segments.map(item => (
            <div
              className={styles.analyticsLegendItem}
              key={item.label}
            >

              <span
                className={styles.analyticsLegendDot}
                style={{
                  background: item.color,
                }}
              />

              <span>{item.label}</span>

              <strong>{item.percentage}%</strong>

            </div>
          ))}

        </div>

      </div>

    </div>
  );
}

// ==========================================
// DAILY CALL VOLUME
// ==========================================

function VolumeChart({ data }) {
  const visibleData = data.slice(-14);

  const max = Math.max(
    1,
    ...visibleData.map(item => item.count)
  );

  return (
    <div className={styles.analyticsChartCard}>

      <h3>Call activity</h3>

      <p>Daily volume across recent recorded dates.</p>

      {!visibleData.length ? (
        <div className={styles.analyticsEmpty}>
          Complete a call to see activity.
        </div>
      ) : (
        <div className={styles.analyticsVolume}>

          {visibleData.map(item => (
            <div
              className={styles.analyticsVolumeColumn}
              key={item.date}
              title={`${item.date}: ${item.count} calls`}
            >

              <strong>{item.count}</strong>

              <div
                className={styles.analyticsVolumeTrack}
              >

                <div
                  className={styles.analyticsVolumeBar}
                  style={{
                    height:
                      `${(item.count / max) * 100}%`,
                  }}
                />

              </div>

              <small>
                {item.date.slice(5).replace("-", "/")}
              </small>

            </div>
          ))}

        </div>
      )}

    </div>
  );
}

// ==========================================
// FOLLOW-UP QUEUE
// ==========================================

function FollowUpQueue({ calls }) {
  const [showAll, setShowAll] = useState(false);

  const visibleCalls = showAll
    ? calls
    : calls.slice(0, 5);

  return (
    <div className={styles.analyticsFollowUp}>

      <div className={styles.analyticsSectionHeader}>

        <div>
          <h3>Calls requiring review</h3>

          <p>
            Handoffs, interrupted calls and
            unconfirmed outcomes.
          </p>
        </div>

        <span className={styles.analyticsCount}>
          {calls.length} calls
        </span>

      </div>

      {!calls.length ? (
        <div className={styles.analyticsEmpty}>
          No calls currently require review.
        </div>
      ) : (
        <div className={styles.analyticsTableWrap}>

          <table className={styles.analyticsTable}>

            <thead>
              <tr>
                <th>Date</th>
                <th>Order</th>
                <th>Customer intent</th>
                <th>Outcome</th>
                <th>Sentiment</th>
              </tr>
            </thead>

            <tbody>

              {visibleCalls.map((call, index) => (
                <tr key={call.call_id || index}>

                  <td>
                    {formatDate(
                      call.ended_at || call.started_at
                    )}
                  </td>

                  <td>
                    {call.order_id || "Not verified"}
                  </td>

                  <td>
                    {call.customer_intent || "Unknown"}
                  </td>

                  <td>
                    <span
                      className={styles.analyticsStatus}
                      style={{
                        borderColor:
                          RESOLUTION_COLORS[
                            call.resolution_status
                          ] || "#d4ddd4",
                      }}
                    >
                      {call.resolution_status || "Unknown"}
                    </span>
                  </td>

                  <td>
                    {call.customer_sentiment || "Unknown"}
                  </td>

                </tr>
              ))}

            </tbody>

          </table>

        </div>
      )}

      {calls.length > 5 && (
        <button
          className={styles.analyticsButton}
          onClick={() => setShowAll(value => !value)}
        >
          {showAll
            ? "Show fewer calls"
            : `View all ${calls.length} calls`}
        </button>
      )}

    </div>
  );
}

// ==========================================
// MAIN ANALYTICS DASHBOARD
// ==========================================

export default function AnalyticsDashboard({
  records = [],
}) {
  const [period, setPeriod] = useState("All time");

  const [expanded, setExpanded] = useState(true);

  const filteredRecords = useMemo(
    () => filterCalls(records, period),
    [records, period]
  );

  const analytics = useMemo(
    () => calculateAnalytics(filteredRecords),
    [filteredRecords]
  );

  return (
    <section className={styles.analyticsPanel}>

      {/* DASHBOARD HEADER */}

      <div className={styles.analyticsHeader}>

        <div>

          <span className={styles.analyticsEyebrow}>
            MANAGEMENT INTELLIGENCE
          </span>

          <h2>Support analytics</h2>

          <p>
            Understand customer needs, monitor
            performance and review call outcomes.
          </p>

        </div>

        <button
          className={styles.analyticsButton}
          onClick={() => setExpanded(value => !value)}
          aria-expanded={expanded}
        >
          {expanded ? "Collapse" : "Expand"}
        </button>

      </div>

      {expanded && (
        <>

          {/* FILTERS AND EXPORT */}

          <div className={styles.analyticsToolbar}>

            <div className={styles.analyticsFilters}>

              {DATE_FILTERS.map(filter => (
                <button
                  key={filter}
                  onClick={() => setPeriod(filter)}
                  aria-pressed={period === filter}
                  className={
                    period === filter
                      ? styles.analyticsFilterActive
                      : styles.analyticsFilter
                  }
                >
                  {filter}
                </button>
              ))}

            </div>

            <button
              className={styles.analyticsExport}
              disabled={!filteredRecords.length}
              onClick={() =>
                exportAnalyticsCSV(filteredRecords)
              }
            >
              Export CSV
            </button>

          </div>

          {/* DATA SOURCE */}

          <div className={styles.analyticsNotice}>
            Based on {filteredRecords.length} locally
            saved call records. Updates automatically
            after completed calls.
          </div>

          {/* PRIMARY KPI CARDS */}

          <div className={styles.analyticsMetricGrid}>

            <MetricCard
              label="Total calls"
              value={analytics.totalCalls}
              description="Recorded call sessions"
              symbol="01"
            />

            <MetricCard
              label="Confirmed resolution"
              value={
                analytics.eligibleCalls
                  ? `${analytics.resolutionRate}%`
                  : "—"
              }
              description={
                `${analytics.resolvedCalls} confirmed outcomes`
              }
              symbol="02"
            />

            <MetricCard
              label="Average response"
              value={formatLatency(
                analytics.averageLatency
              )}
              description="Mean recorded call latency"
              symbol="03"
            />

            <MetricCard
              label="Human handoffs"
              value={analytics.handoffs}
              description={
                `${analytics.handoffRate}% of recorded calls`
              }
              symbol="04"
            />

            <MetricCard
              label="Average call duration"
              value={formatDuration(
                analytics.averageDuration
              )}
              description="Time spent per call"
              symbol="05"
            />

            <MetricCard
              label="Order verification"
              value={analytics.verifiedCalls}
              description="Calls verified at completion"
              symbol="06"
            />

            <MetricCard
              label="Tool success rate"
              value={
                analytics.totalToolEvents
                  ? `${analytics.toolSuccessRate}%`
                  : "—"
              }
              description={
                `${analytics.successfulTools} of ${analytics.totalToolEvents} tool events`
              }
              symbol="07"
            />

            <MetricCard
              label="Calls requiring review"
              value={analytics.followUps.length}
              description="Potential follow-up opportunities"
              symbol="08"
            />

          </div>

          {/* ANALYTICAL CHARTS */}

          <div className={styles.analyticsChartGrid}>

            <BarChart
              title="Top customer intents"
              description="What customers contact Aria about."
              data={analytics.intents.slice(0, 8)}
            />

            <DonutChart
              title="Call resolution"
              description="Recorded outcomes across calls."
              data={analytics.resolutions}
              colorMap={RESOLUTION_COLORS}
            />

            <DonutChart
              title="Customer sentiment"
              description="Rule-based sentiment estimates."
              data={analytics.sentiments}
              colorMap={SENTIMENT_COLORS}
            />

            <BarChart
              title="Language distribution"
              description="Languages recorded during calls."
              data={analytics.languages}
            />

            <VolumeChart
              data={analytics.dailyVolume}
            />

            <BarChart
              title="Tool utilization"
              description="Frequency of backend tool events."
              data={analytics.toolUsage}
            />

          </div>

          {/* FOLLOW-UP QUEUE */}

          <FollowUpQueue
            calls={analytics.followUps}
          />

          {/* ANALYTICS METHODOLOGY */}

          <div className={styles.analyticsFootnote}>

            <strong>About these metrics</strong>

            <p>
              Confirmed resolution excludes calls
              with no customer request from its
              denominator. General enquiries without
              confirmed outcomes remain unconfirmed.
              Sentiment and intent classifications
              are rule-based estimates. Response
              latency is averaged across calls with
              recorded latency measurements.
            </p>

            <p>
              This dashboard uses local browser
              history and fictional demo information.
              It is not a centralized production
              reporting system.
            </p>

          </div>

        </>
      )}

    </section>
  );
}