import { createReadStream, existsSync, mkdirSync, renameSync } from 'fs';
import { dirname, join, normalize, sep } from 'path';
import type { NextFunction, Request, Response } from 'express';

const WIDTHS = new Set([96, 480, 800, 1200]);
const inflight = new Map<string, Promise<void>>();

const uploadsFile = (uploadsRoot: string, requestPath: string) => {
  const rel = decodeURIComponent(requestPath || '').split('?')[0];
  if (!rel.startsWith('/uploads/') || rel.includes('..') || rel.includes('/.resized/')) return '';
  if (!/\.(webp|jpe?g|png)$/i.test(rel)) return '';
  const inside = rel.slice('/uploads/'.length);
  const source = normalize(join(uploadsRoot, inside));
  const root = normalize(uploadsRoot + sep);
  if (!source.startsWith(root)) return '';
  return source;
};

const buildVariant = async (source: string, cache: string, width: number) => {
  if (existsSync(cache)) return;
  const pending = inflight.get(cache);
  if (pending) return pending;
  const job = (async () => {
    if (existsSync(cache)) return;
    mkdirSync(dirname(cache), { recursive: true });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('sharp');
    const sharp = typeof mod === 'function' ? mod : mod.default;
    const tmp = `${cache}.part`;
    await sharp(source)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 72, effort: 3 })
      .toFile(tmp);
    renameSync(tmp, cache);
  })().finally(() => inflight.delete(cache));
  inflight.set(cache, job);
  return job;
};

/** Serve a cached WebP width for /uploads images. The original is the fallback. */
export const resizedUpload = (uploadsRoot: string) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const width = Number(req.query.w);
    if (!WIDTHS.has(width)) return next();
    const source = uploadsFile(uploadsRoot, req.path || '');
    if (!source || !existsSync(source)) return next();
    const inside = source.slice(normalize(uploadsRoot + sep).length);
    const cache = join(uploadsRoot, '.resized', String(width), inside.replace(/\.(jpe?g|png|webp)$/i, '.webp'));
    // nginx forces a long Cache-Control on /uploads; keep a full-size fallback out of the CDN under the ?w= key.
    const fallback = () => {
      if (!res.headersSent) res.setHeader('Cloudflare-CDN-Cache-Control', 'no-store');
      next();
    };
    void buildVariant(source, cache, width)
      .then(() => {
        if (!existsSync(cache) || res.headersSent) return fallback();
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        createReadStream(cache).pipe(res);
      })
      .catch(fallback);
  };
};
