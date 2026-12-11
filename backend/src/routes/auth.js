import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { db, id, now, getSettings } from '../db/store.js';
import { signToken, publicUser, requireAuth, asyncH } from '../middleware/auth.js';

const r = Router();
const limiter = rateLimit({ windowMs: 15 * 60e3, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts, try again in a few minutes' } });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

r.get('/status', (req, res) => {
  res.json({ hasUsers: db.data.users.length > 0, allowRegistration: getSettings().allowRegistration });
});

r.post('/register', limiter, asyncH(async (req, res) => {
  const { name = '', email = '', password = '' } = req.body || {};
  const first = db.data.users.length === 0;
  if (!first && !getSettings().allowRegistration) return res.status(403).json({ error: 'Registration is disabled by the administrator' });
  if (!name.trim() || name.length > 80) return res.status(400).json({ error: 'Please enter your name' });
  if (!EMAIL.test(email)) return res.status(400).json({ error: 'Please enter a valid email' });
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return res.status(400).json({ error: 'Password must be at least 8 characters and include a letter and a number' });
  }
  const norm = email.trim().toLowerCase();
  if (db.data.users.some((u) => u.email === norm)) return res.status(409).json({ error: 'An account with this email already exists' });
  const user = {
    id: id(),
    name: name.trim(),
    email: norm,
    passwordHash: await bcrypt.hash(password, 10),
    role: first ? 'admin' : 'user', // first account becomes the administrator
    createdAt: now(),
    preferences: {},
  };
  db.data.users.push(user);
  db.save();
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
}));

r.post('/login', limiter, asyncH(async (req, res) => {
  const { email = '', password = '' } = req.body || {};
  const user = db.data.users.find((u) => u.email === String(email).trim().toLowerCase());
  const ok = user && (await bcrypt.compare(String(password), user.passwordHash));
  if (!ok) return res.status(401).json({ error: 'Incorrect email or password' });
  if (user.disabled) return res.status(403).json({ error: 'This account is disabled' });
  user.lastLoginAt = now();
  db.save();
  res.json({ token: signToken(user), user: publicUser(user) });
}));

r.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

r.patch('/me', requireAuth, asyncH(async (req, res) => {
  const { name, preferences, currentPassword, newPassword } = req.body || {};
  if (name?.trim()) req.user.name = name.trim().slice(0, 80);
  if (preferences && typeof preferences === 'object') req.user.preferences = { ...req.user.preferences, ...preferences };
  if (newPassword) {
    if (!(await bcrypt.compare(String(currentPassword || ''), req.user.passwordHash))) return res.status(400).json({ error: 'Current password is incorrect' });
    if (newPassword.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
    req.user.passwordHash = await bcrypt.hash(newPassword, 10);
  }
  db.save();
  res.json({ user: publicUser(req.user) });
}));

export default r;
