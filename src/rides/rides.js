const express = require("express");
const router = express.Router();
const db = require("../config/database");

function generateDailyRide(ride_date, route_id, shift = "morning") {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(
        "SELECT * FROM daily_rides WHERE ride_date = ? AND route_id = ? AND shift = ?",
      )
      .get(ride_date, route_id, shift);
    if (existing) return existing;

    const rideInfo = db
      .prepare(
        "INSERT INTO daily_rides (ride_date, route_id, shift) VALUES (?, ?, ?)",
      )
      .run(ride_date, route_id, shift);
    const dailyRideId = rideInfo.lastInsertRowid;

    const students = db
      .prepare(
        `
      SELECT s.id as student_id, s.station_id, s.seat_number
      FROM students s
      JOIN stations st ON s.station_id = st.id
      WHERE st.route_id = ? AND s.status = 'active'
      ORDER BY st.sequence, s.id
    `,
      )
      .all(route_id);

    const leaves = db
      .prepare(
        "SELECT student_id FROM leaves WHERE leave_date = ? AND status = ?",
      )
      .all(ride_date, "approved");
    const leaveStudentIds = new Set(leaves.map((l) => l.student_id));

    const insertStmt = db.prepare(`
      INSERT INTO ride_attendances (daily_ride_id, student_id, station_id, seat_number, should_ride, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    students.forEach((stu) => {
      const isOnLeave = leaveStudentIds.has(stu.student_id);
      insertStmt.run(
        dailyRideId,
        stu.student_id,
        stu.station_id,
        stu.seat_number,
        isOnLeave ? 0 : 1,
        isOnLeave ? "leave" : "pending",
      );
    });

    return db
      .prepare("SELECT * FROM daily_rides WHERE id = ?")
      .get(dailyRideId);
  });
  return tx();
}

router.get("/", (req, res) => {
  const { ride_date, route_id, shift } = req.query;
  let sql = `
    SELECT dr.*, r.name as route_name, r.code as route_code,
      COUNT(ra.id) as total_students,
      SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_count,
      SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_count,
      SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_count,
      SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_count,
      COUNT(DISTINCT sc.id) as seatbelt_checks_count,
      SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) as seatbelt_unchecked_count,
      SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as seatbelt_buckled_count,
      SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) as seatbelt_unbuckled_count
    FROM daily_rides dr
    LEFT JOIN routes r ON dr.route_id = r.id
    LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
    LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = dr.id AND sc.student_id = ra.student_id AND ra.actual_ride = 1
    WHERE 1=1
  `;
  let params = [];
  if (ride_date) {
    sql += " AND dr.ride_date = ?";
    params.push(ride_date);
  }
  if (route_id) {
    sql += " AND dr.route_id = ?";
    params.push(route_id);
  }
  if (shift) {
    sql += " AND dr.shift = ?";
    params.push(shift);
  }
  sql += " GROUP BY dr.id ORDER BY dr.ride_date DESC, dr.route_id, dr.shift";
  const rides = db.prepare(sql).all(...params);
  res.json(rides);
});

router.post("/generate", (req, res) => {
  const { ride_date, route_id, shift } = req.body;
  if (!ride_date || !route_id) {
    return res.status(400).json({ error: "日期和线路ID必填" });
  }
  const ride = generateDailyRide(ride_date, route_id, shift || "morning");
  res.status(201).json(ride);
});

router.get("/:id", (req, res) => {
  const ride = db
    .prepare(
      `
    SELECT dr.*, r.name as route_name, r.code as route_code
    FROM daily_rides dr
    LEFT JOIN routes r ON dr.route_id = r.id
    WHERE dr.id = ?
  `,
    )
    .get(req.params.id);
  if (!ride) return res.status(404).json({ error: "趟次不存在" });

  const seatbeltStatus = db
    .prepare(
      `
    SELECT
      COUNT(DISTINCT ra.id) as total_riders,
      COUNT(DISTINCT sc.id) as seatbelt_checks_count,
      SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) as seatbelt_unchecked_count,
      SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as seatbelt_buckled_count,
      SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) as seatbelt_unbuckled_count,
      CASE
        WHEN COUNT(DISTINCT sc.id) = 0 THEN 'not_initialized'
        WHEN SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) > 0 THEN 'checking'
        WHEN SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) > 0 THEN 'has_unbuckled'
        ELSE 'ready'
      END as seatbelt_check_status
    FROM ride_attendances ra
    LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = ra.daily_ride_id AND sc.student_id = ra.student_id
    WHERE ra.daily_ride_id = ? AND ra.actual_ride = 1
  `,
    )
    .get(req.params.id);

  res.json({
    ...ride,
    ...seatbeltStatus,
    can_depart: seatbeltStatus.seatbelt_check_status === "ready",
  });
});

router.get("/:id/attendances", (req, res) => {
  const { status } = req.query;
  let sql = `
    SELECT ra.*, s.name as student_name, s.gender, s.grade, s.class_no,
      st.name as station_name, st.sequence as station_sequence
    FROM ride_attendances ra
    LEFT JOIN students s ON ra.student_id = s.id
    LEFT JOIN stations st ON ra.station_id = st.id
    WHERE ra.daily_ride_id = ?
  `;
  let params = [req.params.id];
  if (status) {
    sql += " AND ra.status = ?";
    params.push(status);
  }
  sql += " ORDER BY st.sequence, s.name";
  const attendances = db.prepare(sql).all(...params);
  res.json(attendances);
});

router.post("/:id/checkin", (req, res) => {
  const { student_id, actual_ride } = req.body;
  if (!student_id) {
    return res.status(400).json({ error: "学生ID必填" });
  }
  const ride = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(req.params.id);
  if (!ride) return res.status(404).json({ error: "趟次不存在" });
  if (ride.depart_time) {
    return res.status(400).json({ error: "该车次已发车，无法修改签到记录" });
  }
  const attendance = db
    .prepare(
      "SELECT * FROM ride_attendances WHERE daily_ride_id = ? AND student_id = ?",
    )
    .get(req.params.id, student_id);
  if (!attendance) {
    return res.status(404).json({ error: "该学生不在本趟车次名单中" });
  }
  const isRide = actual_ride !== false ? 1 : 0;
  let status = attendance.status;
  if (attendance.should_ride === 0) {
    status = isRide ? "extra" : "leave";
  } else {
    status = isRide ? "normal" : "absent";
  }
  db.prepare(
    `
    UPDATE ride_attendances
    SET actual_ride = ?, status = ?, check_in_time = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(isRide, status, attendance.id);

  const updated = db
    .prepare(
      `
    SELECT ra.*, s.name as student_name
    FROM ride_attendances ra
    LEFT JOIN students s ON ra.student_id = s.id
    WHERE ra.id = ?
  `,
    )
    .get(attendance.id);
  res.json(updated);
});

