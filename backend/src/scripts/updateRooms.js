// Usage:
//   node scripts/updateRooms.js                 -> dry run (no writes)
//   node scripts/updateRooms.js --only 101,104  -> dry run for some rooms
//   node scripts/updateRooms.js --apply         -> apply
//   node scripts/updateRooms.js --apply --only 101,104
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const { Room } = require('../db/models');

// room -> [type, price in EGP per night]. Half-day price = half of the night price.
const T = {};
const add = (rooms, type, price) => rooms.forEach((r) => { T[r] = [type, price]; });
add(['101', '201', '301'], 'VIP', 700);
add(['112', '212', '312'], 'VIP', 600);
add(['104', '106', '203', '204', '206', '303', '304', '306'], 'Normal', 300);
add(['105', '107', '205', '207', '305', '307'], 'Normal', 250);
add(['109', '209', '309'], 'Normal', 500);
add(['211', '302', '311'], 'Normal', 450);
// NOT touched on purpose: 108 110 208 210 308 310 (cyano / under edit), 102 103 111 202 (out of service)

const apply = process.argv.includes('--apply');
const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > -1 ? process.argv[onlyIdx + 1].split(',').map((s) => s.trim()) : null;
const egp = (p) => (p / 100).toFixed(2);

(async () => {
    await mongoose.connect(process.env.MONGODB_URI);
    const numbers = only || Object.keys(T);
    for (const n of numbers) {
        if (!T[n]) throw new Error(`Room ${n} is not in the update list`);
    }
    const rooms = await Room.find({ room_number: { $in: numbers } }).lean();
    const missing = numbers.filter((n) => !rooms.some((r) => r.room_number === n));
    if (missing.length) throw new Error(`Rooms not found in database: ${missing.join(', ')}`);

    console.log(apply ? 'APPLY MODE' : 'DRY RUN (no changes)');
    for (const n of numbers.sort()) {
        const room = rooms.find((r) => r.room_number === n);
        const [type, price] = T[n];
        const night = price * 100;
        const half = night / 2;
        if (!Number.isInteger(night) || !Number.isInteger(half)) throw new Error(`Bad price for ${n}`);
        console.log(
            `${n}: type ${room.room_type} -> ${type} | night ${egp(room.price_per_night)} -> ${egp(night)} | half ${egp(room.half_day_price)} -> ${egp(half)} | status ${room.status} (unchanged)`
        );
        if (apply) {
            await Room.collection.updateOne(
                { _id: room._id },
                { $set: { room_type: type, price_per_night: night, half_day_price: half } }
            );
        }
    }
    console.log(`${numbers.length} room(s) ${apply ? 'updated' : 'checked'}`);
    await mongoose.disconnect();
})().catch((err) => { console.error(err.message); process.exit(1); });