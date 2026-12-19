export const participant = (session, userId) =>
  [session.student, session.doctor].some(
    (id) => String(id?._id || id) === String(userId),
  );
export function sessionView(session, viewer) {
  const data = session.toObject ? session.toObject() : structuredClone(session);
  if (data.isAnonymous && viewer.role === "doctor")
    data.student = {
      _id: "anonymous",
      name: data.anonymousName || "Anonymous Student",
    };
  return data;
}
export function messageView(message, session, viewer) {
  const data = message.toObject ? message.toObject() : structuredClone(message);
  if (
    session.isAnonymous &&
    viewer.role === "doctor" &&
    String(data.sender?._id || data.sender) ===
      String(session.student?._id || session.student)
  )
    data.sender = {
      _id: "anonymous",
      name: session.anonymousName || "Anonymous Student",
    };
  return data;
}
export const userView = (user) => {
  const data = user.toObject();
  delete data.password;
  delete data.recoveryCodeHash;
  delete data.sessionVersion;
  data.id = String(data._id);
  return data;
};
