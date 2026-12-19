import mongoose from "mongoose";

// A private administrator checklist. No change to the user's access or profile.
const schema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reason: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});
export default mongoose.model("FollowUp", schema);
