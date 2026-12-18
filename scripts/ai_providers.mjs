// Unified multi-provider AI gateway, per-model API key manager, and tool-calling chat runner.
// Zero external dependencies (Node >= 18 native fetch + scripts/platform.mjs spawnClaude).
// Keys & model configs live in ~/.ai-video-studio/config.json (mode 600), backward-compatible with ai_broll.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { claudeCmd, spawnClaude } from './platform.mjs';

export const AVS_HOME = process.env.AVS_HOME || path.join(os.homedir(), '.ai-video-studio');
export const CONFIG_FILE = path.join(AVS_HOME, 'config.json');

export const PROVIDERS = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    keyPlaceholder: 'AQ.… (mẫu mới từ AI Studio)',
    keyHint: 'Dùng chuẩn mới x-goog-api-key (hỗ trợ key AQ.… mới nhất và key AIza… cũ)',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    env: 'GEMINI_API_KEY',
    canFetchModels: true,
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic Claude API',
    keyPlaceholder: 'sk-ant-…',
    keyHint: 'Claude API trực tiếp từ console.anthropic.com',
    defaultBaseUrl: 'https://api.anthropic.com',
    env: 'ANTHROPIC_API_KEY',
    canFetchModels: true,
  },
  openai: {
    id: 'openai',
    name: 'OpenAI API',
    keyPlaceholder: 'sk-…',
    keyHint: 'OpenAI API từ platform.openai.com',
    defaultBaseUrl: 'https://api.openai.com',
    env: 'OPENAI_API_KEY',
    canFetchModels: true,
  },
  'openai-compat': {
    id: 'openai-compat',
    name: 'OpenAI-Compatible',
    keyPlaceholder: 'sk-or-… / gsk_… (hoặc để trống nếu Ollama)',
    keyHint: 'OpenRouter, Groq, Mistral, DeepSeek, Ollama — nếu dùng nhiều hãng khác nhau, hãy dán key riêng cho từng model ở tab Model',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    env: 'OPENAI_COMPAT_API_KEY',
    canFetchModels: true,
  },
  'claude-cli': {
    id: 'claude-cli',
    name: 'Claude Code CLI (Local)',
    keyPlaceholder: 'Không cần API key — dùng tài khoản đã đăng nhập lệnh claude',
    keyHint: 'Chạy qua lệnh claude -p trên máy (phản hồi chậm hơn API trực tiếp)',
    defaultBaseUrl: '',
    env: '',
    canFetchModels: false,
  },
};

export const DEFAULT_MODELS = [
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen (Free Tier)', provider: 'gemini', modelId: 'gemini-4-hydrogen', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash (Free Tier)', provider: 'gemini', modelId: 'gemini-3.8-flash', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite (Ít nghẽn)', provider: 'gemini', modelId: 'gemini-3.5-flash-lite', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro', provider: 'gemini', modelId: 'gemini-3.1-pro', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', provider: 'anthropic', modelId: 'claude-sonnet-4-5', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'claude-opus-4-5', name: 'Claude Opus 4.5', provider: 'anthropic', modelId: 'claude-opus-4-5', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'gpt-4.1', name: 'GPT-4.1', provider: 'openai', modelId: 'gpt-4.1', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'gpt-4o', name: 'GPT-4o', provider: 'openai', modelId: 'gpt-4o', apiKey: '', baseUrl: '', vision: true, enabled: true },
  { id: 'claude-cli-sonnet', name: 'Claude CLI (Sonnet)', provider: 'claude-cli', modelId: 'sonnet', apiKey: '', baseUrl: '', vision: false, enabled: true },
];

// Normalize OpenAI-compatible URLs whether the user entered ".../v1", ".../openai", or ".../inference".
function compatUrl(baseUrl, resource) {
  const b = String(baseUrl || '').replace(/\/+$/, '');
  if (b.endsWith('/chat/completions') || b.endsWith('/models')) {
    return resource === 'models' ? b.replace(/\/chat\/completions$/, '/models') : b;
  }
  if (/\/(v1|inference|openai\/v1)$/.test(b)) return `${b}/${resource}`;
  return `${b}/v1/${resource}`;
}

