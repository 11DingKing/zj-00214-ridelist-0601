const express = require("express");
const router = express.Router();
const db = require("../config/database");

router.get("/", (req, res) => {
  const { station_id, route_id, status } = req.query;
  let sql = `
    SELECT s.*, st.name as station_name, st.route_id, r.name as route_name
    FROM students s
    LEFT JOIN stations st ON s.station_id = st.id
    LEFT JOIN routes r ON st.route_id = r.id
    WHERE 1=1
  `;
  let params = [];
  if (station_id) {
    sql += " AND s.station_id = ?";
    params.push(station_id);
  }
  if (route_id) {
    sql += " AND st.route_id = ?";
    params.push(route_id);
  }
  if (status) {
    sql += " AND s.status = ?";
    params.push(status);
  }
  sql += " ORDER BY s.id";
  const students = db.prepare(sql).all(...params);
  res.json(students);
});

router.get("/:id", (req, res) => {
  const student = db
    .prepare(
      `
    SELECT s.*, st.name as station_name, st.route_id, r.name as route_name
    FROM students s
    LEFT JOIN stations st ON s.station_id = st.id
    LEFT JOIN routes r ON st.route_id = r.id
    WHERE s.id = ?
  `,
    )
    .get(req.params.id);
  if (!student) return res.status(404).json({ error: "学生不存在" });
  const parents = db
    .prepare(
      "SELECT * FROM parents WHERE student_id = ? ORDER BY is_primary DESC, id",
    )
    .all(req.params.id);
  student.parents = parents;
  res.json(student);
});

router.post("/", (req, res) => {
  const { name, gender, grade, class_no, station_id, seat_number } = req.body;
  if (!name || !station_id) {
    return res.status(400).json({ error: "学生姓名和站点必填" });
  }
  const info = db
    .prepare(
      "INSERT INTO students (name, gender, grade, class_no, station_id, seat_number) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(
      name,
      gender || "",
      grade || "",
      class_no || "",
      station_id,
      seat_number || null,
    );
  const student = db
    .prepare("SELECT * FROM students WHERE id = ?")
    .get(info.lastInsertRowid);
  res.status(201).json(student);
});

router.put("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM students WHERE id = ?")
    .get(req.params.id);
  if (!existing) return res.status(404).json({ error: "学生不存在" });
  const { name, gender, grade, class_no, station_id, seat_number, status } =
    req.body;
  db.prepare(
    `
    UPDATE students SET name = ?, gender = ?, grade = ?, class_no = ?, station_id = ?, seat_number = ?, status = ?
    WHERE id = ?
  `,
  ).run(
    name || existing.name,
    gender !== undefined ? gender : existing.gender,
    grade !== undefined ? grade : existing.grade,
    class_no !== undefined ? class_no : existing.class_no,
    station_id || existing.station_id,
    seat_number !== undefined ? seat_number : existing.seat_number,
    status || existing.status,
    req.params.id,
  );
  const student = db
    .prepare("SELECT * FROM students WHERE id = ?")
    .get(req.params.id);
  res.json(student);
});

router.delete("/:id", (req, res) => {
  const info = db
    .prepare("DELETE FROM students WHERE id = ?")
    .run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: "学生不存在" });
  res.json({ message: "删除成功" });
});

module.exports = router;
