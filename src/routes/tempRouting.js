const express = require("express");
const router = express.Router();
const db = require("../config/database");

function generateDailyRideWithTemp(ride_date, route_id, shift = "morning") {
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

    const tempRemoved = db
      .prepare(
        `
      SELECT trr.student_id
      FROM temp_routing_requests trr
      WHERE trr.request_date = ? AND trr.shift = ?
        AND trr.status = 'approved' AND trr.original_route_id = ?
    `,
      )
      .all(ride_date, shift, route_id);
    const tempRemovedIds = new Set(tempRemoved.map((r) => r.student_id));

    const tempAdded = db
      .prepare(
        `
      SELECT trr.student_id, trr.new_station_id, trr.id as request_id, trr.original_station_id
      FROM temp_routing_requests trr
      WHERE trr.request_date = ? AND trr.shift = ?
        AND trr.status = 'approved' AND trr.new_route_id = ?
    `,
      )
      .all(ride_date, shift, route_id);
    const tempAddedStudentIds = new Set(tempAdded.map((r) => r.student_id));

    const insertStmt = db.prepare(`
      INSERT INTO ride_attendances (daily_ride_id, student_id, station_id, seat_number, should_ride, status, temp_change_type, temp_request_id, original_station_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    students.forEach((stu) => {
      if (tempAddedStudentIds.has(stu.student_id)) return;

      const isOnLeave = leaveStudentIds.has(stu.student_id);
      const isTempRemoved = tempRemovedIds.has(stu.student_id);

      let shouldRide = 1;
      let status = "pending";
      let tempChangeType = null;

      if (isOnLeave) {
        shouldRide = 0;
        status = "leave";
      } else if (isTempRemoved) {
        shouldRide = 0;
        status = "temp_removed";
        tempChangeType = "removed";
      }

      insertStmt.run(
        dailyRideId,
        stu.student_id,
        stu.station_id,
        stu.seat_number,
        shouldRide,
        status,
        tempChangeType,
        null,
        null,
      );
    });

    tempAdded.forEach((ta) => {
      const stuInfo = db
        .prepare("SELECT seat_number FROM students WHERE id = ?")
        .get(ta.student_id);
      insertStmt.run(
        dailyRideId,
        ta.student_id,
        ta.new_station_id,
        stuInfo ? stuInfo.seat_number : null,
        1,
        "temp_added",
        "added",
        ta.request_id,
        ta.original_station_id,
      );
    });

    return db
      .prepare("SELECT * FROM daily_rides WHERE id = ?")
      .get(dailyRideId);
  });
  return tx();
}

function applyTempRequestToExistingRides(requestId) {
  const tx = db.transaction(() => {
    const req = db
      .prepare("SELECT * FROM temp_routing_requests WHERE id = ?")
      .get(requestId);
    if (!req || req.status !== "approved") return;

    const origRide = db
      .prepare(
        "SELECT * FROM daily_rides WHERE ride_date = ? AND route_id = ? AND shift = ?",
      )
      .get(req.request_date, req.original_route_id, req.shift);

    if (origRide) {
      const origAtt = db
        .prepare(
          "SELECT * FROM ride_attendances WHERE daily_ride_id = ? AND student_id = ?",
        )
        .get(origRide.id, req.student_id);
      if (origAtt && origAtt.temp_change_type !== "removed") {
        db.prepare(
          `
          UPDATE ride_attendances
          SET should_ride = 0, status = 'temp_removed', actual_ride = 0,
              temp_change_type = 'removed', temp_request_id = ?, original_station_id = ?
          WHERE id = ?
        `,
        ).run(req.id, req.original_station_id, origAtt.id);

        db.prepare(
          "DELETE FROM seatbelt_checks WHERE daily_ride_id = ? AND student_id = ?",
        ).run(origRide.id, req.student_id);
      }
    }

    let newRide = db
      .prepare(
        "SELECT * FROM daily_rides WHERE ride_date = ? AND route_id = ? AND shift = ?",
      )
      .get(req.request_date, req.new_route_id, req.shift);

    if (!newRide) {
      newRide = generateDailyRideWithTemp(
        req.request_date,
        req.new_route_id,
        req.shift,
      );
    } else {
      const existingAtt = db
        .prepare(
          "SELECT * FROM ride_attendances WHERE daily_ride_id = ? AND student_id = ?",
        )
        .get(newRide.id, req.student_id);
      if (!existingAtt) {
        const stuInfo = db
          .prepare("SELECT seat_number FROM students WHERE id = ?")
          .get(req.student_id);
        db.prepare(
          `
          INSERT INTO ride_attendances (daily_ride_id, student_id, station_id, seat_number, should_ride, status, temp_change_type, temp_request_id, original_station_id)
          VALUES (?, ?, ?, ?, 1, 'temp_added', 'added', ?, ?)
        `,
        ).run(
          newRide.id,
          req.student_id,
          req.new_station_id,
          stuInfo ? stuInfo.seat_number : null,
          req.id,
          req.original_station_id,
        );
      } else if (existingAtt.temp_change_type !== "added") {
        db.prepare(
          `
          UPDATE ride_attendances
          SET should_ride = 1, status = 'temp_added', station_id = ?,
              temp_change_type = 'added', temp_request_id = ?, original_station_id = ?
          WHERE id = ?
        `,
        ).run(
          req.new_station_id,
          req.id,
          req.original_station_id,
          existingAtt.id,
        );
      }
    }
  });
  tx();
}

function revertTempRequestFromRides(requestId) {
  const tx = db.transaction(() => {
    const req = db
      .prepare("SELECT * FROM temp_routing_requests WHERE id = ?")
      .get(requestId);
    if (!req) return;

    const origRide = db
      .prepare(
        "SELECT * FROM daily_rides WHERE ride_date = ? AND route_id = ? AND shift = ?",
      )
      .get(req.request_date, req.original_route_id, req.shift);
    if (origRide) {
      const origAtt = db
        .prepare(
          "SELECT * FROM ride_attendances WHERE daily_ride_id = ? AND student_id = ? AND temp_change_type = 'removed'",
        )
        .get(origRide.id, req.student_id);
      if (origAtt) {
        const isOnLeave = db
          .prepare(
            "SELECT id FROM leaves WHERE student_id = ? AND leave_date = ? AND status = 'approved'",
          )
          .get(req.student_id, req.request_date);
        db.prepare(
          `
          UPDATE ride_attendances
          SET should_ride = ?, status = ?, temp_change_type = NULL, temp_request_id = NULL, original_station_id = NULL
          WHERE id = ?
        `,
        ).run(
          isOnLeave ? 0 : 1,
          isOnLeave ? "leave" : "pending",
          origAtt.id,
        );
      }
    }

    const newRide = db
      .prepare(
        "SELECT * FROM daily_rides WHERE ride_date = ? AND route_id = ? AND shift = ?",
      )
      .get(req.request_date, req.new_route_id, req.shift);
    if (newRide) {
      const newAtt = db
        .prepare(
          "SELECT * FROM ride_attendances WHERE daily_ride_id = ? AND student_id = ? AND temp_change_type = 'added'",
        )
        .get(newRide.id, req.student_id);
      if (newAtt) {
        db.prepare("DELETE FROM ride_attendances WHERE id = ?").run(newAtt.id);
        db.prepare(
          "DELETE FROM seatbelt_checks WHERE daily_ride_id = ? AND student_id = ?",
        ).run(newRide.id, req.student_id);
      }
    }
  });
  tx();
}

router.get("/", (req, res) => {
  const {
    student_id,
    request_date,
    start_date,
    end_date,
    status,
    original_route_id,
    new_route_id,
    shift,
  } = req.query;
  let sql = `
    SELECT trr.*,
      s.name as student_name, s.grade, s.class_no,
      orig_r.name as original_route_name, orig_r.code as original_route_code,
      orig_st.name as original_station_name,
      new_r.name as new_route_name, new_r.code as new_route_code,
      new_st.name as new_station_name,
      p.name as parent_name, p.phone as parent_phone
    FROM temp_routing_requests trr
    LEFT JOIN students s ON trr.student_id = s.id
    LEFT JOIN routes orig_r ON trr.original_route_id = orig_r.id
    LEFT JOIN stations orig_st ON trr.original_station_id = orig_st.id
    LEFT JOIN routes new_r ON trr.new_route_id = new_r.id
    LEFT JOIN stations new_st ON trr.new_station_id = new_st.id
    LEFT JOIN parents p ON p.student_id = s.id AND p.is_primary = 1
    WHERE 1=1
  `;
  let params = [];
  if (student_id) {
    sql += " AND trr.student_id = ?";
    params.push(student_id);
  }
  if (request_date) {
    sql += " AND trr.request_date = ?";
    params.push(request_date);
  }
  if (start_date) {
    sql += " AND trr.request_date >= ?";
    params.push(start_date);
  }
  if (end_date) {
    sql += " AND trr.request_date <= ?";
    params.push(end_date);
  }
  if (status) {
    sql += " AND trr.status = ?";
    params.push(status);
  }
  if (original_route_id) {
    sql += " AND trr.original_route_id = ?";
    params.push(original_route_id);
  }
  if (new_route_id) {
    sql += " AND trr.new_route_id = ?";
    params.push(new_route_id);
  }
  if (shift) {
    sql += " AND trr.shift = ?";
    params.push(shift);
  }
  sql += " ORDER BY trr.created_at DESC, trr.id DESC";
  const requests = db.prepare(sql).all(...params);
  res.json(requests);
});

router.get("/:id", (req, res) => {
  const request = db
    .prepare(
      `
    SELECT trr.*,
      s.name as student_name, s.grade, s.class_no, s.gender,
      orig_r.name as original_route_name, orig_r.code as original_route_code,
      orig_st.name as original_station_name,
      new_r.name as new_route_name, new_r.code as new_route_code,
      new_st.name as new_station_name,
      p.name as parent_name_default, p.phone as parent_phone_default
    FROM temp_routing_requests trr
    LEFT JOIN students s ON trr.student_id = s.id
    LEFT JOIN routes orig_r ON trr.original_route_id = orig_r.id
    LEFT JOIN stations orig_st ON trr.original_station_id = orig_st.id
    LEFT JOIN routes new_r ON trr.new_route_id = new_r.id
    LEFT JOIN stations new_st ON trr.new_station_id = new_st.id
    LEFT JOIN parents p ON p.student_id = s.id AND p.is_primary = 1
    WHERE trr.id = ?
  `,
    )
    .get(req.params.id);
  if (!request) return res.status(404).json({ error: "申请记录不存在" });
  res.json(request);
});

router.post("/", (req, res) => {
  const {
    student_id,
    request_date,
    shift = "morning",
    new_route_id,
    new_station_id,
    reason,
    submitted_by,
    parent_name,
    parent_phone,
  } = req.body;

  if (!student_id || !request_date || !new_route_id || !new_station_id) {
    return res
      .status(400)
      .json({ error: "学生ID、申请日期、新线路ID、新站点ID必填" });
  }

  const student = db
    .prepare(
      `
    SELECT s.*, st.route_id as original_route_id, s.station_id as original_station_id
    FROM students s
    JOIN stations st ON s.station_id = st.id
    WHERE s.id = ? AND s.status = 'active'
  `,
    )
    .get(student_id);
  if (!student) {
    return res.status(400).json({ error: "学生不存在或未激活" });
  }

  const newStation = db
    .prepare("SELECT * FROM stations WHERE id = ? AND route_id = ?")
    .get(new_station_id, new_route_id);
  if (!newStation) {
    return res.status(400).json({ error: "目标站点与线路不匹配" });
  }

  if (
    student.original_route_id === parseInt(new_route_id) &&
    student.original_station_id === parseInt(new_station_id)
  ) {
    return res.status(400).json({ error: "新线路站点与原线路站点相同" });
  }

  const existing = db
    .prepare(
      "SELECT * FROM temp_routing_requests WHERE student_id = ? AND request_date = ? AND shift = ?",
    )
    .get(student_id, request_date, shift);
  if (existing) {
    if (existing.status === "pending") {
      return res
        .status(400)
        .json({ error: "该学生当日已有待审核的临时调线申请" });
    }
    if (existing.status === "approved") {
      return res
        .status(400)
        .json({ error: "该学生当日已有通过的临时调线申请" });
    }
  }

  const leave = db
    .prepare(
      "SELECT id FROM leaves WHERE student_id = ? AND leave_date = ? AND status = 'approved'",
    )
    .get(student_id, request_date);
  if (leave) {
    return res.status(400).json({ error: "该学生当日已请假，无需调线" });
  }

  let changeType = "both";
  if (student.original_route_id === parseInt(new_route_id)) {
    changeType = "station_only";
  } else if (student.original_station_id === parseInt(new_station_id)) {
    changeType = "route_only";
  }

  const info = db
    .prepare(
      `
    INSERT INTO temp_routing_requests
      (student_id, request_date, shift, original_route_id, original_station_id,
       new_route_id, new_station_id, change_type, reason, submitted_by,
       parent_name, parent_phone)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    )
    .run(
      student_id,
      request_date,
      shift,
      student.original_route_id,
      student.original_station_id,
      new_route_id,
      new_station_id,
      changeType,
      reason || "",
      submitted_by || "",
      parent_name || "",
      parent_phone || "",
    );

  const request = db
    .prepare("SELECT * FROM temp_routing_requests WHERE id = ?")
    .get(info.lastInsertRowid);
  res.status(201).json(request);
});

