import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
    },
    role: {
      type: String,
      enum: ["student", "doctor", "admin"],
      default: "student",
    },
    adminSetupPending: { type: Boolean, select: false },
    passwordReset: {
      type: new mongoose.Schema(
        {
          nonce: String,
          digest: String,
          expiresAt: Date,
          sentAt: Date,
          attempts: Number,
        },
        { _id: false },
      ),
      select: false,
    },
    sessionVersion: { type: Number, default: 0, select: false },
    profileImage: {
      type: String,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: function () {
        return this.role !== "doctor";
      },
    },
    // Doctor-specific fields
    specialization: {
      type: String,
      required: function () {
        return this.role === "doctor";
      },
    },
    qualifications: {
      type: String,
      required: function () {
        return this.role === "doctor";
      },
    },
    experience: {
      type: Number,
      required: function () {
        return this.role === "doctor";
      },
    },
    licenseNumber: {
      type: String,
      required: function () {
        return this.role === "doctor";
      },
    },
    documents: [
      {
        name: String,
        path: String,
      },
    ],
    verificationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
    verificationDate: {
      type: Date,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  },
);

userSchema.index(
  { role: 1 },
  { unique: true, partialFilterExpression: { role: "admin" } },
);

export const hashPassword = (password) => bcrypt.hash(password, 12);

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  this.password = await hashPassword(this.password);
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

export default mongoose.model("User", userSchema);
