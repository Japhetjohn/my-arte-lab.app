const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');
const multer = require('multer');

/**
 * Post videos: uploaded to a temp file (never held in memory), checked with ffprobe, then converted to a
 * small MP4 that plays on every phone (H.264/AAC, longest side 1280px, fast start, metadata such as GPS
 * stripped) plus a cover frame. Conversions run one at a time per server process at low priority so the
 * API stays responsive while a video is being processed.
 */
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
const VIDEOS_DIR = path.join(UPLOAD_DIR, 'videos');
const TMP_DIR = path.join(os.tmpdir(), 'myartelab-video');
fs.mkdirSync(VIDEOS_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const MAX_BYTES = 100 * 1024 * 1024;
const MAX_SECONDS = 180;
const CONVERT_TIMEOUT_MS = 6 * 60 * 1000;
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'video/3gpp', 'video/x-m4v', 'video/mpeg'];

const uploadVideo = multer({
  storage: multer.diskStorage({
    destination: TMP_DIR,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}`)
  }),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!VIDEO_TYPES.includes(String(file.mimetype).toLowerCase())) {
      const err = new Error('Use an MP4, MOV or WEBM video.');
      err.statusCode = 400;
      err.isOperational = true;
      return cb(err, false);
    }
    cb(null, true);
  }
});

function run(cmd, args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.stderr = String(stderr || '').slice(-800);
        return reject(err);
      }
      resolve(stdout);
    });
  });
}

// One conversion at a time per process; others wait their turn.
let queue = Promise.resolve();
let waiting = 0;
const MAX_WAITING = 6;
function serial(task) {
  if (waiting >= MAX_WAITING) {
    const err = new Error('Lots of videos are being processed right now. Try again in a minute.');
    err.statusCode = 503;
    err.isOperational = true;
    return Promise.reject(err);
  }
  waiting++;
  const next = queue.then(task, task);
  queue = next.catch(() => {}).finally(() => { waiting--; });
  return next;
}

function badVideo(message) {
  const err = new Error(message);
  err.statusCode = 400;
  err.isOperational = true;
  return err;
}

async function probe(file) {
  let info;
  try {
    const out = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], 30000);
    info = JSON.parse(out);
  } catch {
    throw badVideo('This file could not be read as a video.');
  }
  const video = (info.streams || []).find((s) => s.codec_type === 'video');
  if (!video) throw badVideo('This file has no video in it.');
  const duration = Number(info.format?.duration || video.duration || 0);
  if (!(duration > 0)) throw badVideo('This file could not be read as a video.');
  if (duration > MAX_SECONDS + 1) throw badVideo(`Videos can be up to ${MAX_SECONDS / 60} minutes long.`);
  return { duration, hasAudio: (info.streams || []).some((s) => s.codec_type === 'audio') };
}

/** Converts an uploaded temp file into /uploads/videos/<name>.mp4 and <name>.jpg. Always removes the temp file. */
async function processVideo(tempPath) {
  const name = `${Date.now()}-${crypto.randomBytes(16).toString('hex')}`;
  const outVideo = path.join(VIDEOS_DIR, `${name}.mp4`);
  const outPoster = path.join(VIDEOS_DIR, `${name}.jpg`);
  try {
    const { duration, hasAudio } = await probe(tempPath);
    const scale = "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'";
    await serial(async () => {
      const args = [
        '-n', '10', 'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', tempPath,
        '-map', '0:v:0', ...(hasAudio ? ['-map', '0:a:0'] : []),
        '-t', String(MAX_SECONDS),
        '-vf', `${scale},fps=fps='min(source_fps,30)'`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27', '-maxrate', '2500k', '-bufsize', '5000k',
        '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-threads', '2',
        ...(hasAudio ? ['-c:a', 'aac', '-b:a', '96k', '-ac', '2'] : ['-an']),
        '-map_metadata', '-1', '-movflags', '+faststart',
        outVideo
      ];
      await run('nice', args, CONVERT_TIMEOUT_MS);
      await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(Math.min(0.5, duration / 2)), '-i', outVideo, '-frames:v', '1', '-q:v', '4', outPoster], 30000);
    });
    const dims = JSON.parse(await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-print_format', 'json', outVideo], 15000));
    const stream = dims.streams?.[0] || {};
    return { fileName: `${name}.mp4`, posterName: `${name}.jpg`, width: stream.width, height: stream.height, duration: Math.round(duration * 10) / 10 };
  } catch (err) {
    fs.promises.unlink(outVideo).catch(() => {});
    fs.promises.unlink(outPoster).catch(() => {});
    if (err.isOperational) throw err;
    console.error('[Video] conversion failed:', err.message, err.stderr || '');
    const e = new Error('This video could not be processed. Try another file.');
    e.statusCode = 422;
    e.isOperational = true;
    throw e;
  } finally {
    fs.promises.unlink(tempPath).catch(() => {});
  }
}

module.exports = { uploadVideo, processVideo, MAX_BYTES, MAX_SECONDS };
