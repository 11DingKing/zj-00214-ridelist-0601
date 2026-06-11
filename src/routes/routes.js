const express = require('express');
const router = express.Router();
const db = require('../config/database');

router.get('/', (req, res) => {
  const routes = db.prepare(`
    SELECT r.*,
      (SELECT COUNT(*) FROM stations s WHERE s.route_id = r.id) as station_count,
      (SELECT COUNT(*) FROM students st
        JOIN stations s ON st.station_id = s.id
        WHERE s.route_id = r.id AND st.status = 'active') as student_count
    FROM routes r
    ORDER BY r.id
  `).all();
  res.json(routes);
});

router.get('/:id', (req, res) => {
  const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(req.params.id);
  if (!route) return res.status(404).json({ error: '线路不存在' });
  const stations = db.prepare('SELECT * FROM stations WHERE route_id = ? ORDER BY sequence').all(req.params.id);
  route.stations = stations;
  res.json(route);
});

router.post('/', (req, res) => {
  const { name, code, description } = req.body;
  if (!name || !code) return res.status(400).json({ error: '线路名称和编号必填' });
  const info = db.prepare('INSERT INTO routes (name, code, description) VALUES (?, ?, ?)').run(name, code, description || '');
  const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(route);
});

router.put('/:id', (req, res) => {
  const { name, code, description } = req.body;
  const existing = db.prepare('SELECT * FROM routes WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: '线路不存在' });
  db.prepare('UPDATE routes SET name = ?, code = ?, description = ? WHERE id = ?').run(
    name || existing.name, code || existing.code, description !== undefined ? description : existing.description, req.params.id
  );
  const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(req.params.id);
  res.json(route);
});

router.delete('/:id', (req, res) => {
  const info = db.prepare('DELETE FROM routes WHERE id = ?').run(req.params.id);
  if (info.changes === 0) return res.status(404).json({ error: '线路不存在' });
  res.json({ message: '删除成功' });
});

module.exports = router;
