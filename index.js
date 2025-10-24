import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/checkin";

app.use(cors());
app.use(express.json());

// --- Mongoose models ---
const { Schema, model } = mongoose;

const UserSchema = new Schema(
  {
    identity: { type: String, required: true, unique: true },
    name: String,
    lastname: String,
    departmentName: String,
    institute: String,

    passwordHash: String,
  },
  { timestamps: true }
);

const SessionSchema = new Schema(
  {
    room: { type: String, required: true },
    title: { type: String, required: true },

    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },

    startTime: { type: Date, required: true }, // เก็บ full date+time
    endTime: { type: Date, required: true }, // เก็บ full date+time
  },
  { timestamps: true }
);
const CheckinSchema = new Schema(
  {
    session: { type: Schema.Types.ObjectId, ref: "Session", required: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    timestamp: { type: Date, default: () => new Date() },
    note: String,
  },
  { timestamps: true }
);

const User = model("User", UserSchema);
const Session = model("Session", SessionSchema);
const Checkin = model("Checkin", CheckinSchema);

// --- Connect ---
mongoose
  .connect(MONGODB_URI, { autoIndex: true })
  .then(() => console.log("Connected to MongoDB", MONGODB_URI))
  .catch((err) => console.error("MongoDB connection error:", err));

// --- Auth endpoints ---
app.post("/api/users/register", async (req, res) => {
  try {
    const { identity, name, lastname,departmentName, institute, password, confirmPassword } =
      req.body;
    if (
      !identity ||
      !name ||
      !lastname ||
      !institute ||
      !password ||
      !departmentName ||
      !confirmPassword
    ) {
      return res.status(400).json({ error: "Missing required fields" });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: "Passwords do not match" });
    }

    const existing = await User.findOne({ identity });
    if (existing) return res.status(409).json({ error: "User already exists" });

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      identity,
      name,
      lastname,
      departmentName,
      institute,
      passwordHash,
    });
    const safe = {
      id: user._id,
      identity: user.identity,
      name: user.name,
      lastname: user.lastname,
      institute: user.institute,
    };
    res.json({ message: "Registered", user: safe });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

app.post("/api/users/login", async (req, res) => {
  try {
    const { identity, password } = req.body;
    if (!identity || !password)
      return res.status(400).json({ error: "Missing identity or password" });

    const user = await User.findOne({ identity });
    if (!user) return res.status(401).json({ error: "Invalid credentials" });

    const match = await bcrypt.compare(password, user.passwordHash || "");
    if (!match) return res.status(401).json({ error: "Invalid credentials" });

    const safe = {
      id: user._id,
      identity: user.identity,
      name: user.name,
      lastname: user.lastname,
      institute: user.institute,
    };
    res.json({ message: "OK", user: safe });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// --- Sessions and check-ins ---
// Create a session
app.post("/api/sessions", async (req, res) => {
  try {
    const { room, title, startTime, endTime,longitude,latitude } = req.body;
    if (!room || !title || !startTime || !endTime || !longitude || !latitude) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const session = await Session.create({
      room,
      title,
      startTime: new Date(startTime),
      endTime: new Date(endTime),
      longitude,
      latitude,
    });

    res.json({ message: "Session created", session });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// List sessions by date and/or room
app.get("/api/sessions", async (req, res) => {
  try {
    const { room } = req.query;
    const filter = {};
    if (room) filter.room = room;

    const sessions = await Session.find(filter).sort({ startTime: 1 });
    res.json({ sessions });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});
app.delete("/api/sessions/:id", async (req, res) => {
  try {
    const { id } = req.params;

    // หาและลบ session ตาม id
    const deleted = await Session.findByIdAndDelete(id);

    if (!deleted) {
      return res.status(404).json({ error: "Session not found" });
    }

    res.json({ message: "Session deleted successfully", session: deleted });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Check-in to a session (create user if not exists without password)
app.post("/api/sessions/:id/checkin", async (req, res) => {
  try {
    const { id } = req.params;
    const { identity, name, lastname, institute, note } = req.body;
    if (!identity) return res.status(400).json({ error: "Missing identity" });

    const session = await Session.findById(id);
    if (!session) return res.status(404).json({ error: "Session not found" });

    let user = await User.findOne({ identity });
    if (!user) {
      // create a lightweight user record (no password)
      user = await User.create({
        identity,
        name: name || "",
        lastname: lastname || "",
        institute: institute || "",
      });
    }

    // Prevent duplicate checkin for same session & user
    const exists = await Checkin.findOne({
      session: session._id,
      user: user._id,
    });
    if (exists) return res.status(409).json({ error: "Already checked in" });

    const checkin = await Checkin.create({
      session: session._id,
      user: user._id,
      note,
    });
    const populated = await Checkin.findById(checkin._id).populate(
      "user",
      "identity name lastname institute"
    );
    res.json({ message: "Checked in", checkin: populated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

// Get attendees for a session
app.get("/api/sessions/:id/attendees", async (req, res) => {
  try {
    const { id } = req.params;
    const checkins = await Checkin.find({ session: id })
      .populate("user", "identity name lastname institute")
      .sort({ timestamp: 1 });
    res.json({ attendees: checkins });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

app.listen(PORT, () =>
  console.log(`Server running on http://localhost:${PORT}`)
);
