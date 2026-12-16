import express from "express";
import mongoose from "mongoose";
import Session from "../models/Session.js";
import Message from "../models/Message.js";
import Upload from "../models/Upload.js";
import User from "../models/User.js";
import { authenticate, authorize } from "../middleware/auth.js";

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
      const { status } = req.body;
      if (!["approved", "rejected"].includes(status))
        return res.status(400).json({ message: "Invalid verification status" }); // 'approved' or 'rejected'

      const doctor = await User.findById(req.params.doctorId);

      if (!doctor || doctor.role !== "doctor") {
        return res.status(404).json({ message: "Doctor not found" });
      }

      doctor.verificationStatus = status;
      doctor.verificationDate = new Date();
      doctor.verifiedBy = req.user._id;

      doctor.isActive = status === "approved";

      await doctor.save();

      res.json({
        message: `Doctor ${status} successfully`,
        doctor: {
          id: doctor._id,
          name: doctor.name,
          email: doctor.email,
          verificationStatus: doctor.verificationStatus,
          isActive: doctor.isActive,
        },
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
  },
);

// Get platform statistics
router.get("/stats", authenticate, authorize("admin"), async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const totalStudents = await User.countDocuments({ role: "student" });
    const totalDoctors = await User.countDocuments({ role: "doctor" });
    const activeDoctors = await User.countDocuments({
      role: "doctor",
      isActive: true,
    });
    const pendingDoctors = await User.countDocuments({
      role: "doctor",
      verificationStatus: "pending",
    });

    const now = new Date(),
      today = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
    const week = new Date(now.getTime() - 7 * 86400000);
    const registrationsThisWeek = await User.countDocuments({
      createdAt: { $gte: week },
    });
    const activeSessionsToday = await Session.countDocuments({
      status: "approved",
      preferredDateTime: {
        $gte: today,
        $lt: new Date(today.getTime() + 86400000),
      },
    });
    const messagesToday = await Message.countDocuments({
      createdAt: { $gte: today },
    });
    const uploadsToday = await Upload.countDocuments({
      createdAt: { $gte: today },
    });
    res.json({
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

router.get("/health", authenticate, authorize("admin"), (req, res) =>
  res.json({
    database: mongoose.connection.readyState === 1 ? "healthy" : "unavailable",
    api: "healthy",
    socket: "not measured",
    storage: "Not measured",
    uptime: Math.floor(process.uptime()) + " seconds",
    lastBackup: null,
  }),
);
export default router;
