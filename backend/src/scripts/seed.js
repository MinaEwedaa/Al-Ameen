require('dotenv').config();
const argon2 = require('argon2');
const connectDB = require('../db/connect');
const env = require('../config/env');
const {
  Room,
  Staff,
  Shift,
  ShiftException,
  Attendance,
  CleaningTask,
  MaintenanceIssue,
  RoomStatusHistory,
  Guest,
  Reservation,
  RoomNight,
  Payment,
  IdempotencyKey,
  Session,
  RoomType,
  ShiftSchedule,
  LeaveRequest,
  ApprovalRequest,
  CancellationSettlement,
  PasswordResetRequest,
  DailyClosing,
  Notification,
  Setting,
} = require('../db/models');
const { toPiastres } = require('../utils/money');

async function seed() {
  if (env.nodeEnv === 'production') {
    console.error('Safety check triggered: Refusing to seed in production environment!');
    process.exit(1);
  }

  console.log('Connecting to database for seeding...');
  await connectDB();
  console.log('Connected.');

  console.log('Clearing old development collections...');
  await Promise.all([
    Room.deleteMany({}),
    Staff.deleteMany({}),
    Shift.deleteMany({}),
    ShiftException.deleteMany({}),
    Attendance.deleteMany({}),
    CleaningTask.deleteMany({}),
    MaintenanceIssue.deleteMany({}),
    RoomStatusHistory.deleteMany({}),
    Guest.deleteMany({}),
    Reservation.deleteMany({}),
    RoomNight.deleteMany({}),
    Payment.collection.deleteMany({}),
    IdempotencyKey.deleteMany({}),
    Session.deleteMany({}),
    RoomType.deleteMany({}),
    ShiftSchedule.deleteMany({}),
    LeaveRequest.deleteMany({}),
    ApprovalRequest.deleteMany({}),
    CancellationSettlement.collection.deleteMany({}),
    PasswordResetRequest.deleteMany({}),
    DailyClosing.deleteMany({}),
    Notification.deleteMany({}),
    Setting.deleteMany({}),
  ]);

    console.log('1. Seeding 36 Rooms with Piastre pricing & Arabic descriptions...');
  const VIEWS = ['garden', 'city', 'nile'];
  const NORMAL_DESC = [
    'غرفة مزدوجة هادئة مع شرفة واسعة',
    'غرفة مفردة مناسبة لرجال الأعمال',
    'غرفة عائلية صغيرة مطلة على الحديقة',
    'غرفة ديلوكس بسريرين منفصلين وإطلالة مميزة',
    'غرفة أنيقة قريبة من المصعد الهادئ',
    'غرفة مزدوجة عصرية مع ركن عمل مريح',
  ];
  const VIP_DESC = [
    'جناح ملكي مطل على الحديقة ومجهز بأحدث وسائل الراحة',
    'جناح تنفيذي مع جاكوزي خاص وتراس فسيح',
    'جناح رئاسي فاخر بإطلالة بانورامية وسرير كينج',
    'بنتهاوس فاخر في الطابق الأخير مع إطلالة ساحرة',
  ];
  const STATUS_OVERRIDES = {
    102: 'occupied', 103: 'occupied', 107: 'occupied', 108: 'occupied',
    202: 'occupied', 203: 'occupied', 206: 'occupied', 210: 'occupied',
    303: 'occupied', 305: 'occupied', 309: 'occupied',
    104: 'cleaning', 204: 'cleaning', 306: 'cleaning',
    109: 'maintenance', 205: 'maintenance', 307: 'maintenance',
  };
  const roomsData = [];
  for (let floor = 1; floor <= 3; floor += 1) {
    for (let n = 1; n <= 12; n += 1) {
      const roomNumber = String(floor * 100 + n);
      const isVip = n >= 8;
      const price = isVip ? 2500 + (floor - 1) * 500 + (n - 8) * 100 : 1000 + (floor - 1) * 100 + (n % 4) * 100;
      roomsData.push({
        room_number: roomNumber,
        room_type: isVip ? 'VIP' : 'Normal',
        floor,
        view: VIEWS[(floor + n) % 3],
        price_per_night: toPiastres(price),
        half_day_price: toPiastres(price / 2),
        status: STATUS_OVERRIDES[roomNumber] || 'available',
        description: isVip ? VIP_DESC[n % VIP_DESC.length] : NORMAL_DESC[n % NORMAL_DESC.length],
      });
    }
  }

  await Room.insertMany(roomsData);
  console.log('Seeded 36 rooms successfully.');

  console.log('2. Seeding Staff accounts with Argon2id passwords...');
  const devPassword = 'Password123';
  const devPasswordHash = await argon2.hash(devPassword);

  console.log('2. Seeding RoomTypes...');
  const vipType = await RoomType.create({
    name: 'VIP',
    description: 'جناح فندقي مميز بإطلالة ومساحة واسعة',
    base_price: toPiastres(2500.0),
    capacity: 3,
    amenities: ['wifi', 'tv', 'balcony', 'minibar'],
    is_active: true,
  });

  const standardType = await RoomType.create({
    name: 'Standard',
    description: 'غرفة مريحة مجهزة بالكامل لراحة النزلاء',
    base_price: toPiastres(1200.0),
    capacity: 2,
    amenities: ['wifi', 'tv', 'ac'],
    is_active: true,
  });

  // Link rooms to room types
  await Room.updateMany({ room_type: 'VIP' }, { $set: { room_type_id: vipType._id } });
  await Room.updateMany({ room_type: { $in: ['Standard', 'Normal'] } }, { $set: { room_type: 'Standard', room_type_id: standardType._id } });

  console.log('3. Seeding Staff accounts...');
  const staffData = [
    {
      username: 'ahmed_morning',
      name: 'أحمد محمود',
      name_search: 'احمد محمود',
      password_hash: devPasswordHash,
      default_shift_type: 'morning',
      role: 'receptionist',
      active: true,
    },
    {
      username: 'sarah_evening',
      name: 'سارة إبراهيم',
      name_search: 'ساره ابراهيم',
      password_hash: devPasswordHash,
      default_shift_type: 'evening',
      role: 'receptionist',
      active: true,
    },
    {
      username: 'omar_night',
      name: 'عمر مصطفى',
      name_search: 'عمر مصطفي',
      password_hash: devPasswordHash,
      default_shift_type: 'night',
      role: 'receptionist',
      active: true,
    },
    {
      username: 'ali_manager',
      name: 'علي عبد الله',
      name_search: 'علي عبد الله',
      password_hash: devPasswordHash,
      default_shift_type: 'morning',
      role: 'manager',
      active: true,
    },
    {
      username: 'manager1',
      name: 'أحمد المدير',
      name_search: 'احمد المدير',
      email: 'manager1@alamin.com',
      phone: '+201001234567',
      department: 'الإدارة العامة',
      password_hash: devPasswordHash,
      default_shift_type: null,
      role: 'manager',
      active: true,
    },
    {
      username: 'submanager1',
      name: 'خالد المدير الفرعي',
      name_search: 'خالد المدير الفرعي',
      email: 'submanager1@alamin.com',
      phone: '+201002345678',
      department: 'الإدارة الفرعية',
      password_hash: devPasswordHash,
      default_shift_type: null,
      role: 'submanager',
      active: true,
    },
  ];

  const createdStaff = await Staff.insertMany(staffData);
  const managerStaff = createdStaff.find((s) => s.username === 'manager1');
  const receptionistStaff = createdStaff.find((s) => s.username === 'ahmed_morning');

  console.log('4. Seeding Sample Requests and Notifications...');
  // Create sample Guest and Reservations for approvals
  const guest = await Guest.create({
    name: 'عميل تجريبي',
    name_search: 'عميل تجريبي',
    phone: '+201112223344',
    id_number_enc: 'enc_123',
    id_number_hash: 'hash_123',
    id_number_last4: '1234',
  });

  const room = await Room.findOne({});

  const res1 = await Reservation.create({
    guest_id: guest._id,
    room_id: room._id,
    check_in_at: new Date(),
    check_out_at: new Date(Date.now() + 86400000),
    nights: 1,
    status: 'confirmed',
    price_per_night_snapshot: room.price_per_night,
    half_day_price_snapshot: room.half_day_price,
    total_amount: room.price_per_night,
    paid_cache: room.price_per_night,
  });

  const res2 = await Reservation.create({
    guest_id: guest._id,
    room_id: room._id,
    check_in_at: new Date(Date.now() + 86400000),
    check_out_at: new Date(Date.now() + 172800000),
    nights: 1,
    status: 'confirmed',
    price_per_night_snapshot: room.price_per_night,
    half_day_price_snapshot: room.half_day_price,
    total_amount: room.price_per_night,
    paid_cache: Math.floor(room.price_per_night / 2),
  });

  // Approval requests
  await ApprovalRequest.create([
    {
      reservation_id: res1._id,
      request_type: 'CANCELLATION',
      requested_by_staff_id: receptionistStaff._id,
      net_paid_amount: res1.total_amount,
      requested_refund_amount: res1.total_amount,
      reason: 'طلب النزيل الإلغاء لظروف طارئة',
      status: 'PENDING',
    },
    {
      reservation_id: res2._id,
      request_type: 'REFUND',
      requested_by_staff_id: receptionistStaff._id,
      net_paid_amount: res2.paid_cache,
      requested_refund_amount: res2.paid_cache,
      reason: 'استرداد دفعة جزئية',
      status: 'PENDING',
    },
  ]);

  // Leave request
  await LeaveRequest.create({
    staff_id: receptionistStaff._id,
    leave_type: 'ANNUAL',
    start_date: '2026-11-01',
    end_date: '2026-11-05',
    reason: 'إجازة سنوية اعتيادية',
    status: 'PENDING',
  });

  // Password reset request
  await PasswordResetRequest.create({
    staff_id: receptionistStaff._id,
    username: receptionistStaff.username,
    status: 'PENDING',
    requested_ip: '127.0.0.1',
  });

  // Notifications
  await Notification.create([
    {
      recipient_staff_id: managerStaff._id,
      type: 'APPROVAL_REQUEST',
      title: 'طلب إلغاء حجز معلق',
      message: 'قام موظف الاستقبال بتقديم طلب إلغاء واسترداد لحجز النزيل',
      ref_type: 'ApprovalRequest',
      ref_id: res1._id,
    },
    {
      recipient_staff_id: managerStaff._id,
      type: 'LEAVE_REQUEST',
      title: 'طلب إجازة جديد',
      message: 'طلب إجازة سنوية من أحمد محمود في انتظار موافقتك',
      ref_type: 'LeaveRequest',
      ref_id: receptionistStaff._id,
    },
    {
      recipient_staff_id: managerStaff._id,
      type: 'SYSTEM',
      title: 'طلب إعادة تعيين كلمة المرور',
      message: 'طلب إعادة تعيين كلمة المرور لحساب ahmed_morning',
      ref_type: 'PasswordResetRequest',
      ref_id: receptionistStaff._id,
    },
  ]);

  // Settings
  await Setting.create([
    {
      key: 'hotel',
      value: {
        name: 'Al-Amin Hotel',
        location: 'Cairo, Egypt',
        count_floors: 3,
      },
    },
    {
      key: 'shifts',
      value: {
        morning: { start: 7, end: 16 },
        evening: { start: 16, end: 23 },
        night: { start: 23, end: 7 },
      },
    },
  ]);

  console.log(`Seeded staff, room types, requests, notifications, and settings.`);
  console.log('Database seeding completed successfully.');
  process.exit(0);
}

seed().catch((err) => {
  console.error('Seeding error:', err);
  process.exit(1);
});
