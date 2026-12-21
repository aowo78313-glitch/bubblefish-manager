import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { db } from './db.js';
dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4000);
app.use(cors());
// LINE signature must be checked against the exact raw request body.
app.use('/line/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '1mb' }));

const adminToken = process.env.ADMIN_TOKEN || 'dev-only-token';
const publicKey = process.env.PUBLIC_ORDER_KEY || 'dev-public-key';
const auth = (req, res, next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token || token !== adminToken) return res.status(401).json({ error: '未授權，請重新登入' });
  next();
};
const safeCustomer = (r) => ({ ...r, needs_reply: Boolean(r.needs_reply) });

app.get('/health', (_req, res) => res.json({ ok: true, service: 'BubbleFish Manager API' }));
app.post('/auth/login', (req, res) => {
  if (!process.env.ADMIN_PASSWORD || req.body?.password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: '密碼錯誤' });
  }
  res.json({ token: adminToken });
});

app.get('/api/dashboard', auth, (_req, res) => {
  const count = (sql) => db.prepare(sql).get().count;
  res.json({
    customers: count('SELECT COUNT(*) AS count FROM customers'),
    orders: count('SELECT COUNT(*) AS count FROM orders'),
    paid: count("SELECT COUNT(*) AS count FROM orders WHERE payment_status='paid'"),
    unpaid: count("SELECT COUNT(*) AS count FROM orders WHERE payment_status='unpaid'"),
    arrived: count("SELECT COUNT(*) AS count FROM orders WHERE delivery_status='arrived'"),
    notArrived: count("SELECT COUNT(*) AS count FROM orders WHERE delivery_status='not_arrived'"),
    replied: count("SELECT COUNT(*) AS count FROM orders WHERE reply_status='replied'"),
    unreplied: count("SELECT COUNT(*) AS count FROM orders WHERE reply_status='unreplied'"),
    customersNeedReply: count('SELECT COUNT(*) AS count FROM customers WHERE needs_reply=1')
  });
});

app.get('/api/customers', auth, (_req, res) => {
  const rows = db.prepare(`SELECT c.*, COUNT(o.id) AS order_count,
    COALESCE(SUM(o.amount),0) AS total_amount FROM customers c
    LEFT JOIN orders o ON o.customer_id=c.id GROUP BY c.id ORDER BY c.updated_at DESC`).all();
  res.json(rows.map(safeCustomer));
});
app.post('/api/customers', auth, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: '客戶名稱必填' });
  const info = db.prepare('INSERT INTO customers(name, phone, notes) VALUES(?,?,?)')
    .run(name, req.body.phone || null, req.body.notes || null);
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id=?').get(info.lastInsertRowid));
});

app.get('/api/messages', auth, (_req, res) => {
  const rows = db.prepare(`SELECT m.*, c.name AS customer_name FROM messages m
    JOIN customers c ON c.id=m.customer_id ORDER BY m.created_at DESC LIMIT 200`).all();
  res.json(rows);
});

