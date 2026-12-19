import mongoose from "mongoose";

const schema = new mongoose.Schema({
  _id: String,
  purpose: { type: String, enum: ["enroll", "recover"], required: true },
  origin: { type: String, required: true },
  session: String,
  userHandle: String,
  expiresAt: { type: Date, required: true, expires: 0 },
});

export default mongoose.model("PasskeyChallenge", schema);
