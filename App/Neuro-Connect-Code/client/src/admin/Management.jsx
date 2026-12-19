import { useState } from "react";
import {
  Check,
  ChevronRight,
  Download,
  Flag,
  EyeOff,
  MessageSquare,
  RotateCcw,
  X,
} from "lucide-react";
import { PrivateImage, PrivateLink } from "../components/PrivateFile";
import {
  reviewReasons,
  moderationReasons,
  verificationReasons,
} from "../../../shared/admin";
import {
  useResource,
  useAdmin,
  useDecision,
  Heading,
  Filter,
  Load,
  Empty,
  date,
  Badge,
  Pager,
  initials,
  SearchField,
  Dialog,
  label,
} from "./ui";

const options = (values) => Object.fromEntries(values.map((x) => [x, x]));
function useList(path, initial) {
  const [filters, set] = useState({ ...initial, page: 1, q: "" });
  function change(key, value) {
    set((old) =>
      old[key] === value
        ? old
        : { ...old, page: key === "page" ? value : 1, [key]: value },
    );
  }
  const resource = useResource(path + "?" + new URLSearchParams(filters));
  return { filters, resource, select: (key) => (value) => change(key, value) };
}
function Person({ person }) {
  return (
    <div className="nc-person">
      <span className="nc-avatar">{initials(person.name)}</span>
      <div>
        <strong>{person.name}</strong>
        <small>{person.email}</small>
      </div>
    </div>
  );
}
function Decision({
  title,
  description,
  choices,
  cancel,
  confirm,
  busy,
  destructive,
}) {
  const [reason, pick] = useState(choices?.[0]);
  return (
    <div className="nc-confirm">
      <h3>{title}</h3>
      <p>{description}</p>
      {choices && (
        <label>
          Reason
          <Filter
            name="Reason"
            value={reason}
            options={options(choices)}
            onChange={pick}
          />
        </label>
      )}
      <div className="nc-controls">
        <button disabled={busy} className="nc-btn" onClick={cancel}>
          Cancel
        </button>
        <button
          disabled={busy}
          className={"nc-btn " + (destructive ? "danger" : "primary")}
          onClick={() => confirm(reason)}
        >
          {busy ? "Saving…" : "Confirm"}
        </button>
      </div>
    </div>
  );
}
function Account({ id, close }) {
  const record = useResource("directory/" + id);
  const [mode, setMode] = useState("");
  const { busy, error, save } = useDecision();
  const [showError, setShowError] = useState(true);
  const choose = (next) => {
    setShowError(true);
    setMode(next);
  };
  const cancel = () => {
    setShowError(false);
    setMode("");
  };
  return (
    <Dialog title="Account details" close={close} busy={busy}>
      <Load resource={record}>
        {(u) => {
          const doctor = u.role === "doctor";
          const approved = mode === "approved";
          const flagging = mode === "flag";
          return (
            <>
              <Person person={u} />
              <dl className="nc-details">
                <div>
                  <dt>Role</dt>
                  <dd>{label(u.role)}</dd>
                </div>
                <div>
                  <dt>Joined</dt>
                  <dd>{date(u.createdAt)}</dd>
                </div>
                <div>
                  <dt>Access</dt>
                  <dd>
                    <Badge value={u.isActive ? "active" : "inactive"} />
                  </dd>
                </div>
                {doctor && (
                  <>
                    <div>
                      <dt>Verification</dt>
                      <dd>
                        <Badge value={u.verificationStatus} />
                      </dd>
                    </div>
                    <div>
                      <dt>Specialization</dt>
                      <dd>{u.specialization}</dd>
                    </div>
                    <div>
                      <dt>Experience</dt>
                      <dd>{u.experience} years</dd>
                    </div>
                    <div>
                      <dt>Qualifications</dt>
                      <dd>{u.qualifications}</dd>
                    </div>
                    <div>
                      <dt>License number</dt>
                      <dd>{u.licenseNumber}</dd>
                    </div>
                    {u.verificationDate && (
                      <div>
                        <dt>Last reviewed</dt>
                        <dd>{date(u.verificationDate)}</dd>
                      </div>
                    )}
                  </>
                )}
              </dl>
              {doctor && (
                <section className="nc-docs">
                  <h3>Verification documents</h3>
                  {u.documents?.length ? (
                    u.documents.map((d) => (
                      <PrivateLink
                        key={d._id || d.path}
                        href={d.path}
                        downloadName={d.name}
                      >
                        <Download size={16} />
                        {d.name}
                      </PrivateLink>
                    ))
                  ) : (
                    <p>No documents were submitted.</p>
                  )}
                </section>
              )}
              {u.followUp && (
                <p className="nc-info">Flagged for follow-up · {u.followUp}</p>
              )}
              {!mode && u.role !== "admin" && (
                <div className="nc-controls">
                  {doctor && u.verificationStatus !== "approved" && (
                    <button
                      className="nc-btn primary"
                      onClick={() => choose("approved")}
                    >
                      <Check />
                      Approve
                    </button>
                  )}
                  {doctor && u.verificationStatus !== "rejected" && (
                    <button
                      className="nc-btn warning"
                      onClick={() => choose("rejected")}
                    >
                      <X />
                      {u.verificationStatus === "approved"
                        ? "Revoke approval"
                        : "Reject"}
                    </button>
                  )}
                  <button
                    className="nc-btn"
                    onClick={() => choose(u.followUp ? "resolve" : "flag")}
                  >
                    <Flag />
                    {u.followUp ? "Resolve follow-up" : "Flag for follow-up"}
                  </button>
                </div>
              )}
              {["approved", "rejected"].includes(mode) && (
                <Decision
                  busy={busy}
                  destructive={!approved}
                  title={
                    approved
                      ? "Approve this doctor?"
                      : u.verificationStatus === "approved"
                        ? "Revoke this doctor’s approval?"
                        : "Reject this application?"
                  }
                  description={
                    approved
                      ? "This doctor will be listed for bookings and can respond to session requests."
                      : "This doctor will be unavailable for bookings and unable to use approved doctor features."
                  }
                  choices={
                    approved
                      ? [verificationReasons[0], verificationReasons[4]]
                      : verificationReasons.slice(1)
                  }
                  cancel={cancel}
                  confirm={(reason) =>
                    save(
                      "doctors/" + id + "/verify",
                      { status: mode, reason, previous: u.verificationStatus },
                      approved
                        ? "Doctor approved."
                        : "Doctor verification updated.",
                      close,
                    )
                  }
                />
              )}
              {["flag", "resolve"].includes(mode) && (
                <Decision
                  busy={busy}
                  title={
                    flagging ? "Add to follow-ups?" : "Resolve this follow-up?"
                  }
                  description="Only the administrator sees this checklist. Account access stays the same."
                  choices={flagging ? reviewReasons : null}
                  cancel={cancel}
                  confirm={(reason) =>
                    save(
                      "directory/" + id + "/follow-up",
                      { enabled: flagging, reason },
                      flagging ? "Added to follow-ups." : "Follow-up resolved.",
                      close,
                    )
                  }
                />
              )}
              {error && showError && (
                <p className="nc-error" role="alert">
                  {error}
                </p>
              )}
            </>
          );
        }}
      </Load>
    </Dialog>
  );
}
export function Directory() {
  const { tab, query, go } = useAdmin();
  const doctor = tab === "doctors",
    follow = tab === "follow";
  const [selected, open] = useState(query.get("review"));
  const { filters, resource, select } = useList("directory", {
    role: doctor ? "doctor" : "",
    follow: follow ? "yes" : "",
    order: doctor ? "oldest" : "newest",
    status: doctor ? (query.get("status") ?? "pending") : "",
  });
  return (
    <>
      <Heading
        title={doctor ? "Doctor reviews" : follow ? "Follow-ups" : "Accounts"}
        subtitle={
          doctor
            ? "Check qualifications and documents before making a decision."
            : follow
              ? "Track accounts that need another look. Flags are private to the administrator."
              : "Find students, doctors and administrators by name or email."
        }
      >
        {follow && (
          <button className="nc-btn" onClick={() => go("accounts")}>
            Browse accounts <ChevronRight />
          </button>
        )}
      </Heading>
      <section className="nc-card flush">
        <div className="nc-controls nc-pad">
          <SearchField
            placeholder="Search name or email"
            change={select("q")}
          />
          {!doctor && (
            <Filter
              name="Role"
              value={filters.role}
              onChange={select("role")}
              options={{
                "": "All roles",
                student: "Students",
                doctor: "Doctors",
                ...(!follow && { admin: "Administrators" }),
              }}
            />
          )}
          <Filter
            name="Status"
            value={filters.status}
            onChange={select("status")}
            options={
              doctor
                ? {
                    "": "All applications",
                    pending: "Pending",
                    approved: "Approved",
                    rejected: "Rejected",
                  }
                : { "": "All statuses", active: "Active", inactive: "Inactive" }
            }
          />
          <Filter
            name="Order"
            value={filters.order}
            onChange={select("order")}
            options={{
              newest: "Newest first",
              oldest: "Oldest first",
              name: "Name A–Z",
            }}
          />
        </div>
        <Load resource={resource}>
          {(data) => (
            <>
              {data.items.length ? (
                <div className="nc-scroll">
                  <table className="nc-directory">
                    <thead>
                      <tr>
                        <th>{doctor ? "Applicant" : "Account"}</th>
                        <th>{doctor ? "Specialization" : "Role"}</th>
                        <th>
                          {follow
                            ? "Follow-up reason"
                            : doctor
                              ? "Verification"
                              : "Access"}
                        </th>
                        <th>Joined</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((u) => (
                        <tr key={u._id}>
                          <td data-heading="Account">
                            <Person person={u} />
                            {u.followUp && !follow && (
                              <small className="nc-flag">
                                <Flag size={12} />
                                Follow-up
                              </small>
                            )}
                          </td>
                          <td data-heading={doctor ? "Specialization" : "Role"}>
                            {doctor ? u.specialization : label(u.role)}
                          </td>
                          <td data-heading={follow ? "Reason" : "Status"}>
                            {follow ? (
                              u.followUp
                            ) : (
                              <Badge
                                value={
                                  doctor
                                    ? u.verificationStatus
                                    : u.isActive
                                      ? "active"
                                      : "inactive"
                                }
                              />
                            )}
                          </td>
                          <td data-heading="Joined">{date(u.createdAt)}</td>
                          <td>
                            <button
                              className="nc-btn"
                              onClick={() => open(u._id)}
                            >
                              {doctor ? "Review" : "Details"}
                              <ChevronRight />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title={
                    follow
                      ? "No matching follow-ups"
                      : doctor
                        ? "No matching applications"
                        : "No matching accounts"
                  }
                >
                  Try adjusting the search or filters.
                </Empty>
              )}
              <Pager data={data} onChange={select("page")} />
            </>
          )}
        </Load>
      </section>
      {selected && (
        <Account
          id={selected}
          close={() => {
            open(null);
            if (query.has("review")) go(tab);
          }}
        />
      )}
    </>
  );
}
function PostReview({ id, close }) {
  const record = useResource("content/" + id);
  const { busy, error, save } = useDecision();
  const [choice, choose] = useState(null);
  const prompt = (visible, commentId) => choose({ visible, commentId });
  function action(visible, commentId) {
    return (
      <button
        disabled={busy || !!choice}
        className={"nc-btn " + (visible ? "warning" : "")}
        onClick={() => prompt(!visible, commentId)}
      >
        {visible ? <EyeOff /> : <RotateCcw />}
        {visible ? "Hide" : "Restore"} {commentId ? "comment" : "post"}
      </button>
    );
  }
  return (
    <Dialog title="Review post" close={close} busy={busy}>
      <Load resource={record}>
        {(post) => (
          <>
            <div className="nc-row">
              <Badge value={post.isActive ? "published" : "hidden"} />
              <small>
                {label(post.category)} · {date(post.createdAt)}
              </small>
            </div>
            <div>
              <h2>{post.title}</h2>
              <small>By {post.author?.name || "Unknown author"}</small>
            </div>
            {post.image && (
              <PrivateImage
                src={post.image}
                alt="Post attachment"
                className="nc-post-image"
              />
            )}
            <p className="nc-text">{post.content}</p>
            {action(post.isActive)}
            {choice && !choice.commentId && decision()}
            <h3>Comments ({post.comments.length})</h3>
            {post.comments.map((c) => (
              <div key={c._id} className="nc-comment">
                <strong>{c.user?.name || "Unknown user"}</strong>{" "}
                <small>{date(c.createdAt)}</small>
                <p className="nc-text">{c.content}</p>
                {action(!c.hidden, c._id)}
                {choice?.commentId === c._id && decision()}
              </div>
            ))}
          </>
        )}
      </Load>
    </Dialog>
  );
  function decision() {
    const subject = choice.commentId ? "comment" : "post";
    return (
      <>
        <Decision
          busy={busy}
          destructive={!choice.visible}
          title={
            (choice.visible ? "Restore this " : "Hide this ") + subject + "?"
          }
          description={
            choice.visible
              ? "This item will appear when the post is published."
              : "This removes the item from community feeds. Stored files and existing file permissions stay unchanged."
          }
          choices={choice.visible ? null : moderationReasons}
          cancel={() => choose(null)}
          confirm={(reason) =>
            save(
              "content/" + id + "/visibility",
              { ...choice, reason },
              label(subject) + (choice.visible ? " restored." : " hidden."),
              close,
            )
          }
        />
        {error && (
          <p role="alert" className="nc-error">
            {error}
          </p>
        )}
      </>
    );
  }
}
export function Content() {
  const { filters, resource, select } = useList("content", {
    status: "",
    category: "",
  });
  const [selected, open] = useState("");
  return (
    <>
      <Heading
        title="Community posts"
        subtitle="Review posts and public comments. Hidden items can be restored."
      />
      <section className="nc-card flush">
        <div className="nc-controls nc-pad">
          <SearchField placeholder="Search post titles" change={select("q")} />
          <Filter
            name="Visibility"
            value={filters.status}
            onChange={select("status")}
            options={{
              "": "All posts",
              published: "Published",
              hidden: "Hidden",
              comments: "Hidden comments",
            }}
          />
          <Filter
            name="Category"
            value={filters.category}
            onChange={select("category")}
            options={{
              "": "All categories",
              awareness: "Awareness",
              article: "Article",
              general: "General",
              tips: "Tips",
            }}
          />
        </div>
        <Load resource={resource}>
          {(data) => (
            <>
              {!data.items.length && (
                <Empty title="No matching posts">
                  Published posts will appear here.
                </Empty>
              )}
              {data.items.map((item) => (
                <div className="nc-list-item nc-post" key={item._id}>
                  <div>
                    <strong>{item.title}</strong>
                    <small>
                      {item.author?.name} · {label(item.category)} ·{" "}
                      {date(item.createdAt)}
                    </small>
                  </div>
                  <span className="nc-count">
                    <MessageSquare size={15} />
                    {item.commentCount}
                    {item.hiddenComments > 0 &&
                      " · " + item.hiddenComments + " hidden"}
                  </span>
                  <Badge value={item.isActive ? "published" : "hidden"} />
                  <button className="nc-btn" onClick={() => open(item._id)}>
                    Review <ChevronRight />
                  </button>
                </div>
              ))}
              <Pager data={data} onChange={select("page")} />
            </>
          )}
        </Load>
      </section>
      {selected && <PostReview id={selected} close={() => open("")} />}
    </>
  );
}
