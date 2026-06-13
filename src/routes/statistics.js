const express = require("express");
const router = express.Router();
const db = require("../config/database");

router.get("/daily", (req, res) => {
  const { date, route_id } = req.query;
  let sql = `
    SELECT 
      dr.ride_date,
      dr.route_id,
      r.name as route_name,
      r.code as route_code,
      dr.shift,
      COUNT(ra.id) as total_students,
      SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_count,
      SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_count,
      SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_count,
      SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_count,
      SUM(CASE WHEN ra.status = 'extra' THEN 1 ELSE 0 END) as extra_count,
      SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_count,
      SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_count,
      SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_count,
      CASE 
        WHEN SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) > 0
        THEN ROUND(SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) * 100.0 / SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END), 2)
        ELSE 0 
      END as attendance_rate
    FROM daily_rides dr
    LEFT JOIN routes r ON dr.route_id = r.id
    LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
    WHERE 1=1
  `;
  let params = [];
  if (date) {
    sql += " AND dr.ride_date = ?";
    params.push(date);
  }
  if (route_id) {
    sql += " AND dr.route_id = ?";
    params.push(route_id);
  }
  sql += " GROUP BY dr.id ORDER BY dr.ride_date DESC, dr.route_id, dr.shift";
  const stats = db.prepare(sql).all(...params);
  res.json(stats);
});

router.get("/seatbelt/daily", (req, res) => {
  const { date, route_id } = req.query;
  let sql = `
    SELECT 
      dr.ride_date,
      dr.route_id,
      r.name as route_name,
      dr.shift,
      COUNT(sc.id) as total_checked,
      SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as buckled_count,
      SUM(CASE WHEN sc.is_buckled = 0 THEN 1 ELSE 0 END) as unbuckled_count,
      CASE 
        WHEN COUNT(sc.id) > 0
        THEN ROUND(SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) * 100.0 / COUNT(sc.id), 2)
        ELSE 0 
      END as seatbelt_rate
    FROM daily_rides dr
    LEFT JOIN routes r ON dr.route_id = r.id
    LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = dr.id
    WHERE sc.id IS NOT NULL
  `;
  let params = [];
  if (date) {
    sql += " AND dr.ride_date = ?";
    params.push(date);
  }
  if (route_id) {
    sql += " AND dr.route_id = ?";
    params.push(route_id);
  }
  sql += " GROUP BY dr.id ORDER BY dr.ride_date DESC, dr.route_id, dr.shift";
  const stats = db.prepare(sql).all(...params);
  res.json(stats);
});

router.get("/range", (req, res) => {
  const { start_date, end_date, route_id } = req.query;
  if (!start_date || !end_date) {
    return res.status(400).json({ error: "开始日期和结束日期必填" });
  }
  let sql = `
    SELECT 
      dr.ride_date,
      COUNT(DISTINCT dr.id) as ride_count,
      SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_total,
      SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_total,
      SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_total,
      SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_total,
      SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_total,
      SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_total,
      SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_total,
      CASE 
        WHEN SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) > 0
        THEN ROUND(SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) * 100.0 / SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END), 2)
        ELSE 0 
      END as avg_attendance_rate
    FROM daily_rides dr
    LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
    WHERE dr.ride_date >= ? AND dr.ride_date <= ?
  `;
  let params = [start_date, end_date];
  if (route_id) {
    sql += " AND dr.route_id = ?";
    params.push(route_id);
  }
  sql += " GROUP BY dr.ride_date ORDER BY dr.ride_date";
  const stats = db.prepare(sql).all(...params);
  res.json(stats);
});