router.post("/:id/batch-checkin", (req, res) => {
  const { attendances } = req.body;
  if (!Array.isArray(attendances)) {
    return res.status(400).json({ error: "参数格式错误" });
  }
  const ride = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(req.params.id);
  if (!ride) return res.status(404).json({ error: "趟次不存在" });
  if (ride.depart_time) {
    return res.status(400).json({ error: "该车次已发车，无法修改签到记录" });
  }
  const tx = db.transaction(() => {
    const results = [];
    attendances.forEach((item) => {
      const att = db
        .prepare(
          "SELECT * FROM ride_attendances WHERE daily_ride_id = ? AND student_id = ?",
        )
        .get(req.params.id, item.student_id);
      if (att) {
        const isRide = item.actual_ride !== false ? 1 : 0;
        let status = att.status;
        if (att.should_ride === 0) {
          status = isRide ? "extra" : "leave";
        } else {
          status = isRide ? "normal" : "absent";
        }
        db.prepare(
          `
          UPDATE ride_attendances
          SET actual_ride = ?, status = ?, check_in_time = datetime('now', 'localtime')
          WHERE id = ?
        `,
        ).run(isRide, status, att.id);
        results.push({ student_id: item.student_id, success: true });
      } else {
        results.push({
          student_id: item.student_id,
          success: false,
          error: "不在名单中",
        });
      }
    });
    return results;
  });
  const results = tx();
  res.json({ results });
});

router.put("/:id/status", (req, res) => {
  const { status, driver, checker } = req.body;
  const ride = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(req.params.id);
  if (!ride) return res.status(404).json({ error: "趟次不存在" });

  if (status === "departed" && !ride.depart_time) {
    const checkResult = db
      .prepare(
        `
      SELECT
        COUNT(DISTINCT ra.id) as total_riders,
        COUNT(DISTINCT sc.id) as total_checks,
        SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) as unchecked_count,
        SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) as unbuckled_count
      FROM ride_attendances ra
      LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = ra.daily_ride_id AND sc.student_id = ra.student_id
      WHERE ra.daily_ride_id = ? AND ra.actual_ride = 1
    `,
      )
      .get(req.params.id);

    if (checkResult.total_checks === 0) {
      return res.status(400).json({
        error: "发车前请先初始化安全带点检",
        details: {
          total_riders: checkResult.total_riders,
          unchecked_count: checkResult.total_riders,
          unbuckled_count: 0,
        },
      });
    }

    if (checkResult.unchecked_count > 0) {
      return res.status(400).json({
        error: `还有 ${checkResult.unchecked_count} 个座位未点检，请完成全部点检后再发车`,
        details: {
          total_riders: checkResult.total_riders,
          unchecked_count: checkResult.unchecked_count,
          unbuckled_count: checkResult.unbuckled_count,
        },
      });
    }

    if (checkResult.unbuckled_count > 0) {
      return res.status(400).json({
        error: `还有 ${checkResult.unbuckled_count} 名学生未系安全带，请确认所有学生系好安全带后再发车`,
        details: {
          total_riders: checkResult.total_riders,
          unchecked_count: checkResult.unchecked_count,
          unbuckled_count: checkResult.unbuckled_count,
        },
      });
    }

    const departTime = db.prepare("SELECT datetime('now', 'localtime')").get()[
      "datetime('now', 'localtime')"
    ];
    db.prepare(
      "UPDATE daily_rides SET status = ?, driver = ?, checker = ?, depart_time = ? WHERE id = ?",
    ).run(
      status || ride.status,
      driver !== undefined ? driver : ride.driver,
      checker !== undefined ? checker : ride.checker,
      departTime,
      req.params.id,
    );
  } else {
    db.prepare(
      "UPDATE daily_rides SET status = ?, driver = ?, checker = ?, depart_time = ? WHERE id = ?",
    ).run(
      status || ride.status,
      driver !== undefined ? driver : ride.driver,
      checker !== undefined ? checker : ride.checker,
      ride.depart_time,
      req.params.id,
    );
  }

  const updated = db
    .prepare("SELECT * FROM daily_rides WHERE id = ?")
    .get(req.params.id);
  res.json(updated);
});

module.exports = router;