router.put("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM temp_routing_requests WHERE id = ?")
    .get(req.params.id);
  if (!existing) return res.status(404).json({ error: "申请记录不存在" });

  if (existing.status === "approved") {
    return res.status(400).json({ error: "已审核通过的申请不可修改" });
  }

  const {
    new_route_id,
    new_station_id,
    reason,
    parent_name,
    parent_phone,
  } = req.body;

  let finalNewRouteId = new_route_id || existing.new_route_id;
  let finalNewStationId = new_station_id || existing.new_station_id;

  const newStation = db
    .prepare("SELECT * FROM stations WHERE id = ? AND route_id = ?")
    .get(finalNewStationId, finalNewRouteId);
  if (!newStation) {
    return res.status(400).json({ error: "目标站点与线路不匹配" });
  }

  let changeType = "both";
  if (existing.original_route_id === parseInt(finalNewRouteId)) {
    changeType = "station_only";
  } else if (existing.original_station_id === parseInt(finalNewStationId)) {
    changeType = "route_only";
  }

  db.prepare(
    `
    UPDATE temp_routing_requests
    SET new_route_id = ?, new_station_id = ?, change_type = ?,
        reason = ?, parent_name = ?, parent_phone = ?
    WHERE id = ?
  `,
  ).run(
    finalNewRouteId,
    finalNewStationId,
    changeType,
    reason !== undefined ? reason : existing.reason,
    parent_name !== undefined ? parent_name : existing.parent_name,
    parent_phone !== undefined ? parent_phone : existing.parent_phone,
    req.params.id,
  );

  const request = db
    .prepare("SELECT * FROM temp_routing_requests WHERE id = ?")
    .get(req.params.id);
  res.json(request);
});

