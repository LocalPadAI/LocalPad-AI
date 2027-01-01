import sharp from 'sharp';
import type { Db } from './db';
import { ApiError } from './http';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_PIXELS = 24_000_000;
const MAX_SIDE = 512;

/** Decided from the bytes, before any decoder runs. SVG and the rest never reach one. */
function isRaster(b: Uint8Array): boolean {
  const starts = (...bytes: number[]) => bytes.every((v, i) => b[i] === v);
  const webp = starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP';
  return starts(0x89, 0x50, 0x4e, 0x47) || starts(0xff, 0xd8, 0xff) || webp;
}

/** Redraws an image as WebP, at most 512px on a side. Sharp drops EXIF, location and color profiles. */
export async function normalizeImage(bytes: Uint8Array): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  if (!isRaster(bytes)) throw new ApiError(415, 'bad_image', 'Use a PNG, JPEG or WebP image.');
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_PIXELS, autoOrient: true })
      .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer({ resolveWithObject: true });
    return { bytes: data, width: info.width, height: info.height };
  } catch {
    throw new ApiError(422, 'bad_image', 'That image could not be read, or it is too large. Try another one.');
  }
}

/** Images that no sent launch used within a day, a few at a time. Files in another store are left to its own rules. */
export async function deleteUnused(db: Db): Promise<void> {
  await db.query(
    `with old as (
       select a.digest, a.owner from assets a where a.created_at < now() - interval '1 day'
         and not exists (select 1 from launches l where l.image_digest = a.digest and (l.state in ('sent', 'confirmed') or l.updated_at > now() - interval '1 day')) limit 50
     ), gone as (delete from assets a using old where a.digest = old.digest and a.owner = old.owner returning a.digest)
     delete from content c using gone where c.digest = gone.digest
       and not exists (select 1 from assets o where o.digest = gone.digest and (o.digest, o.owner) not in (select digest, owner from old))`);
}