// Retry transient 429/503 spikes (common on free tiers) with short backoff.
async function fetchWithRetry(url, init, retries = 2) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, init);
    if ((r.status === 503 || r.status === 429) && attempt < retries) {
      await new Promise(ok => setTimeout(ok, 1500 * (attempt + 1)));
      continue;
    }
    return r;
  }
}

const cleanKey = k => String(k || '').trim().replace(/^['"]|['"]$/g, '').replace(/^Bearer\s+/i, '').trim();

export function maskKey(k) {
  const s = cleanKey(k);
  if (!s) return '';
  if (s.length <= 8) return '••••' + s.slice(-2);
  const dot = s.indexOf('.');
  if (dot > 0 && dot <= 4) return s.slice(0, dot + 1) + '…' + s.slice(-4);
  if (s.startsWith('sk-') || s.startsWith('gsk_')) return s.slice(0, 6) + '…' + s.slice(-4);
  return s.slice(0, 3) + '…' + s.slice(-4);
}

export function readRawConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch {}
  const chat = c.chat && typeof c.chat === 'object' ? c.chat : {};
  const existingModels = Array.isArray(chat.models) && chat.models.length ? chat.models : null;
  const models = (existingModels || DEFAULT_MODELS).map(m => ({
    id: String(m.id || m.modelId || 'model'),
    name: String(m.name || m.modelId || m.id),
    provider: PROVIDERS[m.provider] ? m.provider : 'openai-compat',
    modelId: String(m.modelId || m.id),
    apiKey: String(m.apiKey || ''),
    baseUrl: String(m.baseUrl || ''),
    vision: m.vision !== false,
    enabled: m.enabled !== false,
  }));
  const activeModelId = chat.activeModelId && models.some(m => m.id === chat.activeModelId)
    ? chat.activeModelId
    : models[0]?.id || 'gemini-3.8-flash';
  return {
    ...c,
    pexels: c.pexels || '',
    pixabay: c.pixabay || '',
    openai: c.openai || '',
    gemini: c.gemini || '',
    anthropic: c.anthropic || '',
    'openai-compat': c['openai-compat'] || '',
    chat: {
      ...chat,
      activeModelId,
      models,
    },
  };
}

export function writeRawConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  try { fs.chmodSync(CONFIG_FILE, 0o600); } catch {}
}

export function resolveModelAuth(model, cfg = readRawConfig()) {
  const prov = PROVIDERS[model.provider] || PROVIDERS['openai-compat'];
  const envKey = prov.env ? cleanKey(process.env[prov.env] || '') : '';
  const mKey = cleanKey(model.apiKey || '');
  const pKey = cleanKey(cfg[model.provider] || '');
  const apiKey = mKey || pKey || envKey;
  const baseUrl = ((model.baseUrl || '').trim() || prov.defaultBaseUrl).replace(/\/+$/, '');
  return {
    apiKey,
    hasKey: model.provider === 'claude-cli' ? true : !!apiKey,
    keySource: mKey ? 'model' : pKey ? 'provider' : envKey ? 'env' : 'none',
    baseUrl,
  };
}