router.put("/:id/review", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM temp_routing_requests WHERE id = ?")
    .get(req.params.id);
  if (!existing) return res.status(404).json({ error: "申请记录不存在" });

  const { status, reviewed_by, review_remark } = req.body;
  if (!status || !["approved", "rejected"].includes(status)) {
    return res.status(400).json({ error: "审核状态必须是 approved 或 rejected" });
  }

  if (existing.status !== "pending") {
    if (existing.status === status) {
      return res.status(200).json({ message: "已处于该状态", request: existing });
    }
    if (existing.status === "approved" && status === "rejected") {
      revertTempRequestFromRides(existing.id);
    }
    if (existing.status === "rejected" && status === "approved") {
      applyTempRequestToExistingRides(existing.id);
    }
  } else {
    if (status === "approved") {
      applyTempRequestToExistingRides(existing.id);
    }
  }

  const now = db.prepare("SELECT datetime('now', 'localtime') as dt").get().dt;
  db.prepare(
    `
    UPDATE temp_routing_requests
    SET status = ?, reviewed_by = ?, reviewed_at = ?, review_remark = ?
    WHERE id = ?
  `,
  ).run(
    status,
    reviewed_by || "",
    status === "pending" ? null : now,
    review_remark || "",
    req.params.id,
  );

  const request = db
    .prepare(
      `
    SELECT trr.*,
      s.name as student_name,
      orig_r.name as original_route_name,
      orig_st.name as original_station_name,
      new_r.name as new_route_name,
      new_st.name as new_station_name
    FROM temp_routing_requests trr
    LEFT JOIN students s ON trr.student_id = s.id
    LEFT JOIN routes orig_r ON trr.original_route_id = orig_r.id
    LEFT JOIN stations orig_st ON trr.original_station_id = orig_st.id
    LEFT JOIN routes new_r ON trr.new_route_id = new_r.id
    LEFT JOIN stations new_st ON trr.new_station_id = new_st.id
    WHERE trr.id = ?
  `,
    )
    .get(req.params.id);

  res.json({
    message:
      status === "approved"
        ? "审核通过，相关线路名单已同步调整"
        : "审核已驳回",
    request,
  });
});

router.delete("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM temp_routing_requests WHERE id = ?")
    .get(req.params.id);
  if (!existing) return res.status(404).json({ error: "申请记录不存在" });

  if (existing.status === "approved") {
    revertTempRequestFromRides(existing.id);
  }

  db.prepare("DELETE FROM temp_routing_requests WHERE id = ?").run(req.params.id);
  res.json({ message: "删除成功" });
});

module.exports = router;
module.exports.generateDailyRideWithTemp = generateDailyRideWithTemp;
module.exports.applyTempRequestToExistingRides = applyTempRequestToExistingRides;
module.exports.revertTempRequestFromRides = revertTempRequestFromRides;
