const db = require("../config/database");

const ATTENDANCE_FIELDS = {
  total_students: "COUNT(ra.id) as total_students",
  should_ride_count:
    "SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_count",
  actual_ride_count:
    "SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_count",
  leave_count:
    "SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_count",
  absent_count:
    "SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_count",
  extra_count:
    "SUM(CASE WHEN ra.status = 'extra' THEN 1 ELSE 0 END) as extra_count",
  temp_removed_count:
    "SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_count",
  temp_added_count:
    "SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_count",
  temp_absent_count:
    "SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_count",
};

const ABSENT_DETAIL_FIELDS = {
  unexcused_absent_count: `SUM(CASE 
    WHEN ra.status = 'absent' 
    AND NOT EXISTS (
      SELECT 1 FROM leaves l 
      WHERE l.student_id = ra.student_id 
        AND l.leave_date = dr.ride_date 
        AND l.status = 'approved'
    )
    THEN 1 ELSE 0 
  END) as unexcused_absent_count`,
  excused_absent_count: `SUM(CASE 
    WHEN ra.status = 'absent' 
    AND EXISTS (
      SELECT 1 FROM leaves l 
      WHERE l.student_id = ra.student_id 
        AND l.leave_date = dr.ride_date 
        AND l.status = 'approved'
    )
    THEN 1 ELSE 0 
  END) as excused_absent_count`,
};

const SEATBELT_FIELDS = {
  total_checked: "COUNT(sc.id) as total_checked",
  buckled_count:
    "SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as buckled_count",
  unbuckled_count:
    "SUM(CASE WHEN sc.is_buckled = 0 THEN 1 ELSE 0 END) as unbuckled_count",
};

const RIDE_BASE_JOIN = `
  FROM daily_rides dr
  LEFT JOIN routes r ON dr.route_id = r.id
  LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
`;

const SEATBELT_JOIN = `
  FROM daily_rides dr
  LEFT JOIN routes r ON dr.route_id = r.id
  LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = dr.id
`;

function calculateRate(numerator, denominator, precision = 2) {
  if (!denominator || denominator === 0) return 0;
  return Number(((numerator * 100.0) / denominator).toFixed(precision));
}

function hasApprovedLeave(studentId, rideDate) {
  const result = db
    .prepare(
      "SELECT 1 FROM leaves WHERE student_id = ? AND leave_date = ? AND status = 'approved'",
    )
    .get(studentId, rideDate);
  return !!result;
}

function buildWhereClause(filters) {
  const conditions = [];
  const params = [];

  if (filters.date) {
    conditions.push("dr.ride_date = ?");
    params.push(filters.date);
  }
  if (filters.start_date && !filters.date) {
    conditions.push("dr.ride_date >= ?");
    params.push(filters.start_date);
  }
  if (filters.end_date && !filters.date) {
    conditions.push("dr.ride_date <= ?");
    params.push(filters.end_date);
  }
  if (filters.route_id) {
    conditions.push("dr.route_id = ?");
    params.push(filters.route_id);
  }
  if (filters.shift) {
    conditions.push("dr.shift = ?");
    params.push(filters.shift);
  }

  const whereSql =
    conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";
  return { whereSql, params };
}

function selectFields(fields, fieldMap) {
  return fields.map((f) => fieldMap[f]).join(", ");
}

