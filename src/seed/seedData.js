const db = require("../config/database");
const dayjs = require("dayjs");

const routeData = [
  {
    name: "1号线路",
    code: "R001",
    description: "城东线 - 途经花园小区、阳光新城、东方明珠",
  },
  {
    name: "2号线路",
    code: "R002",
    description: "城西线 - 途经翠湖苑、碧水湾、西山花园",
  },
  {
    name: "3号线路",
    code: "R003",
    description: "城南线 - 途经南苑小区、江南春、星河湾",
  },
];

const stationData = {
  R001: [
    { name: "花园小区站", sequence: 1, address: "花园路88号" },
    { name: "阳光新城站", sequence: 2, address: "阳光大道126号" },
    { name: "东方明珠站", sequence: 3, address: "明珠路56号" },
    { name: "学校正门站", sequence: 4, address: "学府路1号" },
  ],
  R002: [
    { name: "翠湖苑站", sequence: 1, address: "翠湖路168号" },
    { name: "碧水湾站", sequence: 2, address: "滨江路200号" },
    { name: "西山花园站", sequence: 3, address: "西山路88号" },
    { name: "学校正门站", sequence: 4, address: "学府路1号" },
  ],
  R003: [
    { name: "南苑小区站", sequence: 1, address: "南路99号" },
    { name: "江南春站", sequence: 2, address: "江南大道158号" },
    { name: "星河湾站", sequence: 3, address: "星河路66号" },
    { name: "学校正门站", sequence: 4, address: "学府路1号" },
  ],
};

const firstNames = [
  "张",
  "李",
  "王",
  "刘",
  "陈",
  "杨",
  "黄",
  "赵",
  "周",
  "吴",
  "徐",
  "孙",
  "马",
  "朱",
  "胡",
  "郭",
  "何",
  "高",
  "林",
  "罗",
];
const lastNames = [
  "伟",
  "芳",
  "娜",
  "敏",
  "静",
  "丽",
  "强",
  "磊",
  "洋",
  "艳",
  "勇",
  "军",
  "杰",
  "娟",
  "涛",
  "明",
  "超",
  "秀英",
  "霞",
  "平",
];

function generateName() {
  const fn = firstNames[Math.floor(Math.random() * firstNames.length)];
  const ln = lastNames[Math.floor(Math.random() * lastNames.length)];
  return fn + ln;
}

function generatePhone() {
  return (
    "13" +
    Math.floor(Math.random() * 9 + 1) +
    Math.random().toString().slice(2, 10)
  );
}