router.get("/absent/list", (req, res) => {
  const { start_date, end_date, route_id, student_id } = req.query;
  let sql = `
    SELECT 
      ra.*,
      s.name as student_name,
      s.grade,
      s.class_no,
      st.name as station_name,
      r.name as route_name,
      r.code as route_code,
      dr.ride_date,
      dr.shift,
      p.name as parent_name,
      p.phone as parent_phone,
      p.relation as parent_relation,
      ra.temp_change_type,
      orig_st.name as original_station_name,
      trr.reason as temp_change_reason,
      CASE 
        WHEN EXISTS (
          SELECT 1 FROM leaves l 
          WHERE l.student_id = ra.student_id 
            AND l.leave_date = dr.ride_date 
            AND l.status = 'approved'
        ) THEN 1 ELSE 0 
      END as has_leave,
      CASE 
        WHEN ra.status = 'absent' AND NOT EXISTS (
          SELECT 1 FROM leaves l 
          WHERE l.student_id = ra.student_id 
            AND l.leave_date = dr.ride_date 
            AND l.status = 'approved'
        ) THEN 'unexcused'
        WHEN ra.status = 'temp_absent' THEN 'temp_absent'
        ELSE 'excused'
      END as absent_type
    FROM ride_attendances ra
    LEFT JOIN students s ON ra.student_id = s.id
    LEFT JOIN stations st ON ra.station_id = st.id
    LEFT JOIN routes r ON st.route_id = r.id
    LEFT JOIN daily_rides dr ON ra.daily_ride_id = dr.id
    LEFT JOIN parents p ON p.student_id = s.id AND p.is_primary = 1
    LEFT JOIN stations orig_st ON ra.original_station_id = orig_st.id
    LEFT JOIN temp_routing_requests trr ON ra.temp_request_id = trr.id
    WHERE ra.status IN ('absent', 'temp_absent')
  `;
  let params = [];
  if (start_date) {
    sql += " AND dr.ride_date >= ?";
    params.push(start_date);
  }
  if (end_date) {
    sql += " AND dr.ride_date <= ?";
    params.push(end_date);
  }
  if (route_id) {
    sql += " AND st.route_id = ?";
    params.push(route_id);
  }
  if (student_id) {
    sql += " AND ra.student_id = ?";
    params.push(student_id);
  }
  sql += " ORDER BY dr.ride_date DESC, r.name, st.sequence, s.name";
  const absents = db.prepare(sql).all(...params);
  res.json(absents);
});

router.get("/absent/daily-summary", (req, res) => {
  const { date, route_id } = req.query;
  let sql = `
    SELECT 
      dr.ride_date,
      dr.route_id,
      r.name as route_name,
      r.code as route_code,
      dr.shift,
      COUNT(ra.id) as total_students,
      SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_count,
      SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_count,
      SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_count,
      SUM(CASE 
        WHEN ra.status = 'absent' 
        AND NOT EXISTS (
          SELECT 1 FROM leaves l 
          WHERE l.student_id = ra.student_id 
            AND l.leave_date = dr.ride_date 
            AND l.status = 'approved'
        )
        THEN 1 ELSE 0 
      END) as unexcused_absent_count,
      SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_count,
      SUM(CASE 
        WHEN ra.status = 'absent' 
        AND EXISTS (
          SELECT 1 FROM leaves l 
          WHERE l.student_id = ra.student_id 
            AND l.leave_date = dr.ride_date 
            AND l.status = 'approved'
        )
        THEN 1 ELSE 0 
      END) as excused_absent_count,
      SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_count,
      SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_count
    FROM daily_rides dr
    LEFT JOIN routes r ON dr.route_id = r.id
    LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
    WHERE 1=1
  `;
  let params = [];
  if (date) {
    sql += " AND dr.ride_date = ?";
    params.push(date);
  }
  if (route_id) {
    sql += " AND dr.route_id = ?";
    params.push(route_id);
  }
  sql += " GROUP BY dr.id ORDER BY dr.ride_date DESC, dr.route_id, dr.shift";
  const stats = db.prepare(sql).all(...params);
  res.json(stats);
});