app.get('/api/orders', auth, (_req, res) => {
  const rows = db.prepare(`SELECT o.*, c.name AS customer_name, c.line_user_id
    FROM orders o JOIN customers c ON c.id=o.customer_id ORDER BY o.created_at DESC`).all();
  res.json(rows);
});
function createOrder({ customerName, lineUserId, phone, source, items, amount, notes }) {
  if (!String(customerName || '').trim()) throw new Error('客戶名稱必填');
  const find = lineUserId ? db.prepare('SELECT * FROM customers WHERE line_user_id=?').get(lineUserId) : null;
  let customerId = find?.id;
  if (!customerId) {
    const result = db.prepare('INSERT INTO customers(name,line_user_id,phone) VALUES(?,?,?)')
      .run(String(customerName).trim(), lineUserId || null, phone || null);
    customerId = Number(result.lastInsertRowid);
  } else {
    db.prepare('UPDATE customers SET name=?, phone=COALESCE(?,phone), updated_at=CURRENT_TIMESTAMP WHERE id=?')
      .run(String(customerName).trim(), phone || null, customerId);
  }
  const result = db.prepare(`INSERT INTO orders(customer_id,source,items,amount,notes)
    VALUES(?,?,?,?,?)`).run(customerId, source || 'manual', JSON.stringify(items || []), Number(amount || 0), notes || null);
  return db.prepare(`SELECT o.*, c.name AS customer_name FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?`).get(result.lastInsertRowid);
}
app.post('/api/orders', auth, (req, res) => {
  try {
    const order = createOrder({ ...req.body, source: req.body?.source || 'manual' });
    res.status(201).json(order);
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.patch('/api/orders/:id', auth, (req, res) => {
  const allowed = ['payment_status','delivery_status','reply_status','notes'];
  const fields = Object.keys(req.body || {}).filter(k => allowed.includes(k));
  if (!fields.length) return res.status(400).json({ error: '沒有可更新的欄位' });
  const values = fields.map(k => req.body[k]);
  const sets = fields.map(k => `${k}=?`).join(', ');
  try {
    db.prepare(`UPDATE orders SET ${sets}, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...values, req.params.id);
    const row = db.prepare(`SELECT o.*,c.name AS customer_name FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=?`).get(req.params.id);
    if (!row) return res.status(404).json({ error: '找不到訂單' });
    res.json(row);
  } catch { res.status(400).json({ error: '狀態值不正確' }); }
});

app.get('/api/inventory', auth, (_req, res) => res.json(db.prepare('SELECT * FROM inventory ORDER BY fish_name').all()));
app.post('/api/inventory', auth, (req, res) => {
  const name = String(req.body?.fish_name || '').trim();
  if (!name) return res.status(400).json({ error: '魚種名稱必填' });
  const result = db.prepare(`INSERT INTO inventory(fish_name,variant,quantity,unit_price,notes) VALUES(?,?,?,?,?)`)
    .run(name, req.body.variant || null, Math.max(0, Number(req.body.quantity || 0)), Math.max(0, Number(req.body.unit_price || 0)), req.body.notes || null);
  res.status(201).json(db.prepare('SELECT * FROM inventory WHERE id=?').get(result.lastInsertRowid));
});
app.patch('/api/inventory/:id', auth, (req, res) => {
  const allowed = ['fish_name','variant','quantity','unit_price','notes'];
  const fields = Object.keys(req.body || {}).filter(k => allowed.includes(k));
  if (!fields.length) return res.status(400).json({ error: '沒有可更新的欄位' });
  const sets = fields.map(k => `${k}=?`).join(', ');
  db.prepare(`UPDATE inventory SET ${sets},updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...fields.map(k => req.body[k]), req.params.id);
  res.json(db.prepare('SELECT * FROM inventory WHERE id=?').get(req.params.id));
});
app.patch('/api/customers/:id/reply', auth, (req, res) => {
  const needsReply = req.body?.needs_reply ? 1 : 0;
  db.prepare('UPDATE customers SET needs_reply=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(needsReply, req.params.id);
  res.json(db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id));
});

// Public order form endpoint: guarded by an unguessable key in the form URL.
app.post('/public/orders', (req, res) => {
  if (!req.query.key || req.query.key !== publicKey) return res.status(403).json({ error: '表單連結無效' });
  try {
    const order = createOrder({ ...req.body, source: 'form' });
    res.status(201).json({ ok: true, orderId: order.id });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get('/order', (req, res) => {
  if (!req.query.key || req.query.key !== publicKey) return res.status(403).send('表單連結無效');
  res.sendFile(new URL('../public/order.html', import.meta.url).pathname);
});

function validLineSignature(rawBody, signature) {
  const secret = process.env.LINE_CHANNEL_SECRET;
  if (!secret || !signature) return false;
  const digest = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  return crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(signature));
}
async function getLineProfile(userId) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return null;
  try {
    const r = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}
app.post('/line/webhook', async (req, res) => {
  const raw = req.body;
  const signature = req.headers['x-line-signature'];
  if (!Buffer.isBuffer(raw) || !validLineSignature(raw, signature)) return res.status(401).send('Invalid signature');
  let payload;
  try { payload = JSON.parse(raw.toString('utf8')); } catch { return res.status(400).send('Bad JSON'); }
  // Acknowledge quickly; LINE may retry webhook delivery.
  res.status(200).json({ ok: true });
  for (const event of payload.events || []) {
    const userId = event.source?.userId;
    if (!userId) continue;
    let customer = db.prepare('SELECT * FROM customers WHERE line_user_id=?').get(userId);
    if (!customer) {
      const profile = await getLineProfile(userId);
      const displayName = profile?.displayName || 'LINE 新客戶';
      const inserted = db.prepare('INSERT OR IGNORE INTO customers(name,line_user_id,needs_reply) VALUES(?,?,?)')
        .run(displayName, userId, event.type === 'message' ? 1 : 0);
      customer = db.prepare('SELECT * FROM customers WHERE line_user_id=?').get(userId);
    }
    if (event.type === 'message') {
      const msg = event.message || {};
      const body = msg.type === 'text' ? msg.text : `[${msg.type || 'message'}]`;
      db.prepare(`INSERT INTO messages(customer_id,direction,message_type,body,line_message_id) VALUES(?,?,?,?,?)`)
        .run(customer.id, 'inbound', msg.type || 'unknown', body, msg.id || null);
      db.prepare('UPDATE customers SET needs_reply=1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(customer.id);
    }
  }
});

app.listen(PORT, '0.0.0.0', () => console.log(`BubbleFish API listening on ${PORT}`));