function seedData() {
  const tx = db.transaction(() => {
    db.exec("DELETE FROM seatbelt_checks");
    db.exec("DELETE FROM ride_attendances");
    db.exec("DELETE FROM daily_rides");
    db.exec("DELETE FROM temp_routing_requests");
    db.exec("DELETE FROM leaves");
    db.exec("DELETE FROM parents");
    db.exec("DELETE FROM students");
    db.exec("DELETE FROM stations");
    db.exec("DELETE FROM routes");

    const insertRoute = db.prepare(
      "INSERT INTO routes (name, code, description) VALUES (?, ?, ?)",
    );
    const insertStation = db.prepare(
      "INSERT INTO stations (route_id, name, sequence, address) VALUES (?, ?, ?, ?)",
    );
    const insertStudent = db.prepare(
      "INSERT INTO students (name, gender, grade, class_no, station_id, seat_number) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const insertParent = db.prepare(
      "INSERT INTO parents (name, phone, relation, student_id, is_primary) VALUES (?, ?, ?, ?, ?)",
    );
    const insertLeave = db.prepare(
      "INSERT INTO leaves (student_id, leave_date, reason_type, reason_detail, submitted_by, status) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const insertTempRouting = db.prepare(
      "INSERT INTO temp_routing_requests (student_id, request_date, shift, original_route_id, original_station_id, new_route_id, new_station_id, change_type, reason, status, submitted_by, parent_name, parent_phone, reviewed_by, reviewed_at, review_remark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const insertDailyRide = db.prepare(
      "INSERT INTO daily_rides (ride_date, route_id, shift, status, driver, checker, depart_time) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    const insertAttendance = db.prepare(
      "INSERT INTO ride_attendances (daily_ride_id, student_id, station_id, seat_number, should_ride, actual_ride, status, check_in_time) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const insertSeatbelt = db.prepare(
      "INSERT INTO seatbelt_checks (daily_ride_id, seat_number, student_id, is_buckled, check_time, checker, remark) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );

    const routeIds = {};
    routeData.forEach((route) => {
      const info = insertRoute.run(route.name, route.code, route.description);
      routeIds[route.code] = info.lastInsertRowid;
    });

    const stationIds = {};
    Object.keys(stationData).forEach((code) => {
      stationIds[code] = [];
      stationData[code].forEach((station) => {
        const info = insertStation.run(
          routeIds[code],
          station.name,
          station.sequence,
          station.address,
        );
        stationIds[code].push({ id: info.lastInsertRowid, ...station });
      });
    });

    const allStudents = [];
    let seatCounter = 1;
    Object.keys(stationIds).forEach((routeCode) => {
      stationIds[routeCode].forEach((station, sIdx) => {
        const studentCount = sIdx === 3 ? 0 : Math.floor(Math.random() * 4) + 5;
        for (let i = 0; i < studentCount; i++) {
          const name = generateName();
          const gender = Math.random() > 0.5 ? "男" : "女";
          const grade = Math.floor(Math.random() * 6) + 1 + "年级";
          const classNo = Math.floor(Math.random() * 4) + 1 + "班";
          const info = insertStudent.run(
            name,
            gender,
            grade,
            classNo,
            station.id,
            seatCounter++,
          );
          allStudents.push({
            id: info.lastInsertRowid,
            name,
            station_id: station.id,
            seat_number: seatCounter - 1,
            route_code: routeCode,
          });

          const parentName = generateName();
          const relation = Math.random() > 0.5 ? "父亲" : "母亲";
          insertParent.run(
            parentName,
            generatePhone(),
            relation,
            info.lastInsertRowid,
            1,
          );

          if (Math.random() > 0.7) {
            const parent2Name = generateName();
            insertParent.run(
              parent2Name,
              generatePhone(),
              relation === "父亲" ? "母亲" : "父亲",
              info.lastInsertRowid,
              0,
            );
          }
        }
      });
    });

    console.log(`✅ 已创建 ${routeData.length} 条线路`);
    const stationCount = Object.values(stationData).reduce(
      (sum, arr) => sum + arr.length,
      0,
    );
    console.log(`✅ 已创建 ${stationCount} 个站点`);
    console.log(`✅ 已创建 ${allStudents.length} 名学生`);

    const today = dayjs();
    const startDate = today.subtract(6, "day");
    const dates = [];
    for (let i = 0; i < 7; i++) {
      dates.push(startDate.add(i, "day").format("YYYY-MM-DD"));
    }

    const leaveReasons = [
      { type: "illness", detail: "感冒发烧，需要在家休息", by: "妈妈" },
      { type: "illness", detail: "肚子不舒服，去医院检查", by: "爸爸" },
      { type: "parent_pickup", detail: "家里有事，家长亲自接送", by: "妈妈" },
      { type: "parent_pickup", detail: "外出参加活动，家长接送", by: "爸爸" },
      { type: "other", detail: "家中有事请假一天", by: "奶奶" },
    ];

    const leaveCount = Math.floor(allStudents.length * 0.15 * 7 * 0.3);
    const leaveRecords = [];
    const usedLeaveKeys = new Set();

    for (let i = 0; i < leaveCount; i++) {
      const student =
        allStudents[Math.floor(Math.random() * allStudents.length)];
      const date = dates[Math.floor(Math.random() * dates.length)];
      const key = `${student.id}-${date}`;

      if (usedLeaveKeys.has(key)) continue;
      usedLeaveKeys.add(key);

      const reason =
        leaveReasons[Math.floor(Math.random() * leaveReasons.length)];
      const info = insertLeave.run(
        student.id,
        date,
        reason.type,
        reason.detail,
        reason.by,
        "approved",
      );
      leaveRecords.push({
        id: info.lastInsertRowid,
        student_id: student.id,
        leave_date: date,
        reason_type: reason.type,
      });
    }
    console.log(`✅ 已创建 ${leaveRecords.length} 条请假记录`);

    const tempRoutingReasons = [
      { reason: "今天去奶奶家，需改乘2号线", change: "route" },
      { reason: "临时去同学家，改坐3号线星河湾站", change: "route" },
      { reason: "同一线路换站点上车", change: "station" },
      { reason: "家长出差，孩子住外婆家，需换线路", change: "both" },
    ];

    const tempRoutingCount = Math.floor(allStudents.length * 0.05 * 7 * 0.5);
    const tempRoutingRecords = [];
    const usedTempRoutingKeys = new Set();

    for (let i = 0; i < tempRoutingCount; i++) {
      const student =
        allStudents[Math.floor(Math.random() * allStudents.length)];
      const date = dates[Math.floor(Math.random() * dates.length)];
      const shift = Math.random() > 0.5 ? "morning" : "afternoon";
      const key = `${student.id}-${date}-${shift}`;

      if (usedTempRoutingKeys.has(key)) continue;
      if (usedLeaveKeys.has(`${student.id}-${date}`)) continue;

      usedTempRoutingKeys.add(key);

      const reasonObj =
        tempRoutingReasons[
          Math.floor(Math.random() * tempRoutingReasons.length)
        ];
      const origRouteId = routeIds[student.route_code];
      const origStationId = student.station_id;

      const otherRouteCodes = Object.keys(routeIds).filter(
        (c) => c !== student.route_code,
      );
      let newRouteId, newStationId, changeType;

      if (reasonObj.change === "station") {
        newRouteId = origRouteId;
        const otherStations = stationIds[student.route_code].filter(
          (s) => s.id !== origStationId,
        );
        if (otherStations.length === 0) continue;
        newStationId =
          otherStations[Math.floor(Math.random() * otherStations.length)].id;
        changeType = "station_only";
      } else if (reasonObj.change === "route") {
        const newCode =
          otherRouteCodes[Math.floor(Math.random() * otherRouteCodes.length)];
        newRouteId = routeIds[newCode];
        newStationId =
          stationIds[newCode][
            Math.floor(Math.random() * stationIds[newCode].length)
          ].id;
        changeType = origStationId === newStationId ? "route_only" : "both";
      } else {
        const newCode =
          otherRouteCodes[Math.floor(Math.random() * otherRouteCodes.length)];
        newRouteId = routeIds[newCode];
        newStationId =
          stationIds[newCode][
            Math.floor(Math.random() * stationIds[newCode].length)
          ].id;
        changeType = "both";
      }

      const isApproved = Math.random() < 0.7;
      const status = isApproved
        ? "approved"
        : Math.random() < 0.5
          ? "pending"
          : "rejected";
      const reviewedBy = status !== "pending" ? "管理员" : null;
      const reviewedAt = status !== "pending" ? `${date} 06:30:00` : null;
      const reviewRemark =
        status === "approved"
          ? "同意"
          : status === "rejected"
            ? "理由不充分"
            : null;

      const parentInfo = db
        .prepare(
          "SELECT name, phone FROM parents WHERE student_id = ? AND is_primary = 1",
        )
        .get(student.id);

      insertTempRouting.run(
        student.id,
        date,
        shift,
        origRouteId,
        origStationId,
        newRouteId,
        newStationId,
        changeType,
        reasonObj.reason,
        status,
        parentInfo ? parentInfo.name : "",
        parentInfo ? parentInfo.name : "",
        parentInfo ? parentInfo.phone : "",
        reviewedBy,
        reviewedAt,
        reviewRemark,
      );

      tempRoutingRecords.push({
        student_id: student.id,
        request_date: date,
        shift,
        status,
        original_route_id: origRouteId,
        new_route_id: newRouteId,
        new_station_id: newStationId,
        change_type: changeType,
      });
    }
    console.log(`✅ 已创建 ${tempRoutingRecords.length} 条临时调线申请`);

    const drivers = ["张师傅", "李师傅", "王师傅"];
    const checkers = ["刘老师", "陈老师", "杨老师"];

    const dailyRides = [];
    dates.forEach((date) => {
      Object.values(routeIds).forEach((routeId, rIdx) => {
        ["morning", "afternoon"].forEach((shift) => {
          const departTime =
            shift === "morning"
              ? `${date} 07:${String(30 + rIdx * 5).padStart(2, "0")}:00`
              : `${date} 16:${String(30 + rIdx * 5).padStart(2, "0")}:00`;
          const info = insertDailyRide.run(
            date,
            routeId,
            shift,
            "completed",
            drivers[rIdx % drivers.length],
            checkers[rIdx % checkers.length],
            departTime,
          );
          dailyRides.push({
            id: info.lastInsertRowid,
            ride_date: date,
            route_id: routeId,
            shift,
          });
        });
      });
    });
    console.log(`✅ 已创建 ${dailyRides.length} 趟车次记录`);

    const attendanceRecords = [];
    const seatbeltRecords = [];
    let absentCount = 0;

    const approvedTempRoutings = tempRoutingRecords.filter(
      (r) => r.status === "approved",
    );
    const tempRemovedMap = {};
    const tempAddedMap = {};
    approvedTempRoutings.forEach((tr) => {
      const key = `${tr.student_id}-${tr.request_date}-${tr.shift}`;
      tempRemovedMap[key] = tr;
      if (!tempAddedMap[tr.new_route_id]) tempAddedMap[tr.new_route_id] = [];
      tempAddedMap[tr.new_route_id].push(tr);
    });

    dailyRides.forEach((ride) => {
      const rideStudents = allStudents.filter((s) => {
        const station = stationIds[s.route_code].find(
          (st) => st.id === s.station_id,
        );
        return (
          station &&
          s.route_code ===
            Object.keys(routeIds).find((k) => routeIds[k] === ride.route_id)
        );
      });

      rideStudents.forEach((student) => {
        const tempKey = `${student.id}-${ride.ride_date}-${ride.shift}`;
        const tempRemoved = tempRemovedMap[tempKey];
        if (tempRemoved && tempRemoved.original_route_id === ride.route_id) {
          insertAttendance.run(
            ride.id,
            student.id,
            student.station_id,
            student.seat_number,
            0,
            0,
            "temp_removed",
            null,
          );
          attendanceRecords.push({
            id: 0,
            daily_ride_id: ride.id,
            student_id: student.id,
            actual_ride: 0,
            seat_number: student.seat_number,
          });
          return;
        }

        const isOnLeave = leaveRecords.some(
          (l) => l.student_id === student.id && l.leave_date === ride.ride_date,
        );
        const shouldRide = isOnLeave ? 0 : 1;

        let actualRide = 0;
        let status = "pending";
        let checkInTime = null;

        if (isOnLeave) {
          status = "leave";
          actualRide = 0;
        } else {
          const rand = Math.random();
          if (rand < 0.92) {
            actualRide = 1;
            status = "normal";
            checkInTime =
              ride.shift === "morning"
                ? `${ride.ride_date} 07:${String(15 + Math.floor(Math.random() * 20)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`
                : `${ride.ride_date} 16:${String(15 + Math.floor(Math.random() * 20)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`;
          } else {
            actualRide = 0;
            status = "absent";
            absentCount++;
          }
        }

        const attInfo = insertAttendance.run(
          ride.id,
          student.id,
          student.station_id,
          student.seat_number,
          shouldRide,
          actualRide,
          status,
          checkInTime,
        );
        attendanceRecords.push({
          id: attInfo.lastInsertRowid,
          daily_ride_id: ride.id,
          student_id: student.id,
          actual_ride: actualRide,
          seat_number: student.seat_number,
        });

        if (actualRide === 1) {
          const isBuckled = Math.random() < 0.95 ? 1 : 0;
          const checkTime =
            ride.shift === "morning"
              ? `${ride.ride_date} 07:${String(35 + Math.floor(Math.random() * 10)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`
              : `${ride.ride_date} 16:${String(35 + Math.floor(Math.random() * 10)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`;
          const remark = isBuckled ? "" : "提醒后已系好";
          insertSeatbelt.run(
            ride.id,
            student.seat_number,
            student.id,
            isBuckled,
            checkTime,
            checkers[Math.floor(Math.random() * checkers.length)],
            remark,
          );
          seatbeltRecords.push({
            daily_ride_id: ride.id,
            seat_number: student.seat_number,
            is_buckled: isBuckled,
          });
        }
      });

      const addedToThisRoute = tempAddedMap[ride.route_id] || [];
      addedToThisRoute.forEach((tr) => {
        if (tr.request_date !== ride.ride_date || tr.shift !== ride.shift)
          return;
        const student = allStudents.find((s) => s.id === tr.student_id);
        if (!student) return;
        const newStation = stationIds[
          Object.keys(routeIds).find((k) => routeIds[k] === tr.new_route_id)
        ]?.find((s) => s.id === tr.new_station_id);
        const actualRide = Math.random() < 0.9 ? 1 : 0;
        const status = actualRide ? "temp_added" : "temp_absent";
        const checkInTime = actualRide
          ? ride.shift === "morning"
            ? `${ride.ride_date} 07:${String(15 + Math.floor(Math.random() * 20)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`
            : `${ride.ride_date} 16:${String(15 + Math.floor(Math.random() * 20)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`
          : null;

        const attInfo = insertAttendance.run(
          ride.id,
          student.id,
          tr.new_station_id,
          student.seat_number,
          1,
          actualRide,
          status,
          checkInTime,
        );
        attendanceRecords.push({
          id: attInfo.lastInsertRowid,
          daily_ride_id: ride.id,
          student_id: student.id,
          actual_ride: actualRide,
          seat_number: student.seat_number,
        });

        if (actualRide === 1) {
          const isBuckled = Math.random() < 0.95 ? 1 : 0;
          const checkTime =
            ride.shift === "morning"
              ? `${ride.ride_date} 07:${String(35 + Math.floor(Math.random() * 10)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`
              : `${ride.ride_date} 16:${String(35 + Math.floor(Math.random() * 10)).padStart(2, "0")}:${String(Math.floor(Math.random() * 60)).padStart(2, "0")}`;
          insertSeatbelt.run(
            ride.id,
            student.seat_number,
            student.id,
            isBuckled,
            checkTime,
            checkers[Math.floor(Math.random() * checkers.length)],
            isBuckled ? "" : "提醒后已系好",
          );
        }
      });
    });

    console.log(`✅ 已创建 ${attendanceRecords.length} 条考勤记录`);
    console.log(`✅ 已创建 ${seatbeltRecords.length} 条安全带点检记录`);
    console.log(`✅ 异常缺乘 ${absentCount} 人次`);
  });

  tx();
  console.log("\n🎉 测试数据生成完成！");
  console.log(
    `📅 数据覆盖日期：${dayjs().subtract(6, "day").format("YYYY-MM-DD")} 至 ${dayjs().format("YYYY-MM-DD")}`,
  );
}

seedData();
