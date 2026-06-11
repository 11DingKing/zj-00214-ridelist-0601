const express = require("express");
const router = express.Router();
const db = require("../config/database");

router.get("/", (req, res) => {
  const { student_id, leave_date, start_date, end_date, status, reason_type } =
    req.query;
  let sql = `
    SELECT l.*, s.name as student_name, s.station_id, st.name as station_name, st.route_id, r.name as route_name
    FROM leaves l
    LEFT JOIN students s ON l.student_id = s.id
    LEFT JOIN stations st ON s.station_id = st.id
    LEFT JOIN routes r ON st.route_id = r.id
    WHERE 1=1
  `;
  let params = [];
  if (student_id) {
    sql += " AND l.student_id = ?";
    params.push(student_id);
  }
  if (leave_date) {
    sql += " AND l.leave_date = ?";
    params.push(leave_date);
  }
  if (start_date) {
    sql += " AND l.leave_date >= ?";
    params.push(start_date);
  }
  if (end_date) {
    sql += " AND l.leave_date <= ?";
    params.push(end_date);
  }
  if (status) {
    sql += " AND l.status = ?";
    params.push(status);
  }
  if (reason_type) {
    sql += " AND l.reason_type = ?";
    params.push(reason_type);
  }
  sql += " ORDER BY l.leave_date DESC, l.id DESC";
  const leaves = db.prepare(sql).all(...params);
  res.json(leaves);
});

router.get("/:id", (req, res) => {
  const leave = db
    .prepare(
      `
    SELECT l.*, s.name as student_name
    FROM leaves l
    LEFT JOIN students s ON l.student_id = s.id
    WHERE l.id = ?
  `,
    )
    .get(req.params.id);
  if (!leave) return res.status(404).json({ error: "请假记录不存在" });
  res.json(leave);
});

router.post("/", (req, res) => {
  const { student_id, leave_date, reason_type, reason_detail, submitted_by } =
    req.body;
  if (!student_id || !leave_date || !reason_type) {
    return res.status(400).json({ error: "学生ID、请假日期、请假类型必填" });
  }
  const existing = db
    .prepare("SELECT * FROM leaves WHERE student_id = ? AND leave_date = ?")
    .get(student_id, leave_date);
  if (existing) {
    return res.status(400).json({ error: "该学生当日已有请假记录" });
  }
  const info = db
    .prepare(
      "INSERT INTO leaves (student_id, leave_date, reason_type, reason_detail, submitted_by) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      student_id,
      leave_date,
      reason_type,
      reason_detail || "",
      submitted_by || "",
    );
  const leave = db
    .prepare("SELECT * FROM leaves WHERE id = ?")
    .get(info.lastInsertRowid);
  res.status(201).json(leave);
});

router.put("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM leaves WHERE id = ?")
    .get(req.params.id);
  if (!existing) return res.status(404).json({ error: "请假记录不存在" });
  const { reason_type, reason_detail, status } = req.body;
  db.prepare(
    "UPDATE leaves SET reason_type = ?, reason_detail = ?, status = ? WHERE id = ?",
  ).run(
    reason_type || existing.reason_type,
    reason_detail !== undefined ? reason_detail : existing.reason_detail,
    status || existing.status,
    req.params.id,
  );
  const leave = db
    .prepare("SELECT * FROM leaves WHERE id = ?")
    .get(req.params.id);
  res.json(leave);
});

router.delete("/:id", (req, res) => {
  const info = db.prepare("DELETE FROM leaves WHERE id = ?").run(req.params.id);
  if (info.changes === 0)
    return res.status(404).json({ error: "请假记录不存在" });
  res.json({ message: "删除成功" });
});

module.exports = router;
