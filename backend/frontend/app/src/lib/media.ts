/** Post media: photos and videos share one list, in the order the creator chose. */

export const MAX_POST_MEDIA = 10;
export const MAX_PHOTO_MB = 20;
export const MAX_VIDEO_MB = 100;
export const PHOTO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/3gpp'];

export const isVideoUrl = (url: string | undefined | null) => !!url && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url);
export const isVideoFile = (file: File) => file.type.startsWith('video/');

/** The cover frame the server saves next to each converted video. */
export const posterOf = (url: string) => url.replace(/\.mp4(\?.*)?$/i, '.jpg');

/**
 * Shrinks a photo on the phone before upload (longest side 2048px, JPEG), so uploads are quick on mobile
 * data. The server makes the final copy; if anything here fails the original file is sent unchanged.
 */
export async function shrinkPhoto(file: File, maxSide = 2048, quality = 0.86): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size < 400 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close?.();
    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

/** Runs async jobs with at most `limit` at a time, keeping results in order. */
export async function inBatches<T, R>(items: T[], limit: number, job: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await job(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
