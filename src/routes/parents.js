const express = require("express");
const router = express.Router();
const db = require("../config/database");

router.get("/", (req, res) => {
  const { student_id } = req.query;
  let sql = "SELECT * FROM parents";
  let params = [];
  if (student_id) {
    sql += " WHERE student_id = ?";
    params.push(student_id);
  }
  sql += " ORDER BY student_id, is_primary DESC, id";
  const parents = db.prepare(sql).all(...params);
  res.json(parents);
});

router.get("/:id", (req, res) => {
  const parent = db
    .prepare("SELECT * FROM parents WHERE id = ?")
    .get(req.params.id);
  if (!parent) return res.status(404).json({ error: "家长不存在" });
  res.json(parent);
});

router.post("/", (req, res) => {
  const { name, phone, relation, student_id, is_primary } = req.body;
  if (!name || !phone || !student_id) {
    return res.status(400).json({ error: "姓名、电话、学生ID必填" });
  }
  const info = db
    .prepare(
      "INSERT INTO parents (name, phone, relation, student_id, is_primary) VALUES (?, ?, ?, ?, ?)",
    )
    .run(name, phone, relation || "", student_id, is_primary ? 1 : 0);
  const parent = db
    .prepare("SELECT * FROM parents WHERE id = ?")
    .get(info.lastInsertRowid);
  res.status(201).json(parent);
});

router.put("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM parents WHERE id = ?")
    .get(req.params.id);
  if (!existing) return res.status(404).json({ error: "家长不存在" });
  const { name, phone, relation, is_primary } = req.body;
  db.prepare(
    "UPDATE parents SET name = ?, phone = ?, relation = ?, is_primary = ? WHERE id = ?",
  ).run(
    name || existing.name,
    phone || existing.phone,
    relation !== undefined ? relation : existing.relation,
    is_primary !== undefined ? (is_primary ? 1 : 0) : existing.is_primary,
    req.params.id,
  );
  const parent = db
    .prepare("SELECT * FROM parents WHERE id = ?")
    .get(req.params.id);
  res.json(parent);
});

router.delete("/:id", (req, res) => {
  const info = db
    .prepare("DELETE FROM parents WHERE id = ?")
    .run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: "家长不存在" });
  res.json({ message: "删除成功" });
});

module.exports = router;
