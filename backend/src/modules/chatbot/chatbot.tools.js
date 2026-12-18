const mongoose = require('mongoose');
const { DateTime } = require('luxon');
const { Room, Reservation, Payment, GuestSurvey } = require('../../db/models');
const { ZONE } = require('../../utils/time');
const { toEgp } = require('../../utils/money');
const { listRooms } = require('../rooms/room.service');
const { listCleaningTasks } = require('../cleaning/cleaning.service');
const { listMaintenanceIssues } = require('../maintenance/maintenance.service');

// ---------- دوال مساعدة ----------
const rowsOf = (out) => (Array.isArray(out) ? out : out?.data ?? []);
// افتراضياً أسماء النزلاء بتتخفي. الخدمة هي اللي بتمرر "قناع" بيستبدل الاسم برمز
const hideGuests = { guest: () => null };
// تاريخ ووقت بتوقيت القاهرة
const cairo = (d) =>
  d ? DateTime.fromJSDate(new Date(d), { zone: ZONE }).toFormat('yyyy-MM-dd HH:mm') : null;

// بداية ونهاية اليوم الحالي بتوقيت القاهرة
function todayRange(now = new Date()) {
  const d = DateTime.fromJSDate(now, { zone: ZONE });
  return { start: d.startOf('day').toJSDate(), end: d.endOf('day').toJSDate() };
}

const round1 = (n) => Math.round(n * 10) / 10;

// ---------- أداة 1: الغرف بأي حالة وتفاصيل غرفة ----------
const ROOM_STATUSES = ['available', 'reserved', 'occupied', 'cleaning', 'maintenance', 'under_renovation', 'storage'];

const getRooms = {
  declaration: {
    name: 'get_rooms',
    description:
      'Returns hotel rooms with their current status (available, reserved, occupied, cleaning, maintenance, under_renovation, storage) and the count of rooms per status. Use it for questions about available rooms, occupied rooms, rooms under cleaning, maintenance, under_renovation, or storage, or the details of one room by its number. When a room_number is given and that room is occupied, the current guest name is included.',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ROOM_STATUSES,
          description: 'Optional. Return only rooms with this status.',
        },
        room_type: {
          type: 'string',
          description: 'Optional room type filter, exactly as stored in the system.',
        },
        room_number: {
          type: 'string',
          description: 'Optional. A single room number, for example "102".',
        },
      },
    },
  },
    async run(args = {}, mask = hideGuests) {
    const { data } = await listRooms({ page: 1, limit: 100 }, new Date());

    const counts = { available: 0, reserved: 0, occupied: 0, cleaning: 0, maintenance: 0, under_renovation: 0, storage: 0 };
    for (const r of data) {
      if (Object.hasOwn(counts, r.status)) counts[r.status] += 1;
    }

    let rows = data;
    if (args.status && ROOM_STATUSES.includes(args.status)) {
      rows = rows.filter((r) => r.status === args.status);
    }
    if (args.room_type) rows = rows.filter((r) => r.room_type === String(args.room_type));
    if (args.room_number) {
      rows = rows.filter((r) => String(r.room_number) === String(args.room_number).trim());
    }

    // اسم النزيل بيتبعت بس لما الموظفة تسأل عن غرفة محددة
    const single = Boolean(args.room_number);

    return {
      total_rooms: data.length,
      counts_by_status: counts,
      count: rows.length,
      rooms: rows.map((r) => ({
        room_number: r.room_number,
        floor: r.floor,
        view: r.view,
        room_type: r.room_type,
        status: r.status,
        price_per_night_egp: r.price_per_night,
                ...(single && r.status === 'occupied' ? { current_guest_name: mask.guest(r.current_guest_name) } : {}),
      })),
    };
  },
};

