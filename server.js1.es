import express from 'express';
import crypto from 'crypto';
import fs from 'fs';

const BOT_TOKEN = process.env.BOT_TOKEN;           // BotFather থেকে পাওয়া টোকেন
const ADS_REQUIRED = +process.env.ADS_REQUIRED || 3; // কয়টা বিজ্ঞাপন দেখলে ভিডিও খুলবে
const MIN_AD_SECONDS = 5;                          // এর কম সময়ে "বিজ্ঞাপন শেষ" ধরা হবে না
const videos = JSON.parse(fs.readFileSync('videos.json', 'utf8'));
const DB = 'db.json';
let db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : {};
const save = () => fs.writeFileSync(DB, JSON.stringify(db));
const pending = {}; // uid:vid -> বিজ্ঞাপন শুরুর সময়

const app = express();
app.use(express.json());
app.use(express.static('public'));

// Telegram initData যাচাই: সার্ভার নিশ্চিত হয় রিকোয়েস্টটা সত্যিই Telegram থেকে এসেছে
function auth(req, res, next) {
  const p = new URLSearchParams(req.get('x-init-data') || '');
  const hash = p.get('hash');
  p.delete('hash');
  const str = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN || '').digest();
  const calc = crypto.createHmac('sha256', secret).update(str).digest('hex');
  if (!hash || calc !== hash) return res.sendStatus(401);
  req.uid = String(JSON.parse(p.get('user')).id);
  next();
}

const progress = (uid, vid) => (db[uid]?.[vid]) || 0;

app.get('/api/videos', auth, (req, res) => {
  res.json({
    required: ADS_REQUIRED,
    videos: videos.map(({ url, ...v }) => ({ ...v, watched: progress(req.uid, v.id) }))
  });
});

app.post('/api/ad/start', auth, (req, res) => {
  pending[`${req.uid}:${req.body.id}`] = Date.now();
  res.sendStatus(204);
});

app.post('/api/ad/done', auth, (req, res) => {
  const key = `${req.uid}:${req.body.id}`;
  const started = pending[key];
  delete pending[key];
  if (!started || Date.now() - started < MIN_AD_SECONDS * 1000) return res.status(400).json({ error: 'too_fast' });
  db[req.uid] ??= {};
  db[req.uid][req.body.id] = Math.min(ADS_REQUIRED, progress(req.uid, req.body.id) + 1);
  save();
  res.json({ watched: db[req.uid][req.body.id] });
});

// ভিডিওর লিংক শুধু তখনই যায় যখন বিজ্ঞাপনের সংখ্যা পূরণ হয়েছে
app.get('/api/video/:id', auth, (req, res) => {
  const v = videos.find(x => x.id === req.params.id);
  if (!v) return res.sendStatus(404);
  if (progress(req.uid, v.id) < ADS_REQUIRED) return res.status(403).json({ error: 'locked' });
  res.json({ url: v.url });
});

app.listen(process.env.PORT || 3000, () => console.log('চালু আছে'));
