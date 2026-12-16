import express from "express";
import Session from "../models/Session.js";
import User from "../models/User.js";
import {
  authenticate,
  authorize,
  requireActiveDoctor,
} from "../middleware/auth.js";
import { sessionView } from "../privacy.js";
const router = express.Router();
router.use(authenticate, requireActiveDoctor);
const populate = (q) =>
  q.populate("student", "name email").populate("doctor", "name specialization");
router.post("/", authorize("student"), async (req, res, next) => {
  try {
    const { doctorId, title, description, anonymousName, preferredDateTime } =
      req.body;
    if (
      typeof title !== "string" ||
      !title.trim() ||
      title.length > 200 ||
      typeof description !== "string" ||
      !description.trim() ||
      description.length > 10000 ||
      !Number.isFinite(Date.parse(preferredDateTime)) ||
      Date.parse(preferredDateTime) <= Date.now()
    )
      return res
        .status(400)
        .json({
          message: "Title, description and a future appointment are required",
        });
    const doctor = await User.findOne({
      _id: doctorId,
      role: "doctor",
      isActive: true,
      verificationStatus: "approved",
    });
    if (!doctor) return res.status(404).json({ message: "Doctor unavailable" });
    const session = await Session.create({
      student: req.user._id,
      doctor: doctorId,
      title: title.trim(),
      description: description.trim(),
      isAnonymous: req.body.isAnonymous === true,
      anonymousName:
        typeof anonymousName === "string"
          ? anonymousName.slice(0, 100)
          : undefined,
      preferredDateTime,
    });
    res
      .status(201)
      .json({
        message: "Session request created successfully",
        session: sessionView(
          await populate(Session.findById(session._id)),
          req.user,
        ),
      });
  } catch (e) {
    next(e);
  }
});
router.get("/my-sessions", async (req, res, next) => {
  try {
    if (!["student", "doctor"].includes(req.user.role)) return res.json([]);
    const sessions = await populate(
      Session.find({ [req.user.role]: req.user._id }),
    ).sort({ createdAt: -1 });
    res.json(sessions.map((s) => sessionView(s, req.user)));
  } catch (e) {
    next(e);
  }
});
router.patch(
  "/:sessionId/status",
  authorize("doctor"),
  async (req, res, next) => {
    try {
      const { status, doctorResponse } = req.body;
      const session = await Session.findOne({
        _id: req.params.sessionId,
        doctor: req.user._id,
      });
      if (!session)
        return res.status(404).json({ message: "Session not found" });
      const transitions = {
        pending: ["approved", "rejected"],
        approved: ["completed"],
      };
      if (!transitions[session.status]?.includes(status))
        return res
          .status(400)
          .json({ message: "Invalid session status transition" });
      session.status = status;
      session.responseDate = new Date();
      if (typeof doctorResponse === "string")
        session.doctorResponse = doctorResponse.slice(0, 10000);
      await session.save();
      res.json({
        message: "Session status updated successfully",
        session: sessionView(
          await populate(Session.findById(session._id)),
          req.user,
        ),
      });
    } catch (e) {
      next(e);
    }
  },
);
export default router;
