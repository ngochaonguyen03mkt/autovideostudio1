// Multi-source video/image indexer & importer for AI Chatbot.
// Scans a source directory (or <project>/media), extracts ffprobe metadata + thumbnails,
// optionally runs faster-whisper transcript + Vision AI tagging, stores <project>/.studio/media_index.json,
// and normalizes selected source clips into <project>/media/ for TL.clips.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pickVisionModel, simpleTextCall } from './ai_providers.mjs';
import { pyBin } from './platform.mjs';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VID_RE = /\.(mp4|mov|m4v|webm|mkv)$/i;
const IMG_RE = /\.(jpe?g|png|webp)$/i;

const execAsync = (cmd, args, opts = {}) =>
  new Promise((ok, bad) => {
    execFile(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 24, ...opts }, (err, stdout, stderr) => {
      if (err) return bad(new Error((stderr || err.message || '').slice(-400)));
      ok({ stdout, stderr });
    });
  });

export function indexFileOf(projectDir) {
  return path.join(projectDir, '.studio', 'media_index.json');
}

export function readMediaIndex(projectDir) {
  const f = indexFileOf(projectDir);
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (d && Array.isArray(d.items)) return d;
  } catch {}
  return { folders: [], items: [], updatedAt: null };
}

export function writeMediaIndex(projectDir, data) {
  const f = indexFileOf(projectDir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2));
}

async function probeFile(filePath) {
  try {
    const { stdout } = await execAsync('ffprobe', [
      '-v', 'error', '-show_format', '-show_streams', '-of', 'json', filePath,
    ]);
    const info = JSON.parse(stdout || '{}');
    const v = (info.streams || []).find(s => s.codec_type === 'video');
    const a = (info.streams || []).find(s => s.codec_type === 'audio');
    const dur = +(info.format?.duration || v?.duration || 0) || 0;
    let fps = 30;
    if (v?.avg_frame_rate && v.avg_frame_rate.includes('/')) {
      const [n, d] = v.avg_frame_rate.split('/').map(Number);
      if (n > 0 && d > 0) fps = Math.round((n / d) * 100) / 100;
    }
    return {
      width: v?.width || 0,
      height: v?.height || 0,
      dur: Math.round(dur * 100) / 100,
      fps,
      hasAudio: !!a,
    };
  } catch {
    return { width: 0, height: 0, dur: 0, fps: 30, hasAudio: false };
  }
}

async function extractThumbs(filePath, kind, dur, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  if (kind === 'image') {
    const dst = path.join(outDir, 't0.jpg');
    await execAsync('ffmpeg', ['-v', 'error', '-y', '-i', filePath, '-vf', 'scale=480:-2', '-q:v', '4', '-frames:v', '1', dst]);
    return fs.existsSync(dst) ? [dst] : [];
  }
  const pts = dur > 1.5 ? [dur * 0.15, dur * 0.5, dur * 0.85] : [Math.max(0, dur * 0.3)];
  const thumbs = [];
  for (let i = 0; i < pts.length; i++) {
    const dst = path.join(outDir, `t${i}.jpg`);
    try {
      await execAsync('ffmpeg', [
        '-v', 'error', '-y', '-ss', pts[i].toFixed(2), '-i', filePath,
        '-vf', 'scale=480:-2', '-q:v', '4', '-frames:v', '1', dst,
      ]);
      if (fs.existsSync(dst)) thumbs.push(dst);
    } catch {}
  }
  return thumbs;
}

async function quickTranscribe(filePath, tmpOut) {
  const py = pyBin(SKILL);
  try {
    await execAsync(py, ['-I', '-X', 'utf8', path.join(SKILL, 'scripts/transcribe.py'), filePath, tmpOut, '--model', 'small'], { timeout: 120000 });
    const words = JSON.parse(fs.readFileSync(tmpOut, 'utf8'));
    if (!Array.isArray(words) || !words.length) return '';
    return words.map(w => w.w).join(' ').trim();
  } catch {
    return '';
  } finally {
    fs.rmSync(tmpOut, { force: true });
    fs.rmSync(tmpOut + '.16k.wav', { force: true });
  }
}