// ---------- أداة 2: طلبات التنظيف ----------
const getCleaningTasks = {
  declaration: {
    name: 'get_cleaning_tasks',
    description:
      'Returns housekeeping cleaning requests. By default returns only pending ones (rooms waiting to be cleaned). Can also return finished ones.',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending', 'done'],
          description: 'pending = not cleaned yet (default), done = already cleaned.',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'Optional priority filter.',
        },
      },
    },
  },
  async run(args = {}) {
    const status = ['pending', 'done'].includes(args.status) ? args.status : 'pending';
    const priority = ['low', 'medium', 'high', 'urgent'].includes(args.priority)
      ? args.priority
      : undefined;

    const out = await listCleaningTasks({ status, priority, page: 1, limit: 100 });
    const rows = rowsOf(out);

    return {
      status_filter: status,
      count: out?.meta?.total ?? rows.length,
      tasks: rows.map((t) => ({
        room_number: t.room_number,
        priority: t.priority,
        status: t.status,
        cleaner_name: t.cleaner_name,
        notes: t.notes,
        assigned_date: t.assigned_date,
        finished_date: t.finished_date,
      })),
    };
  },
};

// ---------- أداة 3: بلاغات الصيانة ----------
const getMaintenanceIssues = {
  declaration: {
    name: 'get_maintenance_issues',
    description:
      'Returns maintenance issues reported on rooms. By default returns the unresolved ones (open and in progress). Can also return resolved ones.',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['open', 'in_progress', 'resolved'],
          description: 'Optional. If omitted, returns open and in_progress issues together.',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'Optional priority filter.',
        },
      },
    },
  },
  async run(args = {}) {
    const priority = ['low', 'medium', 'high', 'urgent'].includes(args.priority)
      ? args.priority
      : undefined;
    const statuses = ['open', 'in_progress', 'resolved'].includes(args.status)
      ? [args.status]
      : ['open', 'in_progress'];

    let rows = [];
    for (const status of statuses) {
      const out = await listMaintenanceIssues({ status, priority, page: 1, limit: 100 });
      rows = rows.concat(rowsOf(out));
    }

    return {
      statuses_included: statuses,
      count: rows.length,
      issues: rows.map((i) => ({
        room_number: i.room_number,
        problem: i.problem,
        priority: i.priority,
        status: i.status,
        notes: i.notes,
        created_date: i.created_date,
        resolved_date: i.resolved_date,
      })),
    };
  },
};

// ---------- أداة 4: الحجوزات والإقامات ----------
const getStays = {
  declaration: {
    name: 'get_stays',
    description:
      'Returns reservations/stays with guest name, room number, check-in and check-out time (Cairo time), number of nights, total amount, paid amount and remaining balance. Use it to answer who is in a room and when they arrived or will leave, who is arriving today, who is departing today, or who is currently staying in the hotel.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['arriving_today', 'departing_today', 'in_house'],
          description:
            'arriving_today = check-in date is today. departing_today = check-out date is today. in_house = guests who are checked in now. If omitted, returns active and upcoming reservations.',
        },
        room_number: {
          type: 'string',
          description: 'Optional. Only stays of this room number, for example "102".',
        },
      },
    },
  },
    async run(args = {}, mask = hideGuests) {
    const { start, end } = todayRange();
    const filter = {};

    if (args.room_number) {
      const room = await Room.findOne({ room_number: String(args.room_number).trim() })
        .select('_id')
        .lean();
      if (!room) return { count: 0, stays: [], note: 'Room not found' };
      filter.room_id = room._id;
    }

    if (args.type === 'arriving_today') {
      filter.check_in_at = mongoose.trusted({ $gte: start, $lte: end });
      filter.status = mongoose.trusted({ $in: ['confirmed', 'checked_in'] });
    } else if (args.type === 'departing_today') {
      filter.check_out_at = mongoose.trusted({ $gte: start, $lte: end });
      filter.status = mongoose.trusted({ $in: ['checked_in', 'checked_out'] });
    } else if (args.type === 'in_house') {
      filter.status = 'checked_in';
    } else {
      filter.status = mongoose.trusted({ $in: ['confirmed', 'checked_in'] });
    }

    const rows = await Reservation.find(filter)
      .populate('guest_id', 'name')
      .populate('room_id', 'room_number')
      .sort({ check_in_at: 1 })
      .limit(50)
      .lean();

    const stays = rows
      .filter((r) => r.guest_id && r.room_id)
      .map((r) => ({
        room_number: r.room_id.room_number,
                guest_name: mask.guest(r.guest_id.name),
        status: r.status,
        check_in: cairo(r.check_in_at),
        check_out: cairo(r.check_out_at),
        nights: r.nights,
        total_egp: toEgp(r.total_amount),
        paid_egp: toEgp(r.paid_cache),
        remaining_egp: toEgp(Math.max(0, r.total_amount - r.paid_cache)),
      }));

    return { count: stays.length, stays };
  },
};

