const express = require("express");
const router = express.Router();
const db = require("../config/database");

router.get("/daily-ride/:dailyRideId", (req, res) => {
  const checks = db
    .prepare(
      `
    SELECT sc.*, s.name as student_name, s.grade, s.class_no
    FROM seatbelt_checks sc
    LEFT JOIN students s ON sc.student_id = s.id
    WHERE sc.daily_ride_id = ?
    ORDER BY sc.seat_number
  `,
    )
    .all(req.params.dailyRideId);
  res.json(checks);
});

router.get("/daily-ride/:dailyRideId/status", (req, res) => {
  const ride = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(req.params.dailyRideId);
  if (!ride) return res.status(404).json({ error: "趟次不存在" });

  const status = db
    .prepare(
      `
    SELECT
      COUNT(DISTINCT ra.id) as total_riders,
      COUNT(DISTINCT sc.id) as total_checks,
      SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) as unchecked_count,
      SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as buckled_count,
      SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) as unbuckled_count,
      CASE
        WHEN COUNT(DISTINCT sc.id) = 0 THEN 'not_initialized'
        WHEN SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) > 0 THEN 'checking'
        WHEN SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) > 0 THEN 'has_unbuckled'
        ELSE 'ready'
      END as check_status
    FROM ride_attendances ra
    LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = ra.daily_ride_id AND sc.student_id = ra.student_id
    WHERE ra.daily_ride_id = ? AND ra.actual_ride = 1
  `,
    )
    .get(req.params.dailyRideId);

  res.json({
    ...status,
    can_depart: status.check_status === "ready",
    ride_status: ride.status,
    depart_time: ride.depart_time,
  });
});

router.post("/daily-ride/:dailyRideId/init", (req, res) => {
  const dailyRideId = req.params.dailyRideId;
  const ride = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(dailyRideId);
  if (!ride) return res.status(404).json({ error: "趟次不存在" });

  if (ride.depart_time) {
    return res
      .status(400)
      .json({ error: "该车次已发车，无法重新初始化安全带点检" });
  }

  const existing = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM seatbelt_checks WHERE daily_ride_id = ?",
    )
    .get(dailyRideId);
  if (existing.cnt > 0) {
    return res.status(400).json({ error: "该趟次已初始化安全带点检" });
  }

  const attendances = db
    .prepare(
      `
    SELECT ra.student_id, ra.seat_number, s.name
    FROM ride_attendances ra
    LEFT JOIN students s ON ra.student_id = s.id
    WHERE ra.daily_ride_id = ? AND ra.actual_ride = 1
    ORDER BY ra.seat_number, ra.station_id
  `,
    )
    .all(dailyRideId);

  const insertStmt = db.prepare(`
    INSERT INTO seatbelt_checks (daily_ride_id, seat_number, student_id, is_buckled)
    VALUES (?, ?, ?, 0)
  `);

  const tx = db.transaction(() => {
    attendances.forEach((att, idx) => {
      const seatNum = att.seat_number || idx + 1;
      insertStmt.run(dailyRideId, seatNum, att.student_id);
    });
  });
  tx();

  const checks = db
    .prepare(
      `
    SELECT sc.*, s.name as student_name
    FROM seatbelt_checks sc
    LEFT JOIN students s ON sc.student_id = s.id
    WHERE sc.daily_ride_id = ?
    ORDER BY sc.seat_number
  `,
    )
    .all(dailyRideId);

  res.status(201).json(checks);
});

router.put("/:id", (req, res) => {
  const { is_buckled, checker, remark } = req.body;
  const check = db
    .prepare("SELECT * FROM seatbelt_checks WHERE id = ?")
    .get(req.params.id);
  if (!check) return res.status(404).json({ error: "点检记录不存在" });

  const ride = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(check.daily_ride_id);
  if (ride && ride.depart_time) {
    return res
      .status(400)
      .json({ error: "该车次已发车，无法修改安全带点检记录" });
  }

  db.prepare(
    `
    UPDATE seatbelt_checks
    SET is_buckled = ?, check_time = datetime('now', 'localtime'), checker = ?, remark = ?
    WHERE id = ?
  `,
  ).run(
    is_buckled ? 1 : 0,
    checker || check.checker,
    remark !== undefined ? remark : check.remark,
    req.params.id,
  );

  const updated = db
    .prepare(
      `
    SELECT sc.*, s.name as student_name
    FROM seatbelt_checks sc
    LEFT JOIN students s ON sc.student_id = s.id
    WHERE sc.id = ?
  `,
    )
    .get(req.params.id);

  res.json(updated);
});

router.post("/daily-ride/:dailyRideId/batch-update", (req, res) => {
  const { checks, checker } = req.body;
  if (!Array.isArray(checks)) {
    return res.status(400).json({ error: "参数格式错误" });
  }

  const ride = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(req.params.dailyRideId);
  if (ride && ride.depart_time) {
    return res
      .status(400)
      .json({ error: "该车次已发车，无法修改安全带点检记录" });
  }

  const tx = db.transaction(() => {
    const results = [];
    checks.forEach((item) => {
      const check = db
        .prepare(
          "SELECT * FROM seatbelt_checks WHERE daily_ride_id = ? AND seat_number = ?",
        )
        .get(req.params.dailyRideId, item.seat_number);
      if (check) {
        db.prepare(
          `
          UPDATE seatbelt_checks
          SET is_buckled = ?, check_time = datetime('now', 'localtime'), checker = ?, remark = ?
          WHERE id = ?
        `,
        ).run(
          item.is_buckled ? 1 : 0,
          checker || check.checker,
          item.remark || check.remark,
          check.id,
        );
        results.push({ seat_number: item.seat_number, success: true });
      } else {
        results.push({
          seat_number: item.seat_number,
          success: false,
          error: "记录不存在",
        });
      }
    });
    return results;
  });

  const results = tx();
  res.json({ results });
});

module.exports = router;
