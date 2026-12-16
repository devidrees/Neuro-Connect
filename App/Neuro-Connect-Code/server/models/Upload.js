import mongoose from "mongoose";
const schema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    session: { type: mongoose.Schema.Types.ObjectId, ref: "Session" },
    purpose: {
      type: String,
      enum: ["documents", "chat", "posts"],
      required: true,
    },
    name: String,
    mime: String,
    data: { type: Buffer, required: true, select: false },
    size: Number,
  },
  { timestamps: true },
);
export default mongoose.model("Upload", schema);
