const express = require("express");
const router = express.Router();
const db = require("../config/database");
const {
  getDailyRideStats,
  getSeatbeltDailyStats,
  getRangeStats,
  getRouteSummaryStats,
} = require("../utils/rideStats");

router.get("/daily", (req, res) => {
  const { date, route_id } = req.query;
  const stats = getDailyRideStats(
    { date, route_id },
    { includeExtra: true },
  );
  res.json(stats);
});

router.get("/seatbelt/daily", (req, res) => {
  const { date, route_id } = req.query;
  const stats = getSeatbeltDailyStats({ date, route_id });
  res.json(stats);
});

router.get("/range", (req, res) => {
  const { start_date, end_date, route_id } = req.query;
  if (!start_date || !end_date) {
    return res.status(400).json({ error: "开始日期和结束日期必填" });
  }
  const stats = getRangeStats({ start_date, end_date, route_id });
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
  const stats = getDailyRideStats(
    { date, route_id },
    { includeAbsentDetail: true },
  );
  res.json(stats);
});

router.get("/absent/route-summary", (req, res) => {
  const { start_date, end_date } = req.query;
  const stats = getRouteSummaryStats(
    { start_date, end_date },
    { includeAbsentDetail: true },
  );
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
  const stats = getRouteSummaryStats(
    { start_date, end_date },
    { includeSeatbelt: true },
  );
  res.json(stats);
});

module.exports = router;