export function getPublicAiConfig() {
  const cfg = readRawConfig();
  const providerKeys = {};
  for (const pid of Object.keys(PROVIDERS)) {
    const prov = PROVIDERS[pid];
    const stored = (cfg[pid] || '').trim();
    const envVal = prov.env ? (process.env[prov.env] || '').trim() : '';
    providerKeys[pid] = {
      masked: maskKey(stored || envVal),
      hasKey: pid === 'claude-cli' ? true : !!(stored || envVal),
      fromEnv: !stored && !!envVal,
    };
  }
  const extraKeys = {
    pexels: maskKey(cfg.pexels || process.env.PEXELS_API_KEY || ''),
    pixabay: maskKey(cfg.pixabay || process.env.PIXABAY_API_KEY || ''),
  };
  const models = cfg.chat.models.map(m => {
    const auth = resolveModelAuth(m, cfg);
    return {
      id: m.id,
      name: m.name,
      provider: m.provider,
      modelId: m.modelId,
      baseUrl: m.baseUrl,
      vision: m.vision,
      enabled: m.enabled,
      hasOwnKey: !!m.apiKey,
      ownKeyMasked: maskKey(m.apiKey),
      hasKey: auth.hasKey,
      keySource: auth.keySource,
    };
  });
  return {
    configFile: CONFIG_FILE,
    providers: PROVIDERS,
    providerKeys,
    extraKeys,
    activeModelId: cfg.chat.activeModelId,
    models,
  };
}

// Apply updates from UI without accidentally wiping existing secrets when input is omitted.
export function updateAiConfig(patch = {}) {
  const cfg = readRawConfig();
  if (patch.providerKeys && typeof patch.providerKeys === 'object') {
    for (const k of ['gemini', 'anthropic', 'openai', 'openai-compat', 'pexels', 'pixabay']) {
      if (Object.prototype.hasOwnProperty.call(patch.providerKeys, k)) {
        const v = patch.providerKeys[k];
        if (v === null || v === '') delete cfg[k];
        else if (typeof v === 'string' && cleanKey(v)) cfg[k] = cleanKey(v);
      }
    }
  }
  if (typeof patch.activeModelId === 'string' && patch.activeModelId.trim()) {
    cfg.chat.activeModelId = patch.activeModelId.trim();
  }
  if (Array.isArray(patch.models)) {
    const prevById = new Map(cfg.chat.models.map(m => [m.id, m]));
    const next = [];
    const seen = new Set();
    for (const raw of patch.models) {
      if (!raw || typeof raw !== 'object') continue;
      let id = String(raw.id || raw.modelId || '').trim().replace(/[^\w.\-:/]+/g, '-');
      if (!id) continue;
      while (seen.has(id)) id += '_';
      seen.add(id);
      const prev = prevById.get(id);
      let apiKey = prev?.apiKey || '';
      if (Object.prototype.hasOwnProperty.call(raw, 'apiKey')) {
        if (raw.apiKey === null || raw.apiKey === '') apiKey = '';
        else if (typeof raw.apiKey === 'string' && cleanKey(raw.apiKey)) apiKey = cleanKey(raw.apiKey);
      }
      next.push({
        id,
        name: String(raw.name || raw.modelId || id).trim(),
        provider: PROVIDERS[raw.provider] ? raw.provider : 'openai-compat',
        modelId: String(raw.modelId || id).trim(),
        apiKey,
        baseUrl: String(raw.baseUrl || '').trim(),
        vision: raw.vision !== false,
        enabled: raw.enabled !== false,
      });
    }
    if (next.length) cfg.chat.models = next;
  }
  if (!cfg.chat.models.some(m => m.id === cfg.chat.activeModelId)) {
    cfg.chat.activeModelId = cfg.chat.models.find(m => m.enabled)?.id || cfg.chat.models[0]?.id || '';
  }
  writeRawConfig(cfg);
  return getPublicAiConfig();
}

export function getActiveModel(requestedModelId) {
  const cfg = readRawConfig();
  const id = requestedModelId || cfg.chat.activeModelId;
  const model = cfg.chat.models.find(m => m.id === id) || cfg.chat.models.find(m => m.enabled) || cfg.chat.models[0];
  if (!model) throw new Error('Chưa có model AI nào được cấu hình.');
  const auth = resolveModelAuth(model, cfg);
  return { model, auth, cfg };
}

