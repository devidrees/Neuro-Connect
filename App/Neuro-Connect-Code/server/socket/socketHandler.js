import Message from "../models/Message.js";
import Session from "../models/Session.js";
import { sessionToken, tokenIdentity } from "../middleware/auth.js";
import { participant, messageView } from "../privacy.js";
async function access(socket, id, approved = false) {
  const { user } = await tokenIdentity(socket.sessionToken);
  if (
    user.role === "doctor" &&
    (!user.isActive || user.verificationStatus !== "approved")
  )
    throw new Error("Doctor verification required");
  const session = await Session.findById(id);
  if (
    !session ||
    !participant(session, user._id) ||
    (approved && session.status !== "approved")
  )
    throw new Error("Session unavailable or access denied");
  socket.user = user;
  return session;
}
export async function broadcast(io, messageId) {
  const message = await Message.findById(messageId).populate(
    "sender",
    "name profileImage",
  );
  if (!message) return;
  const session = await Session.findById(message.sessionId);
  for (const socket of await io.in(String(session._id)).fetchSockets()) {
    try {
      await access(socket, session._id);
      socket.emit("new-message", messageView(message, session, socket.user));
    } catch {
      socket.leave(String(session._id));
    }
  }
}
export default function socketHandler(io) {
  io.use(async (socket, next) => {
    try {
      socket.sessionToken =
        socket.handshake.auth?.token || sessionToken(socket.handshake.headers);
      const { user, claims } = await tokenIdentity(socket.sessionToken);
      socket.user = user;
      socket.sessionId = claims.jti;
      socket.expiresAt = claims.exp * 1000;
      if (
        socket.user.role === "doctor" &&
        (!socket.user.isActive || socket.user.verificationStatus !== "approved")
      )
        throw new Error();
      next();
    } catch {
      next(new Error("Authentication required"));
    }
  });
  io.on("connection", (socket) => {
    socket.join("login:" + socket.sessionId);
    socket.join(
      "account:" + socket.user.id + ":" + (socket.user.sessionVersion ?? 0),
    );
    const expiry = setTimeout(
      () => socket.disconnect(true),
      socket.expiresAt - Date.now(),
    );
    socket.once("disconnect", () => clearTimeout(expiry));
    let windowStart = Date.now(),
      count = 0;
    const safe = (fn) => async (data) => {
      try {
        if (Date.now() - windowStart > 60000) {
          count = 0;
          windowStart = Date.now();
        }
        if (++count > 120) throw new Error("Too many chat events");
        await fn(data);
      } catch {
        socket.emit("error", {
          message: "Session unavailable, invalid message, or access denied",
        });
      }
    };
    socket.on(
      "join-session",
      safe(async (id) => {
        await access(socket, id, true);
        await socket.join(String(id));
        socket.emit("joined-session", { sessionId: id });
      }),
    );
    socket.on(
      "send-message",
      safe(async ({ sessionId, content, type = "text" } = {}) => {
        const session = await access(socket, sessionId, true);
        if (
          type !== "text" ||
          typeof content !== "string" ||
          !content.trim() ||
          content.length > 10000
        )
          throw new Error();
        const message = await Message.create({
          sessionId: session._id,
          sender: socket.user._id,
          content: content.trim(),
          type: "text",
        });
        await broadcast(io, message._id);
        socket.emit("message-sent", { _id: message._id });
      }),
    );
    for (const event of ["typing", "stop-typing"])
      socket.on(
        event,
        safe(async ({ sessionId } = {}) => {
          const session = await access(socket, sessionId, true);
          if (!socket.rooms.has(String(sessionId))) throw new Error();
          const anonymous =
            session.isAnonymous && socket.user.role === "student";
          socket
            .to(String(sessionId))
            .emit(event === "typing" ? "user-typing" : "user-stop-typing", {
              userId: anonymous ? "anonymous" : String(socket.user._id),
              userName: anonymous ? session.anonymousName : socket.user.name,
            });
        }),
      );
  });
}
