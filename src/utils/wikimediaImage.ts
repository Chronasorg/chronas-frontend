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

/**
 * The name of a thumbnail Wikimedia renders of a file a browser does not show
 * (a TIFF scan, a PDF): `lossy-page1-500px-Charter.tif.jpg`. Delivered in the
 * widths of `WIKIMEDIA_THUMBNAIL_WIDTHS` too (checked 2026-12-16).
 */
const RENDERED =
  /^((?:lossy-|lossless-)?(?:page[1-9][0-9]{0,3}-)?)[1-9][0-9]{0,4}px-(.+)\.(jpg|png)$/;

interface WikimediaFile {
  /** `commons`, or a wiki that keeps files of its own (`en`). */
  project: string;
  /** The two folders in front of the file: `2/27`. */
  folders: string;
  /** The file name as it is in the address, still percent-encoded. */
  name: string;
  /** The thumbnail's name behind the file, for a thumbnail address. */
  thumbnailName?: string;
}

/** A Wikimedia file the app can show, and how its thumbnails are named. */
interface WikimediaPicture {
  file: WikimediaFile;
  /** In front of `<width>px-`: `lossy-page1-` for a rendered scan, else empty. */
  prefix: string;
  /** Behind the file name: `.png` for a drawing, `.jpg` for a rendered scan, else empty. */
  suffix: string;
  /** Whether a browser shows the original file (a photo or a drawing, not a TIFF or PDF). */
  showsOriginal: boolean;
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
  const file: WikimediaFile = { project, folders: `${first}/${second}`, name };
  if (thumbnailName !== undefined) file.thumbnailName = thumbnailName;
  return file;
}

function parseWikimediaPicture(url: unknown): WikimediaPicture | null {
  const file = parseWikimediaFile(url);
  if (!file) return null;
  if (RASTER.test(file.name)) return { file, prefix: '', suffix: '', showsOriginal: true };
  if (VECTOR.test(file.name)) return { file, prefix: '', suffix: '.png', showsOriginal: true };
  // Any other type only as a thumbnail Wikimedia rendered of it, named as the renderer names it.
  if (file.thumbnailName === undefined) return null;
  const [, prefix = '', source, type] = RENDERED.exec(file.thumbnailName) ?? [];
  if (source !== file.name || type === undefined) return null;
  return { file, prefix, suffix: `.${type}`, showsOriginal: false };
}

/** The smallest width Wikimedia delivers that is at least `width`, or the largest one. */
function deliveredWidth(width: number): number {
  const largest = WIKIMEDIA_THUMBNAIL_WIDTHS[WIKIMEDIA_THUMBNAIL_WIDTHS.length - 1] ?? 960;
  if (!Number.isFinite(width)) return WIKIMEDIA_THUMBNAIL_WIDTHS[0];
  return WIKIMEDIA_THUMBNAIL_WIDTHS.find((step) => step >= width) ?? largest;
}

/**
 * Whether `url` is a picture on Wikimedia the app can show: an original or a
 * thumbnail address on `upload.wikimedia.org` of a photo or a drawing, or a
 * thumbnail Wikimedia rendered of a scan (TIFF, PDF).
 */
export function isWikimediaImage(url: unknown): url is string {
  return parseWikimediaPicture(url) !== null;
}

/**
 * The address of the original file, over HTTPS. For a ready-made thumbnail
 * address this is the file it was made from. `null` for any value that is no
 * picture `isWikimediaImage` accepts, and for a scan a browser does not show
 * (TIFF, PDF); a value from the API is never passed on as it is.
 */
export function wikimediaOriginal(url: unknown): string | null {
  const picture = parseWikimediaPicture(url);
  if (!picture?.showsOriginal) return null;
  const { project, folders, name } = picture.file;
  return `https://${HOST}/wikipedia/${project}/${folders}/${name}`;
}

/**
 * The address of a thumbnail in a width Wikimedia delivers: the smallest one
 * that is at least `width` CSS pixels wide, and 960 pixels (the largest) for
 * any wider `width`. `null` for any value that is no picture
 * `isWikimediaImage` accepts; a value from the API is never passed on as it is.
 *
 * Wikimedia answers with an error when the original is narrower than the
 * thumbnail asked for, so the `<img>` that shows the result should fall back
 * to `wikimediaOriginal()` in its `onError` (and hide itself when that is
 * `null` or fails too).
 */
export function wikimediaThumbnail(url: unknown, width: number): string | null {
  const picture = parseWikimediaPicture(url);
  if (!picture) return null;
  const { file, prefix, suffix } = picture;
  const folder = `https://${HOST}/wikipedia/${file.project}/thumb/${file.folders}/${file.name}`;
  return `${folder}/${prefix}${String(deliveredWidth(width))}px-${file.name}${suffix}`;
}
