// AI Chat Editor + Multi-Provider API Key/Model Manager + Multi-Source Media Indexer routes.
// Endpoints:
//   GET  /api/ai-config                 -> public provider/model config (masked keys)
//   POST /api/ai-config                 -> save provider keys, per-model keys, models list, activeModelId
//   POST /api/ai-config/models          -> list live models from Gemini/OpenAI/Anthropic/Claude CLI
//   POST /api/ai-config/test            -> test connection for a model/key
//   GET  /api/media-index               -> read <project>/.studio/media_index.json
//   POST /api/media-index/scan          -> job: scan folder (ffprobe + thumbs + optional whisper/vision)
//   POST /api/media-index/pick-folder   -> native OS folder picker (Windows/macOS)
//   POST /api/chat/import-source        -> import & normalize a source file into <project>/media/
//   GET  /api/chat/history              -> read <project>/.studio/chat_history.json
//   POST /api/chat/history/clear        -> clear chat history
//   POST /api/chat                      -> SSE stream: multi-turn tool-calling AI video editor
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import {
  getPublicAiConfig,
  listRemoteModels,
  pickVisionModel,
  runAgentChat,
  simpleTextCall,
  testModelConnection,
  updateAiConfig,
} from '../../scripts/ai_providers.mjs';
import {
  importSourceToProject,
  indexSourceFolder,
  readMediaIndex,
  searchMediaIndex,
} from '../../scripts/media_index.mjs';
import { IS_MAC, IS_WIN } from '../../scripts/platform.mjs';
import { transcribe } from './25_transcribe.mjs';

