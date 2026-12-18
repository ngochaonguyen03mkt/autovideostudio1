// AI Chatbot Sidebar + Multi-Provider Key/Model Manager + Media Indexer + Live Timeline Executor.
// Server: studio/routes/95_chat.mjs · scripts/ai_providers.mjs · scripts/media_index.mjs
'use strict';
(() => {
  const S = Studio;
  const { $, esc, fmt } = S;

  const css = document.createElement('style');
  css.textContent = `
  #chatdock { position: absolute; top: 50px; right: 0; bottom: 0; width: var(--chatw); background: var(--bg1); border-left: 1px solid var(--line); display: flex; flex-direction: column; overflow: hidden; z-index: 4; }
  body.chat-closed #chatdock { display: none; }
  #chat-resizer { position: absolute; left: -3px; top: 0; bottom: 0; width: 6px; cursor: ew-resize; z-index: 8; }
  #chat-resizer:hover, #chat-resizer.on { background: var(--acc-line); }
  .cd-head { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--line); background: var(--bg1); flex: none; }
  .cd-head .cd-title { display: flex; align-items: center; gap: 6px; font-weight: 700; font-size: 13px; white-space: nowrap; }
  .cd-head .cd-title .ti { color: var(--acc); font-size: 17px; }
  .cd-head select { flex: 1; min-width: 0; height: 29px; padding: 3px 22px 3px 8px; font-size: 11.5px; font-weight: 600; background-color: var(--bg2); }
  .cd-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); background: var(--bg2); font-size: 11px; flex: none; flex-wrap: wrap; }
  .cd-pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--line2); background: var(--bg1); color: var(--tx2); cursor: pointer; font-size: 11px; }
  .cd-pill:hover { border-color: var(--acc-line); color: var(--tx); }
  .cd-pill.on { background: var(--acc-soft); border-color: var(--acc-line); color: #FFFFFF; }
  .cd-feed { flex: 1; overflow-y: auto; padding: 12px 11px; display: flex; flex-direction: column; gap: 10px; }
  .cd-empty { margin: auto 0; text-align: center; padding: 16px 10px; color: var(--tx2); }
  .cd-empty .ti-robot { font-size: 36px; color: var(--acc); display: block; margin-bottom: 8px; }
  .cd-empty p { color: var(--tx3); font-size: 11.5px; line-height: 1.5; margin: 4px 0 12px; }
  .cd-qlist { display: flex; flex-direction: column; gap: 6px; text-align: left; }
  .cd-q { justify-content: flex-start; text-align: left; white-space: normal; line-height: 1.35; padding: 8px 10px; background: var(--bg2); border-color: var(--line2); font-size: 11.5px; color: var(--tx2); }
  .cd-q:hover { border-color: var(--acc-line); color: var(--tx); }
  .cd-msg { display: flex; flex-direction: column; gap: 5px; max-width: 100%; }
  .cd-msg.user { align-items: flex-end; }
  .cd-msg.assistant { align-items: flex-start; }
  .cd-bub { padding: 9px 11px; border-radius: 10px; font-size: 12.2px; line-height: 1.5; max-width: 94%; word-break: break-word; white-space: pre-wrap; }
  .cd-msg.user .cd-bub { background: #FFFFFF; color: #09090A; font-weight: 500; border-bottom-right-radius: 3px; }
  .cd-msg.assistant .cd-bub { background: var(--bg2); border: 1px solid var(--line2); color: var(--tx); border-bottom-left-radius: 3px; }
  .cd-msg.err .cd-bub { background: rgba(248,113,113,.12); border: 1px solid rgba(248,113,113,.35); color: #FCA5A5; }
  .cd-meta { font-size: 10px; color: var(--tx3); display: flex; align-items: center; gap: 6px; }
  .cd-tools { display: flex; flex-wrap: wrap; gap: 4px; max-width: 95%; }
  .cd-tbadge { font-size: 10.5px; padding: 2px 7px; border-radius: 6px; background: var(--bg3); border: 1px solid var(--line2); color: var(--tx2); display: inline-flex; align-items: center; gap: 4px; }
  .cd-acts-card { width: 95%; background: rgba(255,255,255,.06); border: 1px solid var(--acc-line); border-radius: 9px; padding: 8px 10px; font-size: 11.5px; }
  .cd-acts-card .hd { display: flex; align-items: center; gap: 6px; font-weight: 600; color: #FFFFFF; margin-bottom: 5px; }
  .cd-acts-card ul { margin: 0 0 7px; padding-left: 16px; color: var(--tx2); line-height: 1.45; font-size: 11px; }
  .cd-acts-card .btns { display: flex; gap: 6px; }
  .cd-live { padding: 7px 10px; border-radius: 8px; background: var(--bg2); border: 1px dashed var(--acc-line); font-size: 11.5px; color: var(--tx2); display: flex; flex-direction: column; gap: 4px; }
  .cd-live .st { display: flex; align-items: center; gap: 6px; color: #FFFFFF; font-weight: 600; }
  .cd-foot { padding: 8px 10px 10px; border-top: 1px solid var(--line); background: var(--bg1); flex: none; }
  .cd-ctx-row { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 6px; align-items: center; }
  .cd-inp-wrap { display: flex; gap: 6px; align-items: flex-end; }
  .cd-inp-wrap textarea { min-height: 44px; max-height: 140px; padding: 8px 10px; font-size: 12px; background: var(--bg2); resize: none; }
  .cd-inp-wrap button.send { height: 44px; width: 44px; padding: 0; justify-content: center; flex: none; }

  /* Modal extensions for API Key / Model Manager & Media Indexer */
  #modal .box.wide { width: min(760px, 94vw); }
  .km-tabs { display: flex; gap: 6px; margin-bottom: 12px; border-bottom: 1px solid var(--line); padding-bottom: 8px; }
  .km-tabs button.on { background: var(--acc-soft); border-color: var(--acc-line); color: #FFFFFF; font-weight: 600; }
  .km-card { background: var(--bg1); border: 1px solid var(--line2); border-radius: 9px; padding: 10px 12px; margin-bottom: 8px; }
  .km-card h4 { margin: 0 0 4px; font-size: 12.5px; display: flex; align-items: center; gap: 7px; }
  .km-badge { font-size: 10px; padding: 1px 6px; border-radius: 999px; font-weight: 600; background: var(--bg3); color: var(--tx2); }
  .km-badge.ok { background: rgba(52,211,153,.15); color: var(--ok); }
  .km-badge.warn { background: rgba(251,191,36,.15); color: var(--warn); }
  .km-mrow { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg1); margin-bottom: 6px; }
  .km-mrow.act { border-color: var(--acc-line); background: var(--acc-soft); }
  .km-mrow .info { flex: 1; min-width: 0; }
  .km-mrow .info b { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 12.5px; }
  .km-mrow .info small { color: var(--tx3); font-size: 11px; display: block; }
  .mi-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; max-height: 46vh; overflow-y: auto; margin-top: 10px; }
  .mi-card { background: var(--bg1); border: 1px solid var(--line2); border-radius: 9px; overflow: hidden; display: flex; flex-direction: column; }
  .mi-card .th { aspect-ratio: 16/9; background: #000 center/cover no-repeat; position: relative; }
  .mi-card .du { position: absolute; right: 5px; bottom: 5px; background: rgba(0,0,0,.72); padding: 1px 5px; border-radius: 4px; font-size: 10px; font-weight: 600; }
  .mi-card .bd { padding: 8px; flex: 1; display: flex; flex-direction: column; gap: 4px; }
  .mi-card .bd b { font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mi-card .bd p { margin: 0; font-size: 10.5px; color: var(--tx2); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .mi-card .tags { display: flex; flex-wrap: wrap; gap: 3px; }
  .mi-card .tags span { font-size: 9.5px; padding: 1px 5px; background: var(--bg3); border-radius: 4px; color: var(--tx3); }
  `;
  document.head.appendChild(css);

  const STATE = {
    cfg: null,
    mediaIndex: { folders: [], items: [] },
    messages: [],
    autoApply: true,
    busy: false,
    liveStatus: '',
    liveTools: [],
    open: localStorage.getItem('avs_chat_open') !== '0',
    width: +(localStorage.getItem('avs_chat_w') || 380),
  };

  function applyDockWidth(w) {
    const clamped = Math.max(300, Math.min(640, Math.round(w)));
    STATE.width = clamped;
    document.documentElement.style.setProperty('--chatw', STATE.open ? clamped + 'px' : '0px');
    document.body.classList.toggle('chat-closed', !STATE.open);
    localStorage.setItem('avs_chat_w', String(clamped));
    localStorage.setItem('avs_chat_open', STATE.open ? '1' : '0');
    window.dispatchEvent(new Event('resize'));
  }

  let topBtn = null;
  function updateTopBtn() {
    if (!topBtn) return;
    topBtn.classList.toggle('on', STATE.open);
  }

  async function loadInitial() {
    try {
      STATE.cfg = await S.api('/api/ai-config');
    } catch {
      STATE.cfg = { models: [], providerKeys: {}, providers: {}, activeModelId: '' };
    }
    try {
      STATE.mediaIndex = await S.api('/api/media-index');
    } catch {
      STATE.mediaIndex = { folders: [], items: [] };
    }
    try {
      const h = await S.api('/api/chat/history');
      if (Array.isArray(h)) STATE.messages = h;
    } catch {}
    renderDock();
  }

  // ---------- Action Executor (client-side via Studio & clips.js, undoable!) ----------
  function cutRangeRipple(a, b) {
    if (!S.TL.clips?.length && typeof migrateClips === 'function') migrateClips();
    if (!S.TL.clips?.length) return false;
    const tot = clipsTotal();
    const t0 = Math.max(0, +a || 0), t1 = Math.min(tot, +b || 0);
    if (t1 - t0 < 1 / 30) return false;
    const tol = 2 / 30 + 1e-6;
    splitClipAt(t1);
    splitClipAt(t0);
    const L = clipLayout().filter(k => k.t1 > k.t0);
    const kill = L.filter(k => k.t0 >= t0 - tol && k.t1 <= t1 + tol);
    if (!kill.length || kill.length === L.length) return false;
    const A = Math.min(...kill.map(k => k.t0)), B = Math.max(...kill.map(k => k.t1));
    const dead = new Set(kill.map(k => k.c));
    S.TL.clips = S.TL.clips.filter(c => !dead.has(c));
    if (S.TL.clips[0]) delete S.TL.clips[0].transition;
    remapAll(fRemove(A, B), [A, B]);
    fixDuration();
    return true;
  }

  function actionLabel(act) {
    const p = act.params || {};
    switch (act.type) {
      case 'insert_clip': return `Thêm source "${typeof p.media === 'object' ? p.media?.name : p.media}" (${p.in ?? 0}s–${p.out ?? '?'}s)`;
      case 'edit_clip': return `Chỉnh clip #${(p.index ?? 0) + 1}`;
      case 'delete_clip': return `Xoá clip #${(p.index ?? 0) + 1}`;
      case 'move_clip': return `Dời clip #${(p.from ?? 0) + 1} → #${(p.to ?? 0) + 1}`;
      case 'split_clip': return `Tách clip tại ${fmt(p.t ?? S.T)}`;
      case 'cut_range': return `Cắt bỏ đoạn ${fmt(p.t0 ?? 0)}–${fmt(p.t1 ?? 0)}`;
      case 'add_text': return `Thêm chữ "${(p.text || '').slice(0, 28)}" (${fmt(p.t0 ?? S.T)}–${fmt(p.t1 ?? (S.T + 2))})`;
      case 'add_sticker': return `Thêm sticker ${p.emoji || '🔥'} tại ${fmt(p.t0 ?? S.T)}`;
      case 'add_broll_card': return `Thêm B-roll động "${p.text || p.id || ''}"`;
      case 'add_hf': return `Thêm khối HyperFrames "${p.block}"`;
      case 'add_photo_overlay': return `Thêm lớp phủ "${typeof p.media === 'object' ? p.media?.name : p.media}"`;
      case 'add_scene': return `Thêm scene ${p.scene?.type || ''}`;
      case 'edit_scene': return `Sửa scene #${(p.index ?? 0) + 1}`;
      case 'delete_scene': return `Xoá scene #${(p.index ?? 0) + 1}`;
      case 'edit_caption': return `Sửa phụ đề #${(p.index ?? 0) + 1}`;
      case 'add_sfx': return `Thêm SFX "${p.name}" tại ${fmt(p.t ?? S.T)}`;
      case 'add_music': return `Thêm nhạc "${p.mood || p.file}"`;
      case 'set_project': return `Đổi cài đặt dự án (${[p.pack, p.caption_style].filter(Boolean).join(', ') || 'brand/title'})`;
      case 'apply_pack_recipe': return `Dựng tự động theo gói "${p.pack}"`;
      case 'seek': return `Tua tới ${fmt(p.t ?? 0)}`;
      default: return act.type;
    }
  }

  async function resolveMediaArg(m) {
    if (m && typeof m === 'object' && (m.seq || m.path)) return m;
    if (typeof m === 'string' && m.trim()) {
      const r = await S.api('/api/chat/import-source', { src: m.trim() });
      return r;
    }
    return null;
  }

  async function executeChatActions(actions) {
    if (!Array.isArray(actions) || !actions.length) return 0;
    // Resolve any un-imported media paths before taking undo snapshot.
    const prepared = [];
    for (const act of actions) {
      const p = { ...(act.params || {}) };
      if ((act.type === 'insert_clip' || act.type === 'add_photo_overlay') && p.media) {
        if (typeof p.media === 'string' || !p.media.seq && p.media.kind !== 'image') {
          try {
            p.media = await resolveMediaArg(typeof p.media === 'string' ? p.media : (p.media.absPath || p.media.relPath || p.media.id || p.media.name));
          } catch (e) {
            S.toast('Lỗi nhập source: ' + e.message);
            continue;
          }
        }
      }
      prepared.push({ type: act.type, params: p });
    }
    if (!prepared.length) return 0;

    S.pushUndo();
    const TL = S.TL;
    const CAP = S.CAP;
    TL.scenes = TL.scenes || [];
    TL.clips = TL.clips || [];
    let applied = 0, needReinit = false, importedMedia = false;
    const vert = (S.DH || 1280) > (S.DW || 720);
    const r2 = v => Math.round(v * 100) / 100;

    for (const { type, params: p } of prepared) {
      try {
        if (type === 'insert_clip' && p.media) {
          const m = p.media;
          const isImg = m.kind === 'image' || (!m.seq && /\.(jpe?g|png|webp)$/i.test(m.path || ''));
          const clip = isImg
            ? {
                src: m.path,
                in: 0,
                out: Math.max(0.5, Number(p.out ?? 3) - Number(p.in ?? 0) || 3),
                fit: p.fit || 'blurfill',
              }
            : {
                src: { seq: m.seq.seq, fps: m.seq.fps || 30, count: m.seq.count },
                ...(m.path ? { audio: m.path } : {}),
                in: Math.max(0, Number(p.in ?? 0)),
                out: Math.min(m.dur || m.seq.count / (m.seq.fps || 30), Math.max(0.3, Number(p.out ?? m.dur ?? 5))),
                fit: p.fit || 'blurfill',
                ...(p.speed && p.speed !== 1 ? { speed: +p.speed } : {}),
                ...(p.mute ? { mute: true } : {}),
              };
          if (clip.out <= clip.in) clip.out = clip.in + Math.min(3, (m.dur || 3));
          if (p.transition && p.transition.type) {
            clip.transition = { type: p.transition.type, dur: Number(p.transition.dur || 0.4) };
          }
          const at = p.at != null ? Number(p.at) : (TL.clips.length ? clipsTotal() : 0);
          insertClipAt(clip, at);
          if (TL.clips[0]) delete TL.clips[0].transition;
          importedMedia = true;
          needReinit = true;
          applied++;
        } else if (type === 'edit_clip') {
          const c = TL.clips[p.index ?? 0];
          if (!c) continue;
          if (p.in != null) c.in = Math.max(0, +p.in);
          if (p.out != null) c.out = Math.max(c.in + 0.1, +p.out);
          if (p.speed != null) setClipSpeed(p.index ?? 0, +p.speed);
          if (p.volume != null) c.volume = +p.volume;
          if (p.mute != null) { if (p.mute) c.mute = true; else delete c.mute; }
          if (p.fit) c.fit = p.fit;
          if (p.filter !== undefined) {
            if (!p.filter) delete c.filter;
            else if (typeof p.filter === 'string') c.filter = { ...(c.filter || {}), preset: p.filter };
            else c.filter = p.filter;
          }
          if (p.transition !== undefined) {
            if (!p.transition || (p.index ?? 0) === 0) delete c.transition;
            else c.transition = { type: p.transition.type || 'fade', dur: Number(p.transition.dur || 0.4) };
          }
          fixDuration();
          needReinit = true;
          applied++;
        } else if (type === 'delete_clip') {
          if (deleteClip(p.index ?? 0)) { needReinit = true; applied++; }
        } else if (type === 'move_clip') {
          moveClip(p.from ?? 0, p.to ?? 0);
          fixDuration();
          needReinit = true;
          applied++;
        } else if (type === 'split_clip') {
          if (splitClipAt(p.t ?? S.T)) { fixDuration(); applied++; }
        } else if (type === 'cut_range') {
          if (cutRangeRipple(p.t0, p.t1)) { needReinit = true; applied++; }
        } else if (type === 'add_text') {
          const t0 = r2(p.t0 ?? S.T);
          const t1 = r2(Math.max(t0 + 0.4, p.t1 ?? (t0 + 2.5)));
          const line = {
            text: String(p.text || 'Chữ mới'),
            t: t0,
            style: p.style || 'yellow',
            size: Number(p.size || 56),
            anim: p.anim || 'pop',
            x: p.x != null ? +p.x : (S.DW / 2),
            y: p.y != null ? +p.y : (vert ? 560 : 320),
            ...(p.color ? { color: p.color } : {}),
          };
          const s = { type: 'text', t0, t1, added: true, lines: [line] };
          TL.scenes.push(s);
          if (t1 > (TL.duration || 0)) TL.duration = t1;
          applied++;
        } else if (type === 'add_sticker') {
          const t0 = r2(p.t0 ?? S.T);
          const t1 = r2(Math.max(t0 + 0.4, p.t1 ?? (t0 + 1.8)));
          TL.scenes.push({
            type: 'emoji_pop', t0, t1,
            src: p.emoji || '🔥',
            x: Number(p.x ?? S.DW / 2),
            y: Number(p.y ?? (vert ? 880 : 420)),
            size: Number(p.size ?? 160),
          });
          if (t1 > (TL.duration || 0)) TL.duration = t1;
          applied++;
        } else if (type === 'add_broll_card') {
          const t0 = r2(p.t0 ?? S.T);
          const t1 = r2(Math.max(t0 + 0.6, p.t1 ?? (t0 + 3)));
          TL.scenes.push({
            type: 'media_card', t0, t1,
            screen: { broll: { id: p.id, ...(p.text ? { text: p.text } : {}) } },
          });
          if (t1 > (TL.duration || 0)) TL.duration = t1;
          applied++;
        } else if (type === 'add_hf') {
          const t0 = r2(p.t0 ?? S.T);
          const t1 = r2(Math.max(t0 + 0.8, p.t1 ?? (t0 + 3.5)));
          TL.scenes.push({
            type: 'hf', block: p.block, t0, t1,
            ...(p.vars ? { vars: p.vars } : {}),
            ...(p.texts ? { texts: p.texts } : {}),
            fade: 0.2,
          });
          if (t1 > (TL.duration || 0)) TL.duration = t1;
          needReinit = true;
          applied++;
        } else if (type === 'add_photo_overlay' && p.media) {
          const m = p.media;
          const t0 = r2(p.t0 ?? S.T);
          const t1 = r2(Math.max(t0 + 0.5, p.t1 ?? (t0 + (m.dur || 3))));
          const mediaVal = m.seq ? { ...m.seq, t0, in: 0 } : m.path;
          TL.scenes.push({
            type: 'photo', t0, t1, mode: p.mode || 'full', kb: 0, fade: 0.15, media: mediaVal,
            ...(m.seq && m.path ? { audio: m.path } : {}),
          });
          if (t1 > (TL.duration || 0)) TL.duration = t1;
          importedMedia = true;
          needReinit = true;
          applied++;
        } else if (type === 'add_scene' && p.scene) {
          const s = p.scene;
          TL.scenes.push(s);
          if ((s.t1 || 0) > (TL.duration || 0)) TL.duration = s.t1;
          needReinit = true;
          applied++;
        } else if (type === 'edit_scene') {
          const s = TL.scenes[p.index ?? 0];
          if (s && p.patch) {
            Object.assign(s, p.patch);
            needReinit = true;
            applied++;
          }
        } else if (type === 'delete_scene') {
          if (TL.scenes[p.index]) { TL.scenes.splice(p.index, 1); needReinit = true; applied++; }
        } else if (type === 'edit_caption') {
          const c = CAP[p.index];
          if (c) {
            if (p.hidden != null) c.hidden = !!p.hidden;
            if (typeof p.text === 'string' && c.words?.length) {
              const ws = p.text.trim().split(/\s+/);
              const t0 = c.t0, dt = (c.t1 - c.t0) / Math.max(1, ws.length);
              c.words = ws.map((w, idx) => ({ w, s: r2(t0 + idx * dt), e: r2(t0 + (idx + 1) * dt) }));
            }
            if (Array.isArray(p.words)) c.words = p.words;
            applied++;
          }
        } else if (type === 'add_sfx') {
          TL.audio = TL.audio || {}; TL.audio.sfx = TL.audio.sfx || [];
          TL.audio.sfx.push({ t: r2(p.t ?? S.T), name: p.name || 'whoosh', gain: Number(p.gain ?? -14) });
          applied++;
        } else if (type === 'add_music') {
          TL.audio = TL.audio || {}; TL.audio.music = TL.audio.music || [];
          TL.audio.music.push({
            t0: r2(p.t0 ?? 0),
            t1: r2(p.t1 ?? (TL.duration || 10)),
            mood: p.mood || 'lofi',
            gain: Number(p.gain ?? -18),
          });
          applied++;
        } else if (type === 'set_project') {
          if (p.pack) TL.pack = p.pack;
          if (p.caption_style !== undefined) TL.caption_style = p.caption_style || undefined;
          if (p.title) TL.title = p.title;
          if (p.brand) TL.brand = { ...(TL.brand || {}), ...p.brand };
          needReinit = true;
          applied++;
        } else if (type === 'apply_pack_recipe') {
          if (typeof applyRecipe === 'function') {
            applyRecipe(p.pack || TL.pack || 'slate', p.title, true);
            applied++;
          }
        } else if (type === 'seek') {
          S.setTime(Math.max(0, Number(p.t || 0)));
          applied++;
        }
      } catch (err) {
        console.error('Chat action failed:', type, err);
      }
    }

    fixDuration();
    S.changed(needReinit);
    if (importedMedia && typeof MEDIA_LOAD === 'function') MEDIA_LOAD();
    const durEl = $('#durtc');
    if (durEl) durEl.textContent = '/ ' + fmt(TL.duration || 0);
    if (applied) S.toast(`AI đã áp dụng ${applied} thao tác lên Timeline`);
    return applied;
  }

  // ---------- Send Chat Message (SSE Stream) ----------
  async function sendChat(text) {
    const msg = String(text || '').trim();
    if (!msg || STATE.busy) return;
    STATE.messages.push({ role: 'user', content: msg });
    STATE.busy = true;
    STATE.liveStatus = 'Đang kết nối AI…';
    STATE.liveTools = [];
    renderDock();

    const payload = {
      modelId: STATE.cfg?.activeModelId,
      messages: STATE.messages.map(m => ({ role: m.role, content: m.content })),
      timeline: S.TL,
      captions: S.CAP,
      context: {
        T: Math.round((S.T || 0) * 100) / 100,
        selected: S.sel ? { kind: S.sel.kind, label: S.sel.label, t0: S.sel.t0, t1: S.sel.t1 } : null,
        packs: (S.win?.PACKS || []).map(p => ({ id: p.id, name: p.name, desc: p.desc || '' })),
        captionStyles: Object.keys(S.win?.CAPTION_STYLES || {}),
      },
    };

    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '', evName = 'message', finalDone = null, errMsg = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const line of lines) {
          if (line.startsWith('event:')) evName = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            let data = {};
            try { data = JSON.parse(line.slice(5).trim()); } catch {}
            if (evName === 'status') { STATE.liveStatus = data.text || ''; updateLiveBox(); }
            else if (evName === 'tool_call') { STATE.liveTools.push({ name: data.name, status: 'run' }); updateLiveBox(); }
            else if (evName === 'tool_result') {
              const last = [...STATE.liveTools].reverse().find(x => x.name === data.name && x.status === 'run');
              if (last) { last.status = data.ok ? 'ok' : 'err'; last.summary = data.summary; }
              updateLiveBox();
            }
            else if (evName === 'done') finalDone = data;
            else if (evName === 'error') errMsg = data.error || 'Lỗi AI';
          }
        }
      }

      if (errMsg) throw new Error(errMsg);
      if (finalDone?.transcribed?.captions) {
        S.CAP = finalDone.transcribed.captions;
        if (finalDone.transcribed.captionsPath) S.TL.captions = finalDone.transcribed.captionsPath;
        if (!S.TL.caption_style) S.TL.caption_style = 'slate';
        S.changed(true);
      }
      const actions = finalDone?.actions || [];
      let applied = false;
      if (actions.length && STATE.autoApply) {
        await executeChatActions(actions);
        applied = true;
      }
      STATE.messages.push({
        role: 'assistant',
        content: finalDone?.reply || '(Xong)',
        actions,
        applied,
        model: finalDone?.modelUsed?.name || '',
        toolLog: finalDone?.toolLog || [],
      });
    } catch (err) {
      STATE.messages.push({ role: 'assistant', err: true, content: err.message });
    } finally {
      STATE.busy = false;
      STATE.liveStatus = '';
      STATE.liveTools = [];
      renderDock();
    }
  }

  function updateLiveBox() {
    const box = $('#cd-live');
    if (!box) return;
    box.innerHTML = `<div class="st"><i class="ti ti-loader-2 spin"></i> ${esc(STATE.liveStatus || 'Đang xử lý…')}</div>
      ${STATE.liveTools.length ? `<div class="cd-tools">${STATE.liveTools.map(t => `<span class="cd-tbadge"><i class="ti ${t.status === 'run' ? 'ti-loader-2 spin' : t.status === 'ok' ? 'ti-check' : 'ti-alert-circle'}"></i> ${esc(t.name)}${t.summary ? ` · ${esc(t.summary)}` : ''}</span>`).join('')}</div>` : ''}`;
  }

  // ---------- Render Chatbot Sidebar ----------
  function renderDock() {
    const dock = $('#chatdock');
    if (!dock) return;
    const cfg = STATE.cfg || { models: [], activeModelId: '' };
    const models = (cfg.models || []).filter(m => m.enabled !== false);
    const active = models.find(m => m.id === cfg.activeModelId) || models[0];
    const idxCount = STATE.mediaIndex?.items?.length || 0;

    dock.innerHTML = `
      <div id="chat-resizer" title="Kéo để chỉnh chiều rộng khung chat"></div>
      <div class="cd-head">
        <span class="cd-title"><i class="ti ti-sparkles"></i> AI Editor</span>
        <select id="cd-model" title="Chọn model AI">
          ${models.map(m => `<option value="${esc(m.id)}" ${m.id === active?.id ? 'selected' : ''}>${m.hasKey ? '●' : '○'} ${esc(m.name)}</option>`).join('')}
        </select>
        <button class="icon" id="cd-keys" title="Cài đặt API Key & Model"><i class="ti ti-key"></i></button>
        <button class="icon" id="cd-close" title="Thu gọn khung chat"><i class="ti ti-layout-sidebar-right-collapse"></i></button>
      </div>
      <div class="cd-bar">
        <button class="cd-pill" id="cd-upload" title="Tải video/ảnh trực tiếp từ máy lên dự án & cho AI dùng"><i class="ti ti-upload"></i> Tải video</button>
        <input type="file" id="cd-ufile" multiple hidden accept="video/*,image/*,audio/*,.mov,.mkv,.m4v">
        <button class="cd-pill ${idxCount ? 'on' : ''}" id="cd-sources" title="Quét thư mục source video để AI tự chọn & cắt ghép"><i class="ti ti-folder-search"></i> Source (${idxCount})</button>
        <label class="cd-pill ${STATE.autoApply ? 'on' : ''}" title="Tự động áp dụng lệnh AI lên Timeline (luôn Ctrl+Z hoàn tác được)"><input type="checkbox" id="cd-auto" ${STATE.autoApply ? 'checked' : ''} hidden><i class="ti ti-bolt"></i> Tự áp dụng</label>
        <div class="grow"></div>
        <button class="icon" id="cd-clear" title="Xoá lịch sử chat" style="width:24px;height:24px"><i class="ti ti-trash"></i></button>
      </div>
      <div class="cd-feed" id="cd-feed">
        ${!STATE.messages.length ? `
          <div class="cd-empty">
            <i class="ti ti-robot"></i>
            <b>Chat để tự động dựng & edit video</b>
            <p>Quét thư mục source hoặc mở dự án có sẵn, rồi nhắn tự nhiên để AI chọn clip, thêm chữ, hiệu ứng, nhạc & cắt ghép trên Timeline.</p>
            ${active && !active.hasKey ? `<button class="primary wide" id="cd-needkey"><i class="ti ti-key"></i> Nhập API Key cho ${esc(active.name)}</button>` : ''}
            <div class="cd-qlist">
              <button class="cd-q" data-q="Xem các source video đã quét, chọn những đoạn đẹp nhất ghép vào Timeline kèm chuyển cảnh mượt">🎬 Chọn source video đẹp & ghép vào Timeline</button>
              <button class="cd-q" data-q="Thêm chữ tiêu đề nổi bật tại vị trí playhead hiện tại, hiệu ứng pop">✍️ Thêm chữ tiêu đề tại playhead</button>
              <button class="cd-q" data-q="Tự edit video này chuyên nghiệp hơn: chọn gói style hợp, thêm hiệu ứng, nhạc nền và SFX">✨ Tự edit + thêm hiệu ứng, nhạc & SFX</button>
              <button class="cd-q" data-q="Chỉnh bộ lọc màu phim (film) cho các clip và thêm nhạc lofi nhẹ nhàng">🎨 Chỉnh màu phim & nhạc nền Lofi</button>
            </div>
          </div>` : STATE.messages.map((m, i) => `
          <div class="cd-msg ${m.role} ${m.err ? 'err' : ''}">
            ${m.toolLog?.length ? `<div class="cd-tools">${m.toolLog.map(t => `<span class="cd-tbadge"><i class="ti ${t.ok ? 'ti-check' : 'ti-alert-circle'}"></i> ${esc(t.name)}</span>`).join('')}</div>` : ''}
            <div class="cd-bub">${esc(m.content)}</div>
            ${m.actions?.length ? `<div class="cd-acts-card">
              <div class="hd"><i class="ti ti-wand"></i> ${m.actions.length} thao tác Timeline ${m.applied ? '<span style="color:var(--ok);margin-left:auto">✓ Đã áp dụng</span>' : ''}</div>
              <ul>${m.actions.map(a => `<li>${esc(actionLabel(a))}</li>`).join('')}</ul>
              <div class="btns">
                <button class="mini ${m.applied ? '' : 'primary'}" data-apply="${i}"><i class="ti ti-player-play"></i> ${m.applied ? 'Áp dụng lại' : 'Áp dụng ngay'}</button>
                ${m.applied ? `<button class="mini" data-undo><i class="ti ti-arrow-back-up"></i> Hoàn tác</button>` : ''}
              </div>
            </div>` : ''}
            ${m.model ? `<div class="cd-meta">${esc(m.model)}</div>` : ''}
          </div>`).join('')}
        ${STATE.busy ? `<div class="cd-live" id="cd-live"></div>` : ''}
      </div>
      <div class="cd-foot">
        <div class="cd-ctx-row">
          <button class="cd-pill" id="cd-ins-t" title="Chèn mốc playhead hiện tại vào câu lệnh">@playhead ${fmt(S.T || 0)}</button>
          ${S.sel ? `<button class="cd-pill" id="cd-ins-sel" title="Chèn thành phần đang chọn">@${esc(S.sel.label || S.sel.kind)}</button>` : ''}
        </div>
        <div class="cd-inp-wrap">
          <textarea id="cd-inp" placeholder="Nhắn AI edit video… (Enter gửi, Shift+Enter xuống dòng)" ${STATE.busy ? 'disabled' : ''}></textarea>
          <button class="primary send" id="cd-send" ${STATE.busy ? 'disabled' : ''} title="Gửi"><i class="ti ${STATE.busy ? 'ti-loader-2 spin' : 'ti-send'}"></i></button>
        </div>
      </div>`;

    if (STATE.busy) updateLiveBox();
    const feed = $('#cd-feed');
    if (feed) feed.scrollTop = feed.scrollHeight;

    // Bind events
    $('#cd-model')?.addEventListener('change', async e => {
      STATE.cfg = await S.api('/api/ai-config', { activeModelId: e.target.value });
      renderDock();
    });
    $('#cd-keys')?.addEventListener('click', () => openKeyModelModal());
    $('#cd-needkey')?.addEventListener('click', () => openKeyModelModal());
    $('#cd-upload')?.addEventListener('click', () => $('#cd-ufile')?.click());
    $('#cd-ufile')?.addEventListener('change', async e => {
      const files = [...(e.target.files || [])];
      e.target.value = '';
      if (files.length) await uploadSourceFiles(files);
    });
    $('#cd-sources')?.addEventListener('click', () => openMediaIndexModal());
    $('#cd-close')?.addEventListener('click', () => { STATE.open = false; applyDockWidth(STATE.width); updateTopBtn(); });
    $('#cd-auto')?.addEventListener('change', e => { STATE.autoApply = e.target.checked; renderDock(); });
    $('#cd-clear')?.addEventListener('click', async () => {
      await S.api('/api/chat/history/clear', {});
      STATE.messages = [];
      renderDock();
    });
    $('#cd-ins-t')?.addEventListener('click', () => insertPromptTag(`tại ${fmt(S.T || 0)} `));
    $('#cd-ins-sel')?.addEventListener('click', () => insertPromptTag(`mục đang chọn "${S.sel?.label || S.sel?.kind}" `));
    $('#cd-send')?.addEventListener('click', () => { const v = $('#cd-inp')?.value; if (v) { $('#cd-inp').value = ''; sendChat(v); } });
    $('#cd-inp')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const v = e.target.value;
        if (v.trim()) { e.target.value = ''; sendChat(v); }
      }
    });
    dock.querySelectorAll('[data-q]').forEach(b => b.addEventListener('click', () => sendChat(b.dataset.q)));
    dock.querySelectorAll('[data-apply]').forEach(b => b.addEventListener('click', async () => {
      const m = STATE.messages[+b.dataset.apply];
      if (m?.actions?.length) {
        await executeChatActions(m.actions);
        m.applied = true;
        renderDock();
      }
    }));
    dock.querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', () => $('#undo')?.click()));

    // Resize handle
    const res = $('#chat-resizer');
    res?.addEventListener('mousedown', e => {
      e.preventDefault();
      res.classList.add('on');
      const onMove = ev => applyDockWidth(window.innerWidth - ev.clientX);
      const onUp = () => { res.classList.remove('on'); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  function insertPromptTag(txt) {
    const inp = $('#cd-inp');
    if (!inp) return;
    inp.value = (inp.value ? inp.value.replace(/\s*$/, ' ') : '') + txt;
    inp.focus();
  }

  async function uploadSourceFiles(files, onDone) {
    if (!files?.length) return;
    S.modal(`<h3><i class="ti ti-upload"></i> Đang tải video / ảnh lên…</h3><div id="upstep" class="muted">Chuẩn bị…</div><div class="bar"><i style="width:15%"></i></div>`);
    let okCount = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if ($('#upstep')) $('#upstep').textContent = `Đang tải & tách khung (${i + 1}/${files.length}): ${f.name}…`;
      const bar = $('#modal .bar i');
      if (bar) bar.style.width = `${Math.round(((i + 0.5) / files.length) * 85)}%`;
      try {
        const res = await fetch('/api/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data)) throw new Error(data.error || `HTTP ${res.status}`);
        okCount++;
      } catch (err) {
        S.closeModal();
        S.toast(`Lỗi tải "${f.name}": ${err.message}`);
        return;
      }
    }
    if (okCount) {
      if ($('#upstep')) $('#upstep').textContent = 'Đang lập chỉ mục cho AI nhận diện source…';
      if (typeof MEDIA_LOAD === 'function') await MEDIA_LOAD().catch(() => {});
      // Trigger quick scan on project media/ (non-blocking if another job is running)
      const scanRes = await S.api('/api/media-index/scan', {
        folderPath: '',
        useVision: true,
        useTranscribe: false,
        modelId: STATE.cfg?.activeModelId || '',
      }).catch(() => ({}));
      if (scanRes.ok) {
        await new Promise(resolve => {
          S.pollJob(async () => {
            STATE.mediaIndex = await S.api('/api/media-index').catch(() => STATE.mediaIndex);
            resolve();
          });
        });
      }
      S.closeModal();
      renderDock();
      S.toast(`Đã tải xong ${okCount} file lên Media & Source!`);
      if (onDone) onDone();
    } else {
      S.closeModal();
    }
  }

  // ---------- Modal 1: API Keys & Per-Model Configuration ----------
  function openKeyModelModal(activeTab = 'keys', editModel = null) {
    const cfg = STATE.cfg || { providers: {}, providerKeys: {}, extraKeys: {}, models: [], activeModelId: '' };
    const provs = cfg.providers || {};

    const keysHtml = () => {
      const rows = ['gemini', 'anthropic', 'openai', 'openai-compat'].map(pid => {
        const pr = provs[pid] || {};
        const st = cfg.providerKeys?.[pid] || {};
        return `<div class="km-card">
          <h4><span>${esc(pr.name || pid)}</span>
            <span class="km-badge ${st.hasKey ? 'ok' : 'warn'}">${st.hasKey ? `Đã lưu (${esc(st.masked)})` : 'Chưa có key'}</span>
          </h4>
          <div class="help" style="margin:2px 0 6px">${esc(pr.keyHint || '')}</div>
          <div class="row2" style="align-items:center">
            <input type="password" data-pk="${pid}" placeholder="${st.hasKey ? 'Để trống = giữ nguyên key cũ (dán key mới để thay)' : esc(pr.keyPlaceholder || '')}" autocomplete="off">
            <div style="flex:none;display:flex;gap:4px">
              ${pr.canFetchModels ? `<button class="mini" data-fetch="${pid}" title="Lấy danh sách model mới nhất từ API này"><i class="ti ti-refresh"></i> Tải model</button>` : ''}
              ${st.hasKey ? `<button class="mini danger" data-delpk="${pid}" title="Xoá key hãng này"><i class="ti ti-trash"></i></button>` : ''}
            </div>
          </div>
        </div>`;
      }).join('');
      const cliOk = cfg.providerKeys?.['claude-cli']?.hasKey;
      return `${rows}
        <div class="km-card">
          <h4><span>Claude Code CLI (Local)</span><span class="km-badge ok">Không cần API key</span></h4>
          <div class="help" style="margin:0">${esc(provs['claude-cli']?.keyHint || '')}. Trạng thái: ${cliOk ? 'Sẵn sàng dùng lệnh <code>claude</code>.' : 'Kiểm tra cài đặt CLI.'}</div>
        </div>
        <div class="km-card">
          <h4><span>Stock B-roll (tuỳ chọn)</span></h4>
          <div class="row2">
            <div><label class="lbl">Pexels ${cfg.extraKeys?.pexels ? `(${esc(cfg.extraKeys.pexels)})` : ''}</label><input type="password" data-pk="pexels" placeholder="Pexels key"></div>
            <div><label class="lbl">Pixabay ${cfg.extraKeys?.pixabay ? `(${esc(cfg.extraKeys.pixabay)})` : ''}</label><input type="password" data-pk="pixabay" placeholder="Pixabay key"></div>
          </div>
        </div>
        <div class="help">Lưu bảo mật tại <code>${esc(cfg.configFile || '~/.ai-video-studio/config.json')}</code> (mode 600). Hỗ trợ đầy đủ key Gemini mới dạng <code>AQ.…</code> qua header <code>x-goog-api-key</code>.</div>
        <div class="actions"><button onclick="closeModal()">Đóng</button><button class="primary" id="km-save-keys"><i class="ti ti-device-floppy"></i> Lưu API Keys</button></div>`;
    };

    const modelsHtml = () => {
      const m = editModel;
      const list = (cfg.models || []).map(x => {
        const isAct = x.id === cfg.activeModelId;
        return `<div class="km-mrow ${isAct ? 'act' : ''}">
          <div class="info">
            <b>${esc(x.name)} <span class="km-badge">${esc(provs[x.provider]?.name || x.provider)}</span>
              <span class="km-badge ${x.hasKey ? 'ok' : 'warn'}">${x.hasOwnKey ? `Key riêng (${esc(x.ownKeyMasked)})` : x.hasKey ? `Dùng key hãng (${esc(x.keySource)})` : 'Thiếu key'}</span></b>
            <small>Model ID: <code>${esc(x.modelId)}</code>${x.baseUrl ? ` · Base URL: ${esc(x.baseUrl)}` : ''}${x.vision ? ' · 👁 Vision' : ''}</small>
          </div>
          <button class="mini" data-mtest="${esc(x.id)}" title="Kiểm tra kết nối"><i class="ti ti-plug-connected"></i> Test</button>
          <button class="mini" data-medit="${esc(x.id)}"><i class="ti ti-edit"></i> Sửa</button>
          <button class="mini ${isAct ? 'primary' : ''}" data-muse="${esc(x.id)}">${isAct ? 'Đang chọn' : 'Dùng'}</button>
          ${(cfg.models || []).length > 1 ? `<button class="mini danger" data-mdel="${esc(x.id)}"><i class="ti ti-trash"></i></button>` : ''}
        </div>`;
      }).join('');

      const FREE_PRESETS = [
        { label: 'Groq Free (GPT-OSS 120B)', prov: 'openai-compat', mid: 'openai/gpt-oss-120b', url: 'https://api.groq.com/openai/v1', vis: false },
        { label: 'Groq Free (GPT-OSS 20B)', prov: 'openai-compat', mid: 'openai/gpt-oss-20b', url: 'https://api.groq.com/openai/v1', vis: false },
        { label: 'OpenRouter Free', prov: 'openai-compat', mid: 'openrouter/free', url: 'https://openrouter.ai/api/v1', vis: true },
        { label: 'Gemini 4 Hydrogen (Free)', prov: 'gemini', mid: 'gemini-4-hydrogen', url: '', vis: true },
        { label: 'Gemini 3.5 Flash-Lite (Free)', prov: 'gemini', mid: 'gemini-3.5-flash-lite', url: '', vis: true },
        { label: 'Mistral Small (Free)', prov: 'openai-compat', mid: 'mistral-small-latest', url: 'https://api.mistral.ai/v1', vis: true },
      ];
      const form = `<div class="km-card" style="margin-top:10px">
        <h4><i class="ti ${m ? 'ti-edit' : 'ti-plus'}"></i> ${m ? `Sửa model: ${esc(m.name)}` : 'Thêm model mới (hoặc gán key riêng)'}</h4>
        ${!m ? `<div class="help" style="margin:2px 0 6px">Điền nhanh API Free:</div><div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px">${FREE_PRESETS.map((p, idx) => `<button type="button" class="mini" data-fpre="${idx}">${esc(p.label)}</button>`).join('')}</div>` : ''}
        <div class="row2">
          <div><label class="lbl">Hãng / Provider</label>
            <select id="mf-prov">${Object.values(provs).map(p => `<option value="${esc(p.id)}" ${(m?.provider || 'gemini') === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
          </div>
          <div><label class="lbl">Tên hiển thị</label><input id="mf-name" value="${esc(m?.name || '')}" placeholder="VD: Gemini 3.8 Flash (Key riêng)"></div>
        </div>
        <div class="row2" style="align-items:end">
          <div><label class="lbl">Model ID chính xác</label><input id="mf-mid" value="${esc(m?.modelId || '')}" placeholder="VD: gemini-3.8-flash, claude-sonnet-4-5, gpt-4.1"></div>
          <div style="flex:none"><button class="mini" id="mf-fetch" type="button"><i class="ti ti-cloud-download"></i> Lấy list từ API</button></div>
        </div>
        <div id="mf-remote" style="margin-top:6px"></div>
        <div class="row2">
          <div><label class="lbl">API Key riêng cho model này (tuỳ chọn) ${m?.hasOwnKey ? `<span class="muted">(đang có ${esc(m.ownKeyMasked)})</span>` : ''}</label>
            <input type="password" id="mf-key" placeholder="${m?.hasOwnKey ? 'Để trống = giữ key riêng cũ' : 'Để trống = dùng key chung của hãng (VD Groq: gsk_…, Gemini: AQ.…)'}" autocomplete="off">
            <div class="help" id="mf-keyhint" style="margin:3px 0 0"></div>
          </div>
          <div><label class="lbl">Base URL riêng (tuỳ chọn)</label><input id="mf-url" value="${esc(m?.baseUrl || '')}" placeholder="VD: https://openrouter.ai/api/v1"></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-top:8px">
          <label class="check" style="margin:0"><input type="checkbox" id="mf-vis" ${(m?.vision ?? true) ? 'checked' : ''}> Hỗ trợ xem ảnh/video (Vision)</label>
          <div style="display:flex;gap:6px">
            ${m ? `<button type="button" id="mf-cancel">Huỷ sửa</button>` : ''}
            ${m?.hasOwnKey ? `<button type="button" class="danger" id="mf-clearkey">Xoá key riêng</button>` : ''}
            <button type="button" class="primary" id="mf-save"><i class="ti ti-check"></i> ${m ? 'Cập nhật model' : 'Thêm model'}</button>
          </div>
        </div>
      </div>`;

      return `<div style="max-height:40vh;overflow-y:auto">${list}</div>${form}
        <div class="actions"><button onclick="closeModal()">Đóng</button></div>`;
    };

    S.modal(`<h3><i class="ti ti-key"></i> Quản lý API Key & Model AI</h3>
      <div class="km-tabs">
        <button data-kmtab="keys" class="${activeTab === 'keys' ? 'on' : ''}">API Keys theo hãng</button>
        <button data-kmtab="models" class="${activeTab === 'models' ? 'on' : ''}">Model & Key từng model (${(cfg.models || []).length})</button>
      </div>
      <div id="km-body">${activeTab === 'keys' ? keysHtml() : modelsHtml()}</div>`, 'wide');

    const box = $('#modalbox');
    box?.classList.add('wide');

    box.querySelectorAll('[data-kmtab]').forEach(b => b.addEventListener('click', () => openKeyModelModal(b.dataset.kmtab)));

    // Tab 1 actions
    $('#km-save-keys')?.addEventListener('click', async () => {
      const providerKeys = {};
      box.querySelectorAll('[data-pk]').forEach(inp => {
        const v = inp.value.trim();
        if (v) providerKeys[inp.dataset.pk] = v;
      });
      STATE.cfg = await S.api('/api/ai-config', { providerKeys });
      S.toast('Đã lưu API Key');
      renderDock();
      openKeyModelModal('keys');
    });
    box.querySelectorAll('[data-delpk]').forEach(b => b.addEventListener('click', async () => {
      STATE.cfg = await S.api('/api/ai-config', { providerKeys: { [b.dataset.delpk]: '' } });
      S.toast('Đã xoá key ' + b.dataset.delpk);
      renderDock();
      openKeyModelModal('keys');
    }));
    box.querySelectorAll('[data-fetch]').forEach(b => b.addEventListener('click', async () => {
      const pid = b.dataset.fetch;
      const typed = box.querySelector(`[data-pk="${pid}"]`)?.value.trim() || '';
      b.disabled = true;
      try {
        const r = await S.api('/api/ai-config/models', { provider: pid, apiKey: typed });
        if (r.error) throw new Error(r.error);
        const list = r.models || [];
        S.toast(`Kết nối ${pid} OK: tìm thấy ${list.length} model!`);
        // Auto-open Models tab with fetched picker if user wants
        if (list.length) {
          openKeyModelModal('models');
          showFetchedPicker(pid, list, typed);
        }
      } catch (e) {
        S.toast('Lỗi: ' + e.message);
      } finally {
        b.disabled = false;
      }
    }));

    // Tab 2 actions
    box.querySelectorAll('[data-muse]').forEach(b => b.addEventListener('click', async () => {
      STATE.cfg = await S.api('/api/ai-config', { activeModelId: b.dataset.muse });
      renderDock();
      openKeyModelModal('models');
    }));
    box.querySelectorAll('[data-medit]').forEach(b => b.addEventListener('click', () => {
      const target = (STATE.cfg.models || []).find(x => x.id === b.dataset.medit);
      openKeyModelModal('models', target || null);
    }));
    box.querySelectorAll('[data-mdel]').forEach(b => b.addEventListener('click', async () => {
      const next = (STATE.cfg.models || []).filter(x => x.id !== b.dataset.mdel);
      STATE.cfg = await S.api('/api/ai-config', { models: next });
      renderDock();
      openKeyModelModal('models');
    }));
    box.querySelectorAll('[data-mtest]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      const orig = b.innerHTML;
      b.innerHTML = '<i class="ti ti-loader-2 spin"></i>';
      try {
        const r = await S.api('/api/ai-config/test', { id: b.dataset.mtest });
        if (r.error) throw new Error(r.error);
        S.toast(`✓ ${r.modelId} hoạt động: "${r.reply}"`);
      } catch (e) {
        S.toast('✗ ' + e.message);
      } finally {
        b.disabled = false;
        b.innerHTML = orig;
      }
    }));
    $('#mf-cancel')?.addEventListener('click', () => openKeyModelModal('models', null));
    box.querySelectorAll('[data-fpre]').forEach(b => b.addEventListener('click', () => {
      const presets = [
        { label: 'Groq Free (GPT-OSS 120B)', prov: 'openai-compat', mid: 'openai/gpt-oss-120b', url: 'https://api.groq.com/openai/v1', vis: false, hint: 'Dán Groq API Key dạng gsk_… lấy tại console.groq.com/keys' },
        { label: 'Groq Free (GPT-OSS 20B)', prov: 'openai-compat', mid: 'openai/gpt-oss-20b', url: 'https://api.groq.com/openai/v1', vis: false, hint: 'Dán Groq API Key dạng gsk_… lấy tại console.groq.com/keys' },
        { label: 'OpenRouter Free', prov: 'openai-compat', mid: 'openrouter/free', url: 'https://openrouter.ai/api/v1', vis: true, hint: 'Dán OpenRouter API Key dạng sk-or-… lấy tại openrouter.ai/keys' },
        { label: 'Gemini 4 Hydrogen (Free)', prov: 'gemini', mid: 'gemini-4-hydrogen', url: '', vis: true, hint: 'Dán Google AI Studio Key dạng AQ.… tại aistudio.google.com' },
        { label: 'Gemini 3.5 Flash-Lite (Free)', prov: 'gemini', mid: 'gemini-3.5-flash-lite', url: '', vis: true, hint: 'Dán Google AI Studio Key dạng AQ.… tại aistudio.google.com' },
        { label: 'Mistral Small (Free)', prov: 'openai-compat', mid: 'mistral-small-latest', url: 'https://api.mistral.ai/v1', vis: true, hint: 'Dán Mistral API Key lấy tại console.mistral.ai' },
      ];
      const p = presets[+b.dataset.fpre];
      if (!p) return;
      $('#mf-prov').value = p.prov;
      $('#mf-name').value = p.label;
      $('#mf-mid').value = p.mid;
      $('#mf-url').value = p.url;
      $('#mf-vis').checked = p.vis;
      if ($('#mf-keyhint')) $('#mf-keyhint').textContent = p.hint;
      $('#mf-key')?.focus();
    }));
    $('#mf-clearkey')?.addEventListener('click', async () => {
      if (!editModel) return;
      const next = (STATE.cfg.models || []).map(x => (x.id === editModel.id ? { ...x, apiKey: '' } : x));
      STATE.cfg = await S.api('/api/ai-config', { models: next });
      S.toast('Đã xoá key riêng của model');
      renderDock();
      openKeyModelModal('models', null);
    });
    $('#mf-fetch')?.addEventListener('click', async () => {
      const prov = $('#mf-prov').value;
      const key = $('#mf-key').value.trim();
      const baseUrl = $('#mf-url').value.trim();
      const btn = $('#mf-fetch');
      btn.disabled = true;
      try {
        const r = await S.api('/api/ai-config/models', { provider: prov, apiKey: key, baseUrl, modelId: editModel?.id });
        if (r.error) throw new Error(r.error);
        showFetchedPicker(prov, r.models || [], key);
      } catch (e) {
        S.toast('Lỗi tải model: ' + e.message);
      } finally {
        btn.disabled = false;
      }
    });
    $('#mf-save')?.addEventListener('click', async () => {
      const provider = $('#mf-prov').value;
      const modelId = $('#mf-mid').value.trim();
      const name = $('#mf-name').value.trim() || modelId;
      const typedKey = $('#mf-key').value.trim();
      const baseUrl = $('#mf-url').value.trim();
      const vision = $('#mf-vis').checked;
      if (!modelId) return S.toast('Nhập Model ID');
      const curList = (STATE.cfg.models || []).map(x => ({ id: x.id, name: x.name, provider: x.provider, modelId: x.modelId, baseUrl: x.baseUrl, vision: x.vision, enabled: x.enabled }));
      if (editModel) {
        const idx = curList.findIndex(x => x.id === editModel.id);
        if (idx >= 0) {
          curList[idx] = { ...curList[idx], name, provider, modelId, baseUrl, vision, ...(typedKey ? { apiKey: typedKey } : {}) };
        }
      } else {
        const id = `${provider}-${modelId}`.replace(/[^\w.\-:/]+/g, '-');
        curList.push({ id, name, provider, modelId, baseUrl, vision, enabled: true, ...(typedKey ? { apiKey: typedKey } : {}) });
      }
      STATE.cfg = await S.api('/api/ai-config', { models: curList });
      S.toast(editModel ? 'Đã cập nhật model' : 'Đã thêm model mới');
      renderDock();
      openKeyModelModal('models', null);
    });
  }

  function showFetchedPicker(prov, list, typedKey) {
    const holder = $('#mf-remote');
    if (!holder) return;
    if (!list.length) { holder.innerHTML = '<div class="help">Không thấy model nào.</div>'; return; }
    holder.innerHTML = `<select id="mf-pick"><option value="">— Chọn nhanh từ ${list.length} model thật của ${esc(prov)} —</option>
      ${list.slice(0, 120).map(m => `<option value="${esc(m.id)}">${esc(m.name || m.id)} (${esc(m.id)})</option>`).join('')}</select>`;
    $('#mf-pick')?.addEventListener('change', e => {
      const id = e.target.value;
      if (!id) return;
      const item = list.find(x => x.id === id);
      $('#mf-prov').value = prov;
      $('#mf-mid').value = id;
      if (!$('#mf-name').value) $('#mf-name').value = item?.name || id;
      if (typedKey && !$('#mf-key').value) $('#mf-key').value = typedKey;
    });
  }

  // ---------- Modal 2: Media Indexer (Multi-Source Video Scanner) ----------
  function openMediaIndexModal() {
    const idx = STATE.mediaIndex || { folders: [], items: [] };
    const defaultFolder = idx.folders?.[idx.folders.length - 1] || '';

    S.modal(`<h3><i class="ti ti-folder-search"></i> Thư mục Source Video (AI tự chọn & cắt ghép)</h3>
      <div class="help" style="margin-top:0">Quét thư mục chứa các video/ảnh thô trên máy. AI sẽ đọc thời lượng, trích khung hình, xem nội dung (nếu có key Vision) để tự chọn đúng source đưa lên Timeline khi bạn chat.</div>
      <label class="lbl">Đường dẫn thư mục Source</label>
      <div class="row2" style="align-items:center">
        <input id="mi-dir" value="${esc(defaultFolder)}" placeholder="VD: C:\\Videos\\source_quay_tho (để trống = quét media/ của dự án)">
        <div style="flex:none;display:flex;gap:4px">
          <button type="button" id="mi-pick"><i class="ti ti-folder-open"></i> Chọn…</button>
        </div>
      </div>
      <div style="display:flex;gap:14px;flex-wrap:wrap;margin:8px 0">
        <label class="check" style="margin:0"><input type="checkbox" id="mi-vis" checked> Dùng AI Vision mô tả cảnh & gắn tag</label>
        <label class="check" style="margin:0"><input type="checkbox" id="mi-asr"> Nhận diện lời thoại (Whisper, chậm hơn)</label>
      </div>
      <div class="acts" style="padding:4px 0">
        <button class="primary" id="mi-uplbtn"><i class="ti ti-upload"></i> Tải file video/ảnh từ máy…</button>
        <input type="file" id="mi-ufile" multiple hidden accept="video/*,image/*,audio/*,.mov,.mkv,.m4v">
        <button id="mi-scan"><i class="ti ti-radar-2"></i> Quét thư mục này</button>
        <button id="mi-scan-proj"><i class="ti ti-photo-video"></i> Quét media/ của dự án</button>
      </div>
      <div class="mi-grid" id="mi-grid">
        ${idx.items.length ? idx.items.map(it => `<div class="mi-card">
          <div class="th" style="${it.thumb ? `background-image:url('/project/${encodeURI(it.thumb)}')` : ''}">
            ${it.dur ? `<span class="du">${fmt(it.dur)}</span>` : ''}
          </div>
          <div class="bd">
            <b title="${esc(it.absPath)}">${esc(it.name)}</b>
            <p>${esc(it.summary || (it.transcript ? `“${it.transcript}”` : `${it.width}×${it.height} · ${it.kind}`))}</p>
            ${it.tags?.length ? `<div class="tags">${it.tags.slice(0, 4).map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
            <button class="mini" data-miadd="${esc(it.id)}" style="margin-top:auto"><i class="ti ti-plus"></i> Đưa vào Timeline</button>
          </div>
        </div>`).join('') : '<div class="help" style="grid-column:1/-1">Chưa có source nào được index. Chọn thư mục rồi bấm Quét.</div>'}
      </div>
      <div class="actions"><button onclick="closeModal()">Đóng</button></div>`, 'wide');

    $('#modalbox')?.classList.add('wide');

    $('#mi-pick')?.addEventListener('click', async () => {
      try {
        const r = await S.api('/api/media-index/pick-folder', {});
        if (r.folder) $('#mi-dir').value = r.folder;
      } catch (e) {
        S.toast(e.message);
      }
    });

    const startScan = async folderPath => {
      const r = await S.api('/api/media-index/scan', {
        folderPath,
        useVision: $('#mi-vis')?.checked !== false,
        useTranscribe: !!$('#mi-asr')?.checked,
        modelId: STATE.cfg?.activeModelId || '',
      });
      if (!r.ok) return S.toast(r.error || 'Đang có tác vụ khác chạy');
      S.modal(`<h3>Đang quét source video…</h3><div id="jobstep" class="muted">Chuẩn bị</div><div class="bar"><i></i></div><pre id="joblog"></pre><div class="actions"><button id="jcancel">Dừng</button></div>`);
      $('#jcancel').onclick = () => S.api('/api/job/cancel', {});
      S.pollJob(async j => {
        if (j.state === 'done') {
          STATE.mediaIndex = await S.api('/api/media-index');
          renderDock();
          S.toast(`Đã index ${j.out?.total || 0} file source!`);
          openMediaIndexModal();
        } else {
          S.modal(`<h3>Lỗi quét source</h3><p>${esc(j.step)}</p><div class="actions"><button onclick="closeModal()">Đóng</button></div>`);
        }
      });
    };

    $('#mi-uplbtn')?.addEventListener('click', () => $('#mi-ufile')?.click());
    $('#mi-ufile')?.addEventListener('change', async e => {
      const files = [...(e.target.files || [])];
      e.target.value = '';
      if (files.length) await uploadSourceFiles(files, () => openMediaIndexModal());
    });
    $('#mi-scan')?.addEventListener('click', () => startScan($('#mi-dir').value.trim()));
    $('#mi-scan-proj')?.addEventListener('click', () => startScan(''));

    $('#mi-grid')?.querySelectorAll('[data-miadd]').forEach(b => b.addEventListener('click', async () => {
      const it = (STATE.mediaIndex.items || []).find(x => x.id === b.dataset.miadd);
      if (!it) return;
      b.disabled = true;
      b.innerHTML = '<i class="ti ti-loader-2 spin"></i> Đang nhập…';
      try {
        await executeChatActions([{
          type: 'insert_clip',
          params: { media: it.absPath, in: it.suggestedIn || 0, out: it.suggestedOut || it.dur || 3, fit: 'blurfill' },
        }]);
        S.toast(`Đã thêm "${it.name}" vào Timeline`);
      } catch (e) {
        S.toast('Lỗi: ' + e.message);
      } finally {
        b.disabled = false;
        b.innerHTML = '<i class="ti ti-plus"></i> Đưa vào Timeline';
      }
    }));
  }

  // ---------- Boot ----------
  S.onReady(() => {
    topBtn = S.addTopButton(`<button id="togglechat" class="ghost" title="Hiện/ẩn khung AI Chatbot"><i class="ti ti-sparkles"></i> AI Chat</button>`, () => {
      STATE.open = !STATE.open;
      applyDockWidth(STATE.width);
      updateTopBtn();
    });
    applyDockWidth(STATE.width);
    updateTopBtn();
    loadInitial();
  });
})();
