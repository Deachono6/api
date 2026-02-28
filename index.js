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
    phoneNumber: { type: String, required: true, unique: true },
    name: String,
    lastname: String,
    departmentName: String,
    institute: String,
    role: { type: String, enum: ["user", "admin"], default: "user" },
  },
  { timestamps: true },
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
  { timestamps: true },
);
const CheckinSchema = new Schema(
  {
    session: { type: Schema.Types.ObjectId, ref: "Session", required: true },
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    timestamp: { type: Date, default: () => new Date() },
    note: String,
  },
  { timestamps: true },
);
const RoomlistSchema = new Schema({
  room: { type: String, required: true },
  latitude: { type: Number, required: true },
  longitude: { type: Number, required: true },
});

const User = model("User", UserSchema);
const Session = model("Session", SessionSchema);
const Checkin = model("Checkin", CheckinSchema);
const Roomlist = model("Roomlist", RoomlistSchema);

// --- Connect ---
mongoose
  .connect(MONGODB_URI, { autoIndex: true })
  .then(() => console.log("Connected to MongoDB", MONGODB_URI))
  .catch((err) => console.error("MongoDB connection error:", err));

// Middleware to mock user authentication (for demo purposes)
function simpleAuth(req, res, next) {
  const role = req.headers["x-role"] || "user";
  req.user = { role };
  next();
}
// --- Auth endpoints ---
app.post("/api/users/register", async (req, res) => {
  try {
    const { phoneNumber, name, lastname, departmentName, institute } = req.body;
    if (!phoneNumber || !name || !lastname || !institute || !departmentName) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const existing = await User.findOne({ phoneNumber });
    if (existing) return res.status(409).json({ error: "User already exists" });

    const user = await User.create({
      phoneNumber,
      name,
      lastname,
      departmentName,
      institute,
      role: "user",
    });
    const safe = {
      id: user._id,
      phoneNumber: user.phoneNumber,
      name: user.name,
      lastname: user.lastname,
      institute: user.institute,
      departmentName: user.departmentName,
      role: user.role,
    };
    res.json({ message: "Registered", user: safe });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});
// Roomlist
app.post("/api/roomlist", async (req, res) => {
  try {
    const { room, latitude, longitude } = req.body;
    if (!room || !latitude || !longitude) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const roomlist = await Roomlist.create({
      room,
      latitude,
      longitude,
    });

    res.json({ message: "Room added", roomlist });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});
app.get("/api/roomlist", async (req, res) => {
  try {
    const rooms = await Roomlist.find();
    res.json({ rooms });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});
app.post("/api/users/login", async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber)
      return res.status(400).json({ error: "Missing phoneNumber" });

    const user = await User.findOne({ phoneNumber });
    if (!user) return res.status(401).json({ error: "Invalid credentials" });

    const safe = {
      id: user._id,
      phoneNumber: user.phoneNumber,
      name: user.name,
      lastname: user.lastname,
      institute: user.institute,
      departmentName: user.departmentName,
      role: user.role,
    };
    res.json({ message: "OK", user: safe });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});
app.get("/api/users/by-phone/:phone", async (req, res) => {
  const user = await User.findOne({ phoneNumber: req.params.phone });
  if (!user) return res.status(404).json({ error: "User not found" });

  res.json({
    user: {
      id: user._id,
      phoneNumber: user.phoneNumber,
      name: user.name,
      lastname: user.lastname,
      institute: user.institute,
      departmentName: user.departmentName,
      role: user.role,
    },
  });
});
app.get("/api/users/:id/checkins", async (req, res) => {
  const history = await Checkin.find({ user: req.params.id })
    .populate("session", "title room")
    .sort({ timestamp: -1 });
  res.json({ history });
});
// --- Sessions and check-ins ---
// Create a session
app.post("/api/sessions", async (req, res) => {
  try {
    const { room, title, startTime, endTime, longitude, latitude } = req.body;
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
app.get("/api/sessions", simpleAuth, async (req, res) => {
  try {
    const { room } = req.query;
    const filter = {};

    /* =========================
       กรองตามห้อง
    ========================= */
    if (room) {
      filter.room = room;
    }

    /* =========================
       ถ้า role เป็น user
       → เห็นเฉพาะกิจกรรมที่ยังไม่เริ่ม
    ========================= */
    if (req.user?.role === "user") {
      filter.endTime = { $gte: new Date() };
    }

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
    const { phoneNumber, name, lastname, institute, note } = req.body;

    if (!phoneNumber) {
      return res.status(400).json({ error: "Missing phoneNumber" });
    }

    const session = await Session.findById(id);
    if (!session) {
      return res.status(404).json({ error: "Session not found" });
    }

    /* =========================
       ⏰ ตรวจสอบวัน & เวลา
    ========================= */
    const now = new Date();
    const startTime = new Date(session.startTime);

    // 1️⃣ ต้องเป็นวันเดียวกัน
    const sameDay =
      now.toISOString().slice(0, 10) === startTime.toISOString().slice(0, 10);

    if (!sameDay) {
      return res.status(400).json({
        error: "ไม่สามารถเช็คอินได้ เนื่องจากไม่ใช่วันจัดอบรม",
      });
    }

    // 2️⃣ เกิน startTime มาแล้วกี่นาที
    const diffMinutes = (now - startTime) / (1000 * 60);

    if (diffMinutes < 0) {
      return res.status(400).json({
        error: "ยังไม่ถึงเวลาเริ่มอบรม",
      });
    }

    if (diffMinutes > 10) {
      return res.status(400).json({
        error: "เกินเวลาเช็คอิน (เกิน 10 นาที)",
      });
    }

    /* =========================
       👤 หา / สร้าง user
    ========================= */
    let user = await User.findOne({ phoneNumber });
    if (!user) {
      user = await User.create({
        phoneNumber,
        name: name || "",
        lastname: lastname || "",
        institute: institute || "",
      });
    }

    /* =========================
       🚫 กันเช็คอินซ้ำ
    ========================= */
    const exists = await Checkin.findOne({
      session: session._id,
      user: user._id,
    });

    if (exists) {
      return res.status(409).json({ error: "คุณได้ลงชื่อการอบรมนี้ไปแล้ว" });
    }

    /* =========================
       ✅ บันทึกเช็คอิน
    ========================= */
    const checkin = await Checkin.create({
      session: session._id,
      user: user._id,
      note,
    });

    const populated = await Checkin.findById(checkin._id).populate(
      "user",
      "phoneNumber name lastname institute departmentName",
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
      .populate("user", "phoneNumber name lastname institute departmentName")
      .sort({ timestamp: 1 });
    res.json({ attendees: checkins });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

app.get("/api/reports/attendance", async (req, res) => {
  try {
    const sessions = await Session.find().sort({ room: 1, startTime: 1 });

    const report = [];

    for (const session of sessions) {
      const checkins = await Checkin.find({ session: session._id })
        .populate("user", "phoneNumber name lastname institute departmentName")
        .sort({ timestamp: 1 });

      report.push({
        room: session.room,
        title: session.title,
        startTime: session.startTime,
        attendees: checkins.map((c, index) => ({
          no: index + 1,
          name: `${c.user.name} ${c.user.lastname}`,
          phoneNumber: c.user.phoneNumber,
          institute: c.user.institute,
          checkinTime: c.timestamp,
        })),
      });
    }

    res.json({ report });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

app.listen(PORT, () =>
  console.log(`Server running on http://localhost:${PORT}`),
);
