import bcrypt from 'bcryptjs';
import { pool } from './db.js';

if (process.env.NODE_ENV === 'production') throw Error('Demo data is for local development only.');
if (!process.env.DB_NAME) throw Error('Configure .env first with npm run db:setup.');

const houses = [
  ['Demo: Amber Student House', 'Sample University Road, Demo District', 2500, 'Wi-Fi, Water, Study area', 3],
  ['Demo: Blue Haven Boarding House', 'Sample Campus Lane, Demo District', 3200, 'Wi-Fi, Private bathroom, Kitchen', 2],
  ['Demo: Sunrise Residence', 'Sample Garden Street, Demo District', 1800, 'Water, Kitchen, Laundry area', 5],
  ['Demo: Quiet Corner Rooms', 'Sample Library Avenue, Demo District', 2800, 'Wi-Fi, Study area, Gated entry', 1],
  ['Demo: Golden Nest', 'Sample College Street, Demo District', 4000, 'Wi-Fi, Air conditioning, Private bathroom', 0],
  ['Demo: Home Base Dormitory', 'Sample Market Lane, Demo District', 2200, 'Water, Kitchen, Gated entry', 4],
];
let connection;
try {
  connection = await pool.getConnection();
  await connection.beginTransaction();
  const email = 'landlord1@example.invalid';
  const [existing] = await connection.execute('SELECT id FROM users WHERE email=?', [email]);
  let landlordId = existing[0]?.id;
  if (!landlordId) {
    const [created] = await connection.execute('INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)',
      ['Demo Landlord', email, await bcrypt.hash('DemoOnly123!', 12), 'landlord']);
    landlordId = created.insertId;
  }
  let added = 0;
  for (const [name, address, price, amenities, available] of houses) {
    const [rows] = await connection.execute('SELECT id FROM listings WHERE landlord_id=? AND name=?', [landlordId, name]);
    if (rows.length) continue;
    await connection.execute('INSERT INTO listings(landlord_id,name,address,price,amenities,description,available) VALUES(?,?,?,?,?,?,?)',
      [landlordId, name, address, price, amenities,
        'Fictional sample listing for reviewing the Balay interface. This is not a real property or offer. Location coordinates have not been supplied.', available]);
    added++;
  }
  await connection.commit();
  console.log(`Added ${added} fictional sample listings. Existing records were preserved.`);
} catch (error) {
  await connection?.rollback();
  console.error('Demo seed failed:', error.code || error.message);
  process.exitCode = 1;
} finally {
  connection?.release();
  await pool.end();
}
