import express from "express";
import mongoose from "mongoose";
import Session from "../models/Session.js";
import Message from "../models/Message.js";
import Upload from "../models/Upload.js";
import FollowUp from "../models/FollowUp.js";
import User from "../models/User.js";
import { authenticate, authorize } from "../middleware/auth.js";
import management, { decision } from "./management.js";
import { verificationReasons } from "../../shared/admin.js";

const router = express.Router();

// Get all pending doctors
router.get(
  "/doctors/pending",
  authenticate,
  authorize("admin"),
  async (req, res) => {
    try {
      const pendingDoctors = await User.find({
        role: "doctor",
        verificationStatus: "pending",
      }).select("-password");

      res.json(pendingDoctors);
    } catch (error) {
      res
        .status(
          error.name === "CastError" || error.name === "ValidationError"
            ? 400
            : 500,
        )
        .json({ message: "Unable to process administrator request" });
    }
  },
);

// Get all doctors
router.get("/doctors", authenticate, authorize("admin"), async (req, res) => {
  try {
    const doctors = await User.find({
      role: "doctor",
    }).select("-password");

    res.json(doctors);
  } catch (error) {
    res
      .status(
        error.name === "CastError" || error.name === "ValidationError"
          ? 400
          : 500,
      )
      .json({ message: "Unable to process administrator request" });
  }
});

// Get all users
router.get("/users", authenticate, authorize("admin"), async (req, res) => {
  try {
    const users = await User.find({})
      .select("-password")
      .sort({ createdAt: -1 });
    res.json(users);
  } catch (error) {
    res
      .status(
        error.name === "CastError" || error.name === "ValidationError"
          ? 400
          : 500,
      )
      .json({ message: "Unable to process administrator request" });
  }
});

// Verify doctor
router.patch(
  "/doctors/:doctorId/verify",
  authenticate,
  authorize("admin"),
  async (req, res) => {
    try {
      const { status, reason, previous } = req.body || {};
      if (reason !== undefined && !verificationReasons.includes(reason))
        return res
          .status(400)
          .json({ message: "Select a valid review reason." });
      if (!["approved", "rejected"].includes(status))
        return res.status(400).json({ message: "Invalid verification status" }); // 'approved' or 'rejected'

      const doctor = await User.findById(req.params.doctorId);

      if (!doctor || doctor.role !== "doctor") {
        return res.status(404).json({ message: "Doctor not found" });
      }

      if (
        doctor.verificationStatus === status ||
        (previous !== undefined && previous !== doctor.verificationStatus)
      )
        return res
          .status(409)
          .json({
            message: "This application has changed. Refresh and try again.",
          });
      const update = {
        verificationStatus: status,
        verificationDate: new Date(),
        verifiedBy: req.user._id,
        isActive: status === "approved",
      };
      await decision(
        req.user.id,
        {
          group: "doctors",
          account: doctor._id,
          action: status === "approved" ? "Approved doctor" : "Rejected doctor",
          reason,
        },
        async () => {
          const saved = await User.updateOne(
            {
              _id: doctor._id,
              role: "doctor",
              verificationStatus: doctor.verificationStatus,
            },
            { $set: update },
          );
          if (!saved.modifiedCount)
            throw Object.assign(new Error("Review changed"), { status: 409 });
        },
      );

      res.json({
        message: `Doctor ${status} successfully`,
        doctor: {
          id: doctor._id,
          name: doctor.name,
          email: doctor.email,
          verificationStatus: status,
          isActive: update.isActive,
        },
      });
    } catch (error) {
      if (error.status === 409)
        return res
          .status(409)
          .json({
            message: "This application has changed. Refresh and try again.",
          });
      res
        .status(
          error.name === "CastError" || error.name === "ValidationError"
            ? 400
            : 500,
        )
        .json({ message: "Unable to process administrator request" });
    }
  },
);

// Get platform statistics
router.get("/stats", authenticate, authorize("admin"), async (req, res) => {
  try {
    const now = new Date(),
      today = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
    const week = new Date(now.getTime() - 7 * 86400000);
    const [
      totalUsers,
      totalStudents,
      totalDoctors,
      activeDoctors,
      pendingDoctors,
      registrationsThisWeek,
      activeSessionsToday,
      messagesToday,
      uploadsToday,
      followUps,
      oldest,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: "student" }),
      User.countDocuments({ role: "doctor" }),
      User.countDocuments({ role: "doctor", isActive: true }),
      User.countDocuments({ role: "doctor", verificationStatus: "pending" }),
      User.countDocuments({ createdAt: { $gte: week } }),
      Session.countDocuments({
        status: "approved",
        preferredDateTime: {
          $gte: today,
          $lt: new Date(today.getTime() + 86400000),
        },
      }),
      Message.countDocuments({ createdAt: { $gte: today } }),
      Upload.countDocuments({ createdAt: { $gte: today } }),
      FollowUp.countDocuments(),
      req.query.view === "overview"
        ? User.find({ role: "doctor", verificationStatus: "pending" })
            .select("name specialization createdAt")
            .sort({ createdAt: 1 })
            .limit(4)
            .lean()
        : undefined,
    ]);
    res.json({
      followUps,
      oldest,
      registrationsThisWeek,
      activeSessionsToday,
      messagesToday,
      uploadsToday,
      totalUsers,
      totalStudents,
      totalDoctors,
      activeDoctors,
      pendingDoctors,
    });
  } catch (error) {
    res
      .status(
        error.name === "CastError" || error.name === "ValidationError"
          ? 400
          : 500,
      )
      .json({ message: "Unable to process administrator request" });
  }
});

router.get(
  "/health",
  authenticate,
  authorize("admin"),
  async (req, res, next) => {
    try {
      const storage = await Upload.aggregate([
        {
          $group: {
            _id: "$purpose",
            count: { $sum: 1 },
            bytes: { $sum: "$size" },
          },
        },
      ]);
      res.json({
        database:
          mongoose.connection.readyState === 1 ? "healthy" : "unavailable",
        api: "healthy",
        connections: req.app.locals.connectionCount(),
        storage,
        aiConfigured: Boolean(
          process.env.GEMINI_API_KEY && process.env.GEMINI_MODEL,
        ),
        uptimeSeconds: Math.floor(process.uptime()),
        uptime: Math.floor(process.uptime()) + " seconds",
        lastBackup: null,
      });
    } catch (error) {
      next(error);
    }
  },
);
router.use(management);
export default router;
