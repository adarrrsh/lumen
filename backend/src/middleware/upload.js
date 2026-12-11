import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { SUPPORTED } from '../services/ingest.js';

export const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    // Busboy decodes names as latin1; restore UTF-8 so non-English filenames display correctly.
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const ext = path.extname(file.originalname).toLowerCase();
    if (!SUPPORTED.includes(ext)) return cb(new Error(`Unsupported file type "${ext}". Allowed: ${SUPPORTED.join(', ')}`));
    cb(null, true);
  },
});
