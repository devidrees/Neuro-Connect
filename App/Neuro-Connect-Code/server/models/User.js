import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MIN_PASSWORD_LENGTH, passwordError } from "../../shared/password.js";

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
      minlength: MIN_PASSWORD_LENGTH,
    },
    role: {
      type: String,
      enum: ["student", "doctor", "admin"],
      default: "student",
    },
    adminSetupPending: { type: Boolean, select: false },
    passkey: {
      type: new mongoose.Schema(
        {
          credentialId: String,
          publicKey: Buffer,
          userHandle: String,
          counter: Number,
          rpID: String,
          enrolledAt: Date,
          resetHash: String,
          resetExpiresAt: Date,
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

userSchema.index({ "passkey.credentialId": 1 }, { unique: true, sparse: true });
userSchema.index(
  { role: 1 },
  { unique: true, partialFilterExpression: { role: "admin" } },
);

export const hashPassword = (password) => {
  const message = passwordError(password);
  if (message) throw new Error(message);
  return bcrypt.hash(password, 12);
};

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  this.password = await hashPassword(this.password);
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

export default mongoose.model("User", userSchema);
