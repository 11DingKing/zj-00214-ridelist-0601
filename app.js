const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");

const dataDir = path.join(__dirname, "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = require("./src/config/database");

const routesRoute = require("./src/routes/routes");
const stationsRoute = require("./src/routes/stations");
const studentsRoute = require("./src/routes/students");
const parentsRoute = require("./src/routes/parents");
const leavesRoute = require("./src/routes/leaves");
const ridesRoute = require("./src/rides/rides");
const seatbeltsRoute = require("./src/routes/seatbelts");
const statisticsRoute = require("./src/routes/statistics");
const tempRoutingRoute = require("./src/routes/tempRouting");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (req, res) => {
  res.json({
    message: "学生乘车管理系统 API",
    version: "1.0.0",
    endpoints: {
      routes: "/api/routes",
      stations: "/api/stations",
      students: "/api/students",
      parents: "/api/parents",
      leaves: "/api/leaves",
      rides: "/api/rides",
      seatbelts: "/api/seatbelts",
      statistics: "/api/statistics",
      "temp-routing": "/api/temp-routing",
    },
  });
});

app.use("/api/routes", routesRoute);
app.use("/api/stations", stationsRoute);
app.use("/api/students", studentsRoute);
app.use("/api/parents", parentsRoute);
app.use("/api/leaves", leavesRoute);
app.use("/api/rides", ridesRoute);
app.use("/api/seatbelts", seatbeltsRoute);
app.use("/api/statistics", statisticsRoute);
app.use("/api/temp-routing", tempRoutingRoute);

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: "服务器内部错误", message: err.message });
});

app.listen(PORT, () => {
  console.log(`🚀 学生乘车管理系统已启动`);
  console.log(`📍 服务地址: http://localhost:${PORT}`);
  console.log(`📊 数据库: ${path.join(__dirname, "data/ridelist.db")}`);
});

module.exports = app;
