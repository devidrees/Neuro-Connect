import express from "express";
import multer from "multer";
import path from "node:path";
import Upload from "./models/Upload.js";
import Session from "./models/Session.js";
import { authenticate, requireActiveDoctor } from "./middleware/auth.js";
import { participant } from "./privacy.js";
const types = {
  ".pdf": ["application/pdf"],
  ".doc": ["application/msword"],
  ".docx": [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  ".jpg": ["image/jpeg"],
  ".jpeg": ["image/jpeg"],
  ".png": ["image/png"],
  ".gif": ["image/gif"],
  ".txt": ["text/plain"],
};
export const upload = (images = false) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 5, fields: 20, parts: 25 },
    fileFilter(req, file, cb) {
      const ext = path.extname(file.originalname).toLowerCase();
      const ok =
        types[ext]?.includes(file.mimetype) &&
        (!images || [".jpg", ".jpeg", ".png", ".gif"].includes(ext));
      cb(
        ok
          ? null
          : Object.assign(new Error("Unsupported file type"), { status: 400 }),
        !!ok,
      );
    },
  });
export async function saveUpload(file, owner, purpose, session) {
  // Extension and MIME are only the first check: verify common binary signatures too.
  const b = file.buffer,
    ext = path.extname(file.originalname).toLowerCase();
  const valid =
    ext === ".pdf"
      ? b.subarray(0, 5).toString() === "%PDF-"
      : ext === ".png"
        ? b
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : [".jpg", ".jpeg"].includes(ext)
          ? b[0] === 255 && b[1] === 216 && b[2] === 255
          : ext === ".gif"
            ? /^GIF8[79]a$/.test(b.subarray(0, 6).toString())
            : ext === ".docx"
              ? b[0] === 80 && b[1] === 75
              : ext === ".doc"
                ? b
                    .subarray(0, 8)
                    .equals(Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]))
                : !b.includes(0);
  if (!valid)
    throw Object.assign(new Error("File contents do not match its type"), {
      status: 400,
    });
  const item = await Upload.create({
    owner,
    purpose,
    session,
    name: path.basename(file.originalname).replace(/[\r\n]/g, ""),
    mime: file.mimetype,
    data: b,
    size: file.size,
  });
  return "/api/files/" + item._id;
}
const router = express.Router();
router.get(
  "/:fileId",
  authenticate,
  requireActiveDoctor,
  async (req, res, next) => {
    try {
      const item = await Upload.findById(req.params.fileId).select("+data");
      if (!item) return res.status(404).json({ message: "File not found" });
      let allowed =
        item.purpose === "posts" ||
        String(item.owner) === String(req.user._id) ||
        (item.purpose === "documents" && req.user.role === "admin");
      if (item.purpose === "chat") {
        const session = await Session.findById(item.session);
        allowed = session && participant(session, req.user._id);
      }
      if (!allowed) return res.status(403).json({ message: "Access denied" });
      res.set({
        "Content-Type": item.mime,
        "Content-Length": String(item.size),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Disposition":
          (item.mime.startsWith("image/") ? "inline" : "attachment") +
          "; filename*=UTF-8''" +
          encodeURIComponent(item.name),
      });
      res.send(item.data);
    } catch (e) {
      next(e);
    }
  },
);
export default router;