function getDailyRideStats(filters, options = {}) {
  const { includeAbsentDetail = false, includeSeatbelt = false } = options;

  let selectedFields = [
    "dr.ride_date",
    "dr.route_id",
    "r.name as route_name",
    "r.code as route_code",
    "dr.shift",
  ];

  const attendanceFieldKeys = [
    "total_students",
    "should_ride_count",
    "actual_ride_count",
    "leave_count",
    "absent_count",
    "temp_removed_count",
    "temp_added_count",
    "temp_absent_count",
  ];

  if (options.includeExtra) {
    attendanceFieldKeys.push("extra_count");
  }

  selectedFields.push(selectFields(attendanceFieldKeys, ATTENDANCE_FIELDS));

  if (includeAbsentDetail) {
    selectedFields.push(
      selectFields(
        ["unexcused_absent_count", "excused_absent_count"],
        ABSENT_DETAIL_FIELDS,
      ),
    );
  }

  const { whereSql, params } = buildWhereClause(filters);

  const sql = `
    SELECT 
      ${selectedFields.join(", ")}
    ${RIDE_BASE_JOIN}
    ${whereSql}
    GROUP BY dr.id
    ORDER BY dr.ride_date DESC, dr.route_id, dr.shift
  `;

  const results = db.prepare(sql).all(...params);

  return results.map((row) => ({
    ...row,
    attendance_rate: calculateRate(
      row.actual_ride_count,
      row.should_ride_count,
    ),
  }));
}

function getSeatbeltDailyStats(filters) {
  const selectedFields = [
    "dr.ride_date",
    "dr.route_id",
    "r.name as route_name",
    "dr.shift",
    selectFields(["total_checked", "buckled_count", "unbuckled_count"], SEATBELT_FIELDS),
  ];

  const { whereSql, params } = buildWhereClause(filters);

  const sql = `
    SELECT 
      ${selectedFields.join(", ")}
    ${SEATBELT_JOIN}
    WHERE sc.id IS NOT NULL
    ${whereSql ? "AND " + whereSql.replace("WHERE ", "") : ""}
    GROUP BY dr.id
    ORDER BY dr.ride_date DESC, dr.route_id, dr.shift
  `;

  const results = db.prepare(sql).all(...params);

  return results.map((row) => ({
    ...row,
    seatbelt_rate: calculateRate(row.buckled_count, row.total_checked),
  }));
}

function getRangeStats(filters) {
  const selectedFields = [
    "dr.ride_date",
    "COUNT(DISTINCT dr.id) as ride_count",
    "SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_total",
    "SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_total",
    "SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_total",
    "SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_total",
    "SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_total",
    "SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_total",
    "SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_total",
  ];

  const { whereSql, params } = buildWhereClause(filters);

  const sql = `
    SELECT 
      ${selectedFields.join(", ")}
    ${RIDE_BASE_JOIN}
    ${whereSql}
    GROUP BY dr.ride_date
    ORDER BY dr.ride_date
  `;

  const results = db.prepare(sql).all(...params);

  return results.map((row) => ({
    ...row,
    avg_attendance_rate: calculateRate(
      row.actual_ride_total,
      row.should_ride_total,
    ),
  }));
}

