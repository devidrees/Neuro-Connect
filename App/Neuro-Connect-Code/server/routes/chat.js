import express from "express";
import Message from "../models/Message.js";
import Session from "../models/Session.js";
import Upload from "../models/Upload.js";
import { authenticate, requireActiveDoctor } from "../middleware/auth.js";
import { participant, messageView } from "../privacy.js";
import { upload, saveUpload } from "../uploads.js";
const router = express.Router();
router.use(authenticate, requireActiveDoctor);
async function access(req, res, next) {
  try {
    const session = await Session.findById(req.params.sessionId);
    if (!session) return res.status(404).json({ message: "Session not found" });
    if (!participant(session, req.user._id))
      return res.status(403).json({ message: "Access denied" });
    req.session = session;
    next();
  } catch (e) {
    next(e);
  }
}
router.get("/:sessionId", access, async (req, res, next) => {
  try {
    const messages = await Message.find({ sessionId: req.session._id })
      .populate("sender", "name profileImage")
      .sort({ createdAt: 1 });
    res.json(messages.map((m) => messageView(m, req.session, req.user)));
  } catch (e) {
    next(e);
  }
});
router.post(
  "/:sessionId/message",
  access,
  (req, res, next) =>
    req.session.status === "approved"
      ? next()
      : res.status(409).json({ message: "Session is not approved" }),
  upload().single("file"),
  async (req, res, next) => {
    let filePath;
    try {
      const type = req.body.type || "text",
        content = req.body.content;
      if (
        !["text", "file", "image"].includes(type) ||
        (type === "text" &&
          (typeof content !== "string" ||
            !content.trim() ||
            content.length > 10000)) ||
        (type !== "text" && !req.file) ||
        (type === "text" && req.file) ||
        (type === "image" && !req.file?.mimetype.startsWith("image/"))
      )
        return res
          .status(400)
          .json({ message: "Invalid message or attachment" });
      if (req.file)
        filePath = await saveUpload(
          req.file,
          req.user._id,
          "chat",
          req.session._id,
        );
      const message = await Message.create({
        sessionId: req.session._id,
        sender: req.user._id,
        type,
        content: type === "text" ? content.trim() : undefined,
        ...(req.file
          ? {
              fileName: req.file.originalname,
              filePath,
              fileSize: req.file.size,
            }
          : {}),
      });
      await req.app.locals.broadcastMessage(message._id);
      const populated = await Message.findById(message._id).populate(
        "sender",
        "name profileImage",
      );
      res.status(201).json(messageView(populated, req.session, req.user));
    } catch (e) {
      if (filePath) await Upload.findByIdAndDelete(filePath.split("/").pop());
      next(e);
    }
  },
);
export default router;