// ---------- أداة 5: الإيرادات ----------
const getRevenue = {
  declaration: {
    name: 'get_revenue',
    description:
      'Returns the total money collected from guest payments for a period, split by payment method (cash, instapay, vodafone_cash). Corrections are already subtracted. Periods use Cairo calendar days.',
    parameters: {
      type: 'object',
      properties: {
        period: {
          type: 'string',
          enum: ['today', 'last_7_days', 'this_month'],
          description: 'Default is today.',
        },
      },
    },
  },
  async run(args = {}) {
    const period = ['today', 'last_7_days', 'this_month'].includes(args.period)
      ? args.period
      : 'today';

    const d = DateTime.fromJSDate(new Date(), { zone: ZONE });
    let start = d.startOf('day');
    if (period === 'last_7_days') start = start.minus({ days: 6 });
    if (period === 'this_month') start = d.startOf('month');
    const end = d.endOf('day');

    const rows = await Payment.aggregate([
      { $match: { payment_datetime: { $gte: start.toJSDate(), $lte: end.toJSDate() } } },
      { $group: { _id: '$payment_method', total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]);

    const by = { cash: 0, instapay: 0, vodafone_cash: 0 };
    let payments = 0;
    for (const r of rows) {
      if (Object.hasOwn(by, r._id)) by[r._id] = r.total;
      payments += r.count;
    }

    return {
      period,
      from: start.toFormat('yyyy-MM-dd'),
      to: end.toFormat('yyyy-MM-dd'),
      payments_count: payments,
      total_egp: toEgp(by.cash + by.instapay + by.vodafone_cash),
      by_method_egp: {
        cash: toEgp(by.cash),
        instapay: toEgp(by.instapay),
        vodafone_cash: toEgp(by.vodafone_cash),
      },
    };
  },
};

// ---------- أداة 6: ملخص استبيانات النزلاء ----------
const RATING_KEYS = ['cleanliness', 'staff', 'speed', 'room_quality', 'check_in', 'check_out', 'stay_again', 'recommend'];

const getSurveySummary = {
  declaration: {
    name: 'get_survey_summary',
    description:
      'Summarizes guest satisfaction surveys created in the last N hours: number of surveys, average overall rating (1 to 5), average rating per question, complaints (problems reported by guests) and guest suggestions. Use last_hours=1 for the last hour, 24 for the last day, 168 for the last week. Default is the last 30 days.',
    parameters: {
      type: 'object',
      properties: {
        last_hours: {
          type: 'number',
          description: 'How many hours back to look (1 to 720). Default 720.',
        },
      },
    },
  },
  async run(args = {}) {
    const hours = Math.min(720, Math.max(1, Number(args.last_hours) || 720));
    const since = new Date(Date.now() - hours * 3600 * 1000);

    const docs = await GuestSurvey.find({ created_at: mongoose.trusted({ $gte: since }) })
      .sort({ created_at: -1 })
      .limit(200)
      .lean();

    if (docs.length === 0) {
      return { last_hours: hours, surveys_count: 0 };
    }

    const average_overall = round1(docs.reduce((s, x) => s + x.overall_rating, 0) / docs.length);

    const average_by_question = {};
    for (const key of RATING_KEYS) {
      const vals = docs.map((x) => x.ratings?.[key]).filter((v) => Number.isFinite(v));
      average_by_question[key] = vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    }

    const complaints = docs
      .filter((x) => x.had_problem && x.problem_details)
      .slice(0, 20)
      .map((x) => ({ room_number: x.room_number, problem: x.problem_details }));

    const suggestions = docs
      .filter((x) => x.suggestions)
      .slice(0, 20)
      .map((x) => ({ room_number: x.room_number, suggestion: x.suggestions }));

    return {
      last_hours: hours,
      surveys_count: docs.length,
      average_overall,
      average_by_question,
      complaints_count: docs.filter((x) => x.had_problem).length,
      complaints,
      suggestions,
    };
  },
};

const tools = {
  get_rooms: getRooms,
  get_cleaning_tasks: getCleaningTasks,
  get_maintenance_issues: getMaintenanceIssues,
  get_stays: getStays,
  get_revenue: getRevenue,
  get_survey_summary: getSurveySummary,
};

module.exports = { tools };