async function describeWithVision(item, thumbPaths, visionTarget) {
  if (!visionTarget || !thumbPaths.length) return null;
  const images = thumbPaths.slice(0, 3).map(p => ({
    mimeType: 'image/jpeg',
    base64: fs.readFileSync(p).toString('base64'),
  }));
  const prompt = `Đây là ${images.length} khung hình trích từ file ${item.kind === 'video' ? `video dài ${item.dur}s` : 'ảnh'}: "${item.name}" (${item.width}x${item.height}).${item.transcript ? `\nLời thoại trong clip: "${item.transcript.slice(0, 300)}"` : ''}
Hãy trả về DUY NHẤT JSON ngắn gọn theo mẫu:
{
  "summary": "Mô tả 1 câu tiếng Việt rõ bối cảnh, chủ thể, góc quay, ánh sáng",
  "tags": ["tag1", "tag2", "tag3", "tag4", "tag5"],
  "type": "talking_head|broll|product|interior|scenic|screencast|other",
  "suggestedIn": 0,
  "suggestedOut": ${item.kind === 'video' ? Math.min(item.dur || 3, 5) : 3}
}`;
  const raw = await simpleTextCall({
    model: visionTarget.model,
    auth: visionTarget.auth,
    userText: prompt,
    images,
    maxTokens: 350,
  });
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

function collectFiles(dir, recursive = true) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const walk = (d, depth) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      if (ent.name.startsWith('.') || ent.name.endsWith('_frames')) continue;
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) {
        if (recursive && depth < 3) walk(full, depth + 1);
      } else if (VID_RE.test(ent.name) || IMG_RE.test(ent.name)) {
        out.push(full);
      }
    }
  };
  walk(dir, 0);
  return out.sort();
}

export async function indexSourceFolder({
  projectDir,
  folderPath,
  useVision = true,
  useTranscribe = false,
  modelId = '',
  onProgress = () => {},
}) {
  const targetDir = path.resolve(folderPath || path.join(projectDir, 'media'));
  if (!folderPath) fs.mkdirSync(targetDir, { recursive: true });
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`Không tìm thấy thư mục: ${targetDir}`);
  }
  const files = collectFiles(targetDir);
  if (!files.length) {
    if (!folderPath) return { indexed: 0, total: readMediaIndex(projectDir).items.length, visionUsed: false, items: readMediaIndex(projectDir).items };
    throw new Error(`Không thấy file video/ảnh nào trong ${targetDir}`);
  }

  const cur = readMediaIndex(projectDir);
  const byPath = new Map(cur.items.map(it => [path.resolve(it.absPath), it]));
  const thumbRoot = path.join(projectDir, '.studio', 'media_index_thumbs');
  const visionTarget = useVision ? pickVisionModel(modelId) : null;

  const updated = [];
  for (let i = 0; i < files.length; i++) {
    const absPath = path.resolve(files[i]);
    const st = fs.statSync(absPath);
    const name = path.basename(absPath);
    const kind = VID_RE.test(name) ? 'video' : 'image';
    const hash = crypto.createHash('md5').update(absPath).digest('hex').slice(0, 12);
    const prev = byPath.get(absPath);
    const unchanged = prev && prev.size === st.size && Math.floor(prev.mtimeMs) === Math.floor(st.mtimeMs);

    onProgress((i / files.length) * 0.95, `Đang quét (${i + 1}/${files.length}): ${name}`);

    if (unchanged && (!useVision || prev.summary) && (!useTranscribe || prev.transcript != null)) {
      updated.push(prev);
      continue;
    }

    const meta = kind === 'video' ? await probeFile(absPath) : { width: 0, height: 0, dur: 3, fps: 30, hasAudio: false };
    if (kind === 'image') {
      const p = await probeFile(absPath);
      meta.width = p.width;
      meta.height = p.height;
    }
    const thumbDir = path.join(thumbRoot, hash);
    const thumbs = await extractThumbs(absPath, kind, meta.dur, thumbDir);
    const relThumb = thumbs[0] ? path.relative(projectDir, thumbs[0]).split(path.sep).join('/') : '';

    let transcript = prev?.transcript ?? '';
    if (useTranscribe && kind === 'video' && meta.hasAudio && !transcript) {
      onProgress((i / files.length) * 0.95, `Đang nghe thoại (${i + 1}/${files.length}): ${name}`);
      transcript = await quickTranscribe(absPath, path.join(thumbDir, 'words.json'));
    }

    let aiMeta = prev ? { summary: prev.summary, tags: prev.tags, type: prev.type, suggestedIn: prev.suggestedIn, suggestedOut: prev.suggestedOut } : {};
    if (visionTarget && (!prev?.summary || !unchanged)) {
      onProgress((i / files.length) * 0.95, `AI đang xem ảnh (${i + 1}/${files.length}): ${name}`);
      try {
        const desc = await describeWithVision({ name, kind, ...meta, transcript }, thumbs, visionTarget);
        if (desc) aiMeta = desc;
      } catch {}
    }

    const inProject = absPath.startsWith(path.resolve(projectDir, 'media') + path.sep);
    const item = {
      id: hash,
      name,
      absPath,
      relPath: inProject ? path.relative(projectDir, absPath).split(path.sep).join('/') : '',
      folder: targetDir,
      kind,
      size: st.size,
      mtimeMs: st.mtimeMs,
      ...meta,
      thumb: relThumb,
      summary: aiMeta.summary || '',
      tags: Array.isArray(aiMeta.tags) ? aiMeta.tags : [],
      sceneType: aiMeta.type || '',
      suggestedIn: typeof aiMeta.suggestedIn === 'number' ? aiMeta.suggestedIn : 0,
      suggestedOut: typeof aiMeta.suggestedOut === 'number' ? aiMeta.suggestedOut : (meta.dur || 3),
      transcript,
    };
    updated.push(item);
    byPath.set(absPath, item);
  }

  // Merge with items from other indexed folders.
  for (const it of cur.items) {
    if (path.resolve(it.folder || '') !== targetDir && fs.existsSync(it.absPath)) {
      if (!byPath.has(path.resolve(it.absPath))) updated.push(it);
    }
  }
  const folders = [...new Set([...(cur.folders || []), targetDir])];
  const finalItems = [...new Map(updated.map(x => [path.resolve(x.absPath), x])).values()];
  writeMediaIndex(projectDir, { folders, items: finalItems });
  onProgress(1, `Hoàn tất: ${files.length} file`);
  return { indexed: files.length, total: finalItems.length, visionUsed: !!visionTarget, items: finalItems };
}

