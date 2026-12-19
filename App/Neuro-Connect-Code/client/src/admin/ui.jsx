import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Inbox,
  Loader2,
} from "lucide-react";
import api from "../api";

export const Admin = createContext(null);
export const useAdmin = () => useContext(Admin);
export const date = (value, time = false) =>
  value
    ? new Date(value).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        ...(time && { hour: "2-digit", minute: "2-digit" }),
      })
    : "—";
export const number = (value) =>
  value == null ? "—" : value.toLocaleString("en-US");
export const initials = (name) =>
  (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
export const label = (value) =>
  value ? value[0].toUpperCase() + value.slice(1) : "—";

export function useResource(path) {
  const { revision } = useAdmin();
  const [state, setState] = useState({});
  const [retry, setRetry] = useState(0);
  const key = path + "|" + revision + "|" + retry;
  useEffect(() => {
    const controller = new AbortController();
    api
      .get("/api/admin/" + path, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setState({ key, data });
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setState({
            key,
            error:
              err.response?.data?.message || "Could not load this section.",
          });
      });
    return () => controller.abort();
  }, [key, path]);
  if (state.key !== key) return { pending: true };
  return { ...state, retry: () => setRetry((x) => x + 1) };
}
export function Load({ resource, children }) {
  if (resource.error)
    return (
      <div className="nc-state" role="alert">
        <AlertCircle />
        {resource.error}
        <button className="nc-btn" onClick={resource.retry}>
          Try again
        </button>
      </div>
    );
  if (resource.pending)
    return (
      <div role="status" className="nc-state">
        <Loader2 className="animate-spin" />
        Loading…
      </div>
    );
  return children(resource.data);
}
export function Empty({ title, children }) {
  return (
    <div className="nc-state">
      <Inbox size={28} />
      <strong>{title}</strong>
      {children}
    </div>
  );
}
export function Badge({ value, children }) {
  return (
    <span className={"nc-badge " + (value === "hidden" ? "nc-hidden" : value)}>
      {children || label(value)}
    </span>
  );
}
export function Heading({ title, subtitle, children }) {
  return (
    <div className="nc-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {children}
    </div>
  );
}
export function Filter({ name, value, onChange, options }) {
  return (
    <select
      aria-label={name}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {Object.entries(options).map(([id, text]) => (
        <option key={id} value={id}>
          {text}
        </option>
      ))}
    </select>
  );
}
export function SearchField({ placeholder, change }) {
  const [input, setInput] = useState("");
  const callback = useRef(change);
  callback.current = change;
  useEffect(() => {
    const timer = setTimeout(() => callback.current(input.trim()), 280);
    return () => clearTimeout(timer);
  }, [input]);
  return (
    <label className="nc-search">
      <Search size={17} />
      <input
        aria-label={placeholder}
        type="search"
        value={input}
        placeholder={placeholder}
        maxLength={80}
        onChange={(e) => setInput(e.target.value)}
      />
    </label>
  );
}
export function Pager({ data, onChange }) {
  return (
    <footer className="nc-pager">
      <span>
        {number(data.total)} {data.total === 1 ? "result" : "results"}
      </span>
      <div>
        <button
          className="nc-icon"
          aria-label="Previous page"
          disabled={data.page === 1}
          onClick={() => onChange(data.page - 1)}
        >
          <ChevronLeft />
        </button>
        <span>
          Page {data.page} of {data.pages}
        </span>
        <button
          className="nc-icon"
          aria-label="Next page"
          disabled={data.page >= data.pages}
          onClick={() => onChange(data.page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    </footer>
  );
}
export function Dialog({ title, close, children, busy }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className="nc-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button
          aria-label="Close"
          disabled={busy}
          onClick={close}
          className="nc-icon"
        >
          <X />
        </button>
      </header>
      <div className="nc-inner">{children}</div>
    </dialog>
  );
}
export function useDecision() {
  const { refresh, notify } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(path, body, message, after) {
    setBusy(true);
    setError("");
    try {
      await api.patch("/api/admin/" + path, body);
      after?.();
      notify(message);
      refresh();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Could not save this change. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save };
}
