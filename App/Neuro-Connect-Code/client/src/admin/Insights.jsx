import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ClipboardCheck,
  Database,
  Download,
  FileText,
  Flag,
  MessageSquare,
  Radio,
  Server,
  Stethoscope,
  Users,
  Zap,
  Clock3,
  ShieldCheck,
  CalendarClock,
} from "lucide-react";
import {
  useResource,
  useAdmin,
  Heading,
  Filter,
  Load,
  Empty,
  date,
  Badge,
  Pager,
  number,
  initials,
} from "./ui";

const periods = { 7: "Last 7 days", 30: "Last 30 days", 90: "Last 90 days" };
const measures = {
  requests: "Session requests",
  registrations: "Registrations",
  messages: "Messages",
  uploads: "Uploads",
};
const colors = {
  approved: "#078977",
  completed: "#4267a5",
  pending: "#edab42",
  rejected: "#d76665",
  cancelled: "#a5b1c2",
};
const shortDate = (value) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
function Metric({ icon: Icon, name, value, hint, tone, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} className={"nc-card nc-metric " + (tone || "")}>
      <div>
        <span className="nc-tile">
          <Icon size={19} />
        </span>
        {name}
        {onClick && <ArrowUpRight size={16} />}
      </div>
      <strong>{number(value)}</strong>
      <small>{hint}</small>
    </Tag>
  );
}
function Chart({ rows, initial = "requests" }) {
  const [metric, select] = useState(initial);
  const [hover, setHover] = useState(null);
  const total = rows.reduce((sum, r) => sum + r[metric], 0);
  const step = Math.max(
    1,
    Math.ceil(Math.max(...rows.map((r) => r[metric])) / 4),
  );
  const row = rows[hover];
  return (
    <section className="nc-card nc-chart">
      <div className="nc-row">
        <h2>Platform activity</h2>
        <Filter
          name="Activity type"
          value={metric}
          onChange={select}
          options={measures}
        />
      </div>
      <div className="nc-chart-value">
        <strong>{number(row ? row[metric] : total)}</strong>
        <span>
          {row
            ? shortDate(row.date)
            : shortDate(rows[0].date) +
              " – " +
              shortDate(rows.at(-1).date)}{" "}
          · UTC
        </span>
      </div>
      <div className="nc-graph" aria-label={measures[metric]}>
        {[0, 1, 2, 3, 4].map((t) => (
          <div key={t} className="nc-axis" style={{ bottom: t * 25 + "%" }}>
            <span>{number(t * step)}</span>
          </div>
        ))}
        {rows.map((r, i) => (
          <button
            type="button"
            className="nc-column"
            key={r.date}
            tabIndex={i === (hover ?? 0) ? 0 : -1}
            onKeyDown={(e) => {
              const next =
                e.key === "ArrowLeft"
                  ? i - 1
                  : e.key === "ArrowRight"
                    ? i + 1
                    : null;
              if (next !== null) {
                e.preventDefault();
                e.currentTarget.parentElement
                  .querySelectorAll("button")
                  [next]?.focus();
              }
            }}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            onClick={() => setHover(i)}
            aria-label={r.date + " · " + r[metric] + " " + measures[metric]}
          >
            <span
              style={{
                height: (r[metric] / step) * 25 + "%",
                opacity: i === hover ? 1 : 0.83,
              }}
            />
            {(rows.length === 7 || i % Math.ceil(rows.length / 5) === 0) && (
              <small>{shortDate(r.date)}</small>
            )}
          </button>
        ))}
      </div>
    </section>
  );
}
function Breakdown({ statuses }) {
  const total = Object.values(statuses).reduce((a, b) => a + b, 0);
  let end = 0;
  const stops = Object.entries(colors).map(([key, color]) => {
    const start = end;
    end += (100 * (statuses[key] || 0)) / (total || 1);
    return color + " " + start + "% " + end + "%";
  });
  return (
    <section className="nc-card nc-ringcard">
      <h2>Session status</h2>
      <p>Requests created in this period</p>
      <div className="nc-ring-content">
        <div
          className="nc-ring"
          style={{
            background: total
              ? "conic-gradient(" + stops.join(",") + ")"
              : "#e8eeef",
          }}
        >
          <div>
            <strong>{number(total)}</strong>
            <small>Requests</small>
          </div>
        </div>
        <div className="nc-legend">
          {Object.entries(colors).map(([key, color]) => (
            <div key={key}>
              <i style={{ background: color }} />
              <span>{key}</span>
              <b>{number(statuses[key] || 0)}</b>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
function EventRows({ items }) {
  if (!items.length)
    return (
      <Empty title="No matching actions">
        New administrative decisions will appear here.
      </Empty>
    );
  return items.map((item) => (
    <div className="nc-list-item" key={item._id}>
      <span className="nc-tile">
        {item.group === "content" ? (
          <FileText />
        ) : item.group === "doctors" ? (
          <Stethoscope />
        ) : (
          <Flag />
        )}
      </span>
      <div>
        <strong>{item.action}</strong>
        <small>
          {item.account?.name || item.post?.title || "Unavailable item"}
          {item.reason ? " · " + item.reason : ""}
        </small>
      </div>
      <div className="nc-end">
        <small>{date(item.createdAt, true)}</small>
        {item.outcome !== "completed" && <Badge value={item.outcome} />}
      </div>
    </div>
  ));
}
function Queue({ rows }) {
  const { go } = useAdmin();
  return (
    <section className="nc-card">
      <div className="nc-row">
        <h2>Doctor review queue</h2>
        <button className="nc-link" onClick={() => go("doctors")}>
          View all <ArrowRight />
        </button>
      </div>
      {!rows.length && (
        <Empty title="No applications waiting">
          All doctor applications have been reviewed.
        </Empty>
      )}
      {rows.map((doctor) => (
        <div key={doctor._id} className="nc-list-item">
          <span className="nc-avatar">{initials(doctor.name)}</span>
          <div>
            <strong>{doctor.name}</strong>
            <small>
              {doctor.specialization} · {date(doctor.createdAt)}
            </small>
          </div>
          <button
            className="nc-btn"
            onClick={() => go("doctors", { review: doctor._id })}
          >
            Review
          </button>
        </div>
      ))}
    </section>
  );
}

export function Overview({ stats }) {
  const { go } = useAdmin();
  const [days, setDays] = useState("7");
  const report = useResource("reports?days=" + days);
  const events = useResource("events");
  return (
    <>
      <Heading
        title="Overview"
        subtitle="Monitor activity and manage the review queue."
      >
        <Filter
          name="Chart period"
          value={days}
          onChange={setDays}
          options={periods}
        />
      </Heading>
      <Load resource={stats}>
        {(s) => (
          <div className="nc-tiles">
            <Metric
              icon={Users}
              name="Accounts"
              value={s.totalUsers}
              hint={s.registrationsThisWeek + " new in the last week"}
              onClick={() => go("accounts")}
            />
            <Metric
              icon={Stethoscope}
              name="Active doctors"
              value={s.activeDoctors}
              hint={
                s.totalDoctors +
                " registered " +
                (s.totalDoctors === 1 ? "doctor" : "doctors")
              }
              tone="blue"
              onClick={() => go("doctors", { status: "approved" })}
            />
            <Metric
              icon={ClipboardCheck}
              name="Pending reviews"
              value={s.pendingDoctors}
              hint="Doctor applications"
              tone="gold"
              onClick={() => go("doctors")}
            />
            <Metric
              icon={CalendarDays}
              name="Sessions today"
              value={s.activeSessionsToday}
              hint="Approved · UTC"
              tone="violet"
              onClick={() => go("reports")}
            />
          </div>
        )}
      </Load>
      <Load resource={report}>
        {(r) => (
          <>
            <div className="nc-split">
              <Chart key="overview" initial="registrations" rows={r.timeline} />
              <Breakdown statuses={r.statuses} />
            </div>
            <div className="nc-split even">
              <Load resource={stats}>{(s) => <Queue rows={s.oldest} />}</Load>
              <section className="nc-card">
                <div className="nc-row">
                  <h2>Recent decisions</h2>
                  <button className="nc-link" onClick={() => go("events")}>
                    Activity log <ArrowRight />
                  </button>
                </div>
                <Load resource={events}>
                  {(e) => <EventRows items={e.items.slice(0, 4)} />}
                </Load>
              </section>
            </div>
          </>
        )}
      </Load>
    </>
  );
}

function downloadSummary(rows) {
  const csv = [
    "Date (UTC),Registrations,Session requests,Messages,Uploads",
    ...rows.map((r) =>
      [r.date, r.registrations, r.requests, r.messages, r.uploads].join(","),
    ),
  ].join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  link.download =
    "neuro-connect-" + rows[0].date + "-to-" + rows.at(-1).date + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function Reports() {
  const [days, setDays] = useState("30");
  const [page, setPage] = useState(1);
  const report = useResource("reports?days=" + days);
  return (
    <>
      <Heading
        title="Session reports"
        subtitle="Aggregate counts only. Dates use UTC."
      >
        <div className="nc-controls">
          <Filter
            value={days}
            name="Reporting period"
            onChange={(v) => {
              setDays(v);
              setPage(1);
            }}
            options={periods}
          />
          <button
            className="nc-btn primary"
            disabled={!report.data}
            onClick={() => downloadSummary(report.data.timeline)}
          >
            <Download />
            Export CSV
          </button>
        </div>
      </Heading>
      <Load resource={report}>
        {(r) => (
          <>
            <div className="nc-tiles three">
              <Metric
                icon={Clock3}
                name="Waiting for a response"
                value={r.waiting}
                hint="All pending requests"
              />
              <Metric
                icon={CalendarClock}
                name="Waiting over 48 hours"
                value={r.overdue}
                hint="Still pending"
                tone="gold"
              />
              <Metric
                icon={CalendarDays}
                name="Next 7 days"
                value={r.upcoming}
                hint="Approved sessions"
                tone="blue"
              />
            </div>
            <div className="nc-split">
              <Chart rows={r.timeline} />
              <Breakdown statuses={r.statuses} />
            </div>
            <section className="nc-card flush">
              <h2 className="nc-pad">Daily counts</h2>
              <div className="nc-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Registrations</th>
                      <th>Requests</th>
                      <th>Messages</th>
                      <th>Uploads</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.timeline
                      .slice()
                      .reverse()
                      .slice((page - 1) * 10, page * 10)
                      .map((row) => (
                        <tr key={row.date}>
                          <td>{row.date}</td>
                          <td>{row.registrations}</td>
                          <td>{row.requests}</td>
                          <td>{row.messages}</td>
                          <td>{row.uploads}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <Pager
                data={{
                  page,
                  pages: Math.ceil(r.timeline.length / 10),
                  total: r.timeline.length,
                }}
                onChange={setPage}
              />
            </section>
          </>
        )}
      </Load>
    </>
  );
}
export function Events() {
  const [group, setGroup] = useState("");
  const [outcome, setOutcome] = useState("");
  const [page, setPage] = useState(1);
  const log = useResource(
    "events?" + new URLSearchParams({ group, outcome, page }),
  );
  return (
    <>
      <Heading
        title="Activity log"
        subtitle="Review decisions made from the admin workspace."
      />
      <section className="nc-card">
        <div className="nc-controls">
          <Filter
            name="Action type"
            value={group}
            onChange={(v) => {
              setGroup(v);
              setPage(1);
            }}
            options={{
              "": "All actions",
              doctors: "Doctor reviews",
              accounts: "Follow-ups",
              content: "Moderation",
            }}
          />
          <Filter
            name="Action outcome"
            value={outcome}
            onChange={(v) => {
              setOutcome(v);
              setPage(1);
            }}
            options={{
              "": "All outcomes",
              completed: "Completed",
              pending: "Pending",
              failed: "Failed",
            }}
          />
        </div>
        <Load resource={log}>
          {(data) => (
            <>
              <EventRows items={data.items} />
              <Pager data={data} onChange={setPage} />
            </>
          )}
        </Load>
      </section>
    </>
  );
}
function bytes(value) {
  return value >= 1048576
    ? (value / 1048576).toFixed(1) + " MB"
    : value >= 1024
      ? (value / 1024).toFixed(1) + " KB"
      : value + " B";
}
export function Health({ stats }) {
  const health = useResource("health");
  return (
    <>
      <Heading
        title="System health"
        subtitle="Current service readings. Refresh to check for changes."
      />
      <Load resource={health}>
        {(h) => (
          <>
            <div className="nc-tiles three">
              <Metric
                icon={Server}
                name="API"
                value="Online"
                hint={
                  "Process uptime · " +
                  Math.floor(h.uptimeSeconds / 3600) +
                  "h " +
                  Math.floor((h.uptimeSeconds % 3600) / 60) +
                  "m"
                }
              />
              <Metric
                icon={Database}
                name="Database"
                value={h.database === "healthy" ? "Connected" : "Unavailable"}
                tone="blue"
                hint="MongoDB connection"
              />
              <Metric
                icon={Radio}
                name="Chat connections"
                value={h.connections}
                hint="Open Socket.IO transports"
                tone="violet"
              />
            </div>
            <div className="nc-split even">
              <section className="nc-card">
                <h2>Stored uploads</h2>
                <p>File sizes exclude database overhead.</p>
                {Object.entries({
                  documents: "Verification documents",
                  chat: "Chat files",
                  posts: "Post images",
                }).map(([purpose, name]) => {
                  const row = h.storage.find((s) => s._id === purpose);
                  return (
                    <div key={purpose} className="nc-list-item">
                      <div>
                        <strong>{name}</strong>
                        <small>{row?.count || 0} files</small>
                      </div>
                      <b>{bytes(row?.bytes || 0)}</b>
                    </div>
                  );
                })}
              </section>
              <section className="nc-card">
                <h2>Service activity</h2>
                <div className="nc-list-item">
                  <Zap />
                  AI counselor
                  <Badge value={h.aiConfigured ? "active" : "neutral"}>
                    {h.aiConfigured ? "Configured" : "Not configured"}
                  </Badge>
                </div>
                <Load resource={stats}>
                  {(s) => (
                    <>
                      <div className="nc-list-item">
                        <MessageSquare />
                        Messages today · UTC<b>{s.messagesToday}</b>
                      </div>
                      <div className="nc-list-item">
                        <FileText />
                        Uploads today · UTC<b>{s.uploadsToday}</b>
                      </div>
                    </>
                  )}
                </Load>
                <div className="nc-list-item">
                  <ShieldCheck />
                  Latest backup<span>Not reported</span>
                </div>
              </section>
            </div>
          </>
        )}
      </Load>
    </>
  );
}
