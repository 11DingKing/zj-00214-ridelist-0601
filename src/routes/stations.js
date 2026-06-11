const express = require("express");
const router = express.Router();
const db = require("../config/database");

router.get("/", (req, res) => {
  const { route_id } = req.query;
  let sql = "SELECT * FROM stations";
  let params = [];
  if (route_id) {
    sql += " WHERE route_id = ?";
    params.push(route_id);
  }
  sql += " ORDER BY route_id, sequence";
  const stations = db.prepare(sql).all(...params);
  res.json(stations);
});

router.get("/:id", (req, res) => {
  const station = db
    .prepare("SELECT * FROM stations WHERE id = ?")
    .get(req.params.id);
  if (!station) return res.status(404).json({ error: "站点不存在" });
  const students = db
    .prepare(
      `
    SELECT s.* FROM students s WHERE s.station_id = ? AND s.status = 'active' ORDER BY s.id
  `,
    )
    .all(req.params.id);
  station.students = students;
  res.json(station);
});

router.post("/", (req, res) => {
  const { route_id, name, sequence, address } = req.body;
  if (!route_id || !name || !sequence) {
    return res.status(400).json({ error: "线路ID、站点名称、序号必填" });
  }
  const info = db
    .prepare(
      "INSERT INTO stations (route_id, name, sequence, address) VALUES (?, ?, ?, ?)",
    )
    .run(route_id, name, sequence, address || "");
  const station = db
    .prepare("SELECT * FROM stations WHERE id = ?")
    .get(info.lastInsertRowid);
  res.status(201).json(station);
});

router.put("/:id", (req, res) => {
  const { name, sequence, address } = req.body;
  const existing = db
    .prepare("SELECT * FROM stations WHERE id = ?")
    .get(req.params.id);
  if (!existing) return res.status(404).json({ error: "站点不存在" });
  db.prepare(
    "UPDATE stations SET name = ?, sequence = ?, address = ? WHERE id = ?",
  ).run(
    name || existing.name,
    sequence || existing.sequence,
    address !== undefined ? address : existing.address,
    req.params.id,
  );
  const station = db
    .prepare("SELECT * FROM stations WHERE id = ?")
    .get(req.params.id);
  res.json(station);
});

router.delete("/:id", (req, res) => {
  const info = db
    .prepare("DELETE FROM stations WHERE id = ?")
    .run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: "站点不存在" });
  res.json({ message: "删除成功" });
});

module.exports = router;