function getRouteSummaryStats(filters, options = {}) {
  const { includeAbsentDetail = false, includeSeatbelt = false } = options;

  const { whereSql, params } = buildWhereClause(filters);

  const rideStatsFields = [
    "dr.route_id",
    "COUNT(DISTINCT dr.id) as total_rides",
    "SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_total",
    "SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_total",
    "SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_total",
  ];

  if (includeAbsentDetail) {
    rideStatsFields.push(
      `SUM(CASE 
        WHEN ra.status = 'absent' 
        AND NOT EXISTS (
          SELECT 1 FROM leaves l 
          WHERE l.student_id = ra.student_id 
            AND l.leave_date = dr.ride_date 
            AND l.status = 'approved'
        )
        THEN 1 ELSE 0 
      END) as unexcused_absent_total`,
      `SUM(CASE 
        WHEN ra.status = 'absent' 
        AND EXISTS (
          SELECT 1 FROM leaves l 
          WHERE l.student_id = ra.student_id 
            AND l.leave_date = dr.ride_date 
            AND l.status = 'approved'
        )
        THEN 1 ELSE 0 
      END) as excused_absent_total`,
    );
  } else {
    rideStatsFields.push(
      "SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_total",
    );
  }

  rideStatsFields.push(
    "SUM(CASE WHEN ra.temp_change_type = 'removed' THEN 1 ELSE 0 END) as temp_removed_total",
    "SUM(CASE WHEN ra.temp_change_type = 'added' AND ra.actual_ride = 1 THEN 1 ELSE 0 END) as temp_added_total",
    "SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_total",
  );

  const rideStatsSql = `
    SELECT 
      ${rideStatsFields.join(", ")}
    ${RIDE_BASE_JOIN}
    ${whereSql}
    GROUP BY dr.route_id
  `;

  let seatbeltJoinSql = "";
  let allParams = [...params];

  if (includeSeatbelt) {
    seatbeltJoinSql = `
      LEFT JOIN (
        SELECT 
          dr.route_id,
          COUNT(sc.id) as checked_total,
          SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as buckled_total
        ${SEATBELT_JOIN}
        ${whereSql}
        GROUP BY dr.route_id
      ) seatbelt_stats ON seatbelt_stats.route_id = r.id
    `;
    allParams = [...params, ...params];
  }

  const absentRateField = includeAbsentDetail
    ? "unexcused_absent_total"
    : "absent_total";

  const sql = `
    SELECT 
      r.id as route_id,
      r.name as route_name,
      r.code as route_code,
      COALESCE(ride_stats.total_rides, 0) as total_rides,
      COALESCE(ride_stats.should_ride_total, 0) as should_ride_total,
      COALESCE(ride_stats.actual_ride_total, 0) as actual_ride_total,
      COALESCE(ride_stats.leave_total, 0) as leave_total,
      ${includeAbsentDetail ? `
        COALESCE(ride_stats.unexcused_absent_total, 0) as unexcused_absent_total,
        COALESCE(ride_stats.excused_absent_total, 0) as excused_absent_total,
      ` : `
        COALESCE(ride_stats.absent_total, 0) as absent_total,
      `}
      COALESCE(ride_stats.temp_absent_total, 0) as temp_absent_total,
      COALESCE(ride_stats.temp_removed_total, 0) as temp_removed_total,
      COALESCE(ride_stats.temp_added_total, 0) as temp_added_total,
      CASE 
        WHEN COALESCE(ride_stats.should_ride_total, 0) > 0
        THEN ROUND(COALESCE(ride_stats.${absentRateField}, 0) * 100.0 / COALESCE(ride_stats.should_ride_total, 0), 2)
        ELSE 0 
      END as absent_rate,
      CASE 
        WHEN COALESCE(ride_stats.should_ride_total, 0) > 0
        THEN ROUND(COALESCE(ride_stats.actual_ride_total, 0) * 100.0 / COALESCE(ride_stats.should_ride_total, 0), 2)
        ELSE 0 
      END as attendance_rate
      ${includeSeatbelt ? `
        ,COALESCE(seatbelt_stats.checked_total, 0) as seatbelt_checked_total,
        COALESCE(seatbelt_stats.buckled_total, 0) as seatbelt_buckled_total,
        CASE 
          WHEN COALESCE(seatbelt_stats.checked_total, 0) > 0
          THEN ROUND(COALESCE(seatbelt_stats.buckled_total, 0) * 100.0 / COALESCE(seatbelt_stats.checked_total, 0), 2)
          ELSE 0 
        END as seatbelt_rate
      ` : ""}
    FROM routes r
    LEFT JOIN (
      ${rideStatsSql}
    ) ride_stats ON ride_stats.route_id = r.id
    ${seatbeltJoinSql}
    ORDER BY r.id
  `;

  return db.prepare(sql).all(...allParams);
}

