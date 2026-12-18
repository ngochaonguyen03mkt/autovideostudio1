// Âm thanh+ (references/audio.md): A/B nghe thử làm sạch giọng, đo độ dài file cho track âm thanh, trộn thử (mix_audio.py).
//   POST /api/audio/ab    {src, ss, dur?, clean:{preset,…}} → {a, b}  (5 s gốc / đã làm sạch, cùng -16 LUFS, trong .studio/)
//   GET  /api/audio/probe?file=media/x.mp3 → {dur}
//   POST /api/audio/mix   → job: chạy mix_audio.py → {out: work/mix.wav}
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const sh = (cmd, argv) => new Promise((ok, bad) => execFile(cmd, argv, { maxBuffer: 1 << 24 }, (e, out, err) => (e ? bad(new Error((err || e.message).toString().trim().split('\n').pop())) : ok(out.toString()))));

export default ctx => async (req, res, p, u) => {
  if (!p.startsWith('/api/audio/')) return false;
  const { json, project } = ctx;
  if (!project) return json(res, { error: 'Chưa mở dự án' }, 400), true;
  const inProj = rel => rel && ctx.under(project.dir, rel);
  if (p === '/api/audio/probe') {
    const f = inProj(u.searchParams.get('file') || '');
    if (!f || !fs.existsSync(f)) return json(res, { error: 'không thấy file' }, 404), true;
    const d = await sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).catch(() => '0');
    return json(res, { dur: +(+d || 0).toFixed(3) }), true;
  }
  if (p === '/api/audio/ab' && req.method === 'POST') {
    const b = await ctx.body(req), f = inProj(b.src || '');
    if (!f || !fs.existsSync(f)) return json(res, { error: 'Không thấy file giọng của clip tại playhead' }, 404), true;
    const ss = Math.max(0, +b.ss || 0), dur = Math.min(10, Math.max(1, +b.dur || 5)), st = ctx.stamp();
    const dir = ctx.P('.studio/ab');
    fs.mkdirSync(dir, { recursive: true });
    for (const x of fs.readdirSync(dir)) fs.rmSync(path.join(dir, x), { force: true });
    const A = path.join(dir, `orig_${st}.wav`), B = path.join(dir, `clean_${st}.wav`);
    const { preset = 'vua', ...over } = b.clean || {};
    try {
      // the original is loudness-matched to the cleaned one (-16 LUFS) so A/B judges clarity, not volume
      await Promise.all([
        sh('ffmpeg', ['-v', 'error', '-y', '-ss', String(ss), '-t', String(dur), '-i', f, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=7,aresample=48000', '-ac', '2', A]),
        sh(ctx.PY, ['-I', '-X', 'utf8', path.join(ctx.SKILL, 'scripts/voice_clean.py'), f, B, '--preset', preset === 'off' ? 'vua' : preset, '--json', JSON.stringify(over), '--ss', String(ss), '--t', String(dur)]),
      ]);
    } catch (e) { return json(res, { error: 'Không tạo được bản nghe thử: ' + e.message }, 500), true; }
    return json(res, { a: path.relative(project.dir, A), b: path.relative(project.dir, B) }), true;
  }
  if (p === '/api/audio/extract' && req.method === 'POST') {
    const b = await ctx.body(req), f = inProj(b.src || '');
    if (!f || !fs.existsSync(f)) return json(res, { error: 'Không thấy file nguồn của video' }, 404), true;
    const mediaDir = ctx.P('media');
    fs.mkdirSync(mediaDir, { recursive: true });
    const outName = `extracted_${ctx.stamp()}.wav`, out = path.join(mediaDir, outName);
    const tIn = Math.max(0, +b.in || 0), tOut = b.out != null ? Math.max(tIn + 0.05, +b.out) : null;
    let sp = Math.min(4, Math.max(0.25, +b.speed || 1));
    const chain = [];
    if (Math.abs(sp - 1) > 1e-3) {
      let rem = sp;
      while (rem > 2.0) { chain.push('atempo=2.0'); rem /= 2.0; }
      while (rem < 0.5) { chain.push('atempo=0.5'); rem /= 0.5; }
      chain.push(`atempo=${rem.toFixed(4)}`);
    }
    chain.push('aresample=48000');
    const argv = ['-v', 'error', '-y', '-ss', String(tIn), ...(tOut != null ? ['-to', String(tOut)] : []), '-i', f, '-vn', '-af', chain.join(','), '-ac', '2', out];
    try {
      await sh('ffmpeg', argv);
      const d = await sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).catch(() => '0');
      return json(res, { file: `media/${outName}`, dur: +(+d || 0).toFixed(3) }), true;
    } catch (e) { return json(res, { error: 'Không trích xuất được âm thanh: ' + e.message }, 500), true; }
  }
  if (p === '/api/audio/separate' && req.method === 'POST') {
    const b = await ctx.body(req), f = inProj(b.src || ''), mode = b.mode === 'noise' ? 'noise' : b.mode === 'voice' ? 'voice' : null;
    if (!f || !fs.existsSync(f)) return json(res, { error: 'Không thấy file âm thanh nguồn' }, 404), true;
    if (!mode) return json(res, { error: 'Chế độ tách không hợp lệ' }, 400), true;
    const mediaDir = ctx.P('media');
    fs.mkdirSync(mediaDir, { recursive: true });
    const stem = path.basename(f, path.extname(f)).replace(/_(giongnoi|tapam)(_\d{4}-\d{2}-\d{2}T[\d-]+)?$/, '');
    const outName = `${stem}_${mode === 'voice' ? 'giongnoi' : 'tapam'}_${ctx.stamp()}.wav`, out = path.join(mediaDir, outName);
    try {
      await sh(ctx.PY, ['-I', '-X', 'utf8', path.join(ctx.SKILL, 'scripts/audio_separate.py'), f, out, '--mode', mode]);
      const d = await sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).catch(() => '0');
      return json(res, { file: `media/${outName}`, dur: +(+d || 0).toFixed(3) }), true;
    } catch (e) { return json(res, { error: 'Lỗi tách âm thanh: ' + e.message }, 500), true; }
  }
  if (p === '/api/audio/mix' && req.method === 'POST') {
    const ok = ctx.startJob('mix', async () => {
      ctx.job.step = 'Trộn âm thanh (làm sạch giọng, hạ nhạc, track phụ, -14 LUFS)';
      await ctx.run(ctx.PY, ['-I', '-X', 'utf8', path.join(ctx.SKILL, 'scripts/mix_audio.py'), project.tlFile]);
      const tl = JSON.parse(fs.readFileSync(project.tlFile, 'utf8'));
      ctx.job.out = tl.audio?.mix || 'work/mix.wav';
    }, {});
    if (ok === false) return json(res, { error: 'Đang có tác vụ khác' }, 409), true;
    return json(res, { ok: true }), true;
  }
  return false;
};
