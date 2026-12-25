const mongoose = require("mongoose");
const User = require("../models/userModel");

(async () => {
  const {
    SUPERADMIN_NAME: name,
    SUPERADMIN_EMAIL: email,
    SUPERADMIN_PASSWORD: password,
    MONGO_URI,
  } = process.env;

  if (!name || !email || !password || !MONGO_URI) {
    console.error("Set MONGO_URI, SUPERADMIN_NAME, SUPERADMIN_EMAIL, and SUPERADMIN_PASSWORD");
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI);
  try {
    if (await User.exists({ role: "superadmin" })) {
      console.error("A superadmin account already exists");
      process.exitCode = 1;
      return;
    }

    const user = await User.create({
      name,
      email,
      password,
      role: "superadmin",
      active: true,
    });
    console.log(`Created superadmin ${user.email}`);
  } finally {
    await mongoose.disconnect();
  }
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
