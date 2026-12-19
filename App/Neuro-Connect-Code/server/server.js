import mongoose from "mongoose";
import { createApplication } from "./app.js";
import { validateConfig } from "./config.js";
import { prepareAdmin } from "./adminSetup.js";
import User from "./models/User.js";
try {
  validateConfig();
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 15000,
  });
  await prepareAdmin();
  // Remove obsolete stored recovery digests before serving any user data.
  await User.collection.updateMany(
    { recoveryCodeHash: { $exists: true } },
    { $unset: { recoveryCodeHash: "" } },
  );
  const { server, io } = createApplication();
  const port = Number(process.env.PORT || 8000);
  server.listen(port, process.env.HOST || "0.0.0.0", () =>
    console.log("Neuro Connect listening on port " + port),
  );
  const close = () => {
    io.close();
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
} catch {
  console.error(
    "Startup failed. Check database access, JWT_SECRET and administrator configuration.",
  );
  await mongoose.disconnect();
  process.exitCode = 1;
}