router.get("/absent/route-summary", (req, res) => {
  const { start_date, end_date } = req.query;
  let dateCondition = "";
  let params = [];
  if (start_date && end_date) {
    dateCondition = "WHERE dr.ride_date >= ? AND dr.ride_date <= ?";
    params.push(start_date, end_date);
  } else if (start_date) {
    dateCondition = "WHERE dr.ride_date >= ?";
    params.push(start_date);
  } else if (end_date) {
    dateCondition = "WHERE dr.ride_date <= ?";
    params.push(end_date);
  }

  const sql = `
    SELECT 
      r.id as route_id,
      r.name as route_name,
      r.code as route_code,
      COALESCE(ride_stats.total_rides, 0) as total_rides,
      COALESCE(ride_stats.should_ride_total, 0) as should_ride_total,
      COALESCE(ride_stats.actual_ride_total, 0) as actual_ride_total,
      COALESCE(ride_stats.leave_total, 0) as leave_total,
      COALESCE(ride_stats.unexcused_absent_total, 0) as unexcused_absent_total,
      COALESCE(ride_stats.excused_absent_total, 0) as excused_absent_total,
      COALESCE(ride_stats.temp_absent_total, 0) as temp_absent_total,
      COALESCE(ride_stats.temp_removed_total, 0) as temp_removed_total,
      COALESCE(ride_stats.temp_added_total, 0) as temp_added_total,
      CASE 
        WHEN COALESCE(ride_stats.should_ride_total, 0) > 0
        THEN ROUND(COALESCE(ride_stats.unexcused_absent_total, 0) * 100.0 / COALESCE(ride_stats.should_ride_total, 0), 2)
        ELSE 0 
      END as absent_rate,
      CASE 
        WHEN COALESCE(ride_stats.should_ride_total, 0) > 0
        THEN ROUND(COALESCE(ride_stats.actual_ride_total, 0) * 100.0 / COALESCE(ride_stats.should_ride_total, 0), 2)
        ELSE 0 
      END as attendance_rate
    FROM routes r
    LEFT JOIN (
      SELECT 
        dr.route_id,
        COUNT(DISTINCT dr.id) as total_rides,
        SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_total,
        SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_total,
        SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_total,
        SUM(CASE 
          WHEN ra.status = 'absent' 
          AND NOT EXISTS (
            SELECT 1 FROM leaves l 
            WHERE l.student_id = ra.student_id 
              AND l.leave_date = dr.ride_date 
              AND l.status = 'approved'
          )
          THEN 1 ELSE 0 
        END) as unexcused_absent_total,
        SUM(CASE 
          WHEN ra.status = 'absent' 
          AND EXISTS (
            SELECT 1 FROM leaves l 
            WHERE l.student_id = ra.student_id 
              AND l.leave_date = dr.ride_date 
              AND l.status = 'approved'
          )
          THEN 1 ELSE 0 
        END) as excused_absent_total,
        SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_total,
        SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_total,
        SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_total
      FROM daily_rides dr
      LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
      ${dateCondition}
      GROUP BY dr.route_id
    ) ride_stats ON ride_stats.route_id = r.id
    ORDER BY r.id
  `;
  const stats = db.prepare(sql).all(...params);
  res.json(stats);
});

router.get("/absent/details/:id", (req, res) => {
  const attendance = db
    .prepare(
      `
    SELECT 
      ra.*,
      s.name as student_name,
      s.gender,
      s.grade,
      s.class_no,
      st.name as station_name,
      st.address as station_address,
      r.name as route_name,
      r.code as route_code,
      dr.ride_date,
      dr.shift,
      dr.depart_time,
      dr.driver,
      dr.checker,
      p.name as parent_name,
      p.phone as parent_phone,
      p.relation as parent_relation,
      orig_st.name as original_station_name,
      trr.reason as temp_change_reason,
      l.reason_type as leave_reason_type,
      l.reason_detail as leave_reason_detail,
      l.submitted_by as leave_submitted_by,
      CASE 
        WHEN EXISTS (
          SELECT 1 FROM leaves l 
          WHERE l.student_id = ra.student_id 
            AND l.leave_date = dr.ride_date 
            AND l.status = 'approved'
        ) THEN 1 ELSE 0 
      END as has_approved_leave
    FROM ride_attendances ra
    LEFT JOIN students s ON ra.student_id = s.id
    LEFT JOIN stations st ON ra.station_id = st.id
    LEFT JOIN routes r ON st.route_id = r.id
    LEFT JOIN daily_rides dr ON ra.daily_ride_id = dr.id
    LEFT JOIN parents p ON p.student_id = s.id AND p.is_primary = 1
    LEFT JOIN stations orig_st ON ra.original_station_id = orig_st.id
    LEFT JOIN temp_routing_requests trr ON ra.temp_request_id = trr.id
    LEFT JOIN leaves l ON l.student_id = ra.student_id AND l.leave_date = dr.ride_date AND l.status = 'approved'
    WHERE ra.id = ? AND ra.status IN ('absent', 'temp_absent')
  `,
    )
    .get(req.params.id);

  if (!attendance) {
    return res.status(404).json({ error: "缺乘记录不存在" });
  }

  const allParents = db
    .prepare(
      "SELECT * FROM parents WHERE student_id = ? ORDER BY is_primary DESC, id",
    )
    .all(attendance.student_id);

  attendance.all_parents = allParents;

  const recentAttendance = db
    .prepare(
      `
    SELECT 
      ra.*,
      dr.ride_date,
      dr.shift,
      r.name as route_name
    FROM ride_attendances ra
    LEFT JOIN daily_rides dr ON ra.daily_ride_id = dr.id
    LEFT JOIN routes r ON dr.route_id = r.id
    WHERE ra.student_id = ? AND ra.status IN ('absent', 'temp_absent')
    ORDER BY dr.ride_date DESC, dr.shift
    LIMIT 10
  `,
    )
    .all(attendance.student_id);

  attendance.recent_absences = recentAttendance;

  res.json(attendance);
});