function getRideListStats(filters) {
  const selectedFields = [
    "dr.*",
    "r.name as route_name",
    "r.code as route_code",
    selectFields(
      [
        "total_students",
        "should_ride_count",
        "actual_ride_count",
        "leave_count",
        "absent_count",
        "temp_removed_count",
      ],
      ATTENDANCE_FIELDS,
    ),
    "SUM(CASE WHEN ra.temp_change_type = 'added' THEN 1 ELSE 0 END) as temp_added_count",
    "COUNT(DISTINCT sc.id) as seatbelt_checks_count",
    "SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) as seatbelt_unchecked_count",
    "SUM(CASE WHEN sc.is_buckled = 1 THEN 1 ELSE 0 END) as seatbelt_buckled_count",
    "SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) as seatbelt_unbuckled_count",
  ];

  const { whereSql, params } = buildWhereClause(filters);

  const sql = `
    SELECT 
      ${selectedFields.join(", ")}
    FROM daily_rides dr
    LEFT JOIN routes r ON dr.route_id = r.id
    LEFT JOIN ride_attendances ra ON ra.daily_ride_id = dr.id
    LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = dr.id AND sc.student_id = ra.student_id AND ra.actual_ride = 1
    ${whereSql}
    GROUP BY dr.id
    ORDER BY dr.ride_date DESC, dr.route_id, dr.shift
  `;

  return db.prepare(sql).all(...params);
}

function getSeatbeltStatusForRide(dailyRideId) {
  const sql = `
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
  `;

  return db.prepare(sql).get(dailyRideId);
}

function getDepartCheckResult(dailyRideId) {
  const sql = `
    SELECT
      COUNT(DISTINCT ra.id) as total_riders,
      COUNT(DISTINCT sc.id) as total_checks,
      SUM(CASE WHEN sc.check_time IS NULL THEN 1 ELSE 0 END) as unchecked_count,
      SUM(CASE WHEN sc.is_buckled = 0 AND sc.check_time IS NOT NULL THEN 1 ELSE 0 END) as unbuckled_count
    FROM ride_attendances ra
    LEFT JOIN seatbelt_checks sc ON sc.daily_ride_id = ra.daily_ride_id AND sc.student_id = ra.student_id
    WHERE ra.daily_ride_id = ? AND ra.actual_ride = 1
  `;

  return db.prepare(sql).get(dailyRideId);
}

function getRideSummary(dailyRideId) {
  const sql = `
    SELECT
      COUNT(ra.id) as total_students,
      SUM(CASE WHEN ra.should_ride = 1 THEN 1 ELSE 0 END) as should_ride_count,
      SUM(CASE WHEN ra.actual_ride = 1 THEN 1 ELSE 0 END) as actual_ride_count,
      SUM(CASE WHEN ra.status = 'leave' THEN 1 ELSE 0 END) as leave_count,
      SUM(CASE WHEN ra.status = 'absent' THEN 1 ELSE 0 END) as absent_count,
      SUM(CASE WHEN ra.status = 'temp_absent' THEN 1 ELSE 0 END) as temp_absent_count
    FROM ride_attendances ra
    WHERE ra.daily_ride_id = ?
  `;

  return db.prepare(sql).get(dailyRideId);
}

function getAbsentStudentsForRide(dailyRideId) {
  const sql = `
    SELECT 
      ra.*,
      s.name as student_name,
      s.grade,
      s.class_no,
      st.name as station_name,
      p.name as parent_name,
      p.phone as parent_phone,
      p.relation as parent_relation
    FROM ride_attendances ra
    LEFT JOIN students s ON ra.student_id = s.id
    LEFT JOIN stations st ON ra.station_id = st.id
    LEFT JOIN parents p ON p.student_id = s.id AND p.is_primary = 1
    WHERE ra.daily_ride_id = ? AND ra.status IN ('absent', 'temp_absent')
    ORDER BY st.sequence, s.name
  `;

  return db.prepare(sql).all(dailyRideId);
}

module.exports = {
  ATTENDANCE_FIELDS,
  ABSENT_DETAIL_FIELDS,
  SEATBELT_FIELDS,
  RIDE_BASE_JOIN,
  SEATBELT_JOIN,
  calculateRate,
  hasApprovedLeave,
  buildWhereClause,
  selectFields,
  getDailyRideStats,
  getSeatbeltDailyStats,
  getRangeStats,
  getRouteSummaryStats,
  getRideListStats,
  getSeatbeltStatusForRide,
  getDepartCheckResult,
  getRideSummary,
  getAbsentStudentsForRide,
};
