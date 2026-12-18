import mongoose from "mongoose";

// Store the signed token's random ID only. The TTL index clears expired logins.
const loginSessionSchema = new mongoose.Schema({
  _id: String,
  user: { type: mongoose.Schema.Types.ObjectId, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export default mongoose.model("LoginSession", loginSessionSchema);