export function searchMediaIndex(projectDir, query = '') {
  const idx = readMediaIndex(projectDir);
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  let list = idx.items.map(it => {
    const hay = `${it.name} ${it.summary} ${(it.tags || []).join(' ')} ${it.sceneType} ${it.transcript}`.toLowerCase();
    let score = 0;
    for (const t of terms) if (hay.includes(t)) score += 1;
    return { ...it, _score: score };
  });
  if (terms.length) list = list.filter(x => x._score > 0).sort((a, b) => b._score - a._score);
  return list.slice(0, 25).map(({ _score, ...x }) => x);
}

// Import an external (or media/) source file into <project>/media/ and generate 30fps JPEG frames + audio.m4a for TL.clips.
export async function importSourceToProject(srcPathOrId, projectDir) {
  const idx = readMediaIndex(projectDir);
  let absPath = '';
  const hit = idx.items.find(x => x.id === srcPathOrId || x.relPath === srcPathOrId || x.name === srcPathOrId || x.absPath === srcPathOrId);
  if (hit) absPath = hit.absPath;
  else {
    const cand = path.isAbsolute(srcPathOrId) ? srcPathOrId : path.resolve(projectDir, srcPathOrId);
    if (fs.existsSync(cand)) absPath = cand;
    else {
      const inMedia = path.join(projectDir, 'media', path.basename(srcPathOrId));
      if (fs.existsSync(inMedia)) absPath = inMedia;
    }
  }
  if (!absPath || !fs.existsSync(absPath)) {
    throw new Error(`Không tìm thấy file nguồn: ${srcPathOrId}`);
  }

  const mediaDir = path.join(projectDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const rawName = path.basename(absPath);
  const safe = rawName.replace(/[^\w.\-À-ỹ ]+/g, '_');
  const dst = path.join(mediaDir, safe);
  if (path.resolve(absPath) !== path.resolve(dst)) {
    fs.copyFileSync(absPath, dst);
  }
  const relPath = `media/${safe}`;
  if (IMG_RE.test(safe)) {
    return { name: safe, path: relPath, kind: 'image', thumb: relPath, dur: 3 };
  }
  const base = safe.replace(/\.\w+$/, '');
  const frDir = path.join(mediaDir, `${base}_frames`);
  let count = fs.existsSync(frDir) ? fs.readdirSync(frDir).filter(f => f.endsWith('.jpg')).length : 0;
  if (!count) {
    fs.mkdirSync(frDir, { recursive: true });
    await execAsync('ffmpeg', [
      '-v', 'error', '-y', '-i', dst,
      '-vf', 'fps=30,scale=w=1280:h=1280:force_original_aspect_ratio=decrease',
      '-q:v', '3', path.join(frDir, '%05d.jpg'),
    ], { timeout: 180000 });
    count = fs.readdirSync(frDir).filter(f => f.endsWith('.jpg')).length;
  }
  const audioOut = path.join(frDir, 'audio.m4a');
  if (!fs.existsSync(audioOut)) {
    try {
      await execAsync('ffmpeg', [
        '-v', 'error', '-y', '-i', dst, '-map', '0:a:0?', '-vn', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', audioOut,
      ], { timeout: 60000 });
    } catch {}
  }
  return {
    name: safe,
    path: relPath,
    kind: 'video',
    seq: { seq: `media/${base}_frames/%05d.jpg`, fps: 30, count },
    thumb: `media/${base}_frames/00001.jpg`,
    dur: +(count / 30).toFixed(2),
    preview_audio: fs.existsSync(audioOut) ? `media/${base}_frames/audio.m4a` : undefined,
  };
}