// ---------- Remote model discovery & connection test ----------
export async function listRemoteModels({ provider, apiKey, baseUrl, modelId } = {}) {
  const cfg = readRawConfig();
  const prov = PROVIDERS[provider] || PROVIDERS.gemini;
  let key = (apiKey || '').trim();
  if (!key && modelId) {
    const m = cfg.chat.models.find(x => x.id === modelId);
    if (m?.apiKey) key = m.apiKey.trim();
  }
  if (!key) key = (cfg[provider] || (prov.env ? process.env[prov.env] : '') || '').trim();
  const base = ((baseUrl || '').trim() || prov.defaultBaseUrl).replace(/\/+$/, '');

  if (provider === 'claude-cli') {
    const [exe, pre] = claudeCmd();
    return await new Promise((ok, bad) => {
      execFile(exe, [...pre, '--version'], { timeout: 10000 }, (err, out) => {
        if (err) return bad(new Error('Không tìm thấy Claude CLI (lệnh claude).'));
        ok([{ id: 'sonnet', name: `Claude CLI (${out.trim() || 'sonnet'})` }, { id: 'opus', name: 'Claude CLI (opus)' }, { id: 'haiku', name: 'Claude CLI (haiku)' }]);
      });
    });
  }
  if (!key && provider !== 'openai-compat') throw new Error(`Chưa nhập API key cho ${prov.name}.`);

  if (provider === 'gemini') {
    const r = await fetch(`${base}/v1beta/models?pageSize=100`, {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Gemini (${r.status}): ${d.error?.message || JSON.stringify(d).slice(0, 200)}`);
    return (d.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => ({
        id: String(m.name || '').replace(/^models\//, ''),
        name: m.displayName || String(m.name || '').replace(/^models\//, ''),
        description: m.description || '',
      }));
  }

  if (provider === 'anthropic') {
    const r = await fetch(`${base}/v1/models`, {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Anthropic (${r.status}): ${d.error?.message || JSON.stringify(d).slice(0, 200)}`);
    return (d.data || []).map(m => ({ id: m.id, name: m.display_name || m.id }));
  }

  // OpenAI or OpenAI-compatible
  const headers = key ? { Authorization: `Bearer ${key}` } : {};
  const r = await fetch(compatUrl(base, 'models'), { headers, signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${prov.name} (${r.status}): ${d.error?.message || JSON.stringify(d).slice(0, 200)}`);
  return (d.data || []).map(m => ({ id: m.id, name: m.id })).sort((a, b) => a.id.localeCompare(b.id));
}

export async function testModelConnection({ id, provider, modelId, apiKey, baseUrl } = {}) {
  const cfg = readRawConfig();
  const existing = id ? cfg.chat.models.find(m => m.id === id) : null;
  const target = {
    id: id || modelId || 'test',
    name: modelId || id || 'Test',
    provider: provider || existing?.provider || 'gemini',
    modelId: modelId || existing?.modelId || 'gemini-3.8-flash',
    apiKey: (apiKey || '').trim() || existing?.apiKey || '',
    baseUrl: (baseUrl || '').trim() || existing?.baseUrl || '',
  };
  const auth = resolveModelAuth(target, cfg);
  if (target.provider !== 'claude-cli' && !auth.apiKey) {
    throw new Error(`Chưa có API key cho model "${target.modelId}" (${PROVIDERS[target.provider]?.name || target.provider}).`);
  }
  const reply = await simpleTextCall({
    model: target,
    auth,
    systemPrompt: 'Reply in 3 words: OK ready.',
    userText: 'Ping',
    maxTokens: 32,
  });
  return { ok: true, reply: reply.slice(0, 120), provider: target.provider, modelId: target.modelId };
}

// ---------- Lightweight single-turn helper (also supports multimodal images for Media Indexer) ----------
export async function simpleTextCall({ model, auth, systemPrompt, userText, images = [], maxTokens = 1024 }) {
  if (model.provider === 'gemini') {
    const parts = [];
    for (const img of images) {
      parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: img.base64 } });
    }
    parts.push({ text: userText });
    const body = {
      ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
      contents: [{ role: 'user', parts }],
      generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens },
    };
    const r = await fetchWithRetry(`${auth.baseUrl}/v1beta/models/${encodeURIComponent(model.modelId)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': auth.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Gemini (${r.status}): ${d.error?.message || JSON.stringify(d).slice(0, 260)}`);
    const text = (d.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim();
    return text || '(Không có phản hồi)';
  }

  if (model.provider === 'anthropic') {
    const content = [];
    for (const img of images) {
      content.push({ type: 'image', source: { type: 'base64', media_type: img.mimeType || 'image/jpeg', data: img.base64 } });
    }
    content.push({ type: 'text', text: userText });
    const r = await fetch(`${auth.baseUrl}/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': auth.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: model.modelId,
        max_tokens: maxTokens,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: [{ role: 'user', content }],
      }),
      signal: AbortSignal.timeout(90000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Claude API (${r.status}): ${d.error?.message || JSON.stringify(d).slice(0, 260)}`);
    return (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('').trim() || '(Không có phản hồi)';
  }

  if (model.provider === 'claude-cli') {
    const full = (systemPrompt ? systemPrompt + '\n\n' : '') + userText;
    return await runClaudeCliPrompt(full, model.modelId || 'sonnet');
  }

  // OpenAI or OpenAI-compatible
  const userContent = images.length
    ? [...images.map(img => ({ type: 'image_url', image_url: { url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}` } })), { type: 'text', text: userText }]
    : userText;
  const headers = { 'Content-Type': 'application/json' };
  if (auth.apiKey) headers.Authorization = `Bearer ${auth.apiKey}`;
  const r = await fetchWithRetry(compatUrl(auth.baseUrl, 'chat/completions'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: model.modelId,
      messages: [...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []), { role: 'user', content: userContent }],
      max_completion_tokens: maxTokens,
    }),
    signal: AbortSignal.timeout(90000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const rawMsg = d.error?.message || JSON.stringify(d).slice(0, 260);
    const hint = (r.status === 401 && model.provider === 'openai-compat')
      ? ' — Hãy dán đúng API Key riêng cho endpoint này (VD: Groq dùng key gsk_…, OpenRouter dùng sk-or-…) ở tab Model → Sửa.'
      : '';
    throw new Error(`${PROVIDERS[model.provider]?.name || 'OpenAI'} (${r.status}): ${rawMsg}${hint}`);
  }
  return d.choices?.[0]?.message?.content?.trim() || '(Không có phản hồi)';
}

export function pickVisionModel(preferredId) {
  const cfg = readRawConfig();
  const candidates = [
    cfg.chat.models.find(m => m.id === preferredId),
    cfg.chat.models.find(m => m.id === cfg.chat.activeModelId),
    ...cfg.chat.models.filter(m => m.enabled && m.vision && m.provider !== 'claude-cli'),
  ].filter(Boolean);
  for (const m of candidates) {
    if (!m.vision || m.provider === 'claude-cli') continue;
    const auth = resolveModelAuth(m, cfg);
    if (auth.hasKey) return { model: m, auth };
  }
  return null;
}

function runClaudeCliPrompt(prompt, model = 'sonnet') {
  return new Promise((ok, bad) => {
    const p = spawnClaude(['-p', '--output-format', 'json', '--model', model], { stdio: ['pipe', 'pipe', 'pipe'] });
    p.stdin.on('error', () => {});
    p.stdin.end(prompt);
    let o = '', e = '';
    p.stdout.on('data', d => (o += d));
    p.stderr.on('data', d => (e += d));
    p.on('error', () => bad(new Error('Không tìm thấy Claude Code CLI (lệnh "claude"). Hãy cài đặt hoặc chọn API trực tiếp (Gemini/Claude/OpenAI).')));
    p.on('close', code => {
      let txt = o, isErr = !!code;
      try {
        const j = JSON.parse(o);
        if (j.result != null) txt = String(j.result);
        isErr ||= !!j.is_error;
      } catch {}
      if (!isErr) return ok(txt.trim());
      bad(new Error(/not logged in|\/login|authenticat|unauthorized/i.test(txt || e)
        ? 'Claude CLI chưa đăng nhập. Mở terminal chạy "claude" để đăng nhập hoặc dùng API key trực tiếp.'
        : `Claude CLI lỗi (${code}): ${(txt || e).slice(-320)}`));
    });
  });
}

// ---------- Multi-turn Tool-Calling Agent Loop ----------
// `tools`: [{ name, description, parameters (JSON Schema object) }]
export async function runAgentChat({
  messages,
  modelId,
  systemPrompt,
  tools,
  executeTool,
  onEvent = () => {},
  maxSteps = 7,
}) {
  const { model, auth } = getActiveModel(modelId);
  if (model.provider !== 'claude-cli' && !auth.apiKey) {
    throw new Error(`Model "${model.name}" chưa có API key. Bấm biểu tượng ⚙ Key để nhập API key cho ${PROVIDERS[model.provider]?.name || model.provider} hoặc riêng model này.`);
  }

  const toolLog = [];
  const exec = async (name, args) => {
    onEvent({ type: 'tool_call', name, args });
    let result;
    try {
      result = await executeTool(name, args || {});
    } catch (err) {
      result = { error: err.message };
    }
    toolLog.push({ name, args, ok: !result?.error });
    onEvent({ type: 'tool_result', name, ok: !result?.error, summary: result?.summary || (result?.error ? `Lỗi: ${result.error}` : 'Xong') });
    return result;
  };

  if (model.provider === 'gemini') {
    const contents = messages
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
      .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] }));

    const decls = tools.map(t => ({ name: t.name, description: t.description, parameters: t.parameters }));

    for (let step = 0; step < maxSteps; step++) {
      onEvent({ type: 'status', text: step === 0 ? `${model.name} đang suy nghĩ…` : `${model.name} đang xử lý bước ${step + 1}…` });
      const r = await fetchWithRetry(`${auth.baseUrl}/v1beta/models/${encodeURIComponent(model.modelId)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': auth.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          tools: [{ functionDeclarations: decls }],
          generationConfig: { temperature: 0.25 },
        }),
        signal: AbortSignal.timeout(120000),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Gemini (${r.status}): ${d.error?.message || JSON.stringify(d).slice(0, 300)}`);
      const cand = d.candidates?.[0];
      const parts = cand?.content?.parts || [];
      if (!parts.length) {
        const block = d.promptFeedback?.blockReason || cand?.finishReason;
        throw new Error(`Gemini không trả về nội dung (${block || 'empty'}).`);
      }
      // Preserve exact model parts (including thoughtSignature if present on thinking models).
      contents.push({ role: 'model', parts });
      const calls = parts.filter(p => p.functionCall);
      if (!calls.length) {
        const reply = parts.filter(p => typeof p.text === 'string').map(p => p.text).join('').trim();
        return { reply, modelUsed: model, toolLog };
      }
      const respParts = [];
      for (const c of calls) {
        const res = await exec(c.functionCall.name, c.functionCall.args || {});
        respParts.push({
          functionResponse: {
            name: c.functionCall.name,
            response: { result: res },
          },
        });
      }
      contents.push({ role: 'user', parts: respParts });
    }
    return { reply: 'Đã hoàn thành các thao tác tối đa trong lượt này.', modelUsed: model, toolLog };
  }

  if (model.provider === 'anthropic') {
    const msgs = messages
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
      .map(m => ({ role: m.role, content: String(m.content) }));
    const aTools = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));

    for (let step = 0; step < maxSteps; step++) {
      onEvent({ type: 'status', text: step === 0 ? `${model.name} đang suy nghĩ…` : `${model.name} đang xử lý bước ${step + 1}…` });
      const r = await fetch(`${auth.baseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': auth.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: model.modelId,
          max_tokens: 4096,
          system: systemPrompt,
          messages: msgs,
          tools: aTools,
        }),
        signal: AbortSignal.timeout(120000),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`Claude API (${r.status}): ${d.error?.message || JSON.stringify(d).slice(0, 300)}`);
      const blocks = d.content || [];
      msgs.push({ role: 'assistant', content: blocks });
      const uses = blocks.filter(b => b.type === 'tool_use');
      if (!uses.length) {
        const reply = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
        return { reply, modelUsed: model, toolLog };
      }
      const results = [];
      for (const u of uses) {
        const res = await exec(u.name, u.input || {});
        results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(res) });
      }
      msgs.push({ role: 'user', content: results });
    }
    return { reply: 'Đã hoàn thành các thao tác tối đa trong lượt này.', modelUsed: model, toolLog };
  }

  if (model.provider === 'claude-cli') {
    onEvent({ type: 'status', text: `${model.name} đang phân tích qua Claude CLI…` });
    const history = messages.slice(-8).map(m => `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${m.content}`).join('\n\n');
    const cliPrompt = `${systemPrompt}

BẠN ĐANG CHẠY QUA CHẾ ĐỘ CLAUDE CLI (1 lượt JSON).
Nếu cần tra cứu trước hoặc thực thi edit timeline, hãy trả về DUY NHẤT JSON theo dạng:
{
  "reply": "Câu trả lời tiếng Việt ngắn gọn, rõ ràng cho người dùng",
  "tool_calls": [
    { "name": "tên_tool", "args": { ... } }
  ]
}
Danh sách tool hợp lệ:
${tools.map(t => `- ${t.name}: ${t.description} | schema: ${JSON.stringify(t.parameters)}`).join('\n')}

Lịch sử hội thoại:
${history}`;
    const raw = await runClaudeCliPrompt(cliPrompt, model.modelId || 'sonnet');
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const parsed = JSON.parse(m[0]);
        for (const tc of parsed.tool_calls || []) {
          await exec(tc.name, tc.args || {});
        }
        return { reply: parsed.reply || raw, modelUsed: model, toolLog };
      } catch {}
    }
    return { reply: raw, modelUsed: model, toolLog };
  }

  // OpenAI & OpenAI-compatible
  const oMsgs = [
    { role: 'system', content: systemPrompt },
    ...messages
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
      .map(m => ({ role: m.role, content: String(m.content) })),
  ];
  const oTools = tools.map(t => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
  const headers = { 'Content-Type': 'application/json' };
  if (auth.apiKey) headers.Authorization = `Bearer ${auth.apiKey}`;

  for (let step = 0; step < maxSteps; step++) {
    onEvent({ type: 'status', text: step === 0 ? `${model.name} đang suy nghĩ…` : `${model.name} đang xử lý bước ${step + 1}…` });
    const r = await fetchWithRetry(compatUrl(auth.baseUrl, 'chat/completions'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model.modelId,
        messages: oMsgs,
        tools: oTools,
        temperature: 0.25,
      }),
      signal: AbortSignal.timeout(120000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const rawMsg = d.error?.message || JSON.stringify(d).slice(0, 300);
      const hint = (r.status === 401 && model.provider === 'openai-compat')
        ? ' — Hãy kiểm tra lại: Groq cần key gsk_… (console.groq.com), OpenRouter cần key sk-or-… Dán vào ô "API Key riêng cho model này".'
        : '';
      throw new Error(`${PROVIDERS[model.provider]?.name || 'OpenAI'} (${r.status}): ${rawMsg}${hint}`);
    }
    const msg = d.choices?.[0]?.message;
    if (!msg) throw new Error('API không trả về message.');
    oMsgs.push(msg);
    const calls = msg.tool_calls || [];
    if (!calls.length) {
      return { reply: (msg.content || '').trim(), modelUsed: model, toolLog };
    }
    for (const tc of calls) {
      let parsedArgs = {};
      try { parsedArgs = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {}; } catch {}
      const res = await exec(tc.function?.name, parsedArgs);
      oMsgs.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(res),
      });
    }
  }
  return { reply: 'Đã hoàn thành các thao tác tối đa trong lượt này.', modelUsed: model, toolLog };
}
