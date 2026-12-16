import mongoose from "mongoose";
import { createApplication } from "./app.js";
import { validateConfig } from "./config.js";
try {
  validateConfig();
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 15000,
  });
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
    "Startup failed. Check MONGODB_URI, JWT_SECRET and database network access.",
  );
  process.exitCode = 1;
}
