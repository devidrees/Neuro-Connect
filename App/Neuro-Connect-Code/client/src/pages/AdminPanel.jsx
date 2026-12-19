import { useState, useEffect, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  Brain,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Fingerprint,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Newspaper,
  RefreshCw,
  Stethoscope,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { Admin, initials, useAdmin, useResource } from "../admin/ui";
import { Overview, Reports, Health, Events } from "../admin/Insights";
import { Directory, Content } from "../admin/Management";
import "../admin/admin.css";

const sections = {
  overview: ["Overview", LayoutDashboard],
  doctors: ["Doctor reviews", Stethoscope],
  accounts: ["Accounts", Users],
  follow: ["Follow-ups", ClipboardList],
  content: ["Community posts", Newspaper],
  reports: ["Session reports", BarChart3],
  events: ["Activity log", History],
  health: ["System health", Activity],
};
function Workspace() {
  const { user, logout } = useAuth();
  const { tab, go, refresh, notice, notify } = useAdmin();
  const stats = useResource("stats?view=" + tab);
  const [menu, setMenu] = useState(false);
  const [time, setTime] = useState(null);
  useEffect(() => {
    if (stats.data) setTime(new Date());
  }, [stats.data]);
  useEffect(() => {
    setMenu(false);
    window.scrollTo(0, 0);
  }, [tab]);
  useEffect(() => {
    if (!menu) return;
    const escape = (e) => {
      if (e.key === "Escape") setMenu(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [menu]);
  const signOut = async () => {
    try {
      await logout();
      window.location.replace("/");
    } catch {
      notify("Sign out failed. Please try again.", true);
    }
  };
  const counts = {
    doctors: stats.data?.pendingDoctors,
    follow: stats.data?.followUps,
  };
  return (
    <div className="nc-admin">
      {menu && (
        <button
          className="nc-overlay"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={"nc-side" + (menu ? " open" : "")}>
        <div className="nc-brand">
          <span>
            <Brain size={23} />
          </span>
          Neuro Connect
        </div>
        <nav aria-label="Administration">
          {Object.entries(sections).map(([key, [text, Icon]]) => (
            <div key={key}>
              {key === "overview" && (
                <div className="nc-nav-head">Workspace</div>
              )}
              {key === "reports" && <div className="nc-nav-head">Insights</div>}
              <button
                aria-label={text}
                aria-current={key === tab ? "page" : undefined}
                onClick={() => {
                  go(key);
                  setMenu(false);
                }}
              >
                <Icon size={18} />
                {text}
                {counts[key] > 0 && <b>{counts[key]}</b>}
              </button>
            </div>
          ))}
        </nav>
        <div className="nc-side-bottom">
          <Link to="/dashboard">
            <Fingerprint size={18} />
            My dashboard
          </Link>
          <div className="nc-identity">
            <span className="nc-avatar">{initials(user.name)}</span>
            <div>
              <strong>{user.name}</strong>
              <small>Signed in</small>
            </div>
            <button onClick={signOut} title="Logout" aria-label="Logout">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>
      <div className="nc-body">
        <header className="nc-top">
          <button
            className="nc-icon nc-menu"
            aria-label="Open navigation"
            aria-expanded={menu}
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          <div className="nc-breadcrumb">
            <span>Administration</span>
            <ChevronRight size={15} />
            <strong>{sections[tab][0]}</strong>
          </div>
          <div className="nc-tools">
            <span>
              {time &&
                "Updated " +
                  time.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
            </span>
            <button
              className="nc-icon"
              onClick={refresh}
              title="Refresh data"
              aria-label="Refresh data"
            >
              <RefreshCw className={stats.pending ? "animate-spin" : ""} />
            </button>
            <Link to="/" className="nc-btn">
              View site <ArrowUpRight size={15} />
            </Link>
          </div>
        </header>
        <main className="nc-main">
          {tab === "overview" && <Overview stats={stats} />}
          {["accounts", "doctors", "follow"].includes(tab) && (
            <Directory key={tab} />
          )}
          {tab === "content" && <Content />}
          {tab === "reports" && <Reports />}
          {tab === "events" && <Events />}
          {tab === "health" && <Health stats={stats} />}
        </main>
      </div>
      {notice && (
        <div className="nc-toast" role={notice.error ? "alert" : "status"}>
          <CheckCircle2 size={18} />
          {notice.text}
          <button aria-label="Dismiss" onClick={() => notify("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
export default function AdminPanel() {
  const [query, setQuery] = useSearchParams();
  const tab = Object.hasOwn(sections, query.get("tab"))
    ? query.get("tab")
    : "overview";
  const [revision, update] = useState(0);
  const [notice, setNotice] = useState(null);
  const refresh = useCallback(() => update((v) => v + 1), []);
  const go = (tab, filters = {}) => {
    setNotice(null);
    setQuery({ tab, ...filters });
  };
  const notify = (text, error = false) =>
    setNotice(text ? { text, error } : null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <Admin.Provider
      value={{ tab, go, query, revision, refresh, notice, notify }}
    >
      <Workspace />
    </Admin.Provider>
  );
}