export default ctx => {
  const readJson = f => {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
  };

  let ASSETS_CACHE = null;
  function loadAssets() {
    if (ASSETS_CACHE) return ASSETS_CACHE;
    const broll = readJson(path.join(ctx.SKILL, 'assets/broll/catalog.json')) || [];
    const sfx = readJson(path.join(ctx.SKILL, 'assets/sfx/catalog.json')) || [];
    const music = readJson(path.join(ctx.SKILL, 'assets/music/catalog.json')) || [];
    let hf = {};
    try {
      const raw = fs.readFileSync(path.join(ctx.SKILL, 'engine/hf/catalog.js'), 'utf8');
      const idx = raw.indexOf('window.HF_CATALOG = ');
      if (idx >= 0) {
        const jsonPart = raw.slice(idx + 'window.HF_CATALOG = '.length).trim().replace(/;\s*$/, '');
        hf = JSON.parse(jsonPart);
      }
    } catch {}
    ASSETS_CACHE = { broll, sfx, music, hf };
    return ASSETS_CACHE;
  }

  function pickFolderNative() {
    return new Promise((ok, bad) => {
      if (IS_WIN) {
        const ps = 'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = "Chọn thư mục chứa source video/ảnh"; if ($d.ShowDialog() -eq "OK") { Write-Output $d.SelectedPath }';
        return execFile('powershell', ['-NoProfile', '-STA', '-Command', ps], { encoding: 'utf8', timeout: 120000 }, (e, out) => {
          if (e) return bad(new Error('Không mở được hộp thoại chọn thư mục'));
          ok(out.trim());
        });
      }
      if (IS_MAC) {
        return execFile('osascript', ['-e', 'POSIX path of (choose folder with prompt "Chọn thư mục chứa source video/ảnh")'], { encoding: 'utf8', timeout: 120000 }, (e, out) => {
          ok(e ? '' : out.trim());
        });
      }
      ok('');
    });
  }

  function chatHistFile() {
    return ctx.P('.studio/chat_history.json');
  }
  function loadChatHistory() {
    return readJson(chatHistFile()) || [];
  }
  function saveChatHistory(list) {
    fs.mkdirSync(ctx.P('.studio'), { recursive: true });
    fs.writeFileSync(chatHistFile(), JSON.stringify(list.slice(-60), null, 1));
  }

  function summarizeTimeline(tl, cap, clientCtx = {}) {
    const clips = (tl.clips || []).map((c, i) => {
      const dur = Math.round((((c.out ?? 3) - (c.in || 0)) / (c.speed || 1)) * 100) / 100;
      const srcName = typeof c.src === 'string' ? c.src : (c.audio || c.src?.seq || 'clip');
      return {
        i,
        src: srcName,
        in: c.in || 0,
        out: c.out ?? 3,
        dur,
        speed: c.speed || 1,
        filter: c.filter?.preset || null,
        transition: c.transition || null,
        fit: c.fit || 'cover',
        mute: !!c.mute,
      };
    });
    const scenes = (tl.scenes || []).map((s, i) => ({
      i,
      type: s.type,
      t0: s.t0,
      t1: s.t1,
      text: s.lines?.map(l => l.text).join(' / ') || s.block || s.screen?.broll?.id || s.src || '',
    }));
    const caps = (cap || []).slice(0, 60).map((c, i) => ({
      i,
      t0: c.t0,
      t1: c.t1,
      text: (c.words || []).map(w => w.w).join(' '),
    }));
    const idx = readMediaIndex(ctx.project.dir);
    return {
      projectDir: ctx.project.dir,
      aspect: (tl.height || 1280) > (tl.width || 720) ? '9:16 (dọc)' : '16:9 (ngang)',
      width: tl.width || 720,
      height: tl.height || 1280,
      duration: tl.duration || 0,
      pack: tl.pack || 'slate',
      caption_style: tl.caption_style || '',
      playhead: clientCtx.T ?? 0,
      selected: clientCtx.selected || null,
      clipsCount: clips.length,
      clips: clips.slice(0, 25),
      scenesCount: scenes.length,
      scenes: scenes.slice(0, 35),
      captionsCount: (cap || []).length,
      captionsSample: caps,
      music: tl.audio?.music || [],
      sfxCount: (tl.audio?.sfx || []).length,
      mediaIndexCount: idx.items.length,
      mediaIndexFolders: idx.folders,
    };
  }

  return async (req, res, p) => {
    if (p === '/api/ai-config') {
      if (req.method === 'GET') return ctx.json(res, getPublicAiConfig()), true;
      if (req.method === 'POST') return ctx.json(res, updateAiConfig(await ctx.body(req))), true;
    }
    if (p === '/api/ai-config/models' && req.method === 'POST') {
      const models = await listRemoteModels(await ctx.body(req));
      return ctx.json(res, { models }), true;
    }
    if (p === '/api/ai-config/test' && req.method === 'POST') {
      const r = await testModelConnection(await ctx.body(req));
      return ctx.json(res, r), true;
    }

    if (p === '/api/media-index' && req.method === 'GET') {
      if (!ctx.project) return ctx.json(res, { folders: [], items: [] }), true;
      return ctx.json(res, readMediaIndex(ctx.project.dir)), true;
    }
    if (p === '/api/media-index/pick-folder' && req.method === 'POST') {
      const folder = await pickFolderNative();
      return ctx.json(res, { folder }), true;
    }
    if (p === '/api/media-index/scan' && req.method === 'POST') {
      if (!ctx.project) return ctx.json(res, { error: 'Chưa mở dự án' }, 400), true;
      const b = await ctx.body(req);
      const ok = ctx.startJob('media_index', async () => {
        ctx.job.step = 'Đang quét thư mục nguồn…';
        const r = await indexSourceFolder({
          projectDir: ctx.project.dir,
          folderPath: b.folderPath || '',
          useVision: b.useVision !== false,
          useTranscribe: !!b.useTranscribe,
          modelId: b.modelId || '',
          onProgress: (prog, step) => {
            ctx.job.progress = prog;
            ctx.job.step = step;
          },
        });
        ctx.job.out = { indexed: r.indexed, total: r.total, visionUsed: r.visionUsed };
      });
      return ctx.json(res, ok ? { ok: true } : { ok: false, error: 'Đang có tác vụ khác chạy' }), true;
    }

    if (p === '/api/chat/import-source' && req.method === 'POST') {
      if (!ctx.project) return ctx.json(res, { error: 'Chưa mở dự án' }, 400), true;
      const b = await ctx.body(req);
      const imported = await importSourceToProject(b.src, ctx.project.dir);
      return ctx.json(res, imported), true;
    }

    if (p === '/api/chat/history' && req.method === 'GET') {
      return ctx.json(res, ctx.project ? loadChatHistory() : []), true;
    }
    if (p === '/api/chat/history/clear' && req.method === 'POST') {
      if (ctx.project) saveChatHistory([]);
      return ctx.json(res, { ok: true }), true;
    }

    if (p === '/api/chat' && req.method === 'POST') {
      if (!ctx.project) return ctx.json(res, { error: 'Chưa mở dự án' }, 400), true;
      const b = await ctx.body(req);
      const messages = Array.isArray(b.messages) ? b.messages : [];
      const proj = ctx.readProject();
      let tl = b.timeline && typeof b.timeline === 'object' ? b.timeline : proj.timeline;
      let cap = Array.isArray(b.captions) ? b.captions : proj.captions;
      const clientCtx = b.context || {};

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      const emit = (event, data) => {
        if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      const queuedActions = [];
      let transcribedState = null;
      const assets = loadAssets();

      const runLocal = (cmd, argv, onLine) => new Promise((ok, bad) => {
        const proc = spawn(cmd, argv, { cwd: ctx.project.dir || process.cwd(), windowsHide: true });
        let rest = '', log = '';
        const feed = d => {
          const s = d.toString();
          log = (log + s).slice(-4000);
          const ls = (rest + s).split(/[\r\n]/);
          rest = ls.pop() || '';
          for (const l of ls) if (l && onLine) try { onLine(l); } catch {}
        };
        proc.stdout.on('data', feed);
        proc.stderr.on('data', feed);
        proc.on('error', e => bad(new Error(`Không chạy được ${path.basename(cmd)}: ${e.message}`)));
        proc.on('close', code => (code === 0 ? ok(log) : bad(new Error(`${path.basename(cmd)} lỗi (mã ${code}): ${log.slice(-300)}`))));
      });

      const tools = [
        {
          name: 'transcribe_timeline',
          description: 'Nghe và nhận diện toàn bộ lời nói trong video trên Timeline (dùng Whisper chạy local, miễn phí) để tạo phụ đề có mốc thời gian từng giây. BẮT BUỘC gọi tool này trước nếu captionsCount == 0 mà bạn cần đọc nội dung video để thêm text, phụ đề, hiệu ứng hoặc B-roll.',
          parameters: {
            type: 'object',
            properties: {
              model: { type: 'string', enum: ['large-v3-turbo', 'small'], description: 'large-v3-turbo (chính xác cao ~2% sai, mặc định) hoặc small (nhanh hơn)' },
              lang: { type: 'string', enum: ['vi', 'auto'], description: 'Ngôn ngữ video (mặc định vi)' },
            },
          },
        },
        {
          name: 'inspect_video_frames',
          description: 'Trích 4 khung hình đại diện từ video trên Timeline để AI Vision mô tả hình ảnh/bối cảnh/sản phẩm trong video (chỉ hoạt động nếu có cấu hình key model Vision như Gemini/OpenRouter/OpenAI/Claude).',
          parameters: {
            type: 'object',
            properties: {
              question: { type: 'string', description: 'Câu hỏi hoặc điểm cần quan sát trong khung hình' },
            },
          },
        },
        {
          name: 'get_timeline_details',
          description: 'Lấy chi tiết JSON hiện tại của một phần timeline (clips, scenes, captions, audio) khi bản tóm tắt chưa đủ.',
          parameters: {
            type: 'object',
            properties: {
              section: { type: 'string', enum: ['clips', 'scenes', 'captions', 'audio'] },
              from: { type: 'number', description: 'Chỉ số bắt đầu (tuỳ chọn)' },
              limit: { type: 'number', description: 'Số lượng tối đa (mặc định 40)' },
            },
            required: ['section'],
          },
        },
        {
          name: 'search_source_media',
          description: 'Tìm kiếm video/ảnh thô trong thư mục source đã quét (media_index.json) và thư mục media/ của dự án để chọn source đưa vào timeline.',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string', description: 'Từ khoá nội dung cảnh, đồ vật, lời thoại, hoặc để rỗng để liệt kê tất cả source đã index' },
            },
          },
        },
        {
          name: 'import_source_media',
          description: 'Chuẩn bị (tạo frames & audio) để nhập một source video/ảnh tìm được từ media_index vào dự án trước khi add vào timeline.',
          parameters: {
            type: 'object',
            properties: {
              sourceIdOrPath: { type: 'string', description: 'id, relPath, name hoặc absPath từ search_source_media' },
            },
            required: ['sourceIdOrPath'],
          },
        },
        {
          name: 'search_assets',
          description: 'Tìm kiếm hiệu ứng, HyperFrames blocks, B-roll động, nhạc nền, SFX, gói style, chuyển cảnh, bộ lọc màu có sẵn trong Studio.',
          parameters: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['broll', 'hf', 'sfx', 'music', 'packs'] },
              query: { type: 'string', description: 'Từ khoá tìm kiếm' },
            },
            required: ['kind'],
          },
        },
        {
          name: 'queue_timeline_actions',
          description: 'Đưa các thao tác chỉnh sửa video vào hàng đợi để thực thi trực tiếp lên Timeline và Preview (hỗ trợ Undo). Có thể gọi nhiều thao tác cùng lúc.',
          parameters: {
            type: 'object',
            properties: {
              actions: {
                type: 'array',
                description: 'Danh sách thao tác edit timeline',
                items: {
                  type: 'object',
                  properties: {
                    type: {
                      type: 'string',
                      enum: [
                        'insert_clip',
                        'edit_clip',
                        'delete_clip',
                        'move_clip',
                        'split_clip',
                        'cut_range',
                        'add_text',
                        'add_sticker',
                        'add_broll_card',
                        'add_hf',
                        'add_photo_overlay',
                        'add_scene',
                        'edit_scene',
                        'delete_scene',
                        'edit_caption',
                        'add_sfx',
                        'add_music',
                        'set_project',
                        'apply_pack_recipe',
                        'seek',
                      ],
                    },
                    params: {
                      type: 'object',
                      description: 'Tham số theo từng loại action (t0, t1, text, media, in, out, at, index, speed, filter, transition, name, mood, pack, caption_style, block, vars, texts, scene, ...)',
                    },
                  },
                  required: ['type'],
                },
              },
            },
            required: ['actions'],
          },
        },
      ];

      const executeTool = async (name, args) => {
        if (name === 'transcribe_timeline') {
          if (!tl.clips?.length && !tl.audio?.voice) {
            return { error: 'Timeline chưa có clip video hoặc giọng nói nào để nghe.' };
          }
          // Persist the client's unsaved timeline so mix_audio.py / transcribe() sees the exact clips.
          ctx.save({ timeline: tl, captions: cap });
          let lastStep = 'Đang nghe giọng nói trong video (Whisper)…';
          const localJob = {
            log: '',
            progress: 0,
            set step(v) {
              lastStep = v;
              emit('status', { text: v });
            },
            get step() { return lastStep; },
          };
          emit('status', { text: 'Đang lấy tiếng nói & nhận diện lời thoại (Whisper)…' });
          const ctxShim = { ...ctx, job: localJob, run: runLocal };
          await transcribe(ctxShim, {
            model: ['small', 'large-v3-turbo'].includes(args.model) ? args.model : 'large-v3-turbo',
            lang: args.lang === 'auto' ? 'auto' : 'vi',
            max: 4,
          });
          const refreshed = ctx.readProject();
          tl = refreshed.timeline;
          cap = refreshed.captions;
          transcribedState = {
            captions: cap,
            captionsPath: tl.captions || 'work/captions.json',
          };
          const lines = cap.map((c, i) => ({
            i,
            t0: c.t0,
            t1: c.t1,
            text: (c.words || []).map(w => w.w).join(' '),
          }));
          return {
            summary: `Đã nghe xong: ${lines.length} dòng phụ đề`,
            duration: tl.duration,
            captionsCount: lines.length,
            transcript: lines.slice(0, 120),
          };
        }
        if (name === 'inspect_video_frames') {
          const vision = pickVisionModel(b.modelId);
          if (!vision) {
            return { error: 'Chưa có key model Vision (Gemini / OpenRouter / OpenAI / Claude) để xem khung hình. Hãy dùng transcribe_timeline để đọc lời thoại.' };
          }
          const clips = tl.clips || [];
          const imgs = [];
          const tmpFrames = [];
          try {
            if (clips.length) {
              const picks = [0, 0.25, 0.55, 0.85];
              for (const frac of picks) {
                const c = clips[Math.min(clips.length - 1, Math.floor(frac * clips.length))];
                if (typeof c.src === 'string') {
                  const fp = ctx.under(ctx.project.dir, c.src);
                  if (fp && fs.existsSync(fp)) imgs.push({ mimeType: 'image/jpeg', base64: fs.readFileSync(fp).toString('base64') });
                } else if (c.src?.seq) {
                  const inT = c.in || 0, outT = c.out ?? 3, fps = c.src.fps || 30;
                  const sampleT = inT + (outT - inT) * frac;
                  const n = Math.min(c.src.count || 1, Math.max(1, Math.floor(sampleT * fps) + 1));
                  const rel = c.src.seq.replace(/%0(\d)d/, (_, w) => String(n).padStart(+w, '0'));
                  const fp = ctx.under(ctx.project.dir, rel);
                  if (fp && fs.existsSync(fp)) imgs.push({ mimeType: 'image/jpeg', base64: fs.readFileSync(fp).toString('base64') });
                }
              }
            }
            if (!imgs.length) return { error: 'Không trích được khung hình nào từ Timeline.' };
            emit('status', { text: `Đang phân tích ${imgs.length} khung hình bằng ${vision.model.name}…` });
            const desc = await simpleTextCall({
              model: vision.model,
              auth: vision.auth,
              userText: `${args.question || 'Mô tả chi tiết nội dung hình ảnh, nhân vật, sản phẩm, bối cảnh và gợi ý các text/hiệu ứng phù hợp cho video này bằng tiếng Việt.'}`,
              images: imgs.slice(0, 4),
              maxTokens: 600,
            });
            return { summary: `Đã xem ${imgs.length} khung hình`, visualDescription: desc };
          } finally {
            for (const f of tmpFrames) fs.rmSync(f, { force: true });
          }
        }
        if (name === 'get_timeline_details') {
          const sec = args.section;
          const from = Math.max(0, Number(args.from) || 0);
          const limit = Math.min(120, Math.max(1, Number(args.limit) || 60));
          if (sec === 'clips') return { clips: (tl.clips || []).slice(from, from + limit), total: (tl.clips || []).length };
          if (sec === 'scenes') return { scenes: (tl.scenes || []).slice(from, from + limit), total: (tl.scenes || []).length };
          if (sec === 'captions') {
            return {
              captions: cap.slice(from, from + limit).map((c, idx) => ({
                i: from + idx,
                t0: c.t0,
                t1: c.t1,
                text: (c.words || []).map(w => w.w).join(' '),
              })),
              total: cap.length,
            };
          }
          if (sec === 'audio') return { audio: tl.audio || {} };
          return { error: 'Unknown section' };
        }
        if (name === 'search_source_media') {
          const q = String(args.query || '');
          const indexed = searchMediaIndex(ctx.project.dir, q);
          const mediaDir = ctx.P('media');
          let localMedia = [];
          if (fs.existsSync(mediaDir)) {
            localMedia = fs.readdirSync(mediaDir)
              .filter(f => !f.startsWith('.') && /\.(mp4|mov|m4v|webm|mkv|jpe?g|png|webp)$/i.test(f))
              .map(f => ({ name: f, relPath: `media/${f}`, inProjectMedia: true }));
          }
          return {
            summary: `Tìm thấy ${indexed.length} file đã index, ${localMedia.length} file trong media/`,
            indexed: indexed.map(x => ({
              id: x.id, name: x.name, kind: x.kind, dur: x.dur, width: x.width, height: x.height,
              relPath: x.relPath, absPath: x.absPath, summary: x.summary, tags: x.tags,
              sceneType: x.sceneType, suggestedIn: x.suggestedIn, suggestedOut: x.suggestedOut,
              transcript: x.transcript ? x.transcript.slice(0, 200) : '',
            })),
            projectMedia: localMedia,
          };
        }
        if (name === 'import_source_media') {
          const imported = await importSourceToProject(args.sourceIdOrPath, ctx.project.dir);
          return {
            summary: `Đã nhập "${imported.name}" (${imported.dur || 3}s) vào media/`,
            media: imported,
          };
        }
        if (name === 'search_assets') {
          const q = String(args.query || '').toLowerCase();
          const words = q.split(/\s+/).filter(Boolean);
          const match = str => !words.length || words.every(w => str.toLowerCase().includes(w));
          if (args.kind === 'broll') {
            const hits = [];
            for (const b of assets.broll) {
              if (b.pal !== 'ember' && words.length === 0) continue;
              const hay = `${b.id} ${b.topic} ${b.template} ${b.text || ''} ${(b.tags || []).join(' ')}`;
              if (match(hay)) {
                hits.push({ id: b.id, template: b.template, text: b.text, topic: b.topic });
                if (hits.length >= 20) break;
              }
            }
            return { summary: `${hits.length} b-roll động`, items: hits };
          }
          if (args.kind === 'hf') {
            const hits = Object.entries(assets.hf)
              .filter(([id, v]) => match(`${id} ${v.label} ${v.title} ${(v.tags || []).join(' ')}`))
              .slice(0, 20)
              .map(([id, v]) => ({ block: id, label: v.label, dur: v.dur, layer: v.layer, vars: (v.vars || []).map(x => x.id), textsCount: (v.texts || []).length }));
            return { summary: `${hits.length} khối HyperFrames`, items: hits };
          }
          if (args.kind === 'sfx') {
            const hits = assets.sfx
              .filter(s => match(`${s.name} ${s.cat} ${(s.tags || []).join(' ')} ${s.use || ''}`))
              .slice(0, 25)
              .map(s => ({ name: s.name, cat: s.cat, dur: s.dur, use: s.use }));
            return { summary: `${hits.length} SFX`, items: hits };
          }
          if (args.kind === 'music') {
            const hits = assets.music
              .filter(m => match(`${m.name} ${m.mood} ${m.use || ''}`))
              .slice(0, 20)
              .map(m => ({ name: m.name, mood: m.mood, bpm: m.bpm, dur: m.dur, use: m.use }));
            return { summary: `${hits.length} nhạc nền`, items: hits };
          }
          if (args.kind === 'packs') {
            const packs = (clientCtx.packs || []).filter(pk => match(`${pk.id} ${pk.name} ${pk.desc || ''}`));
            return {
              summary: `${packs.length} gói style`,
              packs: packs.slice(0, 20),
              captionStyles: (clientCtx.captionStyles || []).slice(0, 30),
              filters: ['warm', 'cool', 'vivid', 'bw', 'film', 'fade', 'night', 'pop'],
              transitions: ['fade', 'dissolve', 'slide_l', 'slide_r', 'slide_up', 'push', 'zoom', 'zoom_out', 'blur', 'whip', 'spin', 'wipe', 'circle', 'flash', 'glitch'],
            };
          }
          return { error: 'Unknown asset kind' };
        }
        if (name === 'queue_timeline_actions') {
          const acts = Array.isArray(args.actions) ? args.actions : [];
          queuedActions.push(...acts);
          return {
            summary: `Đã xếp hàng ${acts.length} thao tác edit timeline`,
            queuedCount: queuedActions.length,
          };
        }
        return { error: `Tool không tồn tại: ${name}` };
      };

      const summary = summarizeTimeline(tl, cap, clientCtx);
      const systemPrompt = `Bạn là Trợ lý AI Dựng Video tích hợp ngay bên cạnh Timeline của **Edit AI Video**.
Nhiệm vụ: hiểu yêu cầu tiếng Việt tự nhiên của người dùng, tra cứu source video / hiệu ứng / timeline bằng tools, và dùng tool \`queue_timeline_actions\` để trực tiếp chỉnh sửa video trên Timeline.

Trạng thái dự án hiện tại:
${JSON.stringify(summary, null, 1)}

Hướng dẫn sử dụng actions trong \`queue_timeline_actions\`:
1. **Thêm source video/ảnh vào track chính** (\`insert_clip\`):
   - Trước tiên gọi \`search_source_media\`. Nếu file nằm ngoài \`media/\` (hoặc chưa có \`seq\`), BẮT BUỘC gọi \`import_source_media\` trước để lấy object \`media\` chuẩn.
   - Sau đó gọi \`insert_clip\` với params: \`{ media: <object từ import_source_media hoặc path trong media/>, in: 0, out: 4, at: <giây chèn hoặc null = cuối/playhead>, speed: 1, fit: "blurfill"|"cover"|"contain", transition: { type: "dissolve", dur: 0.4 } }\`.
2. **Sửa / Xoá / Tách / Di chuyển clip** (\`edit_clip\`, \`delete_clip\`, \`move_clip\`, \`split_clip\`, \`cut_range\`):
   - \`edit_clip\`: \`{ index, in?, out?, speed?, volume?, mute?, fit?, filter?: "warm"|"cool"|"vivid"|"bw"|"film"|"fade"|"night"|"pop"|"", transition?: {type, dur}|null }\`
   - \`cut_range\`: \`{ t0, t1 }\` (cắt bỏ đoạn thời gian đầu ra [t0, t1] có ripple tự dồn).
3. **Thêm Chữ** (\`add_text\`):
   - \`{ text, t0, t1, style?: "yellow"|"white"|"neon"|"red"|"gradient"|"box"|"minimal", size?: 56, anim?: "pop"|"fade"|"slide_l"|"slide_r"|"drop"|"blur_zoom"|"fly"|"tumble"|"type", x?, y?, color? }\`
   - Lưu ý khung dọc 9:16 dùng tọa độ chuẩn 720×1280 (y chữ thường ~260–950, tránh vùng phụ đề 1000–1200); khung ngang 16:9 dùng 1280×720.
4. **Thêm Sticker / B-roll / HyperFrames / Ảnh phủ / Scene bất kỳ**:
   - \`add_sticker\`: \`{ emoji: "🔥", t0, t1, x?, y?, size?: 160 }\`
   - \`add_broll_card\`: \`{ id: "<id từ search_assets broll>", text?: "CHỮ NGẮN", t0, t1 }\`
   - \`add_hf\`: \`{ block: "<block từ search_assets hf>", t0, t1, vars?: {...}, texts?: {"0": "..."} }\`
   - \`add_photo_overlay\`: \`{ media: <media object hoặc path>, t0, t1, mode?: "full"|"card" }\`
   - \`edit_scene\` / \`delete_scene\`: \`{ index, patch }\` / \`{ index }\`
5. **Âm thanh & Cài đặt dự án**:
   - \`add_sfx\`: \`{ name: "<tên từ search_assets sfx>", t, gain?: -14 }\`
   - \`add_music\`: \`{ mood: "<name/mood từ search_assets music>", t0?: 0, t1?: duration, gain?: -18 }\`
   - \`set_project\`: \`{ pack?, caption_style?, title? }\`
   - \`apply_pack_recipe\`: \`{ pack, title? }\` (dựng tự động toàn bộ video theo gói style)
   - \`seek\`: \`{ t }\` (tua playhead tới vị trí t)

Nguyên tắc BẮT BUỘC:
- **Nếu \`captionsCount === 0\` và \`clipsCount > 0\`** mà người dùng yêu cầu *tự động đọc video, thêm text/phụ đề/hiệu ứng/B-roll theo nội dung video*: BẮT BUỘC gọi \`transcribe_timeline\` trước để nghe toàn bộ lời nói trong video! KHÔNG ĐƯỢC tự bịa chữ chung chung kiểu "Tiêu đề video" khi chưa nghe video.
- Sau khi có lời thoại (\`transcript\`), đọc kỹ nội dung từ đầu đến cuối video và dùng \`queue_timeline_actions\` để tạo **nhiều điểm nhấn rải đều xuyên suốt toàn bộ thời lượng video** (ví dụ: 5–12 \`add_text\` cho các ý chính/hook/con số/CTA đúng lúc người nói nhắc tới, kèm \`add_sfx\` từ \`search_assets(kind="sfx")\`, \`add_broll_card\`/\`add_hf\` phù hợp, và bật phụ đề \`set_project({ caption_style: "slate" })\` hoặc \`"tiktok"\` nếu chưa có).
- Khi người dùng yêu cầu chỉnh sửa, hãy thực hiện ngay bằng \`queue_timeline_actions\` (không chỉ nói suông!).
- Nếu người dùng nhắc cụ thể "tại đây" hoặc "tại playhead", dùng \`playhead\` (${summary.playhead}s).
- Nếu chưa có source video nào trong \`media_index\` và người dùng bảo chọn từ thư mục source ngoài, hãy hướng dẫn bấm **Source** để quét thư mục.
- Trả lời bằng tiếng Việt ngắn gọn, rõ ràng những gì đã đọc và đã thêm vào Timeline.`;

      try {
        const result = await runAgentChat({
          messages,
          modelId: b.modelId,
          systemPrompt,
          tools,
          executeTool,
          onEvent: ev => emit(ev.type, ev),
          maxSteps: 10,
        });
        const newHist = [
          ...messages.slice(-40),
          { role: 'assistant', content: result.reply, actions: queuedActions, model: result.modelUsed?.name || '' },
        ];
        saveChatHistory(newHist);
        emit('done', {
          reply: result.reply,
          actions: queuedActions,
          transcribed: transcribedState,
          modelUsed: result.modelUsed ? { id: result.modelUsed.id, name: result.modelUsed.name, provider: result.modelUsed.provider } : null,
          toolLog: result.toolLog,
        });
      } catch (err) {
        emit('error', { error: err.message });
      } finally {
        if (!res.writableEnded) res.end();
      }
      return true;
    }

    return false;
  };
};
