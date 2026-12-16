import express from "express";
import User from "../models/User.js";
import Session from "../models/Session.js";
import Post from "../models/Post.js";
import Message from "../models/Message.js";
import { authenticate, requireActiveDoctor } from "../middleware/auth.js";
const router = express.Router();
const publicFields =
  "name role profileImage specialization qualifications experience createdAt";
router.get("/doctors", authenticate, async (req, res, next) => {
  try {
    res.json(
      await User.find({
        role: "doctor",
        isActive: true,
        verificationStatus: "approved",
      }).select(publicFields),
    );
  } catch (e) {
    next(e);
  }
});
router.get(
  "/dashboard",
  authenticate,
  requireActiveDoctor,
  async (req, res, next) => {
    try {
      const sessions = ["student", "doctor"].includes(req.user.role)
        ? await Session.find({ [req.user.role]: req.user._id }).select(
            "_id status",
          )
        : [];
      res.json({
        sessions: sessions.length,
        pendingRequests: sessions.filter((s) => s.status === "pending").length,
        posts:
          req.user.role === "doctor"
            ? await Post.countDocuments({
                author: req.user._id,
                isActive: true,
              })
            : 0,
        messages: await Message.countDocuments({
          sessionId: { $in: sessions.map((s) => s._id) },
        }),
      });
    } catch (e) {
      next(e);
    }
  },
);
router.get(
  "/:userId",
  authenticate,
  requireActiveDoctor,
  async (req, res, next) => {
    try {
      const user = await User.findById(req.params.userId).select(
        publicFields + " email isActive verificationStatus",
      );
      if (!user) return res.status(404).json({ message: "User not found" });
      const self = String(user._id) === String(req.user._id);
      if (
        user.role === "doctor" &&
        user.isActive &&
        user.verificationStatus === "approved"
      ) {
        const data = user.toObject();
        delete data.email;
        return res.json(data);
      }
      if (!self) {
        if (
          req.user.role !== "doctor" ||
          user.role !== "student" ||
          !(await Session.exists({
            student: user._id,
            doctor: req.user._id,
            isAnonymous: false,
          }))
        )
          return res.status(403).json({ message: "Access denied" });
      }
      res.json(user);
    } catch (e) {
      next(e);
    }
  },
);
export default router;
