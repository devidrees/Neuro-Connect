import mongoose from "mongoose";

// Only administrative decisions are recorded. No free text, files or counseling details.
const schema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  account: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  post: { type: mongoose.Schema.Types.ObjectId, ref: "Post" },
  comment: mongoose.Schema.Types.ObjectId,
  group: {
    type: String,
    enum: ["doctors", "accounts", "content"],
    required: true,
  },
  action: { type: String, required: true },
  reason: String,
  outcome: {
    type: String,
    enum: ["pending", "completed", "failed"],
    default: "pending",
  },
  createdAt: { type: Date, default: Date.now, index: true },
});
export default mongoose.model("AdminEvent", schema);