router.get("/route/summary", (req, res) => {
  const { start_date, end_date } = req.query;
  let dateCondition = "";
  let params = [];
  if (start_date && end_date) {
    dateCondition = "WHERE dr.ride_date >= ? AND dr.ride_date <= ?";
    params.push(start_date, end_date);
  } else if (start_date) {
    dateCondition = "WHERE dr.ride_date >= ?";
    params.push(start_date);
  } else if (end_date) {
    dateCondition = "WHERE dr.ride_date <= ?";
    params.push(end_date);
  }

  const sql = `
    SELECT 
      r.id as route_id,
      r.name as route_name,
      r.code as route_code,
      COALESCE(ride_stats.total_rides, 0) as total_rides,
      COALESCE(ride_stats.should_ride_total, 0) as should_ride_total,
      COALESCE(ride_stats.actual_ride_total, 0) as actual_ride_total,
      COALESCE(ride_stats.leave_total, 0) as leave_total,
      COALESCE(ride_stats.absent_total, 0) as absent_total,
      COALESCE(ride_stats.temp_removed_total, 0) as temp_removed_total,
      COALESCE(ride_stats.temp_added_total, 0) as temp_added_total,
      COALESCE(ride_stats.temp_absent_total, 0) as temp_absent_total,
      CASE 
        WHEN COALESCE(ride_stats.should_ride_total, 0) > 0
        THEN ROUND(COALESCE(ride_stats.actual_ride_total, 0) * 100.0 / COALESCE(ride_stats.should_ride_total, 0), 2)
        ELSE 0 
      END as avg_attendance_rate,
      COALESCE(seatbelt_stats.checked_total, 0) as seatbelt_checked_total,
      COALESCE(seatbelt_stats.buckled_total, 0) as seatbelt_buckled_total,
      CASE 
        WHEN COALESCE(seatbelt_stats.checked_total, 0) > 0
        THEN ROUND(COALESCE(seatbelt_stats.buckled_total, 0) * 100.0 / COALESCE(seatbelt_stats.checked_total, 0), 2)
        ELSE 0 
      END as seatbelt_rate
    FROM routes r
    LEFT JOIN (
      SELECT 
        dr.route_id,
        COUNT(DISTINCT dr.id) as total_rides,
        SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_total,
        SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_total,
        SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_total,
        SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_total,
        SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_total,
        SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_total,
        SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_total
      FROM daily_rides dr
      LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
      ${dateCondition}
      GROUP BY dr.route_id
    ) ride_stats ON ride_stats.route_id = r.id
    LEFT JOIN (
      SELECT 
        dr.route_id,
        COUNT(sc.id) as checked_total,
        SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as buckled_total
      FROM daily_rides dr
      LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = dr.id
      ${dateCondition}
      GROUP BY dr.route_id
    ) seatbelt_stats ON seatbelt_stats.route_id = r.id
    ORDER BY r.id
  `;
  const allParams = [...params, ...params];
  const stats = db.prepare(sql).all(...allParams);
  res.json(stats);
});

module.exports = router;
