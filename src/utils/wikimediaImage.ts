/**
 * Pictures on Wikimedia (`upload.wikimedia.org`), in a width the server delivers.
 *
 * The API stores a picture either as the original file
 * (`/wikipedia/commons/2/27/Anatolios.jpg`) or as a ready-made thumbnail
 * (`/wikipedia/commons/thumb/2/27/Anatolios.jpg/400px-Anatolios.jpg`). Wikimedia
 * delivers thumbnails only in a fixed set of widths; any other width, such as
 * the stored 400px, 800px and 1024px, gets a 400 error page (checked
 * 2026-12-16). So the app never uses a stored thumbnail address as it is: it
 * takes the file out of it and asks for one of `WIKIMEDIA_THUMBNAIL_WIDTHS`.
 */

/** Thumbnail widths Wikimedia delivered on 2026-12-16, in ascending order. */
export const WIKIMEDIA_THUMBNAIL_WIDTHS = [120, 250, 330, 500, 960] as const;

const HOST = 'upload.wikimedia.org';

/**
 * `/wikipedia/<project>/[thumb/]<a>/<ab>/<file>[/<thumbnail name>]`. The second
 * folder starts with the first one's character; `archive` and other folders
 * don't match.
 */
const FILE_PATH =
  /^\/wikipedia\/([a-z0-9-]+)\/(thumb\/)?([0-9a-f])\/(\3[0-9a-f])\/([^/]+)(?:\/([^/]+))?$/;

/** File types Wikimedia scales to a thumbnail of the same type. */
const RASTER = /\.(?:jpe?g|png|gif|webp)$/i;
/** Drawings, which Wikimedia renders to a PNG thumbnail. */
const VECTOR = /\.svg$/i;

interface WikimediaFile {
  /** `commons`, or a wiki that keeps files of its own (`en`). */
  project: string;
  /** The two folders in front of the file: `2/27`. */
  folders: string;
  /** The file name as it is in the address, still percent-encoded. */
  name: string;
}

function parseWikimediaFile(url: unknown): WikimediaFile | null {
  if (typeof url !== 'string') return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.hostname !== HOST || parsed.port !== '') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;

  const match = FILE_PATH.exec(parsed.pathname);
  if (!match) return null;
  const [, project, thumb, first, second, name, thumbnailName] = match;
  if (project === undefined || first === undefined || second === undefined || name === undefined) {
    return null;
  }
  // A thumbnail address has the thumbnail's name behind the file, an original has nothing.
  if ((thumb !== undefined) !== (thumbnailName !== undefined)) return null;
  return { project, folders: `${first}/${second}`, name };
}

function originalUrl(file: WikimediaFile): string {
  return `https://${HOST}/wikipedia/${file.project}/${file.folders}/${file.name}`;
}

/** The smallest width Wikimedia delivers that is at least `width`, or the largest one. */
function deliveredWidth(width: number): number {
  const largest = WIKIMEDIA_THUMBNAIL_WIDTHS[WIKIMEDIA_THUMBNAIL_WIDTHS.length - 1] ?? 960;
  if (!Number.isFinite(width)) return WIKIMEDIA_THUMBNAIL_WIDTHS[0];
  return WIKIMEDIA_THUMBNAIL_WIDTHS.find((step) => step >= width) ?? largest;
}

/**
 * Whether `url` is a picture on Wikimedia the app can show: an original or a
 * thumbnail address on `upload.wikimedia.org` of a photo, a scan or a drawing.
 */
export function isWikimediaImage(url: unknown): url is string {
  const file = parseWikimediaFile(url);
  return file !== null && (RASTER.test(file.name) || VECTOR.test(file.name));
}

/**
 * The address of the original file, over HTTPS. For a ready-made thumbnail
 * address this is the file it was made from. Any other value comes back as it is.
 */
export function wikimediaOriginal(url: string): string {
  const file = parseWikimediaFile(url);
  return file ? originalUrl(file) : url;
}

/**
 * The address of a thumbnail at least `width` CSS pixels wide, in a width
 * Wikimedia delivers. An address that is no Wikimedia picture comes back as it
 * is, and so does a file type without a plain thumbnail (TIFF, PDF, video).
 *
 * Wikimedia answers with an error when the original is narrower than the
 * thumbnail asked for, so the `<img>` that shows the result should fall back
 * to `wikimediaOriginal()` in its `onError`.
 */
export function wikimediaThumbnail(url: string, width: number): string {
  const file = parseWikimediaFile(url);
  if (!file) return url;
  const vector = VECTOR.test(file.name);
  if (!vector && !RASTER.test(file.name)) return originalUrl(file);
  const prefix = `https://${HOST}/wikipedia/${file.project}/thumb/${file.folders}/${file.name}`;
  return `${prefix}/${String(deliveredWidth(width))}px-${file.name}${vector ? '.png' : ''}`;
}
