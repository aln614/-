const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
let mainImages = [];
let refImages = [];
let imagePromptMentions = null;
const standaloneLibrary = window.libraryPanel ? new URLSearchParams(location.search).get('library') : '';
if(['asset','prompt'].includes(standaloneLibrary)) document.body.classList.add('standalone-library', `standalone-${standaloneLibrary}`);
if(window.mainWindowControls && !standaloneLibrary && !window.lanClient){
  document.body.classList.add('desktop-shell');
  const updateWindowState = state=>{
    const button=document.getElementById('mainWindowMaximize');
    if(!button) return;
    const label=state?.maximized ? '还原窗口' : '最大化';
    button.title=label; button.setAttribute('aria-label',label); button.classList.toggle('is-maximized',!!state?.maximized);
  };
  for(const [id,action] of [['mainWindowMinimize','minimize'],['mainWindowMaximize','maximize'],['mainWindowClose','close']]){
    document.getElementById(id)?.addEventListener('click',()=>window.mainWindowControls.action(action).then(updateWindowState).catch(()=>{}));
  }
  window.mainWindowControls.onState(updateWindowState);
  window.mainWindowControls.action('state').then(updateWindowState).catch(()=>{});
}
const RECENT_UPLOAD_DEFAULT_LIMIT = 10;
let recentUploadSettings = {
  image_limit: RECENT_UPLOAD_DEFAULT_LIMIT,
  video_limit: RECENT_UPLOAD_DEFAULT_LIMIT,
  audio_limit: RECENT_UPLOAD_DEFAULT_LIMIT,
  reference_image_limit: RECENT_UPLOAD_DEFAULT_LIMIT
};
let recentUploadItems = [];
let recentUploadWriteChain = Promise.resolve();
let recentVideoUploadItems = { video: [], audio: [], reference_image: [] };
const recentUploadPreviewTimers = new Map();
const recentUploadReferenceClickTimers = new Map();
const recentUploadPendingBlobUrls = new Map();
let recentUploadPendingSequence = 0;
const recentVideoUploadPreviewTimers = new Map();
let batches = [];
let historyBatches = [];
let selectedImages = new Set();
let selectedHistoryBatches = new Set();
let historyVisibleCount = 160;
let historyLoadMoreObserver = null;
let currentImageBatch = '';
let currentBatchFilter = 'all';
let previewScale = 1;
const PREVIEW_MIN_SCALE = 0.02;
const PREVIEW_MAX_SCALE = 12;
const PREVIEW_FULL_AUTO_LOAD_MAX_BYTES = 24 * 1024 * 1024;
const PREVIEW_PROXY_MIN_BYTES = 24 * 1024 * 1024;
let lastMiniImagesSignature = '';
let refreshAllInFlight = false;
let refreshAllQueued = false;
let refreshAllQueuedOptions = null;
let lastLogsLoadAt = 0;
let lastBatchesLoadAt = 0;
let lastUserInputAt = 0;
let refreshLoopTimer = null;
let refreshDeferredTimer = null;
let refreshLoopFailureCount = 0;
let lastImmediateRefreshAt = 0;
let globalRunningPollTimer = null;
let globalRunningPollInFlight = false;
let previewX = 0;
let previewY = 0;
let previewFitScale = 1;
let previewNaturalWidth = 0;
let previewNaturalHeight = 0;
let previewDragging = false;
let previewStart = {x:0,y:0,px:0,py:0};
let previewTransformRaf = 0;
let isLocalClient = true;
let isPublicClient = false;
let apimartBalanceState = { status:'idle', user:null, token:null, queriedAt:'', error:'' };
let apimartBalanceRequest = null;
let apimartBalanceRequestKey = '';
let apimartBalanceRefreshQueued = false;
let apimartBalanceRefreshTimer = null;
let apimartBalancePollTimer = null;
let apimartBalanceLastTaskSignature = '';
let apimartPricingState = { status:'idle', models:{}, modelAliases:{}, source:'', sourceUrl:'https://apimart.ai/zh/pricing', fetchedAt:'', warning:'' };
let apimartPricingRequest = null;
let apimartPricingLiveAttempted = false;
const APIMART_BALANCE_POLL_INTERVAL_MS = 15000;
function isLanDesktopClient(){ return !!(window.lanClient && typeof window.lanClient.getShortcuts === 'function' && typeof window.lanClient.saveShortcuts === 'function'); }
function canEditShortcutSettings(){ return isLocalClient || isLanDesktopClient(); }
const publicBatchUploadPromises = new WeakMap();
const PUBLIC_BATCH_UPLOAD_CONCURRENCY = 4;
const publicBatchUploadQueue = [];
let publicBatchUploadsActive = 0;
let publicBatchThumbRenderRaf = 0;
let isInlineNoteEditing = false;
let wakeLock = null;
let keepAliveTimer = null;
let chatMessages = [];
let chatImages = [];
let imageMetaMap = new Map();
let imageRowsCache = [];
let imagePage = 1;
let imageHasMore = false;
let imageLoading = false;
let imageGridEventsBound = false;
let imageGridScrollBound = false;
let imageGridScrollRoot = null;
let imageGridScrollTimer = 0;
let imageLoadMoreObserver = null;
let miniImagesCache = [];
let miniImagesFetchedAt = 0;
let miniImagesFetchPromise = null;
let chatCardPlaceholder = null;
let currentPreviewMeta = {};
let previewLoadToken = 0;
const PREVIEW_BG_STORAGE_KEY = 'LAIG_PREVIEW_BG_SETTINGS';
let previewBgSettings = { color:'black', opacity:0 };
let softwareUpdateInfo = null;
let softwareUpdateBusy = false;
let softwareUpdateModalVisible = false;
let softwareUpdatePollTimer = null;
let softwareUpdateAutoCheckScheduled = false;
const mjRegionState = { meta:null, button:null, drawing:false, erase:false, brushSize:42, zoom:1, fitScale:1, panX:0, panY:0, panning:false, panPointerId:null, panStartX:0, panStartY:0, panOriginX:0, panOriginY:0, spacePressed:false, cursorVisible:false, submitting:false, undoStack:[], redoStack:[], strokeChanged:false };

function normalizeAnnouncementItems(items=[], opts={}){
  const arr = Array.isArray(items) ? items : [];
  return arr.map((it,idx)=>({ title:String(it?.title||'').trim(), content:String(it?.content||'').trim(), tag:String(it?.tag||'自定义').trim() || '自定义', _id:String(it?._id || `ann_${Date.now()}_${idx}`) })).filter(it=>opts.keepEmpty || it.title || it.content);
}
function getAnnouncementEditorItemsFromDom(){
  return Array.from(document.querySelectorAll('#announcementCustomList .announcement-item-card')).map((card, idx)=>({
    _id: card.dataset.annId || `ann_${idx}`,
    title: card.querySelector('[data-ann-field="title"]')?.value?.trim() || '',
    tag: card.querySelector('[data-ann-field="tag"]')?.value?.trim() || '自定义',
    content: card.querySelector('[data-ann-field="content"]')?.value || ''
  })).filter(it=>it.title || it.content);
}
function renderAnnouncementCustomEditor(items=[]){
  const box = $('#announcementCustomList');
  if(!box) return;
  const rows = normalizeAnnouncementItems(items, {keepEmpty:true});
  if(!rows.length){
    box.innerHTML = '<div class="announcement-empty-card">暂无自定义公告，点击“新增一条自定义公告”。</div>';
    return;
  }
  box.innerHTML = rows.map((it,idx)=>`<div class="announcement-item-card" data-ann-id="${escapeHtml(it._id || `ann_${idx}`)}"><div class="announcement-item-head"><strong>公告 ${idx+1}</strong><button class="danger" type="button" data-remove-announcement="${escapeHtml(it._id || `ann_${idx}`)}">删除此条</button></div><div class="row"><div><label>公告标题</label><input data-ann-field="title" value="${escapeHtml(it.title||'')}" placeholder="例如：内部通知 / 操作说明" /></div><div><label>公告标签</label><input data-ann-field="tag" value="${escapeHtml(it.tag||'自定义')}" placeholder="自定义" /></div></div><div><label>公告内容</label><textarea data-ann-field="content" placeholder="这里填写公告内容，保存后会显示在顶部公告弹窗最上方。">${escapeHtml(it.content||'')}</textarea></div></div>`).join('');
}
let chatConversations = [];
let currentChatId = '';
let chatModelCatalog = [];
let chatContextFullscreen = false;
let chatThinkingTimer = null;
let chatThinkingStart = 0;
let aiOrbDragging = false;
let aiOrbDrag = {sx:0, sy:0, sl:0, st:0};
const CHAT_CONFIG_KEY = 'local_api_image_generator_chat_config_v1498';
const CHAT_HISTORY_KEY = 'local_api_image_generator_chat_conversations_v1498';
const AGENT_CONFIG_KEY = 'local_api_image_generator_agent_config_v1498';
const AGENT_HISTORY_KEY = 'local_api_image_generator_agent_history_v1498';
const AGENT_CONVERSATIONS_KEY = 'local_api_image_generator_agent_conversations_v1498';
const AGENT_WINDOW_SIZE_KEY = 'local_api_image_generator_agent_window_size_v1498';
const AGENT_DEFAULT_SYSTEM_PROMPT = '你是 TENYING AI 的程序 Agent。你拥有调用程序内工具完成任务的能力。先判断用户目标，再选择最少且正确的工具；工具返回成功后，明确告诉用户已完成的操作，工具返回权限错误时如实说明。不要编造工具结果，不要调用程序外的系统命令、外部网址或读取未授权数据。';
let agentMessages = [];
let agentConversations = [];
let currentAgentConversationId = '';
let agentSending = false;
let agentAttachments = [];
let agentConfig = { model:'', image_model:'', video_model:'', system_prompt:AGENT_DEFAULT_SYSTEM_PROMPT };
const agentResultTimers = new Map();
let agentHistoryHydrated = false;
let agentHistoryHydrationPromise = null;
let agentHistorySyncTimer = 0;
let agentHistorySyncing = false;
let agentHistorySyncQueued = false;
let agentHistoryStorageInfo = null;
let agentOrbDragging = false;
let agentOrbDrag = {sx:0, sy:0, sl:0, st:0};
let runtimeConfigSnapshot = {};
let chatHistoryHydrated = false;
let chatHistorySyncTimer = 0;
let chatHistorySyncing = false;
let chatHistorySyncQueued = false;
const CLIENT_CONFIG_KEY = 'local_api_image_generator_client_config_v1498';
const CURRENT_SETTINGS_KEY = 'LAIG_CLIENT_SETTINGS_V1';
const PUBLIC_ACCESS_KEY = 'local_api_image_generator_public_access_v1498';
const urlParams = new URLSearchParams(location.search);
['pointerdown','pointermove','wheel','keydown','touchstart','touchmove','scroll'].forEach(type=>{
  window.addEventListener(type, ()=>{ lastUserInputAt = Date.now(); }, {passive:true, capture:true});
});
function rememberPublicAccess(token, days = 7){
  const expiresAt = Date.now() + Number(days || 7) * 24 * 60 * 60 * 1000;
  localStorage.setItem(PUBLIC_ACCESS_KEY, JSON.stringify({token, expiresAt}));
  // 图片标签、下载链接、右键复制图片不会自动带自定义 Header，所以公网访问密码也写入 Cookie。
  // Cookie 只在当前公网域名下有效，默认记住 7 天。
  document.cookie = `local_api_public_access=${encodeURIComponent(token)}; Max-Age=${Math.max(1, Number(days || 7)) * 24 * 60 * 60}; Path=/; SameSite=Lax`;
}
if(urlParams.get('access')) rememberPublicAccess(urlParams.get('access'), 7);
function getPublicAccess(){
  const fromUrl = urlParams.get('access');
  if(fromUrl) return fromUrl;
  try{
    const raw = JSON.parse(localStorage.getItem(PUBLIC_ACCESS_KEY) || '{}');
    if(raw.token && Number(raw.expiresAt || 0) > Date.now()) return raw.token;
    if(raw.token) localStorage.removeItem(PUBLIC_ACCESS_KEY);
  }catch(e){
    const old = localStorage.getItem(PUBLIC_ACCESS_KEY);
    if(old && old[0] !== '{') return old;
  }
  return '';
}
function clearPublicAccess(){ localStorage.removeItem(PUBLIC_ACCESS_KEY); document.cookie='local_api_public_access=; Max-Age=0; Path=/; SameSite=Lax'; }


function looksLikeApiUrl(value=''){
  return /(?:^[a-z][a-z0-9+.-]*:\/\/|^www\.)/i.test(String(value || '').trim());
}
function validateImageApiKey(value='', platform=''){
  const key = String(value || '').trim();
  const p = normalizeImagePlatformValue(platform || currentImagePlatform());
  if(!key) return {ok:false, message:'API Key 未填写，请先填写后再开始生成。'};
  if(looksLikeApiUrl(key)) return {ok:false, message:'API Key 填写错误：当前内容是网址，请填写 APIMart API Key。'};
  if(/\s/.test(key)) return {ok:false, message:'API Key 填写错误：API Key 中不能包含空格。'};
  if(p === 'apimart' && key.length < 8) return {ok:false, message:'API Key 填写错误：当前内容过短，请填写完整的 APIMart API Key。'};
  return {ok:true, message:''};
}
function removeInvalidStoredApiKey(cfg={}, storageKey=''){
  const next = {...(cfg || {})};
  if(next.api_key && looksLikeApiUrl(next.api_key)){
    delete next.api_key;
    if(storageKey) localStorage.setItem(storageKey, JSON.stringify(next));
  }
  return next;
}
function updateApiKeyWarning(){
  const keyEl = $('#apiKey');
  const warn = $('#apiKeyWarning');
  const startBtn = $('#startBatchBtn');
  if(!keyEl || !warn) return {ok:false, message:'API Key 输入框不可用'};
  const validation = validateImageApiKey(keyEl.value, currentImagePlatform());
  warn.textContent = validation.message;
  warn.classList.toggle('show', !validation.ok);
  if(startBtn){
    startBtn.disabled = !validation.ok;
    startBtn.classList.toggle('disabled', !validation.ok);
    startBtn.title = validation.ok ? '' : validation.message;
  }
  return validation;
}

function getClientId(){
  let id = localStorage.getItem('LAIG_ASSET_CLIENT_ID') || localStorage.getItem('local_api_image_generator_client_id_v1498');
  if(!id){
    id = 'client_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
  localStorage.setItem('LAIG_ASSET_CLIENT_ID', id);
  localStorage.setItem('local_api_image_generator_client_id_v1498', id);
  return id;
}

async function api(path, opts = {}) {
  opts = {...opts};
  const method = String(opts.method || 'GET').toUpperCase();
  if(method === 'GET' && typeof opts.cache === 'undefined') opts.cache = 'no-store';
  const cid = getClientId();
  opts.headers = {...(opts.headers || {}), 'X-Client-Id': cid, 'X-LAIG-Client-ID': cid, 'X-Public-Access': getPublicAccess()};
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = await res.text();
    try { msg = JSON.parse(msg).error || msg; } catch(e) {}
    throw new Error(msg);
  }
  const data = await res.json();
  if(data && data.ok === false) throw new Error(data.error || '操作失败');
  return data;
}

function apimartBalanceKeyForCurrentVisitor(){
  if(currentImagePlatform() === 'apimart') return String($('#apiKey')?.value || '').trim();
  return String(loadClientConfig('apimart')?.api_key || '').trim();
}
function apimartBalanceIsUnlimited(balance = null){
  return !!(balance?.unlimited_quota || Number(balance?.remain_balance) === -1 || Number(balance?.remain_credits) === -1);
}
function formatApimartBalanceValue(value, unlimited = false){
  if(unlimited || Number(value) === -1) return '不限';
  const number = Number(value);
  if(!Number.isFinite(number)) return '--';
  return new Intl.NumberFormat('zh-CN', {maximumFractionDigits:4}).format(number);
}
function renderApimartBalanceDetails(){
  const user = apimartBalanceState.user;
  const token = apimartBalanceState.token;
  const setText = (selector, value) => { const el=$(selector); if(el) el.textContent=value; };
  const setGroup = (prefix, balance) => {
    const unlimited = apimartBalanceIsUnlimited(balance);
    setText(`#${prefix}RemainBalance`, formatApimartBalanceValue(balance?.remain_balance, unlimited));
    setText(`#${prefix}RemainCredits`, formatApimartBalanceValue(balance?.remain_credits, unlimited));
    setText(`#${prefix}UsedBalance`, formatApimartBalanceValue(balance?.used_balance));
    setText(`#${prefix}UsedCredits`, formatApimartBalanceValue(balance?.used_credits));
    setText(`#${prefix}Quota`, unlimited ? '不限' : '按账户规则');
  };
  setGroup('apiBalanceUser', user);
  setGroup('apiBalanceToken', token);
  setText('#apiBalanceUpdatedAt', apimartBalanceState.queriedAt ? `最近更新：${new Date(apimartBalanceState.queriedAt).toLocaleString('zh-CN')}` : '尚未查询');
  const error = $('#apiBalanceError');
  if(error){ error.textContent = apimartBalanceState.error || ''; error.classList.toggle('show', !!apimartBalanceState.error); }
  const refresh = $('#apiBalanceRefreshBtn');
  if(refresh){ refresh.disabled = apimartBalanceState.status === 'loading'; refresh.textContent = apimartBalanceState.status === 'loading' ? '查询中...' : '刷新余额'; }
}
function renderApimartBalanceState(){
  const btn = $('#apiState');
  const value = $('#apiBalanceValue');
  if(!btn || !value) return;
  const user = apimartBalanceState.user;
  const unlimited = apimartBalanceIsUnlimited(user);
  let text = '未配置';
  let title = '请先填写当前设备自己的 APIMart API Key';
  if(apimartBalanceState.status === 'loading'){
    text = user ? formatApimartBalanceValue(user.remain_balance, unlimited) : '查询中';
    title = '正在查询 APIMart 用户账户总体余额';
  }else if(apimartBalanceState.status === 'ready' && user){
    text = formatApimartBalanceValue(user.remain_balance, unlimited);
    title = unlimited ? 'APIMart 用户账户余额：不限。点击查看详情与当前 API Key 用量。' : `APIMart 用户账户剩余余额：${text}。点击查看详情与当前 API Key 用量。`;
  }else if(apimartBalanceState.status === 'error'){
    text = '查询失败';
    title = apimartBalanceState.error || '余额查询失败，点击重试';
  }
  value.textContent = text;
  btn.title = title;
  btn.classList.toggle('is-loading', apimartBalanceState.status === 'loading');
  btn.classList.toggle('has-error', apimartBalanceState.status === 'error');
  btn.classList.toggle('has-value', apimartBalanceState.status === 'ready');
  renderApimartBalanceDetails();
  renderModelUsageEstimate();
  renderVideoModelUsageEstimate();
}
function ensureApimartBalanceModal(){
  let modal = $('#apiBalanceModal');
  if(modal) return modal;
  modal = document.createElement('div');
  modal.id = 'apiBalanceModal';
  modal.className = 'modal api-balance-modal';
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `
    <div class="api-balance-dialog glass-modal" role="dialog" aria-modal="true" aria-labelledby="apiBalanceTitle">
      <div class="api-balance-head"><div><div class="api-balance-kicker">APIMart</div><h2 id="apiBalanceTitle">API 账户余额</h2><p id="apiBalanceUpdatedAt">尚未查询</p></div><button class="api-balance-close" id="apiBalanceCloseBtn" type="button" title="关闭" aria-label="关闭">×</button></div>
      <section class="api-balance-section"><div class="api-balance-section-head"><div><strong>用户账户总体余额</strong><span>整个用户账户 · /v1/user/balance</span></div><b id="apiBalanceUserRemainBalance">--</b></div><div class="api-balance-grid"><div><span>剩余积分</span><strong id="apiBalanceUserRemainCredits">--</strong></div><div><span>已用余额</span><strong id="apiBalanceUserUsedBalance">--</strong></div><div><span>已用积分</span><strong id="apiBalanceUserUsedCredits">--</strong></div><div><span>账户额度</span><strong id="apiBalanceUserQuota">--</strong></div></div></section>
      <section class="api-balance-section token"><div class="api-balance-section-head"><div><strong>当前 API Key 用量</strong><span>单个令牌 · /v1/balance</span></div><b id="apiBalanceTokenRemainBalance">--</b></div><div class="api-balance-grid"><div><span>剩余积分</span><strong id="apiBalanceTokenRemainCredits">--</strong></div><div><span>已用余额</span><strong id="apiBalanceTokenUsedBalance">--</strong></div><div><span>已用积分</span><strong id="apiBalanceTokenUsedCredits">--</strong></div><div><span>令牌额度</span><strong id="apiBalanceTokenQuota">--</strong></div></div></section>
      <div class="api-balance-error" id="apiBalanceError" role="status"></div>
      <div class="api-balance-actions"><span>仅使用当前设备填写的 API Key 查询，不会保存或展示密钥。</span><button class="primary" id="apiBalanceRefreshBtn" type="button">刷新余额</button></div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', e=>{ if(e.target === modal) closeApimartBalanceModal(); });
  $('#apiBalanceCloseBtn')?.addEventListener('click', closeApimartBalanceModal);
  $('#apiBalanceRefreshBtn')?.addEventListener('click', ()=>refreshApimartBalance({manual:true}));
  return modal;
}
function openApimartBalanceModal(){
  const modal = ensureApimartBalanceModal();
  modal.classList.add('active');
  modal.setAttribute('aria-hidden', 'false');
  renderApimartBalanceState();
  refreshApimartBalance({manual:true});
}
function closeApimartBalanceModal(){
  const modal = $('#apiBalanceModal');
  modal?.classList.remove('active');
  modal?.setAttribute('aria-hidden', 'true');
}
async function refreshApimartBalance(opts = {}){
  const apiKey = apimartBalanceKeyForCurrentVisitor();
  if(!apiKey){
    apimartBalanceState = {status:'missing', user:null, token:null, queriedAt:'', error:''};
    renderApimartBalanceState();
    if(opts.manual) toast('请先填写当前设备自己的 APIMart API Key');
    return null;
  }
  if(apimartBalanceRequest){
    if(apiKey !== apimartBalanceRequestKey) apimartBalanceRefreshQueued = true;
    return apimartBalanceRequest;
  }
  const queriedKey = apiKey;
  apimartBalanceRequestKey = queriedKey;
  apimartBalanceState = {...apimartBalanceState, status:'loading', error:''};
  renderApimartBalanceState();
  const includeToken = opts.details === true || $('#apiBalanceModal')?.classList.contains('active');
  apimartBalanceRequest = api('/api/apimart/balance', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({api_key:apiKey, include_token:includeToken})})
    .then(result=>{
      if(queriedKey !== apimartBalanceKeyForCurrentVisitor()){
        apimartBalanceRefreshQueued = true;
        return null;
      }
      apimartBalanceState = {status:'ready', user:result.user || null, token:result.token || apimartBalanceState.token || null, queriedAt:result.queried_at || new Date().toISOString(), error:''};
      renderApimartBalanceState();
      return result;
    })
    .catch(error=>{
      if(queriedKey !== apimartBalanceKeyForCurrentVisitor()){
        apimartBalanceRefreshQueued = true;
        return null;
      }
      apimartBalanceState = {...apimartBalanceState, status:'error', error:String(error?.message || error || '余额查询失败')};
      renderApimartBalanceState();
      if(opts.manual) toast(`余额查询失败：${apimartBalanceState.error}`);
      return null;
    })
    .finally(()=>{
      apimartBalanceRequest = null;
      apimartBalanceRequestKey = '';
      if(apimartBalanceRefreshQueued){
        apimartBalanceRefreshQueued = false;
        scheduleApimartBalanceRefresh(0);
      }
    });
  return apimartBalanceRequest;
}
function scheduleApimartBalanceRefresh(delay = 900){
  clearTimeout(apimartBalanceRefreshTimer);
  apimartBalanceRefreshTimer = setTimeout(()=>refreshApimartBalance(), delay);
}
function setupApimartBalance(){
  const btn = $('#apiState');
  if(!btn || btn.dataset.bound === '1') return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', openApimartBalanceModal);
  $('#apiKey')?.addEventListener('input', ()=>{
    apimartBalanceState = {...apimartBalanceState, token:null};
    scheduleApimartBalanceRefresh(1100);
  });
  $('#imageApiPlatformSwitch')?.addEventListener('click', ()=>{
    apimartBalanceState = {...apimartBalanceState, token:null};
    scheduleApimartBalanceRefresh(180);
  });
  if(apimartBalancePollTimer) clearInterval(apimartBalancePollTimer);
  apimartBalancePollTimer = setInterval(()=>{ if(!document.hidden) refreshApimartBalance(); }, APIMART_BALANCE_POLL_INTERVAL_MS);
  scheduleApimartBalanceRefresh(120);
}

function currentImageModelId(){
  return String($('#model')?.value || $('#modelPreset')?.value || '').trim();
}
function currentImageModelLabel(modelId = ''){
  return APIMART_MODEL_OPTIONS.find(([id])=>id === modelId)?.[1] || modelId || '自定义模型';
}
function resolvePricingEntry(modelId = ''){
  const models = apimartPricingState.models || {};
  const aliases = apimartPricingState.modelAliases || {};
  const normalizedId = String(modelId || '').trim();
  const mappedPair = Object.entries(aliases).find(([key])=>key.toLowerCase() === normalizedId.toLowerCase());
  const mappedId = mappedPair?.[1] || normalizedId;
  const findModel = id=>{
    if(models[id]) return {priceModelId:id, entry:models[id]};
    const pair = Object.entries(models).find(([key])=>key.toLowerCase() === String(id || '').toLowerCase());
    return pair ? {priceModelId:pair[0], entry:pair[1]} : null;
  };
  const direct = findModel(mappedId) || findModel(normalizedId);
  if(direct) return direct;
  const entry = Object.values(models).find(item=>Array.isArray(item?.aliases) && item.aliases.some(alias=>String(alias).toLowerCase() === normalizedId.toLowerCase()));
  return entry ? {priceModelId:entry.id || normalizedId, entry} : {priceModelId:mappedId, entry:null};
}
function resolveImagePricingEntry(modelId = ''){
  const resolved = resolvePricingEntry(modelId);
  if (!isGptImage25ExtModel(modelId) || !resolved.entry) return resolved;
  const version = imageModelKey(modelId).endsWith('-sunburst') ? 'sunburst' : 'flare';
  return { ...resolved, entry: { ...resolved.entry, variants: (resolved.entry.variants || [])
    .filter(row => String(row.spec).toLowerCase().startsWith(version + '@'))
    .map(row => ({ ...row, spec: String(row.spec).split('@')[1] })) } };
}
function normalizePricingSpec(value = ''){
  return String(value || '').trim().toUpperCase();
}
function resolutionToMegapixelSpec(resolution = ''){
  const value = normalizePricingSpec(resolution);
  if(value === '0.5K' || value === '1K') return '1MP';
  if(value === '1.5K' || value === '2K') return '2MP';
  if(value === '3K') return '3MP';
  if(value === '4K') return '4MP';
  return '';
}
function resolveImagePricingVariant(entry, resolution = '', quality = ''){
  const variants = Array.isArray(entry?.variants) ? entry.variants.filter(item=>Number(item?.credits) > 0) : [];
  if(!variants.length) return null;
  const resolutionKey = normalizePricingSpec(resolution || '');
  const qualityKey = String(quality || 'auto').trim().toLowerCase();
  const exact = (spec)=>variants.find(item=>normalizePricingSpec(item.spec) === normalizePricingSpec(spec));
  if(resolutionKey && qualityKey && qualityKey !== 'auto'){
    const combined = exact(`${resolutionKey}@${qualityKey}`);
    if(combined) return combined;
  }
  const direct = exact(resolutionKey);
  if(direct) return direct;
  const mpSpec = resolutionToMegapixelSpec(resolutionKey);
  if(mpSpec){
    const mp = exact(mpSpec);
    if(mp) return mp;
  }
  const scoped = variants.filter(item=>normalizePricingSpec(item.spec).startsWith(`${resolutionKey}@`));
  if(scoped.length){
    if(qualityKey && qualityKey !== 'auto'){
      const qualityMatch = scoped.find(item=>normalizePricingSpec(item.spec).endsWith(`@${qualityKey.toUpperCase()}`));
      if(qualityMatch) return qualityMatch;
    }
    return scoped.reduce((max, item)=>Number(item.credits) > Number(max.credits) ? item : max, scoped[0]);
  }
  const defaultVariant = exact('default');
  if(defaultVariant) return defaultVariant;
  if(variants.length === 1) return variants[0];
  // An unknown specification uses the highest fixed tier so the estimate is conservative.
  return variants.reduce((max, item)=>Number(item.credits) > Number(max.credits) ? item : max, variants[0]);
}
function modelUsageCredits(){
  const user = apimartBalanceState.user;
  if(apimartBalanceIsUnlimited(user)) return Infinity;
  const credits = Number(user?.remain_credits);
  return Number.isFinite(credits) && credits >= 0 ? credits : null;
}
function formatModelUsageCount(count){
  if(count === Infinity) return '不限';
  if(!Number.isFinite(count)) return '--';
  return new Intl.NumberFormat('zh-CN', {maximumFractionDigits:0}).format(Math.max(0, Math.floor(count)));
}
function estimateUsesForPrice(priceCredits, outputCount = 1){
  const credits = modelUsageCredits();
  const unitCost = Number(priceCredits) * Math.max(1, Number(outputCount || 1));
  if(credits === Infinity) return Infinity;
  if(!Number.isFinite(credits) || !Number.isFinite(unitCost) || unitCost <= 0) return null;
  return Math.floor(credits / unitCost);
}
function getCurrentModelUsageContext(){
  const modelId = currentImageModelId();
  const label = currentImageModelLabel(modelId);
  const resolution = String($('#clarity')?.value || $('#claritySettings')?.value || '1K');
  const quality = String($('#imageQuality')?.value || 'auto');
  const resolved = resolveImagePricingEntry(modelId);
  const format = String($('#outputFormat')?.value || 'png').toLowerCase();
  const formatPricingUnknown = isGptImage26ExtModel(modelId) && format === 'gif';
  const longImageSpec = $('#klingLongSkill')?.value === 'ecommerce' ? ($('#klingLongLength')?.value || 'medium') : 'webpage';
  const pricingSpec = modelId === 'kling-v4-long-image' ? resolution + '-' + longImageSpec : resolution;
  const variant = formatPricingUnknown ? null : resolveImagePricingVariant(resolved.entry, pricingSpec, quality);
  const outputCount = typeof isMultiNImageModel === 'function' && isMultiNImageModel(modelId)
    ? Math.max(1, Number($('#imageN')?.value || 1))
    : 1;
  const referenceImageCount = resolved.entry?.referenceImageCredits
    ? (Array.isArray(mainImages) && mainImages.length ? 1 : 0) + (Array.isArray(refImages) ? refImages.length : 0)
    : 0;
  const referenceCredits = Number(resolved.entry?.referenceImageCredits || 0) * referenceImageCount;
  const perTaskCredits = variant ? Number(variant.credits) * outputCount + referenceCredits : null;
  const uses = variant ? estimateUsesForPrice(perTaskCredits, 1) : null;
  return {modelId, label, resolution, quality, outputCount, referenceImageCount, referenceCredits, perTaskCredits, priceModelId:resolved.priceModelId, entry:resolved.entry, variant, uses, formatPricingUnknown};
}
function renderModelUsageEstimate(){
  const button = $('#modelUsageEstimateBtn');
  const value = $('#modelUsageEstimateValue');
  if(!button || !value) return;
  const context = getCurrentModelUsageContext();
  const noBalance = modelUsageCredits() === null;
  let text = '计算中';
  let title = '正在读取 APIMart 价格与账户积分';
  let state = 'loading';
  if(apimartPricingState.status === 'error' && !Object.keys(apimartPricingState.models || {}).length){
    text = '价格异常';
    title = apimartPricingState.warning || '价格表读取失败，点击查看详情';
    state = 'error';
  }else if(context.entry?.metered){
    text = '动态计费';
    title = `${context.label} 按实际 Token 用量结算，无法给出固定次数`;
    state = 'variable';
  }else if(context.formatPricingUnknown){
    text = '价格待核实';
    title = 'Ext GIF 使用自动尺寸，实际结算档位请以平台为准';
    state = 'variable';
  }else if(!context.variant){
    text = context.entry?.unverifiedPricing ? '价格待核实' : '暂无定价';
    title = context.entry?.note || `${context.label} 暂无公开固定单价，点击查看详情`;
    state = 'variable';
  }else if(noBalance){
    text = '需余额';
    title = '请先填写 APIMart API Key，以账户剩余积分计算预计可用次数';
    state = 'variable';
  }else{
    const countText = formatModelUsageCount(context.uses);
    text = context.uses === 0 ? '不足 1 次' : (context.uses === Infinity ? '不限' : `约 ${countText} 次`);
    const perUse = Number(context.perTaskCredits);
    const referenceNote = context.referenceImageCount ? `（含 ${context.referenceImageCount} 张参考图费用）` : '';
    title = `${context.label} · ${context.variant.spec} · ${context.quality} · ${context.outputCount} 张/次，约 ${perUse.toFixed(6).replace(/0+$/,'').replace(/\.$/,'')} Credits/次${referenceNote}`;
    state = 'ready';
  }
  value.textContent = text;
  button.title = title;
  button.dataset.state = state;
  button.classList.toggle('is-loading', state === 'loading');
  button.classList.toggle('has-value', state === 'ready');
  button.classList.toggle('is-variable', state === 'variable');
  button.classList.toggle('has-error', state === 'error');
  renderModelUsageDetails();
}
function modelUsagePriceText(variant){
  if(!variant) return '--';
  const value = Number(variant.credits);
  return `${Number.isFinite(value) ? value.toFixed(6).replace(/0+$/,'').replace(/\.$/,'') : '--'} Credits/${variant.unit || '张'}`;
}
function renderModelUsageDetails(){
  const modal = $('#modelUsageModal');
  if(!modal) return;
  const context = getCurrentModelUsageContext();
  const credits = modelUsageCredits();
  const balance = $('#modelUsageBalance');
  if(balance) balance.textContent = credits === Infinity ? '账户积分：不限' : credits === null ? '账户剩余积分：--（请填写 API Key）' : `账户剩余积分：${formatApimartBalanceValue(credits)}`;
  const current = $('#modelUsageCurrent');
  if(current){
    const repeatsResolution = normalizePricingSpec(context.variant?.spec) === normalizePricingSpec(context.resolution);
    const pricingText = context.entry?.metered
      ? '按 Token 动态计费'
      : context.variant
        ? `${repeatsResolution ? '' : `${context.variant.spec} 价格档 · `}${modelUsagePriceText(context.variant)} · ${context.outputCount} 张/次${context.referenceImageCount ? ` + ${context.referenceImageCount} 张参考图` : ''}`
        : '暂无公开固定单价';
    const usesText = context.entry?.metered || !context.variant
      ? '无法固定估算'
      : context.uses === null ? '等待余额' : context.uses === 0 ? '余额不足 1 次' : `约 ${formatModelUsageCount(context.uses)} 次`;
    current.innerHTML = `<div><span>当前配置</span><strong>${escapeHtml(context.label)}</strong><small>${escapeHtml(context.resolution)} · ${escapeHtml(context.quality)} · ${escapeHtml(pricingText)}</small></div><b>${escapeHtml(usesText)}</b>`;
  }
  const source = $('#modelUsageSource');
  if(source){
    const sourceName = apimartPricingState.source === 'live' ? 'APIMart 官网实时价格' : '内置价格快照';
    const fetched = apimartPricingState.fetchedAt ? new Date(apimartPricingState.fetchedAt).toLocaleString('zh-CN') : '尚未更新';
    source.textContent = `${sourceName} · ${fetched}`;
  }
  const warning = $('#modelUsageWarning');
  if(warning){
    warning.textContent = [apimartPricingState.warning, context.entry?.note].filter(Boolean).join('；');
    warning.classList.toggle('show', !!warning.textContent);
  }
  const search = String($('#modelUsageSearch')?.value || '').trim().toLowerCase();
  const list = $('#modelUsageList');
  if(!list) return;
  const currentVariantSpec = normalizePricingSpec(context.variant?.spec);
  const rows = [];
  APIMART_MODEL_OPTIONS.forEach(([modelId, label])=>{
    if(search && !`${modelId} ${label}`.toLowerCase().includes(search)) return;
    const resolved = resolveImagePricingEntry(modelId);
    const entry = resolved.entry;
    const variants = Array.isArray(entry?.variants) ? entry.variants.filter(item=>Number(item?.credits) > 0) : [];
    if(entry?.metered){
      rows.push(`<div class="model-usage-row ${modelId === context.modelId ? 'current' : ''}"><div class="model-usage-name"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(modelId)}</small></div><span>Token</span><span>动态计费</span><b>按实际用量</b></div>`);
      return;
    }
    if(!variants.length){
      rows.push(`<div class="model-usage-row ${modelId === context.modelId ? 'current' : ''}"><div class="model-usage-name"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(modelId)}</small></div><span>--</span><span title="${escapeHtml(entry?.note || '')}">${entry?.unverifiedPricing ? '价格待核实' : '暂无公开固定单价'}</span><b>--</b></div>`);
      return;
    }
    variants.forEach((variant, index)=>{
      const uses = estimateUsesForPrice(variant.credits, 1);
      const isCurrent = modelId === context.modelId && normalizePricingSpec(variant.spec) === currentVariantSpec;
      rows.push(`<div class="model-usage-row ${isCurrent ? 'current' : ''}"><div class="model-usage-name">${index === 0 ? `<strong>${escapeHtml(label)}</strong><small>${escapeHtml(modelId)}</small>` : '<span class="model-usage-repeat">同模型</span>'}</div><span>${escapeHtml(variant.spec || 'default')}</span><span>${escapeHtml(modelUsagePriceText(variant))}</span><b>${uses === null ? '--' : uses === Infinity ? '不限' : `约 ${escapeHtml(formatModelUsageCount(uses))} 次`}</b></div>`);
    });
  });
  list.innerHTML = rows.length ? rows.join('') : '<div class="model-usage-empty">没有匹配的模型</div>';
  const refresh = $('#modelUsageRefreshBtn');
  if(refresh){ refresh.disabled = apimartPricingState.status === 'loading'; refresh.textContent = apimartPricingState.status === 'loading' ? '刷新中...' : '刷新价格与余额'; }
}
function ensureModelUsageModal(){
  let modal = $('#modelUsageModal');
  if(modal) return modal;
  modal = document.createElement('div');
  modal.id = 'modelUsageModal';
  modal.className = 'modal model-usage-modal';
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `
    <div class="model-usage-dialog glass-modal" role="dialog" aria-modal="true" aria-labelledby="modelUsageTitle">
      <div class="model-usage-head"><div><div class="api-balance-kicker">APIMart Pricing</div><h2 id="modelUsageTitle">模型预计可用次数</h2><p id="modelUsageBalance">账户剩余积分：--</p></div><button class="api-balance-close" id="modelUsageCloseBtn" type="button" title="关闭" aria-label="关闭">×</button></div>
      <section class="model-usage-current" id="modelUsageCurrent"></section>
      <div class="model-usage-toolbar"><input id="modelUsageSearch" type="search" placeholder="搜索模型名称或 ID" autocomplete="off" /><button class="secondary" id="modelUsageRefreshBtn" type="button">刷新价格与余额</button></div>
      <div class="model-usage-table-head"><span>模型</span><span>规格</span><span>单价</span><span>预计可用</span></div>
      <div class="model-usage-list" id="modelUsageList"></div>
      <div class="model-usage-warning" id="modelUsageWarning" role="status"></div>
      <div class="model-usage-foot"><div><span id="modelUsageSource">价格尚未读取</span><a href="https://apimart.ai/zh/pricing" target="_blank" rel="noreferrer">查看官方价格表</a></div><p>当前卡片按已选模型、分辨率、质量和每次输出张数估算；列表按每次生成 1 张估算。参考图、提示词扩展及 Token 动态费用可能另行计费，最终以 APIMart 实际扣费为准。</p></div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', event=>{ if(event.target === modal) closeModelUsageModal(); });
  $('#modelUsageCloseBtn')?.addEventListener('click', closeModelUsageModal);
  $('#modelUsageSearch')?.addEventListener('input', renderModelUsageDetails);
  $('#modelUsageRefreshBtn')?.addEventListener('click', async ()=>{
    await Promise.all([loadApimartPricing({force:true, manual:true}), refreshApimartBalance({manual:false, details:true})]);
    renderModelUsageEstimate();
  });
  return modal;
}
function openModelUsageModal(){
  const modal = ensureModelUsageModal();
  modal.classList.add('active');
  modal.setAttribute('aria-hidden', 'false');
  renderModelUsageEstimate();
  if(apimartPricingState.status === 'idle') loadApimartPricing();
  refreshApimartBalance({details:true});
}
function closeModelUsageModal(){
  const modal = $('#modelUsageModal');
  modal?.classList.remove('active');
  modal?.setAttribute('aria-hidden', 'true');
}

function allApimartVideoModels(){
  const seen = new Set();
  const rows = [];
  APIMART_VIDEO_MODEL_GROUPS_UI.forEach(([, models])=>models.forEach(modelId=>{
    const key = String(modelId || '').toLowerCase();
    if(!key || seen.has(key)) return;
    seen.add(key);
    const rule = APIMART_VIDEO_MODEL_RULES_UI[key];
    if(rule) rows.push({modelId, label:rule.label || modelId, rule});
  }));
  return rows;
}
function videoPricingHasInput(){
  return hasReferenceVideo() || videoRefImages.length > 0 || videoAudioFilesData.length > 0 || !!videoAttachmentFileData || !!wan3DocumentFileData || !!($('#wan3LinkUrl')?.value || '').trim();
}
function videoPricingAudioEnabled(rule = currentApimartVideoRule(), modelId = $('#videoModel')?.value || ''){
  const id = String(modelId || '').toLowerCase();
  if(id === 'doubao-seedance-2.5') return $('#seedance25GenerateAudio')?.checked !== false;
  if(rule?.forceGeneratedAudio === true) return true;
  return rule?.supportsGeneratedAudio === true && $('#videoGenerateAudio')?.checked === true;
}
function videoPricingSpecCandidates(modelId = '', resolution = '', duration = undefined, rule = currentApimartVideoRule()){
  const id = String(modelId || '').toLowerCase();
  const res = normalizePricingSpec(resolution || rule?.defaultResolution || '');
  const hasVideo = hasReferenceVideo();
  const hasInput = videoPricingHasInput();
  const audio = videoPricingAudioEnabled(rule, modelId);
  const mode = currentVideoModeValue();
  const extend = mode === 'veo_remix' || currentVideoReferenceType() === 'extend' || !!($('#videoSourceTaskId')?.value || '').trim();
  const candidates = [];
  const add = value=>{ if(value && !candidates.some(item=>normalizePricingSpec(item) === normalizePricingSpec(value))) candidates.push(value); };
  if(id === 'omni-flash-ext'){
    if(hasVideo) add(`${res}-VIDREF`);
    else if(Number.isFinite(Number(duration))) add(`${res}-${Number(duration)}S`);
  }else if(['veo3.1-fast','veo3.1-quality','veo3.1-lite'].includes(id)){
    if(extend && res === '4K') add('EXTEND-4K');
    if(extend) add('extend');
    add(res);
  }else if(['veo3.1-fast-official','veo3.1-quality-official'].includes(id)){
    if(audio) add(`${res}-audio`);
    add(res);
    if(audio) add('audio');
  }else if(id === 'flux-3-video'){
    if(hasVideo) add(`V2V-${res}`);
    add(res);
  }else if(id.startsWith('doubao-seedance-2.')){
    if(hasInput) add(`${res}-input`);
    add(res);
  }else if(id.startsWith('skyreels-v4-')){
    if(hasVideo) add(`${res}-refvideo`);
    add(res);
  }else if(id === 'happyhorse-1.0'){
    if(hasVideo || mode === 'video_edit') add(`edit-${res}`);
    add(res);
  }else if(id === 'sora-2-pro'){
    add(`official-${res}`);
    add(res);
  }else if(id === 'apimart-zoe'){
    if(hasVideo) add(res + '-input');
    add(res);
  }else if(['kling-v4','kling-v4-flash'].includes(id)){
    if(hasVideo) add(`${res}-input`);
    add(res);
  }else if(id.startsWith('kling-')){
    const tier = res === '4K' ? '4k' : (res === '1080P' ? 'pro' : 'default');
    if(hasVideo && ['kling-v3-omni','kling-video-o1'].includes(id)) add(tier === 'default' ? 'video' : `${tier}-video`);
    if(audio) add(tier === 'default' ? 'sound' : `${tier}-sound`);
    add(tier);
    add(res);
  }else if(audio && ['pixverse-v6','wan2.6-i2v-flash'].includes(id)){
    add(`${res}-audio`);
    add(res);
  }else{
    add(res);
  }
  add('default');
  return candidates;
}
function resolveVideoPricingVariant(entry, modelId = '', resolution = '', duration = undefined, rule = currentApimartVideoRule()){
  if(entry?.metered || entry?.unverifiedPricing) return null;
  const variants = Array.isArray(entry?.variants) ? entry.variants.filter(item=>Number(item?.credits) > 0) : [];
  if(!variants.length) return null;
  const exact = spec=>variants.find(item=>normalizePricingSpec(item.spec) === normalizePricingSpec(spec));
  for(const candidate of videoPricingSpecCandidates(modelId, resolution, duration, rule)){
    const match = exact(candidate);
    if(match) return match;
  }
  if(variants.length === 1) return variants[0];
  return variants.reduce((max, item)=>Number(item.credits) > Number(max.credits) ? item : max, variants[0]);
}
function currentVideoEstimateDuration(){
  const sourceDurations = videoFilesData.map(item=>Number(item?.duration_seconds)).filter(value=>Number.isFinite(value) && value > 0);
  const rule = currentApimartVideoRule();
  const followsSource = hasReferenceVideo() && !apimartVideoUsesRequestedDurationWithReference(rule);
  if(followsSource) return sourceDurations.length ? Math.max(...sourceDurations) : null;
  const selected = Number(selectedVideoDuration());
  if(Number.isFinite(selected) && selected > 0) return selected;
  return sourceDurations.length ? Math.max(...sourceDurations) : null;
}
function isHappyWanVideoModel(model = $('#videoModel')?.value){
  return /^happywan(?:-prime)?$/i.test(String(model || ''));
}
function videoPricePerTask(variant, duration){
  const credits = Number(variant?.credits);
  if(!Number.isFinite(credits) || credits <= 0) return null;
  if(variant?.unit === '秒'){
    const seconds = Number(duration);
    return Number.isFinite(seconds) && seconds > 0 ? credits * seconds : null;
  }
  return credits;
}
function getCurrentVideoModelUsageContext(){
  const modelId = String($('#videoModel')?.value || '').trim();
  const rule = currentApimartVideoRule();
  const label = rule?.label || modelId || '视频模型';
  const resolution = String($('#videoResolution')?.value || rule?.defaultResolution || '');
  const duration = currentVideoEstimateDuration();
  const resolved = resolvePricingEntry(modelId);
  const variant = resolveVideoPricingVariant(resolved.entry, modelId, resolution, duration, rule);
  let perTaskCredits = videoPricePerTask(variant, duration);
  if(['kling-v4','kling-v4-flash'].includes(modelId.toLowerCase()) && hasReferenceVideo()){
    // Edit billing uses output seconds plus max(output, input), rounded up.
    perTaskCredits = duration > 0 ? videoPricePerTask(variant, Math.ceil(duration) * 2) : null;
  }
  if(modelId === 'apimart-zoe'){
    const sources = videoFilesData.map(item=>Number(item?.duration_seconds));
    if(seedance25UsesAutomaticDuration()) perTaskCredits = null;
    else if(hasReferenceVideo()){
      const known = !($('#videoUrlInput')?.value || '').trim() && sources.length > 0 && sources.every(value=>value > 0);
      const inputSeconds = videoMultiReferenceEnabled() ? sources.reduce((sum, value)=>sum + value, 0) : Math.max(...sources);
      const billedSeconds = duration + Math.max(Math.floor(inputSeconds), Math.ceil(duration * 2 / 3));
      perTaskCredits = known && duration > 0 ? videoPricePerTask(variant, billedSeconds) : null;
    }
  }
  const h3Lite = modelId.toLowerCase() === 'minimax-h3-lite';
  if(h3Lite || isHappyWanVideoModel(modelId)){
    const sources = videoFilesData.map(item=>Number(item?.duration_seconds));
    const knownInput = !($('#videoUrlInput')?.value || '').trim() && sources.length > 0 && sources.every(value=>value > 0);
    if(hasReferenceVideo()){
      if(!knownInput || currentVideoDurationSpec().mode === 'auto' || modelId === 'happywan-prime') perTaskCredits = null;
      else {
        const inputSeconds = videoMultiReferenceEnabled() ? sources.reduce((sum,value)=>sum + value,0) : sources[0];
        perTaskCredits = videoPricePerTask(variant,duration + inputSeconds);
      }
    }
    if(h3Lite && perTaskCredits !== null && !videoMultiFirstFrameEnabled()) perTaskCredits += Math.max(0,videoRefImages.length - 5) * 0.2;
  }
  const uses = perTaskCredits === null ? null : estimateUsesForPrice(perTaskCredits, 1);
  return {platform:currentVideoPlatform(), modelId, label, rule, resolution, duration, mode:currentVideoModeValue(), priceModelId:resolved.priceModelId, entry:resolved.entry, variant, perTaskCredits, uses};
}
function formatVideoPrice(value){
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(6).replace(/0+$/,'').replace(/\.$/,'') : '--';
}
function renderVideoModelUsageEstimate(){
  const button = $('#videoModelUsageEstimateBtn');
  const value = $('#videoModelUsageEstimateValue');
  if(!button || !value) return;
  const context = getCurrentVideoModelUsageContext();
  const noBalance = modelUsageCredits() === null;
  let text = '计算中';
  let title = '正在读取 APIMart 视频价格与账户积分';
  let state = 'loading';
  if(context.platform !== 'apimart'){
    text = '仅 APIMart';
    title = '预计可用次数使用 APIMart 公开价格计算';
    state = 'variable';
  }else if(apimartPricingState.status === 'error' && !Object.keys(apimartPricingState.models || {}).length){
    text = '价格异常';
    title = apimartPricingState.warning || '价格表读取失败，点击查看详情';
    state = 'error';
  }else if(context.entry?.metered){
    text = '动态计费';
    title = context.entry.note || '按实际用量结算，无法估算固定次数';
    state = 'variable';
  }else if(!context.variant){
    text = '暂无定价';
    title = `${context.label} 暂无公开固定单价，点击查看详情`;
    state = 'variable';
  }else if(context.variant.unit === '秒' && context.perTaskCredits === null){
    text = '时长自动';
    title = `${context.label} 按秒计费，但当前任务时长由模型决定，无法固定估算`;
    state = 'variable';
  }else if(noBalance){
    text = '需余额';
    title = '请先填写 APIMart API Key，以账户剩余积分计算预计可用次数';
    state = 'variable';
  }else{
    text = context.uses === 0 ? '不足 1 次' : (context.uses === Infinity ? '不限' : `约 ${formatModelUsageCount(context.uses)} 次`);
    const durationText = context.variant.unit === '秒' ? ` · ${formatVideoPrice(context.duration)} 秒` : '';
    title = `${context.label} · ${context.variant.spec}${durationText} · 约 ${formatVideoPrice(context.perTaskCredits)} Credits/次`;
    state = 'ready';
  }
  value.textContent = text;
  button.title = title;
  button.dataset.state = state;
  button.classList.toggle('is-loading', state === 'loading');
  button.classList.toggle('has-value', state === 'ready');
  button.classList.toggle('is-variable', state === 'variable');
  button.classList.toggle('has-error', state === 'error');
  renderVideoModelUsageDetails();
}
function defaultVideoPricingDuration(rule = {}){
  const direct = Number(rule.defaultDuration);
  if(Number.isFinite(direct) && direct > 0) return direct;
  const first = (rule.durations || []).map(Number).find(value=>Number.isFinite(value) && value > 0);
  return first || 5;
}
function renderVideoModelUsageDetails(){
  const modal = $('#videoModelUsageModal');
  if(!modal) return;
  const context = getCurrentVideoModelUsageContext();
  const credits = modelUsageCredits();
  const balance = $('#videoModelUsageBalance');
  if(balance) balance.textContent = credits === Infinity ? '账户积分：不限' : credits === null ? '账户剩余积分：--（请填写 API Key）' : `账户剩余积分：${formatApimartBalanceValue(credits)}`;
  const current = $('#videoModelUsageCurrent');
  if(current){
    const durationText = context.duration ? `${formatVideoPrice(context.duration)} 秒` : '自动时长';
    const priceText = context.variant ? `${modelUsagePriceText(context.variant)}${context.perTaskCredits === null ? '' : ` · 约 ${formatVideoPrice(context.perTaskCredits)} Credits/次`}` : '暂无公开固定单价';
    const usesText = !context.variant || context.perTaskCredits === null ? '无法固定估算' : context.uses === null ? '等待余额' : context.uses === 0 ? '余额不足 1 次' : `约 ${formatModelUsageCount(context.uses)} 次`;
    current.innerHTML = `<div><span>当前视频配置</span><strong>${escapeHtml(context.label)}</strong><small>${escapeHtml(context.resolution)} · ${escapeHtml(durationText)} · ${escapeHtml(videoModeLabel(context.mode))} · ${escapeHtml(priceText)}</small></div><b>${escapeHtml(usesText)}</b>`;
  }
  const source = $('#videoModelUsageSource');
  if(source){
    const sourceName = apimartPricingState.source === 'live' ? 'APIMart 官网实时价格' : '内置价格快照';
    const fetched = apimartPricingState.fetchedAt ? new Date(apimartPricingState.fetchedAt).toLocaleString('zh-CN') : '尚未更新';
    source.textContent = `${sourceName} · ${fetched}`;
  }
  const warning = $('#videoModelUsageWarning');
  if(warning){ warning.textContent = apimartPricingState.warning || ''; warning.classList.toggle('show', !!apimartPricingState.warning); }
  const search = String($('#videoModelUsageSearch')?.value || '').trim().toLowerCase();
  const list = $('#videoModelUsageList');
  if(!list) return;
  const rows = [];
  allApimartVideoModels().forEach(({modelId, label, rule})=>{
    if(search && !`${modelId} ${label}`.toLowerCase().includes(search)) return;
    const resolved = resolvePricingEntry(modelId);
    const variants = Array.isArray(resolved.entry?.variants) ? resolved.entry.variants.filter(item=>Number(item?.credits) > 0) : [];
    if(!variants.length){
      rows.push(`<div class="model-usage-row ${modelId === context.modelId ? 'current' : ''}"><div class="model-usage-name"><strong>${escapeHtml(label)}</strong><small>${escapeHtml(modelId)}</small></div><span>--</span><span>暂无公开固定单价</span><b>--</b></div>`);
      return;
    }
    const duration = modelId === context.modelId && context.duration ? context.duration : defaultVideoPricingDuration(rule);
    variants.forEach((variant, index)=>{
      const zoeInput = modelId === 'apimart-zoe' && /-input$/i.test(variant.spec || '');
      const cost = zoeInput ? null : videoPricePerTask(variant, duration);
      const uses = cost === null ? null : estimateUsesForPrice(cost, 1);
      const currentVariant = modelId === context.modelId && normalizePricingSpec(variant.spec) === normalizePricingSpec(context.variant?.spec);
      const spec = variant.unit === '秒' ? `${variant.spec || 'default'} · ${formatVideoPrice(duration)}秒` : (variant.spec || 'default');
      const price = variant.unit === '秒' && cost !== null ? `${modelUsagePriceText(variant)} · ${formatVideoPrice(cost)} Credits/次` : modelUsagePriceText(variant);
      rows.push(`<div class="model-usage-row ${currentVariant ? 'current' : ''}"><div class="model-usage-name">${index === 0 ? `<strong>${escapeHtml(label)}</strong><small>${escapeHtml(modelId)}</small>` : '<span class="model-usage-repeat">同模型</span>'}</div><span>${escapeHtml(spec)}</span><span>${escapeHtml(price)}</span><b>${uses === null ? '--' : uses === Infinity ? '不限' : `约 ${escapeHtml(formatModelUsageCount(uses))} 次`}</b></div>`);
    });
  });
  list.innerHTML = rows.length ? rows.join('') : '<div class="model-usage-empty">没有匹配的视频模型</div>';
  const refresh = $('#videoModelUsageRefreshBtn');
  if(refresh){ refresh.disabled = apimartPricingState.status === 'loading'; refresh.textContent = apimartPricingState.status === 'loading' ? '刷新中...' : '刷新价格与余额'; }
}
function ensureVideoModelUsageModal(){
  let modal = $('#videoModelUsageModal');
  if(modal) return modal;
  modal = document.createElement('div');
  modal.id = 'videoModelUsageModal';
  modal.className = 'modal model-usage-modal';
  modal.setAttribute('aria-hidden', 'true');
  modal.innerHTML = `
    <div class="model-usage-dialog glass-modal" role="dialog" aria-modal="true" aria-labelledby="videoModelUsageTitle">
      <div class="model-usage-head"><div><div class="api-balance-kicker">APIMart Video Pricing</div><h2 id="videoModelUsageTitle">视频模型预计可用次数</h2><p id="videoModelUsageBalance">账户剩余积分：--</p></div><button class="api-balance-close" id="videoModelUsageCloseBtn" type="button" title="关闭" aria-label="关闭">×</button></div>
      <section class="model-usage-current" id="videoModelUsageCurrent"></section>
      <div class="model-usage-toolbar"><input id="videoModelUsageSearch" type="search" placeholder="搜索视频模型名称或 ID" autocomplete="off" /><button class="secondary" id="videoModelUsageRefreshBtn" type="button">刷新价格与余额</button></div>
      <div class="model-usage-table-head"><span>模型</span><span>规格 / 时长</span><span>单价 / 单次</span><span>预计可用</span></div>
      <div class="model-usage-list" id="videoModelUsageList"></div>
      <div class="model-usage-warning" id="videoModelUsageWarning" role="status"></div>
      <div class="model-usage-foot"><div><span id="videoModelUsageSource">价格尚未读取</span><a href="https://apimart.ai/zh/pricing" target="_blank" rel="noreferrer">查看官方价格表</a></div><p>当前卡片按已选模型、分辨率、时长、参考模式和音频选项估算；列表中的按秒模型使用各模型默认时长。参考素材可能产生额外费用，自动时长无法固定估算，最终以 APIMart 实际扣费为准。</p></div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', event=>{ if(event.target === modal) closeVideoModelUsageModal(); });
  $('#videoModelUsageCloseBtn')?.addEventListener('click', closeVideoModelUsageModal);
  $('#videoModelUsageSearch')?.addEventListener('input', renderVideoModelUsageDetails);
  $('#videoModelUsageRefreshBtn')?.addEventListener('click', async ()=>{
    await Promise.all([loadApimartPricing({force:true, manual:true}), refreshApimartBalance({manual:false, details:true})]);
    renderVideoModelUsageEstimate();
  });
  return modal;
}
function openVideoModelUsageModal(){
  const modal = ensureVideoModelUsageModal();
  modal.classList.add('active');
  modal.setAttribute('aria-hidden', 'false');
  renderVideoModelUsageEstimate();
  if(apimartPricingState.status === 'idle') loadApimartPricing();
  refreshApimartBalance({details:true});
}
function closeVideoModelUsageModal(){
  const modal = $('#videoModelUsageModal');
  modal?.classList.remove('active');
  modal?.setAttribute('aria-hidden', 'true');
}
function setupVideoModelUsageEstimate(){
  const button = $('#videoModelUsageEstimateBtn');
  if(!button || button.dataset.bound === '1') return;
  button.dataset.bound = '1';
  button.addEventListener('click', openVideoModelUsageModal);
  renderVideoModelUsageEstimate();
}
async function loadApimartPricing(opts = {}){
  if(apimartPricingRequest) return apimartPricingRequest;
  const hasCatalog = Object.keys(apimartPricingState.models || {}).length > 0;
  apimartPricingState = {...apimartPricingState, status:hasCatalog ? 'ready' : 'loading'};
  renderModelUsageEstimate();
  renderVideoModelUsageEstimate();
  const force = opts.force === true;
  if(force) apimartPricingLiveAttempted = true;
  const path = force ? '/api/apimart/pricing/refresh' : '/api/apimart/pricing';
  const requestOptions = force ? {method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'} : {};
  apimartPricingRequest = api(path, requestOptions)
    .then(result=>{
      apimartPricingState = {
        status:'ready',
        models:result.models || {},
        modelAliases:result.model_aliases || {},
        source:result.source || 'fallback',
        sourceUrl:result.source_url || 'https://apimart.ai/zh/pricing',
        fetchedAt:result.fetched_at || new Date().toISOString(),
        warning:result.warning || ''
      };
      renderModelUsageEstimate();
      renderVideoModelUsageEstimate();
      if(opts.manual) toast(result.source === 'live' ? 'APIMart 价格与余额已刷新' : '官网价格暂不可用，已使用内置价格快照');
      if(!force && !apimartPricingLiveAttempted && (result.refreshing || result.source !== 'live')){
        apimartPricingLiveAttempted = true;
        setTimeout(()=>loadApimartPricing({force:true}), 180);
      }
      return result;
    })
    .catch(error=>{
      apimartPricingState = {...apimartPricingState, status:'error', warning:String(error?.message || error || '价格表读取失败')};
      renderModelUsageEstimate();
      renderVideoModelUsageEstimate();
      if(opts.manual) toast(`价格表刷新失败：${apimartPricingState.warning}`);
      return null;
    })
    .finally(()=>{ apimartPricingRequest = null; });
  return apimartPricingRequest;
}
function setupModelUsageEstimate(){
  const button = $('#modelUsageEstimateBtn');
  if(!button || button.dataset.bound === '1') return;
  button.dataset.bound = '1';
  button.addEventListener('click', openModelUsageModal);
  setupVideoModelUsageEstimate();
  renderModelUsageEstimate();
  loadApimartPricing();
}

function bindSoftwareUpdateModal(modal){
  if(!modal || modal.dataset.bound === '1') return modal;
  modal.dataset.bound = '1';
  modal.addEventListener('click', e=>{ if(e.target === modal) closeSoftwareUpdateModal(); });
  modal.querySelector('#softwareUpdateModalCloseBtn')?.addEventListener('click', closeSoftwareUpdateModal);
  modal.querySelector('#softwareUpdateModalInstallBtn')?.addEventListener('click', ()=>handleSoftwareUpdateAction());
  return modal;
}
function ensureSoftwareUpdateModal(){
  let modal = $('#softwareUpdateModal');
  if(modal) return bindSoftwareUpdateModal(modal);
  modal = document.createElement('div');
  modal.id = 'softwareUpdateModal';
  modal.className = 'modal software-update-modal';
  modal.innerHTML = `<div class="software-update-dialog glass-modal"><div class="software-update-head"><div><h2 id="softwareUpdateModalTitle">版本更新</h2><div class="software-update-sub" id="softwareUpdateModalSub">检查更新后会在这里显示新版本内容。</div></div><div class="software-update-badge" id="softwareUpdateBadge">-</div></div><div class="software-update-body"><div class="software-update-line"><span>当前版本</span><b id="softwareUpdateCurrentVersion">-</b></div><div class="software-update-line"><span>最新版本</span><b id="softwareUpdateLatestVersion">-</b></div><div class="software-update-line"><span>Release</span><a id="softwareUpdateReleaseUrl" href="#" target="_blank" rel="noreferrer">-</a></div><div class="software-update-line"><span>安装包</span><b id="softwareUpdateAssetName">-</b></div><div class="software-update-notes" id="softwareUpdateNotes">暂无更新内容。</div></div><div class="software-update-actions"><button class="secondary" id="softwareUpdateModalCloseBtn" type="button">关闭</button><button class="danger" id="softwareUpdateModalInstallBtn" type="button">立即更新</button></div></div>`;
  const updateBody = modal.querySelector('.software-update-body');
  if(updateBody && !modal.querySelector('#softwareUpdateProgress')){
    const progress = document.createElement('div');
    progress.className = 'software-update-progress';
    progress.id = 'softwareUpdateProgress';
    progress.hidden = true;
    progress.innerHTML = '<div class="software-update-progress-head"><span id="softwareUpdateProgressStage">等待开始更新</span><b id="softwareUpdateProgressPercent">0%</b></div><div class="software-update-progress-track"><i id="softwareUpdateProgressFill"></i></div><div class="software-update-progress-bytes" id="softwareUpdateProgressBytes"></div>';
    updateBody.insertAdjacentElement('afterend', progress);
  }
  document.body.appendChild(modal);
  return bindSoftwareUpdateModal(modal);
}
function openSoftwareUpdateModal(){
  const modal = ensureSoftwareUpdateModal();
  modal.classList.add('active');
  modal.setAttribute('aria-hidden','false');
  softwareUpdateModalVisible = true;
}
function closeSoftwareUpdateModal(){
  const modal = $('#softwareUpdateModal');
  modal?.classList.remove('active');
  modal?.setAttribute('aria-hidden','true');
  softwareUpdateModalVisible = false;
}
function softwareVersionCompare(a='', b=''){
  const pa = String(a || '').replace(/^v/i,'').split(/[^\d]+/).filter(Boolean).map(Number);
  const pb = String(b || '').replace(/^v/i,'').split(/[^\d]+/).filter(Boolean).map(Number);
  for(let i = 0; i < Math.max(pa.length, pb.length); i++){
    const da = pa[i] || 0, db = pb[i] || 0;
    if(da > db) return 1;
    if(da < db) return -1;
  }
  return 0;
}
function normalizeSoftwareUpdateInfo(info = null){
  if(!info) return null;
  const current = info.current_version || info.currentVersion || '';
  const latest = info.latest_version || info.latestVersion || '';
  const versionHasUpdate = current && latest ? softwareVersionCompare(latest, current) > 0 : !!info.has_update;
  const assetUrl = info.asset_url || info.assetUrl || '';
  return {
    ...info,
    current_version: current,
    latest_version: latest,
    has_update: versionHasUpdate,
    update_ready: versionHasUpdate && !!assetUrl && info.update_status !== 'waiting_asset',
    asset_url: assetUrl
  };
}
function isSoftwareUpdateActiveState(state = ''){
  return ['queued','checking','downloading','downloaded','verifying','installing'].includes(String(state || ''));
}
function softwareUpdateActionLabel(state = '', progress = 0){
  const labels = {
    queued: '正在准备...',
    checking: '正在检查...',
    downloading: progress > 0 ? `下载中 ${Math.round(progress)}%` : '正在下载...',
    downloaded: '下载完成，准备校验...',
    verifying: '正在校验...',
    installing: '正在替换并重启...'
  };
  return labels[String(state || '')] || '正在更新...';
}
function formatSoftwareUpdateBytes(bytes = 0){
  const value = Number(bytes || 0);
  if(!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B','KB','MB','GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const scaled = value / Math.pow(1024, index);
  return (scaled >= 100 || index === 0 ? scaled.toFixed(0) : scaled.toFixed(1)) + ' ' + units[index];
}
function renderSoftwareUpdateModal(info = null){
  const modal = ensureSoftwareUpdateModal();
  info = normalizeSoftwareUpdateInfo(info);
  const has = !!info?.has_update;
  const current = $('#softwareUpdateCurrentVersion');
  const latest = $('#softwareUpdateLatestVersion');
  const release = $('#softwareUpdateReleaseUrl');
  const asset = $('#softwareUpdateAssetName');
  const notes = $('#softwareUpdateNotes');
  const badge = $('#softwareUpdateBadge');
  const sub = $('#softwareUpdateModalSub');
  if(current) current.textContent = info?.current_version || '-';
  if(latest) latest.textContent = info?.latest_version || '-';
  if(release){
    const url = info?.release_url || '';
    release.textContent = url || '-';
    release.href = url || '#';
    release.classList.toggle('muted-link', !url);
  }
  if(asset) asset.textContent = info?.asset_name || '未找到 .exe 资产';
  if(notes){
    const releaseNotes = info?.notes ? escapeHtml(String(info.notes).slice(0, 3000)).replace(/\n/g, '<br>') : '暂无更新内容。';
    const macInstallNote = info?.platform === 'darwin' && has ? '<br><br>下载完成后打开 DMG，将 TENYING_AI 拖入“应用程序”并替换旧版本。该构建未经过 Apple 公证；首次打开时，请在 Finder 中按住 Control 点击应用并选择“打开”。' : '';
    notes.innerHTML = releaseNotes + macInstallNote;
  }
  const ready = !!(has && info?.asset_url && info?.update_status !== 'waiting_asset');
  const runtime = info?.update_runtime || info?.runtime || null;
  const runtimeFailed = runtime?.state === 'failed';
  const runtimeActive = isSoftwareUpdateActiveState(runtime?.state);
  if(asset) asset.textContent = info?.asset_name || (has ? '安装包未就绪，等待 GitHub Actions 上传' : '-');
  if(badge) badge.textContent = info ? (runtimeFailed ? '更新失败' : (runtimeActive ? '更新中' : (has ? (ready ? '发现新版本' : '构建中') : '当前最新'))) : '-';
  if(sub) sub.textContent = runtime?.message || info?.message || (info ? (has ? (ready ? '检测到新版本，确认后即可直接下载并原地更新。' : '检测到新版本，但安装包还未上传完成，请稍后再检查。') : '当前软件已经是最新版本。') : '检查更新后会在这里显示新版本内容。');
  const progressWrap = $('#softwareUpdateProgress');
  const progressStage = $('#softwareUpdateProgressStage');
  const progressPercent = $('#softwareUpdateProgressPercent');
  const progressFill = $('#softwareUpdateProgressFill');
  const progressBytes = $('#softwareUpdateProgressBytes');
  const progress = Math.max(0, Math.min(100, Number(runtime?.progress || 0)));
  const manualMacDownload = info?.platform === 'darwin' && info?.asset_kind === 'dmg';
  const showProgress = (!manualMacDownload && !!has) || runtimeActive || runtimeFailed;
  if(progressWrap) progressWrap.hidden = !showProgress;
  if(progressStage) progressStage.textContent = runtime?.message || (has ? '等待开始更新' : '');
  if(progressPercent) progressPercent.textContent = String(Math.round(progress)) + '%';
  if(progressFill) progressFill.style.width = String(progress) + '%';
  if(progressBytes){
    const bytes = Number(runtime?.bytes || 0);
    const total = Number(runtime?.total || 0);
    progressBytes.textContent = total ? (formatSoftwareUpdateBytes(bytes) + ' / ' + formatSoftwareUpdateBytes(total)) : (bytes ? formatSoftwareUpdateBytes(bytes) : '');
  }
  const updateBtn = $('#softwareUpdateModalInstallBtn');
  if(updateBtn){
    if(runtimeActive){
      updateBtn.disabled = true;
      updateBtn.textContent = softwareUpdateActionLabel(runtime?.state, progress);
      updateBtn.classList.add('loading');
      return;
    }
    updateBtn.disabled = (softwareUpdateBusy && !runtimeFailed) || !ready;
    updateBtn.textContent = runtimeFailed ? '重新更新' : (has ? (ready ? (manualMacDownload ? '下载 macOS 安装包' : '立即更新') : '等待安装包') : '已是最新版本');
    updateBtn.classList.toggle('loading', softwareUpdateBusy && !runtimeFailed);
  }
}
function renderSoftwareUpdateInfo(info = null){
  if(!info){
    renderSoftwareUpdateModal(null);
    return;
  }
  renderSoftwareUpdateModal(info);
}
function renderSoftwareUpdateError(message){
  const info = {
    current_version: softwareUpdateInfo?.current_version || '-',
    latest_version: softwareUpdateInfo?.latest_version || '-',
    release_url: softwareUpdateInfo?.release_url || '',
    asset_name: softwareUpdateInfo?.asset_name || '',
    notes: message || '检查更新失败',
    has_update: false
  };
  renderSoftwareUpdateModal(info);
  openSoftwareUpdateModal();
}
async function checkSoftwareUpdate(options = {}){
  const auto = options?.auto === true;
  const repo = softwareUpdateInfo?.repo || '';
  try{
    const btn = $('#checkUpdateBtn');
    if(btn) btn.disabled = true;
    const info = await api('/api/update/check', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({repo})});
    softwareUpdateInfo = info;
    renderSoftwareUpdateInfo(info);
    if(!auto || info.has_update){
      openSoftwareUpdateModal();
      toast(info.has_update ? '发现新版本' : '当前已是最新版本');
    }
  }catch(e){
    if(!auto){
      softwareUpdateInfo = null;
      renderSoftwareUpdateError(e.message || '检查更新失败');
      openSoftwareUpdateModal();
      toast(e.message || '检查更新失败');
    }else console.warn('[update] startup check failed:', e);
  }
  finally{ const btn = $('#checkUpdateBtn'); if(btn) btn.disabled = false; }
}
function stopSoftwareUpdatePolling(){
  if(softwareUpdatePollTimer){
    clearInterval(softwareUpdatePollTimer);
    softwareUpdatePollTimer = null;
  }
}
async function pollSoftwareUpdateStatus(){
  try{
    const status = await api('/api/update/status');
    const base = softwareUpdateInfo || status.last_check || {};
    softwareUpdateInfo = { ...base, update_runtime:status, runtime:status };
    softwareUpdateBusy = isSoftwareUpdateActiveState(status.state);
    renderSoftwareUpdateInfo(softwareUpdateInfo);
    if(status.state === 'failed'){
      stopSoftwareUpdatePolling();
      softwareUpdateBusy = false;
      renderSoftwareUpdateInfo(softwareUpdateInfo);
      toast(status.message || '更新失败');
    }else if(!softwareUpdateBusy){
      stopSoftwareUpdatePolling();
    }
  }catch(e){
    stopSoftwareUpdatePolling();
    softwareUpdateBusy = false;
    renderSoftwareUpdateError(e.message || '读取更新状态失败');
  }
}
function startSoftwareUpdatePolling(){
  stopSoftwareUpdatePolling();
  softwareUpdatePollTimer = setInterval(pollSoftwareUpdateStatus, 2000);
  pollSoftwareUpdateStatus();
}
async function applySoftwareUpdateOta(){
  const repo = softwareUpdateInfo?.repo || '';
  try{
    softwareUpdateInfo = normalizeSoftwareUpdateInfo(softwareUpdateInfo);
    if(!softwareUpdateInfo?.has_update || !softwareUpdateInfo?.asset_url || softwareUpdateInfo?.update_status === 'waiting_asset'){
      toast('安装包还未就绪，请稍后重新检查更新');
      renderSoftwareUpdateInfo(softwareUpdateInfo);
      return;
    }
    softwareUpdateBusy = true;
    $('#checkUpdateBtn')?.toggleAttribute('disabled', true);
    renderSoftwareUpdateInfo(softwareUpdateInfo);
    const info = await api('/api/update/apply_latest', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({repo})});
    softwareUpdateInfo = { ...(softwareUpdateInfo || {}), ...info, update_runtime:info.update_runtime || info.runtime || null };
    renderSoftwareUpdateInfo(softwareUpdateInfo);
    openSoftwareUpdateModal();
    toast(info.message || '更新已开始，下载完成后会自动替换并重启');
    startSoftwareUpdatePolling();
  }catch(e){
    softwareUpdateBusy = false;
    softwareUpdateInfo = null;
    renderSoftwareUpdateError(e.message || 'OTA 更新失败');
    openSoftwareUpdateModal();
    toast(e.message || 'OTA 更新失败');
  }finally{
    $('#checkUpdateBtn')?.toggleAttribute('disabled', false);
  }
}
function handleSoftwareUpdateAction(){
  const info = normalizeSoftwareUpdateInfo(softwareUpdateInfo);
  if(info?.platform !== 'darwin' || info?.asset_kind !== 'dmg') return applySoftwareUpdateOta();
  if(!info.has_update || !info.asset_url || info.update_status === 'waiting_asset'){
    toast('macOS 安装包还未就绪，请稍后重新检查更新');
    renderSoftwareUpdateInfo(info);
    return;
  }
  try{
    const url = new URL(info.asset_url);
    if(url.protocol !== 'https:' || url.hostname !== 'github.com') throw new Error('下载地址不是受信任的 GitHub Release 地址');
    window.open(url.href, '_blank');
    closeSoftwareUpdateModal();
    toast('已打开 macOS DMG 下载；下载后将应用拖入“应用程序”替换旧版本');
  }catch(error){
    toast(error.message || '无法打开 macOS 安装包下载');
  }
}
function withPublicAccess(url){
  if(!url || /^data:/i.test(url) || /^blob:/i.test(url)) return url;
  try{
    const u = new URL(url, location.href);
    const needsLocalParams = (u.pathname === '/file' || u.pathname === '/download' || u.pathname === '/preview-image' || u.pathname === '/video-file' || u.pathname === '/api/assets/source' || u.pathname === '/api/export_file');
    if(needsLocalParams){
      // V12.9：公网/局域网都和 API 请求一样携带设备ID，保证图片/视频数据隔离下也能正确预览。
      if(!u.searchParams.get('client_id')) u.searchParams.set('client_id', getClientId());
      const token = getPublicAccess();
      if(token && !u.searchParams.get('access')) u.searchParams.set('access', token);
    }
    return u.pathname + u.search + u.hash;
  }catch(e){ return url; }
}
function isPromptMultilineTasksEnabled(){
  const el = $('#promptMultilineTasks');
  return !!(el && el.checked === true);
}

async function copyTextSmart(text, label='内容'){
  const value = String(text || '');
  try{
    if(navigator.clipboard?.writeText){
      await navigator.clipboard.writeText(value);
      return true;
    }
  }catch(e){}
  try{
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly','');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if(ok) return true;
  }catch(e){}
  window.prompt('请手动复制' + label, value);
  return false;
}
async function tryExecCommandCopyImage(src){
  return new Promise((resolve)=>{
    const box = document.createElement('div');
    box.contentEditable = 'true';
    box.style.position = 'fixed';
    box.style.left = '-10000px';
    box.style.top = '0';
    box.style.width = '1px';
    box.style.height = '1px';
    box.style.overflow = 'hidden';
    const img = document.createElement('img');
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try{
        box.appendChild(img);
        document.body.appendChild(box);
        const range = document.createRange();
        range.selectNode(img);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const ok = document.execCommand('copy');
        sel.removeAllRanges();
        box.remove();
        resolve(!!ok);
      }catch(e){ try{ box.remove(); }catch(_){} resolve(false); }
    };
    img.onerror = () => { try{ box.remove(); }catch(_){} resolve(false); };
    img.src = src;
  });
}
function assetSourceHeaders(){
  const cid = getClientId();
  return {'X-Public-Access':getPublicAccess(), 'X-Client-Id':cid, 'X-LAIG-Client-ID':cid};
}
async function imageBlobAsPng(blob){
  if(String(blob?.type || '').toLowerCase() === 'image/png') return blob;
  const objectUrl = URL.createObjectURL(blob);
  try{
    const img = await new Promise((resolve,reject)=>{
      const el = new Image();
      el.onload = ()=>resolve(el);
      el.onerror = ()=>reject(new Error('图片解码失败'));
      el.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, img.naturalWidth || img.width || 1);
    canvas.height = Math.max(1, img.naturalHeight || img.height || 1);
    canvas.getContext('2d').drawImage(img, 0, 0);
    return await new Promise((resolve,reject)=>canvas.toBlob(v=>v?resolve(v):reject(new Error('PNG 转换失败')), 'image/png'));
  }finally{ URL.revokeObjectURL(objectUrl); }
}
async function copyImageFromUrl(url){
  const src = withPublicAccess(url);
  const res = await fetch(src, {headers:assetSourceHeaders()});
  if(!res.ok) throw new Error('图片读取失败：' + res.status);
  const blob = await res.blob();
  if(navigator.clipboard && window.ClipboardItem){
    try{
      const png = await imageBlobAsPng(blob);
      await navigator.clipboard.write([new ClipboardItem({'image/png': png})]);
      return 'image';
    }catch(e){}
  }
  const objectUrl = URL.createObjectURL(blob);
  try{
    const ok = await tryExecCommandCopyImage(objectUrl);
    if(ok) return 'image';
  }finally{
    setTimeout(()=>URL.revokeObjectURL(objectUrl), 5000);
  }
  await copyTextSmart(src, '图片链接');
  return 'link';
}

function isLanClient(){ return !isLocalClient && !isPublicClient; }
function originalImageUrlFromMeta(meta = {}){ return meta.fullUrl || meta.url || meta.originalUrl || ''; }
let nativeGeneratedImageDrag = null;
let nativeGeneratedImageDragSequence = 0;
function imageDragCanUseNative(url=''){
  if(typeof window.electronAPI?.startImageDrag !== 'function') return false;
  try{
    const parsed=new URL(url,location.href);
    return parsed.protocol === 'file:' || parsed.pathname === '/file' || parsed.pathname === '/download';
  }catch{ return false; }
}
async function imageUrlToDataItem(url, fallbackName='generated-image.png'){
  const src = withPublicAccess(url);
  const res = await fetch(src, {headers:assetSourceHeaders()});
  if(!res.ok) throw new Error('原图读取失败：' + res.status);
  const blob = await res.blob();
  const name = decodeURIComponent((new URL(src, location.href).searchParams.get('path') || '').split(/[\\/]/).pop() || fallbackName || 'generated-image.png');
  return await new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = () => resolve({name, type:blob.type || 'image/png', size:blob.size || 0, data:reader.result});
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
function setImageDragData(e, meta = {}){
  if(e && e.__originalImageDragHandled) return;
  if(e) e.__originalImageDragHandled = true;
  const fullUrl = originalImageUrlFromMeta(meta);
  if(!fullUrl) return;
  const dragPayload = {fullUrl, remoteUrl:meta.remoteUrl || '', prompt:meta.prompt || '', name:meta.filename || 'generated-image.png'};
  const payload = JSON.stringify(dragPayload);
  if(meta.skipNativeDrag !== true && imageDragCanUseNative(fullUrl)){
    const sequence=++nativeGeneratedImageDragSequence;
    nativeGeneratedImageDrag=dragPayload;
    try{ e.preventDefault(); e.stopPropagation(); }catch{}
    showDragOriginalBadge(e);
    Promise.resolve(window.electronAPI.startImageDrag(dragPayload)).then(result=>{
      if(!result?.ok) throw new Error(result?.error || '图片外拖失败');
    }).catch(error=>toast(`图片外拖失败：${error.message || error}`)).finally(()=>{
      hideDragOriginalBadge();
      setTimeout(()=>{ if(nativeGeneratedImageDragSequence===sequence) nativeGeneratedImageDrag=null; },350);
    });
    toast('拖动中：将复制原图副本');
    return;
  }
  try{ e.dataTransfer.setData('application/x-local-generated-image', payload); }catch{}
  try{ e.dataTransfer.setData('text/uri-list', withPublicAccess(meta.remoteUrl || fullUrl)); }catch{}
  try{ e.dataTransfer.setData('text/plain', withPublicAccess(meta.remoteUrl || fullUrl)); }catch{}
  try{
    const url = withPublicAccess(meta.remoteUrl || fullUrl);
    const filename = meta.filename || 'generated-image.png';
    e.dataTransfer.setData('DownloadURL', `image/png:${filename}:${new URL(url, location.href).href}`);
  }catch{}
  try{ e.dataTransfer.effectAllowed = 'copy'; }catch{}
  toast('拖动中：将使用原图');
}
function getDraggedGeneratedImage(dt){
  try{
    const raw = dt.getData('application/x-local-generated-image');
    if(raw) return JSON.parse(raw);
  }catch{}
  return nativeGeneratedImageDrag;
}
function showDragOriginalBadge(e){
  let b = $('#dragOriginalBadge');
  if(!b){ b = document.createElement('div'); b.id = 'dragOriginalBadge'; b.className = 'drag-original-badge'; b.textContent = '拖动中：将使用原图'; document.body.appendChild(b); }
  b.style.left = (e.clientX || 0) + 'px';
  b.style.top = (e.clientY || 0) + 'px';
}
function hideDragOriginalBadge(){ $('#dragOriginalBadge')?.remove(); }
function findGeneratedThumbMetaFromElement(el){
  if(!el) return null;
  const card = el.closest?.('.image-card');
  if(card){
    const id = card.dataset.id;
    return imageMetaMap.get(id) || {fullUrl:card.dataset.url || card.querySelector('[data-full-url]')?.dataset.fullUrl || '', filename:card.querySelector('.cap')?.textContent || 'generated-image.png'};
  }
  const thumb = el.closest?.('[data-full-url]');
  if(thumb){
    const id = thumb.dataset.id;
    return imageMetaMap.get(id) || {fullUrl:thumb.dataset.fullUrl || thumb.src || '', filename:thumb.dataset.name || 'generated-image.png'};
  }
  return null;
}
// V8.0：所有生成缩略图统一支持拖动；右侧最近图片、图片管理、预览图都走同一套原图拖拽。
document.addEventListener('dragstart', e=>{
  // Asset cards own their native drag lifecycle. Letting this capture handler run as well
  // starts a second image drag from the thumbnail and can leave Windows in a stuck drag state.
  if(e.target.closest?.('.asset-card')) return;
  const meta = findGeneratedThumbMetaFromElement(e.target);
  if(!meta || !originalImageUrlFromMeta(meta)) return;
  setImageDragData(e, meta);
  if(!e.defaultPrevented) showDragOriginalBadge(e);
}, true);
document.addEventListener('dragover', e=>{ if($('#dragOriginalBadge')) showDragOriginalBadge(e); }, true);
document.addEventListener('dragend', hideDragOriginalBadge, true);
document.addEventListener('drop', hideDragOriginalBadge, true);
document.addEventListener('pointerup', hideDragOriginalBadge, true);
document.addEventListener('pointercancel', hideDragOriginalBadge, true);
window.addEventListener('blur', hideDragOriginalBadge, true);
async function handleGeneratedImageDrop(e, target){
  const payload = getDraggedGeneratedImage(e.dataTransfer);
  if(!payload || !payload.fullUrl) return false;
  e.preventDefault();
  const item = await imageUrlToDataItem(payload.fullUrl, payload.name || 'generated-image.png');
  if(target === 'chat'){
    chatImages.push(item);
    renderChatAttachments();
    saveChatConfig();
  }else if(target === 'main'){
    mainImages.push(item); renderThumbs(); calcEstimate(); prestagePublicBatchMedia([item]);
  }else if(target === 'video_ref'){
    videoRefImages.push(item); renderVideoInputs();
    toast('已作为视频参考图加入（原图）');
  }else if(target === 'ref'){
    refImages.push(item); renderThumbs(); calcEstimate(); prestagePublicBatchMedia([item]);
  }else{
    return false;
  }
  if(target !== 'video_ref') toast(target === 'main' ? '已作为主图加入（原图）' : target === 'ref' ? '已作为参考图加入（原图）' : '已加入聊天附件（原图）');
  return true;
}

function escapeHtml(str='') { return String(str).replace(/[&<>'"]/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[s])); }
function percent(b){ return b.task_count ? Math.round(((b.success_count + b.fail_count) / b.task_count) * 100) : 0; }
function statusClass(s){ if(s==='已完成') return 'ok'; if(['生成中','提交生成中','等待中'].includes(s)) return 'run'; return 'warn'; }

function parseBatchTimeToMs(v){
  if(!v) return 0;
  const s = String(v).trim();
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}
function parseUTCDisplayDate(v){
  if(!v) return null;
  const s = String(v).trim();
  const d = new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d;
}
function formatBeijingTime(v){
  const d = parseUTCDisplayDate(v);
  if(!d) return v || '';
  const bj = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  const pad = n => String(n).padStart(2,'0');
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth()+1)}-${pad(bj.getUTCDate())} ${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}:${pad(bj.getUTCSeconds())}`;
}
function videoBeijingDayInfo(v){
  const raw = v.created_at || v.finished_at || v.updated_at || '';
  const d = parseUTCDisplayDate(raw);
  const pad = n => String(n).padStart(2,'0');
  if(!d) return { key:'unknown', title:'未知日期' };
  const bj = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  const key = `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth()+1)}-${pad(bj.getUTCDate())}`;
  const today = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const todayKey = `${today.getUTCFullYear()}-${pad(today.getUTCMonth()+1)}-${pad(today.getUTCDate())}`;
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const yesterdayKey = `${yesterday.getUTCFullYear()}-${pad(yesterday.getUTCMonth()+1)}-${pad(yesterday.getUTCDate())}`;
  const title = key === todayKey ? `今天 ${key}` : (key === yesterdayKey ? `昨天 ${key}` : key);
  return { key, title };
}
function groupVideosByBeijingDay(rows){
  const map = new Map();
  for(const v of rows){
    const info = videoBeijingDayInfo(v);
    if(!map.has(info.key)) map.set(info.key, { ...info, rows:[] });
    map.get(info.key).rows.push(v);
  }
  return [...map.values()].sort((a,b)=>String(b.key).localeCompare(String(a.key)));
}
function batchDurationInfo(b){
  const start = parseBatchTimeToMs(b.created_at);
  const finish = parseBatchTimeToMs(b.finished_at);
  const running = ['等待中','提交生成中','生成中','下载中'].includes(String(b.status||''));
  const base = running ? Date.now() : (finish || parseBatchTimeToMs(b.updated_at) || Date.now());
  const sec = Math.max(0, (base - (start || base)) / 1000);
  const label = running ? '生成中' : (String(b.status||'').includes('失败') ? '失败' : '耗时');
  return {label, sec, running, start, finish};
}
function formatMiniElapsed(createdAt){
  const start = parseBatchTimeToMs(createdAt);
  if(!start) return '0秒';
  const sec = Math.max(0, (Date.now() - start) / 1000);
  if(sec < 60) return `${Math.floor(sec)}秒`;
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if(h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  return `${m}:${String(s).padStart(2,'0')}`;
}
function updateMiniTaskElapsedBadges(){
  $$('.mini-task-elapsed').forEach(el=>{
    const createdAt = el.dataset.createdAt || '';
    el.textContent = formatMiniElapsed(createdAt);
  });
}

function batchDurationMarkup(b){
  const d = batchDurationInfo(b);
  return `<span class="batch-duration" data-status="${escapeHtml(b.status||'')}" data-start="${d.start||''}" data-finish="${d.finish||''}">${d.label} / ${Math.floor(d.sec)} 秒</span>`;
}
function updateBatchDurationBadges(){
  $$('.batch-duration').forEach(el=>{
    const status = el.dataset.status || '';
    const start = Number(el.dataset.start || 0);
    if(!start) return;
    const running = ['等待中','提交生成中','生成中','下载中'].includes(status);
    const finish = Number(el.dataset.finish || 0);
    const end = running ? Date.now() : (finish || Date.now());
    const label = running ? '生成中' : (status.includes('失败') ? '失败' : '耗时');
    el.textContent = `${label} / ${Math.floor(Math.max(0,(end-start)/1000))} 秒`;
  });
}
setInterval(()=>{
  if(document.hidden) return;
  if(document.querySelector('.batch-duration')) updateBatchDurationBadges();
  if(document.querySelector('.mini-task-elapsed')) updateMiniTaskElapsedBadges();
}, 1000);
function toast(msg){ const t=$('#toast'); if(!t) return; t.textContent=msg; t.classList.add('show'); clearTimeout(toast._timer); toast._timer=setTimeout(()=>t.classList.remove('show'),2600); }
window.__copyImageToast = toast;

function normalizeImagePlatformValue(platform='apimart'){
  return 'apimart';
}
const IMAGE_PLATFORM_CONFIG_PREFIX = CLIENT_CONFIG_KEY + '_image_platform_';
const IMAGE_PLATFORM_ACTIVE_KEY = CLIENT_CONFIG_KEY + '_active_image_platform';
const APIMART_MODEL_OPTIONS = [
  ['gemini-nano-banana-3','Nano Banana 3 官方'],
  ['gemini-nano-banana-3-ext','Nano Banana 3 Ext'],
  ['gemini-nano-banana-2.1','Nano Banana 2.1 官方'],
  ['gemini-nano-banana-2.1-ext','Nano Banana 2.1 Ext'],
  ['flux-3-image','FLUX 3 Image'],
  ['flux-3-image-klein','FLUX 3 Image Klein'],
  ['mai-image-2.6','MAI-Image-2.6'],
  ['mai-image-2.6-flash','MAI-Image-2.6 Flash'],
  ['mai-image-2.7','MAI-Image-2.7'],
  ['mai-image-2.7-flash','MAI-Image-2.7 Flash'],
  ['minimax-h3-image','MiniMax H3 Image'],
  ['minimax-h3-image-highspeed','MiniMax H3 Image Highspeed'],
  ['kling-v4-image','Kling V4 Image'],
  ['kling-v4-long-image','Kling V4 Long Image'],
  ['gemini-3.1-flash-image-preview','Gemini-3.1-Flash-Image-preview（Nano banana2）'],
  ['gemini-3.1-flash-image-preview-official','Gemini-3.1-Flash-Image-preview 官方'],
  ['gemini-3.1-flash-lite-image','Gemini-3.1-Flash-Lite-Image（Nano Banana Lite）'],
  ['gemini-3.1-flash-lite-image-ext','Gemini-3.1-Flash-Lite-Image Ext（Nano Banana Lite Ext）'],
  ['gemini-3-pro-image-preview','Gemini-3-Pro-Image-preview（Nano banana Pro）'],
  ['gemini-3-pro-image-preview-official','Gemini-3-Pro-Image-preview 官方'],
  ['gemini-2.5-flash-image-preview','Gemini-2.5-Flash-Image-preview（Nano banana）'],
  ['gemini-2.5-flash-image-preview-official','Gemini-2.5-Flash-Image-preview 官方'],
  ['imagen-4.0-apimart','Imagen-4.0'],
  ['gpt-image-1-official','GPT-Image-1 Official'],
  ['gpt-image-1.5-official','GPT-Image-1.5 Official'],
  ['gpt-image-2','GPT-Image-2'],
  ['gpt-image-2-official','GPT-Image-2 Official'],
  ['gpt-image-2.5-flare','GPT Image 2.5 Flare'],
  ['gpt-image-2.5-sunburst','GPT Image 2.5 Sunburst'],
  ['gpt-image-2.5-ext','GPT Image 2.5 Ext Flare'],
  ['gpt-image-2.5-ext-sunburst','GPT Image 2.5 Ext Sunburst'],
  ['gpt-image-2.6-flare','GPT Image 2.6 Flare'],
  ['gpt-image-2.6-sunburst','GPT Image 2.6 Sunburst'],
  ['gpt-image-2.6-ext','GPT Image 2.6 Ext Flare'],
  ['gpt-image-2.6-ext-sunburst','GPT Image 2.6 Ext Sunburst'],
  ['hy-image-v3.5-preview','HY Image 3.5 Preview'],
  ['muse-image-ext','Muse Image Ext'],
  ['seedream-4.0','Seedream-4.0'],
  ['seedream-4.5','Seedream-4.5'],
  ['seedream-5-0-lite','Seedream-5.0 Lite'],
  ['seedream-5-0-pro','Seedream-5.0 Pro'],
  ['seedream-5-0-flash','Seedream-5.0 Flash'],
  ['seedream-5-5','Seedream 5.5'],
  ['flux-kontext-pro','Flux Kontext Pro'],
  ['flux-kontext-max','Flux Kontext Max'],
  ['flux-2-flex','Flux 2.0 Flex'],
  ['flux-2-pro','Flux 2.0 Pro'],
  ['flux-2-max','Flux 2.0 Max'],
  ['ltx-2.3-text-image','LTX 2.3 Text Image'],
  ['qwen-image-2.0','Qwen Image 2.0'],
  ['qwen-image-2.0-pro','Qwen Image 2.0 Pro'],
  ['qwen-image-3.0','Qwen Image 3.0'],
  ['qwen-image-3.0-pro','Qwen Image 3.0 Pro'],
  ['z-image-turbo','Z-Image-Turbo'],
  ['grok-imagine-1.5-apimart','grok-imagine-1.5-apimart'],
  ['grok-imagine-1.5-edit-apimart','grok-imagine-1.5-edit-apimart'],
  ['grok-imagine-image','Grok Imagine Image'],
  ['grok-imagine-image-quality','Grok Imagine Image Quality'],
  ['grok-imagine-2.0-ext','Grok Imagine 2.0 Ext'],
  ['grok-imagine-image-2.0','Grok Imagine Image 2.0 Official'],
  ['wan2.7-image','wan2.7-image'],
  ['wan2.7-image-pro','wan2.7-image-pro']
];
function platformConfigKey(platform='apimart'){ return IMAGE_PLATFORM_CONFIG_PREFIX + normalizeImagePlatformValue(platform); }
function loadLegacyClientConfig(){
  try{ return removeInvalidStoredApiKey(JSON.parse(localStorage.getItem(CLIENT_CONFIG_KEY) || '{}'), CLIENT_CONFIG_KEY); }catch(e){ return {}; }
}
function scheduleStartupSoftwareUpdateCheck(){
  if(softwareUpdateAutoCheckScheduled || !isLocalClient || runtimeConfigSnapshot?.update_auto_check === false) return;
  softwareUpdateAutoCheckScheduled = true;
  setTimeout(()=>checkSoftwareUpdate({auto:true}), 1200);
}
function readClientSettings(){
  try{
    const cfg = JSON.parse(localStorage.getItem(CURRENT_SETTINGS_KEY) || '{}') || {};
    return removeInvalidStoredApiKey(cfg, CURRENT_SETTINGS_KEY);
  }catch(e){ return {}; }
}
const MJ_NON_PERSISTED_IMAGINE_FIELDS = new Set(['prompt', 'hd']);
function collectMjCurrentSettings(){
  const fields = {};
  document.querySelectorAll('#mjFormContainer [data-mj-field]').forEach(el=>{
    const name = el.dataset.mjField;
    if(!name || el.type === 'file') return;
    if(mjState?.tab === 'imagine' && MJ_NON_PERSISTED_IMAGINE_FIELDS.has(name)) return;
    fields[name] = el.type === 'checkbox' ? !!el.checked : (el.value || '');
  });
  return { tab: mjState?.tab || 'imagine', fields };
}
function saveCurrentClientSettings(cfg = {}){
  const existing = readClientSettings();
  const allowed = ['image_api_platform','api_endpoint','legacy_api_endpoint','api_key','model','size','clarity','quality','background','moderation','output_format','output_compression','image_n','complexity','frame_count','frame_duration_ms','svg_model','svg_effort','concurrency','retry_times','repeat_count','poll_interval_ms','timeout_seconds','background_keepalive','prompt_multiline_tasks'];
  const next = { ...existing };
  for(const key of ['theme_mode','skin_id','mascot_enabled']) delete next[key];
  allowed.forEach(k=>{
    if(typeof cfg[k] === 'undefined') return;
    if(k === 'api_key' && looksLikeApiUrl(cfg[k])) delete next.api_key;
    else next[k] = cfg[k];
  });
  const mj = cfg.mj_settings || collectMjCurrentSettings();
  if(mj && mj.tab){
    next.mj_tab = mj.tab;
    next.mj_settings = { ...(existing.mj_settings || {}), by_tab:{ ...((existing.mj_settings || {}).by_tab || {}), [mj.tab]: mj.fields || {} } };
  }
  localStorage.setItem(CURRENT_SETTINGS_KEY, JSON.stringify(next));
  return next;
}
function mergeClientSettings(serverCfg = {}){
  const localCfg = readClientSettings();
  const merged = { ...serverCfg, ...localCfg };
  if(localCfg.api_key) merged.api_key = localCfg.api_key;
  return merged;
}
function loadClientConfig(platform=''){
  const p = platform ? normalizeImagePlatformValue(platform) : (localStorage.getItem(IMAGE_PLATFORM_ACTIVE_KEY) || 'apimart');
  const key = platformConfigKey(p);
  try{ return removeInvalidStoredApiKey(JSON.parse(localStorage.getItem(key) || '{}'), key); }catch(e){ return {}; }
}
function saveClientConfig(cfg){
  const p = normalizeImagePlatformValue(cfg.image_api_platform || currentImagePlatform());
  const safeCfg = sanitizePlatformEndpoint(cfg || {}, p);
  if(safeCfg.api_key && looksLikeApiUrl(safeCfg.api_key)) delete safeCfg.api_key;
  localStorage.setItem(IMAGE_PLATFORM_ACTIVE_KEY, p);
  const allowed = ['image_api_platform','api_endpoint','legacy_api_endpoint','api_key','model','size','clarity','quality','background','moderation','output_format','output_compression','image_n','complexity','frame_count','frame_duration_ms','svg_model','svg_effort','mask_url','concurrency','retry_times','repeat_count','poll_interval_ms','timeout_seconds','background_keepalive','prompt_multiline_tasks'];
  const cleaned = { image_api_platform:p };
  allowed.forEach(k => { if(typeof safeCfg[k] !== 'undefined') cleaned[k] = safeCfg[k]; });
  localStorage.setItem(platformConfigKey(p), JSON.stringify(cleaned));
  saveCurrentClientSettings(cleaned);
  // 兼容旧读取：只保存当前激活平台名，不再把两个平台配置混到同一个对象里。
  localStorage.setItem(CLIENT_CONFIG_KEY, JSON.stringify({ image_api_platform:p }));
}
function platformDefaultApiEndpoint(platform='apimart'){
  return 'https://api.apimart.ai';
}
function isFlow2ApiEndpoint(v=''){ return /(?:127\.0\.0\.1|localhost):38000/i.test(String(v || '')); }
function isGrsAIEndpoint(v=''){ return /grsaiapi\.com|grsai\.dakka\.com\.cn/i.test(String(v || '')); }
function isApimartEndpoint(v=''){ return /api\.apimart\.ai|apimart\.ai/i.test(String(v || '')); }
function sanitizePlatformEndpoint(cfg = {}, platform='apimart'){
  const p = 'apimart';
  const out = { ...(cfg || {}), image_api_platform:p, api_endpoint:'https://api.apimart.ai' };
  delete out.legacy_api_endpoint;
  return out;
}
function defaultPlatformConfig(platform='apimart'){
  return { image_api_platform:'apimart', api_endpoint:'https://api.apimart.ai', api_key:'', model:'gemini-3.1-flash-image-preview', size:'auto', clarity:'1K', image_n:1, quality:'auto', background:'auto', moderation:'auto', output_format:'png', output_compression:90 };
}
let apimartSizeOptionsHtml = '';
let apimartClarityOptionsHtml = '';
function rebuildImageParameterOptions(platform='apimart'){
  const size = $('#size');
  const clarity = $('#clarity');
  if(!size || !clarity) return;
  if(!apimartSizeOptionsHtml) apimartSizeOptionsHtml = size.innerHTML;
  if(!apimartClarityOptionsHtml) apimartClarityOptionsHtml = clarity.innerHTML;
  if(normalizeImagePlatformValue(platform) === 'flow2api'){
    size.innerHTML = '<option value="16:9">16:9 横屏</option><option value="4:3">4:3 横图</option><option value="1:1">1:1 方图</option><option value="3:4">3:4 竖图</option><option value="9:16">9:16 竖屏</option>';
    clarity.innerHTML = '<option value="1K">1K 标准</option><option value="2K">2K 高清</option><option value="4K">4K 超清</option>';
  }else{
    size.innerHTML = apimartSizeOptionsHtml;
    clarity.innerHTML = apimartClarityOptionsHtml;
  }
  size.dataset.modelProfile = '';
  clarity.disabled = false;
}
function currentImagePlatform(){ return normalizeImagePlatformValue($('#imageApiPlatformSwitch .platform-btn.active')?.dataset?.platform || localStorage.getItem(IMAGE_PLATFORM_ACTIVE_KEY) || 'apimart'); }
function rebuildModelPresetOptions(platform='apimart'){
  const p = normalizeImagePlatformValue(platform);
  const select = $('#modelPreset');
  if(!select) return;
  const list = APIMART_MODEL_OPTIONS;
  const label = 'APIMart 图像系列';
  const customOption = '<option value="custom">自定义 APIMart 模型...</option>';
  select.innerHTML = `<optgroup label="${label}">${list.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}${customOption}</optgroup>`;
}
function readCurrentImageFormConfig(){
  const p = currentImagePlatform();
  return {
    image_api_platform:p,
    api_endpoint: $('#apiEndpoint')?.value?.trim() || platformDefaultApiEndpoint(p),
    api_key: $('#apiKey')?.value?.trim() || '',
    model: $('#model')?.value?.trim() || 'gemini-3.1-flash-image-preview',
    size: getSizeValue ? getSizeValue() : ($('#size')?.value || 'auto'),
    clarity: $('#clarity')?.value || $('#claritySettings')?.value || '1K',
    quality: $('#imageQuality')?.value || 'auto',
    background: $('#imageBackground')?.value || 'auto',
    moderation: $('#moderation')?.value || 'auto',
    output_format: $('#outputFormat')?.value || 'png',
    output_compression: Number($('#outputCompression')?.value || 90),
    complexity: $('#gpt26Complexity')?.value || 'auto',
    frame_count: Number($('#gpt26GifFrames')?.value || 9),
    frame_duration_ms: Number($('#gpt26GifDuration')?.value || 200),
    svg_model: $('#gpt26SvgModel')?.value?.trim() || 'gpt-5.4-mini',
    svg_effort: $('#gpt26SvgEffort')?.value || 'auto',
    image_n: Math.max(1, Math.min(15, Number($('#imageN')?.value || 1)))
  };
}
function applyImagePlatformFields(cfg = {}, platform='apimart'){
  const p = normalizeImagePlatformValue(platform || cfg.image_api_platform);
  const merged = sanitizePlatformEndpoint({ ...defaultPlatformConfig(p), ...cfg, image_api_platform:p }, p);
  if(merged.api_key && looksLikeApiUrl(merged.api_key)) merged.api_key = '';
  if($('#apiEndpoint')) $('#apiEndpoint').value = merged.api_endpoint || platformDefaultApiEndpoint(p);
  if($('#apiKey')) $('#apiKey').value = merged.api_key || '';
  rebuildModelPresetOptions(p);
  rebuildImageParameterOptions(p);
  applyModelToUI(merged.model || 'gemini-3.1-flash-image-preview');
  applySizeToUI(merged.size || 'auto');
  if($('#clarity')) $('#clarity').value = merged.clarity || '1K';
  if($('#claritySettings')) $('#claritySettings').value = merged.clarity || '1K';
  if($('#imageQuality')) $('#imageQuality').value = merged.quality || 'auto';
  if($('#imageBackground')) $('#imageBackground').value = merged.background || 'auto';
  if($('#moderation')) $('#moderation').value = merged.moderation || 'auto';
  if($('#outputFormat')) $('#outputFormat').value = merged.output_format || 'png';
  if($('#outputCompression')) $('#outputCompression').value = merged.output_compression || 90;
  if($('#gpt26Complexity')) $('#gpt26Complexity').value = merged.complexity || 'auto';
  if($('#gpt26GifFrames')) $('#gpt26GifFrames').value = merged.frame_count || 9;
  if($('#gpt26GifDuration')) $('#gpt26GifDuration').value = merged.frame_duration_ms || 200;
  if($('#gpt26SvgModel')) $('#gpt26SvgModel').value = merged.svg_model || 'gpt-5.4-mini';
  if($('#gpt26SvgEffort')) $('#gpt26SvgEffort').value = merged.svg_effort || 'auto';
  if($('#imageN')) $('#imageN').value = String(merged.image_n || 1);
  updateOfficialImageOptions();
  updateApiKeyWarning();
  renderModelUsageEstimate();
}
function setImageApiPlatform(platform='apimart', silent=false, skipSaveCurrent=false){
  const p = normalizeImagePlatformValue(platform);
  const old = currentImagePlatform();
  if(!skipSaveCurrent && old && old !== p){
    try{ saveClientConfig(readCurrentImageFormConfig()); }catch(e){}
  }
  $$('#imageApiPlatformSwitch .platform-btn').forEach(btn=>btn.classList.toggle('active', normalizeImagePlatformValue(btn.dataset.platform) === p));
  localStorage.setItem(IMAGE_PLATFORM_ACTIVE_KEY, p);
  $('#modelPreset')?.classList.toggle('legacy-mode', p === 'flow2api');
  const saved = loadClientConfig(p);
  const legacy = loadLegacyClientConfig();
  let merged = sanitizePlatformEndpoint({ ...defaultPlatformConfig(p), ...(Object.keys(saved).length ? saved : {} ) }, p);
  // 首次升级：没有平台独立配置时，从旧单配置里迁移当前平台一次。
  const legacyPlatformRaw = String(legacy.image_api_platform || '').toLowerCase();
  if(!Object.keys(saved).length && normalizeImagePlatformValue(legacyPlatformRaw) === p && !(p === 'flow2api' && ['legacy','grsai'].includes(legacyPlatformRaw))){
    merged = sanitizePlatformEndpoint({ ...merged, ...legacy, image_api_platform:p }, p);
  }
  applyImagePlatformFields(merged, p);
  if($('#model')) $('#model').placeholder = '自定义 APIMart 图像模型 ID';
  if($('#apiKey')) $('#apiKey').placeholder = '请输入 APIMart API Key / Bearer Token';
  if(!silent) toast('当前仅使用 APIMart 平台');
  updateOfficialImageOptions();
  updateSizeHint();
}
function bindImageApiPlatformSwitch(){
  $$('#imageApiPlatformSwitch .platform-btn').forEach(btn=>btn.addEventListener('click',()=>setImageApiPlatform(btn.dataset.platform || 'apimart')));
}

function updateAppTitle(name){
  const appName = (name || 'TENYING_AI 1.0').trim() || 'TENYING_AI 1.0';
  if($('#appBrand')) $('#appBrand').textContent = appName;
  if($('#appSubtitle')) $('#appSubtitle').textContent = 'APIMart 平台 · 并发生成 · 多批次 · 视频编辑';
  document.title = appName;
}

function applyThemeMode(mode){
  window.localAppearance?.applyTheme(mode);
}
function setThemeModeAndSave(next){
  window.localAppearance?.setTheme(next);
}
function cycleThemeMode(){
  const pop = $('#themePopover');
  if(!pop) return setThemeModeAndSave('auto');
  pop.classList.toggle('show');
}
async function enableKeepAlive(enabled){
  if(keepAliveTimer){ clearInterval(keepAliveTimer); keepAliveTimer = null; }
  if(enabled){
    keepAliveTimer = setInterval(()=>{ fetch('/api/health', {cache:'no-store'}).catch(()=>{}); }, 10000);
    fetch('/api/health', {cache:'no-store'}).catch(()=>{});
    if('wakeLock' in navigator){
      try{ wakeLock = await navigator.wakeLock.request('screen'); }catch(e){}
    }
  }else if(wakeLock){
    try{ await wakeLock.release(); }catch(e){}
    wakeLock = null;
  }
}
document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState === 'visible' && $('#backgroundKeepalive')?.checked) enableKeepAlive(true);
});

function imageModelKey(model){ return String(model || '').toLowerCase(); }
const APIMART_IMAGE_MODEL_ALIASES = Object.freeze({
  'doubao-seedance-4-0': 'seedream-4.0',
  'doubao-seedream-4.0': 'seedream-4.0',
  'doubao-seedream-4-0': 'seedream-4.0',
  'doubao-seedream-5-0-lite': 'seedream-5-0-lite',
  'doubao-seedream-5.0-lite': 'seedream-5-0-lite',
  'seedream-5.0-lite': 'seedream-5-0-lite',
  'doubao-seedream-5-0-pro': 'seedream-5-0-pro',
  'doubao-seedream-5.0-pro': 'seedream-5-0-pro',
  'seedream-5.0-pro': 'seedream-5-0-pro'
});
function canonicalApimartImageModel(model){
  const value = imageModelKey(model);
  return APIMART_IMAGE_MODEL_ALIASES[value] || String(model || '').trim();
}
function isOfficialImageModel(model){
  return ['gpt-image-2-official','gpt-image-1-official','gpt-image-1.5-official'].includes(imageModelKey(model));
}
function isGptImage25Model(model){
  return ['gpt-image-2.5-flare','gpt-image-2.5-sunburst','gpt-image-2.6-flare','gpt-image-2.6-sunburst'].includes(imageModelKey(model));
}
function isGptImage25ExtModel(model){
  return ['gpt-image-2.5-ext','gpt-image-2.5-ext-sunburst','gpt-image-2.6-ext','gpt-image-2.6-ext-sunburst'].includes(imageModelKey(model));
}
function isGptImage26ExtModel(model){ return imageModelKey(model).startsWith('gpt-image-2.6-ext'); }
function isGptImage26Model(model){ return /^gpt-image-2\.6-(flare|sunburst|ext(?:-sunburst)?)$/.test(imageModelKey(model)); }
function isSeedream5LiteModel(model){
  return ['seedream-5-0-lite','doubao-seedream-5-0-lite','doubao-seedream-5.0-lite','seedream-5.0-lite'].includes(imageModelKey(model));
}
function isSeedream5ProModel(model){
  return ['seedream-5-0-pro','doubao-seedream-5-0-pro','doubao-seedream-5.0-pro','seedream-5.0-pro'].includes(imageModelKey(model));
}
function isSeedream5OutputFormatModel(model){
  return isSeedream5LiteModel(model) || isSeedream5SingleImageModel(model);
}
function isSeedream5SingleImageModel(model){
  return isSeedream5ProModel(model) || ['seedream-5-0-flash','seedream-5-5'].includes(imageModelKey(model));
}
function isSeedream55Model(model){ return imageModelKey(model) === 'seedream-5-5'; }
function isFluxKontextModel(model){
  return ['flux-kontext-pro','flux-kontext-max'].includes(imageModelKey(model));
}
function isFlux2Model(model){
  return ['flux-2-flex','flux-2-pro','flux-2-max'].includes(imageModelKey(model));
}
function isFluxImageModel(model){
  return isFluxKontextModel(model) || isFlux2Model(model);
}
function isLtx23TextImageModel(model){ return imageModelKey(model) === 'ltx-2.3-text-image'; }
function isQwenImage3Model(model){
  return ['qwen-image-3.0','qwen-image-3.0-pro'].includes(imageModelKey(model));
}
function isQwenImage2Model(model){
  return ['qwen-image-2.0','qwen-image-2.0-pro'].includes(imageModelKey(model));
}
function isNanoBananaLiteModel(model){
  return ['gemini-3.1-flash-lite-image','gemini-3.1-flash-lite-image-ext','nano-banana-2-lite','nano-banana-2-lite-ext'].includes(imageModelKey(model));
}
function isZImageTurboModel(model){ return imageModelKey(model) === 'z-image-turbo'; }
function isNanoBanana21Model(model){ return ['gemini-nano-banana-2.1','gemini-nano-banana-2.1-ext'].includes(imageModelKey(model)); }
function isNanoBanana3Model(model){ return /^gemini-nano-banana-3(?:-ext)?$/.test(imageModelKey(model)); }
function isMaiImageModel(model){ return /^mai-image-2\.[67](?:-flash)?$/.test(imageModelKey(model)); }
function isMiniMaxH3ImageModel(model){ return /^minimax-h3-image(?:-highspeed)?$/.test(imageModelKey(model)); }
function isWan27ImageModel(model){ return ['wan2.7-image','wan2.7-image-pro'].includes(imageModelKey(model)); }
function isGrokAspectRatioImageModel(model){
  return ['grok-imagine-image','grok-imagine-image-quality','grok-imagine-image-2.0'].includes(imageModelKey(model));
}
function isGrokImagine2ExtModel(model){ return imageModelKey(model) === 'grok-imagine-2.0-ext'; }
function clampImageOutputCount(max){
  const imageN = $('#imageN');
  if(!imageN) return;
  const current = Number(imageN.value || 1);
  imageN.value = String(Math.max(1, Math.min(max, Number.isFinite(current) ? current : 1)));
}
function applyDocumentedImageUiGuard(model){
  if(currentImagePlatform() !== 'apimart') return;
  const m = imageModelKey(model);
  const sizeValue = getSizeValue();
  const setSizeIfUnsupported = (values, fallback='1:1') => {
    if(values.includes(sizeValue)) return;
    applySizeToUI(fallback);
  };
  const setResolution = (values, fallback) => {
    const clarity = $('#clarity');
    if(!clarity || values.includes(String(clarity.value || '').toUpperCase())) return;
    clarity.value = fallback;
    if($('#claritySettings') && [...$('#claritySettings').options].some(option=>option.value === fallback)) $('#claritySettings').value = fallback;
  };

  if(isNanoBanana21Model(m)){
    clampImageOutputCount(m.endsWith('-ext') ? 1 : 4);
  }else if(['flux-3-image','flux-3-image-klein'].includes(m) || isMaiImageModel(m)){
    clampImageOutputCount(1);
  }else if(isGptImage25ExtModel(m)){
    setSizeIfUnsupported(['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3','5:4','4:5','21:9'], 'auto');
    setResolution(['1K','2K','4K'], '1K');
    clampImageOutputCount(isGptImage26ExtModel(m) ? 1 : 4);
  }else if(m === 'hy-image-v3.5-preview' || m === 'muse-image-ext'){
    clampImageOutputCount(1);
    if(m !== 'hy-image-v3.5-preview' || !/^\d+x\d+$/i.test(sizeValue)) setSizeIfUnsupported(m === 'muse-image-ext' ? ['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3'] : ['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3','4:5','5:4','21:9'],'auto');
    if(m === 'hy-image-v3.5-preview') setResolution(['1K','2K','4K'],'1K');
  }else if(isSeedream55Model(m)){
    const custom = String(sizeValue || '').match(/^(\d+)x(\d+)$/i);
    const pixels = custom ? Number(custom[1]) * Number(custom[2]) : 0;
    const ratio = custom && Number(custom[2]) > 0 ? Number(custom[1]) / Number(custom[2]) : 0;
    const validCustom = custom && pixels >= 921600 && pixels <= 4624220 && ratio >= 1 / 16 && ratio <= 16;
    if(!validCustom) setSizeIfUnsupported(['auto','custom','1:1','4:3','3:4','16:9','9:16','3:2','2:3','2:1','1:2','21:9'],'auto');
    setResolution(['1K','1.5K','2K'],'2K');
    clampImageOutputCount(1);
  }else if(['gemini-2.5-flash-image-preview','gemini-2.5-flash-image-preview-official'].includes(m)){
    setSizeIfUnsupported(['1:1','3:2','2:3','4:3','3:4','16:9','9:16','5:4','4:5','21:9']);
    setResolution(['1K'], '1K');
    clampImageOutputCount(1);
  }else if(isNanoBananaLiteModel(m)){
    setSizeIfUnsupported(['auto','1:1','3:2','2:3','4:3','3:4','16:9','9:16','5:4','4:5','21:9']);
    setResolution(['1K'], '1K');
    clampImageOutputCount(4);
  }else if(isLtx23TextImageModel(m)){
    clampImageOutputCount(1);
  }else if(isQwenImage2Model(m)){
    setSizeIfUnsupported(['1:1','4:3','3:4','16:9','9:16','3:2','2:3']);
    setResolution(['1K','2K'], '1K');
    clampImageOutputCount(6);
  }else if(isZImageTurboModel(m)){
    setSizeIfUnsupported(['1:1','4:3','3:4','16:9','9:16','3:2','2:3']);
    setResolution(['1K','2K'], '1K');
    clampImageOutputCount(1);
  }else if(isGrokImagine2ExtModel(m)){
    setSizeIfUnsupported(['1:1','2:3','3:2','3:4','4:3','9:16','16:9']);
    clampImageOutputCount(12);
  }else if(isGrokAspectRatioImageModel(m)){
    setSizeIfUnsupported(['auto','1:1','3:4','4:3','9:16','16:9','2:3','3:2','9:19.5','19.5:9','9:20','20:9','1:2','2:1']);
    setResolution(['1K','2K'], '1K');
    clampImageOutputCount(m === 'grok-imagine-image' ? 10 : 10);
  }else if(isWan27ImageModel(m)){
    setSizeIfUnsupported(['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3']);
    setResolution(m === 'wan2.7-image-pro' && !mainImages.length && !refImages.length ? ['1K','2K','4K'] : ['1K','2K'], '2K');
    clampImageOutputCount(4);
  }else if(m === 'imagen-4.0-apimart'){
    setSizeIfUnsupported(['1:1','4:3','3:4','16:9','9:16'], '16:9');
    clampImageOutputCount(1);
  }
}
const FLUX_IMAGE_SIZES = ['auto','custom','1:1','4:3','3:4','16:9','9:16','3:2','2:3','21:9','9:21'];
function applyFluxImageUiGuard(model){
  if(currentImagePlatform() !== 'apimart') return;
  const size = $('#size');
  const clarity = $('#clarity');
  if(!size || !clarity) return;
  const id = imageModelKey(model);
  const profile = isNanoBanana21Model(model) || isNanoBanana3Model(model) ? id : isMaiImageModel(model) ? (id.startsWith('mai-image-2.7') ? 'mai-image-27' : 'mai-image-26')
    : isMiniMaxH3ImageModel(id) ? 'minimax-h3-image'
    : ['kling-v4-image','kling-v4-long-image'].includes(id) ? id
    : ['flux-3-image','flux-3-image-klein'].includes(imageModelKey(model)) ? 'flux-3-image'
    : ['hy-image-v3.5-preview','muse-image-ext'].includes(imageModelKey(model)) ? imageModelKey(model)
    : isSeedream55Model(model) ? 'seedream-5-5'
    : imageModelKey(model) === 'seedream-5-0-flash' ? 'seedream-5-flash'
    : isFluxKontextModel(model) ? 'flux-kontext' : (isFlux2Model(model) ? 'flux-2' : (isGptImage25ExtModel(model) ? 'gpt-image-25-ext' : 'default'));
  if(size.dataset.modelProfile === profile){
    if(profile === 'flux-kontext'){
      clarity.value = '1MP';
      clarity.disabled = true;
    }else if(profile === 'flux-2'){
      if(!['1MP','2MP','3MP','4MP'].includes(clarity.value)) clarity.value = '2MP';
      clarity.disabled = false;
    }
    return;
  }
  if(!apimartSizeOptionsHtml) apimartSizeOptionsHtml = size.innerHTML;
  if(!apimartClarityOptionsHtml) apimartClarityOptionsHtml = clarity.innerHTML;
  const oldSize = getSizeValue();
  const oldClarity = clarity.value;

  if(profile === 'default'){
    size.innerHTML = apimartSizeOptionsHtml;
    clarity.innerHTML = apimartClarityOptionsHtml;
    clarity.disabled = false;
    size.value = [...size.options].some(option=>option.value === oldSize) ? oldSize : 'auto';
    clarity.value = [...clarity.options].some(option=>option.value === oldClarity) ? oldClarity : '2K';
  }else if(['kling-v4-image','kling-v4-long-image','minimax-h3-image'].includes(profile)){
    const long = profile === 'kling-v4-long-image';
    const minimax = profile === 'minimax-h3-image';
    const sizes = long ? ['auto'] : ['auto','16:9','9:16','1:1','4:3','3:4','3:2','2:3','21:9'];
    if(minimax) sizes.push('9:21','3:1','1:3','custom');
    const resolutions = long ? ['1K','2K'] : minimax ? ['1K','2K','4K'] : ['2K','4K','8K'];
    size.innerHTML = sizes.map(value=>'<option value="'+value+'">'+(value === 'custom' ? '自定义宽高' : value === 'auto' ? '自动' : value)+'</option>').join('');
    size.value = sizes.includes(oldSize) ? oldSize : minimax && /^\d+x\d+$/i.test(oldSize) ? 'custom' : 'auto';
    clarity.innerHTML = resolutions.map(value=>'<option value="'+value+'">'+value+'</option>').join('');
    clarity.value = resolutions.includes(oldClarity) ? oldClarity : long ? '1K' : minimax ? '4K' : '2K';
    clarity.disabled = false;
  }else if(isNanoBanana21Model(model) || isNanoBanana3Model(model) || isMaiImageModel(model) || profile === 'flux-3-image'){
    const sizes = profile === 'flux-3-image'
      ? ['auto','21:9','2:1','16:9','3:2','7:5','4:3','5:4','1:1','4:5','3:4','5:7','2:3','9:16','1:2','9:21']
      : isMaiImageModel(model) ? [...(profile === 'mai-image-26' ? ['auto'] : []),'custom','1:1','4:3','3:4','3:2','2:3','16:9','9:16','2:1','1:2','21:9','9:21','4:1','1:4']
      : ['auto','1:1','3:2','2:3','4:3','3:4','16:9','9:16','5:4','4:5','21:9','1:4','4:1','1:8','8:1'];
    const resolutions = profile === 'flux-3-image' ? ['768sq','1K','1.5K','2K','4K']
      : isMaiImageModel(model) ? ['1K','2K'] : isNanoBanana3Model(model) ? ['1K','2K','4K','8K'] : ['1K','2K','4K'];
    size.innerHTML = sizes.map(value=>`<option value="${value}">${value === 'auto' ? 'auto 自动' : value === 'custom' ? '自定义宽高' : value}</option>`).join('');
    size.value = sizes.includes(oldSize) ? oldSize : isMaiImageModel(model) && /^\d+x\d+$/i.test(oldSize) ? 'custom' : profile === 'mai-image-27' ? '1:1' : 'auto';
    clarity.innerHTML = resolutions.map(value=>`<option value="${value}">${value}</option>`).join('');
    clarity.value = resolutions.includes(oldClarity) ? oldClarity : '1K';
    clarity.disabled = false;
  }else if(profile === 'hy-image-v3.5-preview' || profile === 'muse-image-ext'){
    const muse = profile === 'muse-image-ext';
    const sizes = muse ? ['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3']
      : ['auto','custom','1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9'];
    size.innerHTML = sizes.map(value=>`<option value="${value}">${value === 'custom' ? '自定义宽高' : value}</option>`).join('');
    size.value = sizes.includes(oldSize) ? oldSize : !muse && /^\d+x\d+$/i.test(oldSize) ? 'custom' : 'auto';
    clarity.innerHTML = muse ? '<option value="auto">auto</option>' : ['1K','2K','4K'].map(value=>`<option value="${value}">${value}</option>`).join('');
    clarity.value = muse ? 'auto' : ['1K','2K','4K'].includes(oldClarity) ? oldClarity : '1K';
    clarity.disabled = muse;
  }else if(profile === 'seedream-5-flash' || profile === 'seedream-5-5'){
    const sizes = ['auto','custom','1:1','4:3','3:4','16:9','9:16','3:2','2:3','2:1','1:2','21:9'];
    size.innerHTML = sizes.map(value=>`<option value="${value}">${value === 'auto' ? 'auto 自动' : value === 'custom' ? '自定义宽高' : value}</option>`).join('');
    size.value = sizes.includes(oldSize) ? oldSize : /^\d+x\d+$/i.test(oldSize) ? 'custom' : 'auto';
    clarity.innerHTML = ['1K','1.5K','2K'].map(value=>`<option value="${value}">${value}</option>`).join('');
    const defaultResolution = profile === 'seedream-5-5' ? '2K' : '1K';
    clarity.value = ['1K','1.5K','2K'].includes(oldClarity) ? oldClarity : defaultResolution;
    clarity.disabled = false;
  }else if(profile === 'gpt-image-25-ext'){
    size.innerHTML = ['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3','5:4','4:5','21:9'].map(value=>`<option value="${value}">${value === 'auto' ? 'auto 自动' : value}</option>`).join('');
    size.value = [...size.options].some(option=>option.value === oldSize) ? oldSize : 'auto';
    clarity.innerHTML = ['1K','2K','4K'].map(value=>`<option value="${value}">${value}</option>`).join('');
    clarity.value = ['1K','2K','4K'].includes(oldClarity) ? oldClarity : '1K';
    clarity.disabled = false;
  }else{
    size.innerHTML = FLUX_IMAGE_SIZES.map(value=>`<option value="${value}">${value === 'auto' ? 'auto 跟随参考图' : (value === 'custom' ? '自定义宽高' : value)}</option>`).join('');
    if([...size.options].some(option=>option.value === oldSize)) size.value = oldSize;
    else if(/^\d+x\d+$/i.test(oldSize)){
      size.value = 'custom';
      const [width,height] = oldSize.split('x');
      if($('#customWidth')) $('#customWidth').value = width;
      if($('#customHeight')) $('#customHeight').value = height;
    }else size.value = '1:1';
    const resolutions = profile === 'flux-kontext' ? ['1MP'] : ['1MP','2MP','3MP','4MP'];
    clarity.innerHTML = resolutions.map(value=>`<option value="${value}">${value}${value === '2MP' && profile === 'flux-2' ? ' 默认' : ''}</option>`).join('');
    clarity.value = profile === 'flux-2' ? '2MP' : '1MP';
    clarity.disabled = profile === 'flux-kontext';
    if($('#imageN')) $('#imageN').value = '1';
    if($('#outputFormat')) $('#outputFormat').value = profile === 'flux-kontext' ? 'png' : 'jpeg';
  }
  size.dataset.modelProfile = profile;
  if($('#claritySettings') && [...$('#claritySettings').options].some(option=>option.value === clarity.value)){
    $('#claritySettings').value = clarity.value;
  }
}
function isMultiNImageModel(model){
  const m = imageModelKey(model);
  if(m === 'kling-v4-image' || isMiniMaxH3ImageModel(m)) return true;
  if(isGptImage26ExtModel(m)) return false;
  if(m === 'gemini-nano-banana-2.1' || m === 'gemini-nano-banana-3') return true;
  return isOfficialImageModel(m) || isGptImage25Model(m) || isGptImage25ExtModel(m) || isQwenImage2Model(m) || isQwenImage3Model(m) || isNanoBananaLiteModel(m) || isGrokAspectRatioImageModel(m) || isGrokImagine2ExtModel(m) || isWan27ImageModel(m) || ['doubao-seedance-4-0','doubao-seedream-4.0','doubao-seedream-4-0','seedream-4.0','seedream-4.5','seedream-5-0-lite','doubao-seedream-5-0-lite','doubao-seedream-5.0-lite','seedream-5.0-lite','grok-imagine-1.5-apimart','grok-imagine-1.5-ext','grok-imagine-1.0','grok-imagine-1.5-edit-apimart','grok-imagine-1.0-edit-apimart','grok-imagine-1.0-edit'].includes(m);
}
function applyGptImage25UiGuard(model){
  if(currentImagePlatform() !== 'apimart' || !isGptImage25Model(model)) return;
  const allowedSizes = new Set(['auto','1:1','3:2','2:3','4:3','3:4','5:4','4:5','16:9','9:16','2:1','1:2','21:9','9:21','3:1','1:3']);
  const size = $('#size');
  if(size && size.value !== 'custom' && !allowedSizes.has(getSizeValue())) applySizeToUI('auto');
  if($('#clarity') && !['1K','2K','4K'].includes(String($('#clarity').value || '').toUpperCase())) $('#clarity').value = '1K';
  if($('#claritySettings')) $('#claritySettings').value = $('#clarity')?.value || '1K';
  clampImageOutputCount(4);
}
function applyQwenImage3UiGuard(model){
  if(currentImagePlatform() !== 'apimart' || !isQwenImage3Model(model)) return;
  const allowedSizes = new Set(['1:1','4:3','3:4','16:9','9:16','3:2','2:3']);
  const size = $('#size');
  if(size && size.value !== 'custom' && !allowedSizes.has(getSizeValue())){
    size.value = '1:1';
    if($('#customWidth')) $('#customWidth').value = '';
    if($('#customHeight')) $('#customHeight').value = '';
  }
  if($('#clarity') && !['1K','2K'].includes(String($('#clarity').value || '').toUpperCase())) $('#clarity').value = '1K';
  if($('#claritySettings')) $('#claritySettings').value = $('#clarity')?.value || '1K';
  const imageN = $('#imageN');
  if(imageN){
    const requested = Number(imageN.value || 1);
    imageN.value = String(Math.max(1, Math.min(6, Number.isFinite(requested) ? requested : 1)));
  }
}
function applySeedream5SingleImageUiGuard(model){
  if(currentImagePlatform() !== 'apimart' || !isSeedream5SingleImageModel(model)) return;
  const defaultResolution = isSeedream5ProModel(model) ? '1.5K' : isSeedream55Model(model) ? '2K' : '1K';
  if($('#clarity') && !['1K','1.5K','2K'].includes(String($('#clarity').value || '').toUpperCase())) $('#clarity').value = defaultResolution;
  if($('#claritySettings')) $('#claritySettings').value = $('#clarity')?.value || defaultResolution;
  if($('#outputFormat') && !['jpeg','png'].includes(String($('#outputFormat').value || '').toLowerCase())) $('#outputFormat').value = 'jpeg';
  if(isSeedream55Model(model) && $('#imageBackground')?.value === 'transparent' && $('#outputFormat')) $('#outputFormat').value = 'png';
  if($('#imageN')) $('#imageN').value = '1';
}
function updateOfficialImageOptions(){
  const platform = currentImagePlatform();
  const model = $('#model')?.value || $('#modelPreset')?.value || '';
  applyFluxImageUiGuard(model);
  applyGptImage25UiGuard(model);
  applyQwenImage3UiGuard(model);
  applySeedream5SingleImageUiGuard(model);
  applyDocumentedImageUiGuard(model);
  const grsai = platform === 'grsai';
  const official = !grsai && isOfficialImageModel(model);
  const gptImage25 = !grsai && (isGptImage25Model(model) || isGptImage26ExtModel(model));
  const grokImage20 = !grsai && imageModelKey(model) === 'grok-imagine-image-2.0';
  const flux = !grsai && isFluxImageModel(model);
  const seedream55 = !grsai && isSeedream55Model(model);
  const seedreamFlash = !grsai && imageModelKey(model) === 'seedream-5-0-flash';
  const minimax = !grsai && isMiniMaxH3ImageModel(model);
  const banana3 = !grsai && isNanoBanana3Model(model);
  const kling = !grsai && imageModelKey(model) === 'kling-v4-image';
  const klingLong = !grsai && imageModelKey(model) === 'kling-v4-long-image';
  const series = kling && $('#klingImageSeries')?.value === 'auto';
  for(const [id, visible] of [
    ['klingImageOptions',kling || klingLong], ['klingImageSeriesWrap',kling],
    ['klingLongSkillWrap',klingLong], ['klingLongLengthWrap',klingLong && $('#klingLongSkill')?.value === 'ecommerce'],
    ['minimaxImageOptimizerWrap',minimax]
  ]) if($('#'+id)) $('#'+id).style.display = visible ? '' : 'none';
  const optimizer = $('#minimaxImageOptimizer');
  if(optimizer) optimizer.disabled = !minimax || Boolean(mainImages.length || refImages.length) || getSizeValue() === 'auto';
  const showOutput = !grsai && (official || gptImage25 || isSeedream5OutputFormatModel(model) || flux || minimax || banana3);
  const showN = !grsai && isMultiNImageModel(model);
  const showQuality = !grsai && (official || gptImage25 || grokImage20);
  const quality = $('#imageQuality');
  if(quality){
    [...quality.options].forEach(option=>{
      const supported = grokImage20 ? ['low','medium'].includes(option.value) : (gptImage25 || !['xhigh','max'].includes(option.value));
      option.hidden = !supported;
      option.disabled = !supported;
    });
    if(!gptImage25 && ['xhigh','max'].includes(quality.value)) quality.value = 'auto';
    if(grokImage20 && !['low','medium'].includes(quality.value)) quality.value = 'medium';
  }
  const row1 = $('#officialImageOptions'); if(row1) row1.style.display = showOutput ? '' : 'none';
  const row2 = $('#officialImageOptions2'); if(row2) row2.style.display = showN ? '' : 'none';
  const row3 = $('#officialImageOptions3'); if(row3) row3.style.display = showQuality ? '' : 'none';
  const backgroundWrap = $('#imageBackground')?.closest('div');
  if(backgroundWrap) backgroundWrap.style.display = flux || minimax || seedreamFlash || isGptImage26ExtModel(model) || imageModelKey(model) === 'gpt-image-2-official' ? 'none' : '';
  const transparentOption = $('#imageBackground option[value="transparent"]');
  if(transparentOption) transparentOption.textContent = seedream55 || banana3 ? 'transparent 透明' : 'transparent 透明（官方会降级）';
  if($('#outputFormat')) [...$('#outputFormat').options].forEach(option=>{
    const supported = (!seedreamFlash || ['png','jpeg'].includes(option.value)) && (!seedream55 || (['png','jpeg'].includes(option.value) && ($('#imageBackground')?.value !== 'transparent' || option.value === 'png'))) && (!['gif','svg'].includes(option.value) || (isGptImage26Model(model) && !(option.value === 'svg' && isGptImage26ExtModel(model))));
    const bananaFormat = !banana3 || (['png','jpeg'].includes(option.value) && ($('#imageBackground')?.value !== 'transparent' || option.value === 'png'));
    option.hidden = !supported || !bananaFormat;
    option.disabled = !supported || !bananaFormat;
  });
  if($('#outputFormat')?.selectedOptions[0]?.disabled) $('#outputFormat').value = 'png';
  const moderationWrap = $('#moderation')?.closest('div');
  if(moderationWrap) moderationWrap.style.display = (official || gptImage25) && !isGptImage26ExtModel(model) ? '' : 'none';
  const fmt = String($('#outputFormat')?.value || 'png').toLowerCase();
  if($('#gpt26Options')) $('#gpt26Options').style.display = isGptImage26Model(model) ? '' : 'none';
  const gpt26Editable = isGptImage26Model(model) && !isGptImage26ExtModel(model) && !['gif','svg'].includes(fmt);
  if($('#gpt26EditOptions')) $('#gpt26EditOptions').style.display = gpt26Editable ? '' : 'none';
  if($('#gpt26EditFileWrap')) $('#gpt26EditFileWrap').style.display = gpt26Editable && $('#gpt26EditMode')?.value !== 'none' ? '' : 'none';
  if($('#gpt26FormatHint')) {
    const hint = fmt === 'svg' && isGptImage26Model(model) ? 'SVG 需要额外的文本模型用量；结果可能需要较长时间。' :
      fmt === 'gif' && isGptImage26Model(model) ? (isGptImage26ExtModel(model) ? 'Ext 动图仅支持文生图。' : '动图使用 512×512 单帧尺寸；按生成帧拼图计费。') : '';
    $('#gpt26FormatHint').textContent = hint;
    $('#gpt26FormatHint').style.display = hint ? '' : 'none';
  }
  for(const id of ['gpt26GifFramesWrap','gpt26GifDurationWrap']) if($('#'+id)) $('#'+id).style.display = fmt === 'gif' && !isGptImage26ExtModel(model) ? '' : 'none';
  for(const id of ['gpt26SvgModelWrap','gpt26SvgEffortWrap']) if($('#'+id)) $('#'+id).style.display = fmt === 'svg' && isGptImage26Model(model) ? '' : 'none';
  if(fmt === 'svg' && isGptImage26Model(model)) clampImageOutputCount(1);
  const imageN = $('#imageN');
  if(imageN){
    const min = series ? 2 : 1;
    const max = series ? 4 : kling ? 9 : minimax ? 10
      : banana3 ? (imageModelKey(model).endsWith('-ext') || $('#clarity')?.value === '8K' ? 1 : 4)
      : isGptImage26ExtModel(model) || (fmt === 'svg' && isGptImage26Model(model)) ? 1 : isGptImage26Model(model) ? 4 : 15;
    for(const option of imageN.options) option.hidden = option.disabled = Number(option.value) < min || Number(option.value) > max;
    imageN.value = String(Math.max(min, Math.min(max, Number(imageN.value || 1))));
  }
  const compWrap = $('#outputCompression')?.closest('div');
  if(compWrap) compWrap.style.display = grokImage20 || seedreamFlash || seedream55 || banana3 || isGptImage26ExtModel(model) ? 'none' : '';
  if(compWrap) compWrap.style.opacity = (fmt === 'jpeg' || fmt === 'webp') ? '1' : '.45';
}
function applyModelToUI(model){
  const v = currentImagePlatform() === 'apimart'
    ? (canonicalApimartImageModel(model) || 'gemini-3.1-flash-image-preview')
    : (model || 'gemini-3.1-flash-image-preview');
  const opts = $$('#modelPreset option').map(o=>o.value);
  if(opts.includes(v) && v !== 'custom'){
    $('#modelPreset').value = v;
    $('#model').value = v;
    $('#model').classList.remove('show');
  }else{
    $('#modelPreset').value = 'custom';
    $('#model').value = v;
    $('#model').classList.add('show');
  }
  syncSelectDisplayTitle($('#modelPreset'));
  updateOfficialImageOptions();
}
function updateModelFromPreset(){
  const v = $('#modelPreset').value;
  if(v === 'custom'){ $('#model').classList.add('show'); $('#model').focus(); }
  else { $('#model').value = v; $('#model').classList.remove('show'); }
  syncSelectDisplayTitle($('#modelPreset'));
  updateSizeHint();
  updateOfficialImageOptions();
  renderModelUsageEstimate();
}



const GPT_IMAGE_2_VIP_SIZES = {
  '1:1': { '1K':'1024x1024', '2K':'2048x2048', '4K':'2880x2880' },
  '16:9': { '1K':'1280x720', '2K':'2048x1152', '4K':'3840x2160' },
  '9:16': { '1K':'720x1280', '2K':'1152x2048', '4K':'2160x3840' },
  '4:3': { '1K':'1152x864', '2K':'2304x1728', '4K':'3264x2448' },
  '3:4': { '1K':'864x1152', '2K':'1728x2304', '4K':'2448x3264' },
  '3:2': { '1K':'1536x1024', '2K':'2048x1360', '4K':'3504x2336' },
  '2:3': { '1K':'1024x1536', '2K':'1360x2048', '4K':'2336x3504' },
  '5:4': { '1K':'1120x896', '2K':'2240x1792', '4K':'3200x2560' },
  '4:5': { '1K':'896x1120', '2K':'1792x2240', '4K':'2560x3200' },
  '21:9': { '1K':'1456x624', '2K':'2912x1248', '4K':'3840x1648' },
  '9:21': { '1K':'624x1456', '2K':'1248x2912', '4K':'1648x3840' },
  '1:3': { '1K':'688x2048', '4K':'1280x3840' },
  '3:1': { '1K':'2048x688', '4K':'3840x1280' },
  '2:1': { '1K':'1536x768', '2K':'3072x1536', '4K':'3840x1920' },
  '1:2': { '1K':'768x1536', '2K':'1536x3072', '4K':'1920x3840' }
};
const GPT_IMAGE_2_SIZES = {
  '1:1':'1024x1024', '16:9':'1672x941', '9:16':'941x1672', '4:3':'1443x1090',
  '3:4':'1090x1443', '3:2':'1536x1024', '2:3':'1024x1536', '5:4':'1408x1120',
  '4:5':'1120x1408', '21:9':'1920x832', '9:21':'832x1920', '1:2':'896x1792', '2:1':'1792x896'
};
function resolveModelSize(model, size, clarity){
  const raw = normalizeSize(size);
  if(!raw || raw === 'auto') return 'auto';
  if(/^\d+x\d+$/.test(raw)) return raw;
  const m = String(model || '').toLowerCase();
  const q = String(clarity || '1K').toUpperCase();
  if(m === 'gpt-image-2-vip') return GPT_IMAGE_2_VIP_SIZES[raw]?.[q] || GPT_IMAGE_2_VIP_SIZES[raw]?.['1K'] || raw;
  if(m === 'gpt-image-2') return GPT_IMAGE_2_SIZES[raw] || raw;
  return raw;
}

function normalizeSize(v){ return String(v || 'auto').replace('×','x').replace(/\s+/g,'').toLowerCase(); }
function getSizeValue(){
  const sel = $('#size').value;
  if(sel === 'custom'){
    const w = Number($('#customWidth').value || 0);
    const h = Number($('#customHeight').value || 0);
    if(!w || !h) return 'auto';
    return `${Math.round(w)}x${Math.round(h)}`;
  }
  return sel || 'auto';
}
function applySizeToUI(sizeValue){
  const raw = normalizeSize(sizeValue);
  const options = $$('#size option').map(o => o.value);
  if(options.includes(raw)){
    $('#size').value = raw;
    $('#customWidth').value = '';
    $('#customHeight').value = '';
  }else{
    const m = raw.match(/^(\d{2,5})x(\d{2,5})$/);
    $('#size').value = m ? 'custom' : 'auto';
    $('#customWidth').value = m ? m[1] : '';
    $('#customHeight').value = m ? m[2] : '';
  }
  updateSizeHint();
}
function updateSizeHint(){
  const optimizer = $('#minimaxImageOptimizer');
  if(optimizer) optimizer.disabled = Boolean(mainImages.length || refImages.length) || getSizeValue() === 'auto';
  const model = $('#model')?.value || $('#modelPreset')?.value || 'gemini-3.1-flash-image-preview';
  applyFluxImageUiGuard(model);
  applyQwenImage3UiGuard(model);
  applySeedream5SingleImageUiGuard(model);
  applyDocumentedImageUiGuard(model);
  const v = getSizeValue();
  const clarity = $('#clarity')?.value || $('#claritySettings')?.value || '1K';
  const actual = resolveModelSize(model, v, clarity);
  $('#customSizeRow').classList.toggle('show', currentImagePlatform() !== 'flow2api' && $('#size').value === 'custom');
  if(currentImagePlatform() === 'flow2api'){
    const resolvedModel = `${normalizeFlow2ApiBaseModel(model)}-${v === '1:1' ? 'square' : v === '4:3' ? 'four-three' : v === '3:4' ? 'three-four' : v === '9:16' ? 'portrait' : 'landscape'}${String(clarity).toUpperCase() === '1K' ? '' : `-${String(clarity).toLowerCase()}`}`;
    $('#sizeHint').textContent = `Flow2API 提交模型：${resolvedModel}`;
    return;
  }
  if(isFluxKontextModel(model)){
    $('#sizeHint').textContent = `当前比例：${v}；Flux Kontext 固定约 1MP，不提交 resolution；最多 4 张参考图。`;
    return;
  }
  if(imageModelKey(model) === 'muse-image-ext'){
    $('#sizeHint').textContent = `Muse Image：${v === 'auto' ? '自动构图，不提交比例' : `aspect_ratio=${v}`}；自动尺寸 WebP，单次 1 张，参考图最多 9 张、合计 11MB。`;
    return;
  }
  if(imageModelKey(model) === 'hy-image-v3.5-preview'){
    $('#sizeHint').textContent = `HY Image 3.5：size=${actual}，resolution=${clarity}；单次 1 张，最多 5 张参考图；自定义宽高 256-8192px，总像素不超过 8294400。`;
    return;
  }
  if(isSeedream55Model(model)){
    const sizeIsTier = ['1K','1.5K','2K'].includes(String(v).toUpperCase());
    const sizeIsPixel = /^\d+x\d+$/i.test(v);
    const resolutionText = sizeIsTier || sizeIsPixel ? '不提交 resolution' : `resolution=${clarity}`;
    $('#sizeHint').textContent = `Seedream 5.5：size=${actual}，${resolutionText}；支持透明 PNG、1 张输出、最多 10 张参考图；自定义尺寸 921600-4624220 像素，比例 1:16-16:1。`;
    return;
  }
  if(isFlux2Model(model)){
    $('#sizeHint').textContent = `当前比例：${v}；Flux 2.0 提交参数 size=${actual}，resolution=${clarity}；最多 8 张参考图。`;
    return;
  }
  if(isMaiImageModel(model)){
    const version = imageModelKey(model).startsWith('mai-image-2.7') ? '2.7' : '2.6';
    $('#sizeHint').textContent = mainImages.length || refImages.length
      ? 'MAI-Image-' + version + '：最多 5 张参考图；图生图尺寸由模型决定。'
      : 'MAI-Image-' + version + '：1K/2K；自定义宽高至少 768px，总像素不超过 ' + (version === '2.7' ? '4194304' : '2359296') + '。';
    return;
  }
  if(imageModelKey(model) === 'kling-v4-long-image'){
    $('#sizeHint').textContent = $('#klingLongSkill')?.value === 'ecommerce'
      ? '长图 · 1 至 3 张商品图 · PNG'
      : '长图 · 参考图可选，顺序为主体、风格 · PNG';
    return;
  }
  if(['flux-3-image','flux-3-image-klein'].includes(imageModelKey(model))){
    $('#sizeHint').textContent = `FLUX 3 Image：aspect_ratio=${v}，resolution=${clarity}；最多 10 张参考图，不支持自定义像素尺寸。`;
    return;
  }
  if(isLtx23TextImageModel(model)){
    $('#sizeHint').textContent = 'LTX 2.3 Text Image 仅支持文生图，固定输出 1 张；尺寸与清晰度由模型自动决定。';
    return;
  }
  let supportNote = '';
  if(isNanoBanana21Model(model)) supportNote = imageModelKey(model).endsWith('-ext')
    ? '（Ext 单次 1 张；14 种比例均支持 1K/2K/4K；参考图单张 20MB、总量 50MB）'
    : '（官方版支持 1-4 张输出；参考图单张 20MB；按实际 Token 用量结算）';
  if(isNanoBananaLiteModel(model)) supportNote = '（Nano Banana Lite 固定 1K，最多 14 张参考图、1-4 张输出）';
  else if(isQwenImage2Model(model)) supportNote = '（Qwen Image 2.0 / Pro 支持 1K/2K、1-6 张输出）';
  else if(isQwenImage3Model(model)) supportNote = '（Qwen Image 3.0 支持 1-3 张参考图、1K/2K、1-6 张输出；自定义尺寸为 512-2048px，比例 1:8-8:1）';
  else if(isSeedream5ProModel(model)) supportNote = '（Seedream-5.0-Pro 支持 1K/1.5K/2K 与精确像素尺寸，最多 10 张参考图）';
  else if(imageModelKey(model) === 'seedream-5-0-flash') supportNote = '（Seedream-5.0-Flash 支持 1K/1.5K/2K，单次输出 1 张，最多 10 张参考图；自定义像素总量 921600-4624220，比例 1:16-16:1）';
  else if(isZImageTurboModel(model)) supportNote = '（Z-Image-Turbo 仅支持文生图、1K/2K，固定 1 张输出）';
  else if(isWan27ImageModel(model)) supportNote = `（Wan2.7 Image 最多 9 张参考图；${imageModelKey(model) === 'wan2.7-image-pro' ? 'Pro 文生图可选 4K' : '标准版最高 2K'}）`;
  else if(String(model||'').startsWith('imagen-4.0')) supportNote = '（Imagen-4.0 仅支持文生图，比例限 1:1 / 4:3 / 3:4 / 16:9 / 9:16）';
  else if(isGrokImagine2ExtModel(model)) supportNote = '（Grok Imagine 2.0 Ext 仅支持文生图，固定质量模式，不提交 resolution）';
  else if(isGrokAspectRatioImageModel(model)) supportNote = '（Grok Imagine Image 使用 aspect_ratio 参数，支持 1K/2K 与参考图编辑）';
  else if(imageModelKey(model).includes('grok-imagine')) supportNote = '（Grok Imagine 1.5 最多 1 张参考图，不提交 resolution）';
  const sizeParam = isGrokAspectRatioImageModel(model) ? 'aspect_ratio' : 'size';
  const resolutionText = isGrokImagine2ExtModel(model) || String(model || '').startsWith('imagen-4.0') ? '不提交 resolution' : `resolution=${clarity}`;
  $('#sizeHint').textContent = `当前比例：${v}；APIMart 提交参数 ${sizeParam}=${actual}，${resolutionText}${supportNote}`;
}

function updateLanDisplay(c = {}){
  const port = c.port || Number($('#servicePort')?.value || 7868);
  const localUrl = c.local_url || `http://127.0.0.1:${port}`;
  const lanUrl = c.lan_url || `http://${c.local_ip || '本机IP'}:${port}`;
  if($('#servicePort')) $('#servicePort').value = port;
  if($('#localUrl')) $('#localUrl').textContent = localUrl;
  if($('#lanUrl')) $('#lanUrl').textContent = lanUrl;
  const lanLabel = c.lan_enabled ? `局域网：${lanUrl}` : '局域网：未开启';
  $('#lanState').textContent = lanLabel;
  $('#lanState').title = lanLabel;
  $('#lanState').setAttribute('aria-label', lanLabel);
}

function syncSelectDisplayTitle(select){
  if(!select) return;
  const label = select.selectedOptions?.[0]?.textContent?.trim() || String(select.value || '').trim();
  select.title = label;
}


function syncToolConfigFromHome(){
  if($('#toolEndpoint')) $('#toolEndpoint').value = $('#apiEndpoint')?.value || 'https://api.apimart.ai';
  if($('#toolApiKey')) $('#toolApiKey').value = $('#apiKey')?.value || '';
  if($('#toolTargetApiKey') && !$('#toolTargetApiKey').value) $('#toolTargetApiKey').value = $('#apiKey')?.value || '';
  if($('#toolModel')) $('#toolModel').value = $('#model')?.value || 'gemini-3.1-flash-image-preview';
}

function readToolJson(){
  const raw = ($('#toolJson')?.value || '').trim();
  if(!raw) return {};
  try{ return JSON.parse(raw); }
  catch(e){ throw new Error('请求体 JSON 格式错误：' + e.message); }
}

function renderChatModelPresetOptions(filterKeyword = ''){
  const sel = $('#chatModelPreset');
  if(!sel) return;
  const current = $('#chatModel')?.value || sel.value || 'gpt-5';
  const q = String(filterKeyword || '').trim().toLowerCase();
  let models = Array.isArray(chatModelCatalog) ? [...chatModelCatalog] : [];
  if(q){
    models = models.filter(m => {
      const id = String(m.id || '').toLowerCase();
      const name = String(m.name || '').toLowerCase();
      return id.includes(q) || name.includes(q);
    });
  }
  if(!models.length) models = Array.isArray(chatModelCatalog) ? [...chatModelCatalog] : [];
  sel.innerHTML = models.map(m=>`<option value="${escapeHtml(m.id || m.name)}">${escapeHtml(m.name || m.id)}</option>`).join('') + '<option value="custom">自定义模型...</option>';
  applyChatModelToUI(current);
}
async function loadChatModels(){
  const sel = $('#chatModelPreset');
  if(!sel) return;
  try{
    const ret = await api('/api/chat_models');
    const models = Array.isArray(ret.models) ? ret.models : [];
    if(models.length){
      chatModelCatalog = models;
      renderChatModelPresetOptions($('#chatModelSearch')?.value || '');
      if(ret.refreshing && !loadChatModels._refreshTimer){
        loadChatModels._refreshTimer = setTimeout(()=>{
          loadChatModels._refreshTimer = null;
          loadChatModels();
        }, 2200);
      }
      return;
    }
  }catch(e){
    console.warn('加载聊天模型失败，使用内置模型列表', e);
  }
  renderChatModelPresetOptions($('#chatModelSearch')?.value || '');
}
function normalizeChatNumber(v, fallback = ''){
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function collectChatOptions(){
  const model = $('#chatModel')?.value || 'gpt-5.5';
  const isGPTLike = /^(gpt-|o\d|chatgpt-)/i.test(model);
  const opts = {
    max_tokens: normalizeChatNumber($('#chatMaxTokens')?.value, ''),
    temperature: normalizeChatNumber($('#chatTemperature')?.value, ''),
    top_p: normalizeChatNumber($('#chatTopP')?.value, ''),
    presence_penalty: normalizeChatNumber($('#chatPresencePenalty')?.value, ''),
    frequency_penalty: normalizeChatNumber($('#chatFrequencyPenalty')?.value, '')
  };
  const topK = normalizeChatNumber($('#chatTopK')?.value, '');
  if(topK !== '' && !isGPTLike) opts.top_k = topK;
  return Object.fromEntries(Object.entries(opts).filter(([,v]) => v !== '' && v !== null && typeof v !== 'undefined'));
}
function loadChatConfig(serverConfig = {}){
  let local = {};
  try{ local = JSON.parse(localStorage.getItem(CHAT_CONFIG_KEY) || '{}'); }catch(e){}
  const oldModel = String(local.model || '');
  const m = oldModel || serverConfig.chat_model || 'gpt-5.5';
  applyChatModelToUI(m);
  loadChatModels();
  if($('#chatSystemPrompt')) $('#chatSystemPrompt').value = local.system_prompt || '';
  if($('#chatStream')) $('#chatStream').checked = true;
  if($('#chatMaxTokens')) $('#chatMaxTokens').value = local.max_tokens || 12000;
  if($('#chatTemperature')) $('#chatTemperature').value = typeof local.temperature !== 'undefined' ? local.temperature : 1;
  if($('#chatTopP')) $('#chatTopP').value = typeof local.top_p !== 'undefined' ? local.top_p : 1;
  if($('#chatTopK')) $('#chatTopK').value = typeof local.top_k !== 'undefined' ? local.top_k : 50;
  if($('#chatPresencePenalty')) $('#chatPresencePenalty').value = typeof local.presence_penalty !== 'undefined' ? local.presence_penalty : 0;
  if($('#chatFrequencyPenalty')) $('#chatFrequencyPenalty').value = typeof local.frequency_penalty !== 'undefined' ? local.frequency_penalty : 0;
  loadChatConversations();
  renderChatList();
  renderChat();
}
function saveChatConfig(){
  const opts = collectChatOptions();
  const cfg = {
    model: $('#chatModel')?.value || 'gpt-5.5',
    system_prompt: $('#chatSystemPrompt')?.value || '',
    stream: true,
    max_tokens: opts.max_tokens || '',
    temperature: opts.temperature,
    top_p: opts.top_p,
    top_k: normalizeChatNumber($('#chatTopK')?.value, 50),
    presence_penalty: opts.presence_penalty,
    frequency_penalty: opts.frequency_penalty
  };
  localStorage.setItem(CHAT_CONFIG_KEY, JSON.stringify(cfg));
  toast('聊天模型、Stream 与参数已保存到本设备');
}
function applyChatModelToUI(model){
  if(!$('#chatModelPreset') || !$('#chatModel')) return;
  const v = model || 'gpt-5';
  const opts = $$('#chatModelPreset option').map(o=>o.value);
  if(opts.includes(v) && v !== 'custom'){
    $('#chatModelPreset').value = v;
    $('#chatModel').value = v;
    $('#chatModel').classList.remove('show');
  }else{
    $('#chatModelPreset').value = 'custom';
    $('#chatModel').value = v;
    $('#chatModel').classList.add('show');
  }
}
function updateChatModelFromPreset(){
  const v = $('#chatModelPreset')?.value || 'gpt-5';
  if(v === 'custom'){ $('#chatModel')?.classList.add('show'); $('#chatModel')?.focus(); }
  else { $('#chatModel').value = v; $('#chatModel').classList.remove('show'); }
}
function handleChatModelSearchInput(){
  renderChatModelPresetOptions($('#chatModelSearch')?.value || '');
}
function syncChatConfigFromHome(){
  // AI聊天共用首页 APIMart API 地址与 API Key。
  if($('#chatApiHint')) $('#chatApiHint').textContent = `使用设置中心 API：${$('#apiEndpoint')?.value || 'https://api.apimart.ai'} · /v1/chat/completions`;
}
function pruneChatConversations(list){
  return (Array.isArray(list) ? list : [])
    .filter(c => c && typeof c === 'object' && String(c.id || '').trim())
    .map(c => ({...c, messages:Array.isArray(c.messages) ? c.messages : []}))
    .sort((a,b)=>Number(b.updated_at || b.created_at || 0) - Number(a.updated_at || a.created_at || 0));
}
function loadChatConversations(){
  try{ chatConversations = JSON.parse(localStorage.getItem(CHAT_HISTORY_KEY) || '[]'); }catch(e){ chatConversations = []; }
  chatConversations = pruneChatConversations(chatConversations);
  if(!chatConversations.length) createNewChat(false, false);
  if(!currentChatId || !chatConversations.some(c=>c.id===currentChatId)) currentChatId = chatConversations[0]?.id || '';
  hydrateChatHistoryFromOutput().catch(e=>console.warn('读取永久聊天记录失败，继续使用本机缓存', e));
}
function mergeChatConversationLists(localList=[], remoteList=[]){
  const merged = new Map();
  [...remoteList, ...localList].forEach(c=>{
    if(!c?.id) return;
    const old = merged.get(c.id);
    if(!old || Number(c.updated_at || c.created_at || 0) >= Number(old.updated_at || old.created_at || 0)) merged.set(c.id, c);
  });
  let rows = pruneChatConversations([...merged.values()]);
  if(rows.length > 1) rows = rows.filter(c => (c.messages || []).length || c.title !== '新聊天');
  return rows;
}
async function hydrateChatHistoryFromOutput(){
  const localRows = pruneChatConversations(chatConversations);
  const ret = await api('/api/chat_history');
  const remoteRows = pruneChatConversations(ret?.conversations || []);
  chatConversations = mergeChatConversationLists(localRows, remoteRows);
  if(!chatConversations.length) createNewChat(false, false);
  const preferred = String(ret?.current_chat_id || currentChatId || '');
  currentChatId = chatConversations.some(c=>c.id===preferred) ? preferred : (chatConversations[0]?.id || '');
  chatHistoryHydrated = true;
  persistChatHistory({immediate:true});
  renderChatList();
  renderChat();
}
async function flushChatHistorySync(){
  if(!chatHistoryHydrated){ chatHistorySyncQueued = true; return; }
  if(chatHistorySyncing){ chatHistorySyncQueued = true; return; }
  chatHistorySyncing = true;
  chatHistorySyncQueued = false;
  const payload = { current_chat_id:currentChatId, conversations:chatConversations };
  try{
    await api('/api/chat_history', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
  }catch(e){
    console.warn('聊天记录永久保存失败，已保留本机缓存', e);
  }finally{
    chatHistorySyncing = false;
    if(chatHistorySyncQueued){ chatHistorySyncQueued = false; queueChatHistorySync(500); }
  }
}
function queueChatHistorySync(delay=450){
  if(!chatHistoryHydrated){ chatHistorySyncQueued = true; return; }
  clearTimeout(chatHistorySyncTimer);
  chatHistorySyncTimer = window.setTimeout(()=>{ chatHistorySyncTimer = 0; flushChatHistorySync(); }, Math.max(0, Number(delay || 0)));
}
function persistChatHistory(opts={}){
  chatConversations = pruneChatConversations(chatConversations);
  try{ localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(chatConversations)); }catch(e){
    // 浏览器本地只作为快速启动缓存；完整记录始终写入输出目录。
    const compact = chatConversations.slice(0,20).map(c=>({...c, messages:(c.messages||[]).slice(-50).map(m=>({role:m.role,text:m.text,thinkSeconds:m.thinkSeconds,created_at:m.created_at}))}));
    try{ localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(compact)); }catch(_e){}
  }
  queueChatHistorySync(opts.immediate ? 0 : 450);
}
function getCurrentChat(){
  let c = chatConversations.find(x=>x.id===currentChatId);
  if(!c){ c = createNewChat(false); }
  chatMessages = c.messages || [];
  return c;
}
function chatTitleFromText(text){
  const t = (text || '').replace(/\s+/g,' ').trim();
  return t ? t.slice(0, 24) : '新聊天';
}
function createNewChat(render = true, persist = true){
  const now = Date.now();
  const c = {id:'chat-' + Math.random().toString(36).slice(2) + now.toString(36), title:'新聊天', created_at:now, updated_at:now, messages:[]};
  chatConversations.unshift(c);
  currentChatId = c.id;
  chatImages = [];
  chatMessages = c.messages;
  if(persist) persistChatHistory();
  if(render){ renderChatList(); renderChat(); }
  return c;
}
function switchChat(id){
  currentChatId = id;
  chatImages = [];
  getCurrentChat();
  renderChatList();
  renderChat();
}
function renderChatList(){
  const box = $('#chatList');
  if(!box) return;
  chatConversations = pruneChatConversations(chatConversations);
  if(!chatConversations.length) createNewChat(false);
  box.innerHTML = chatConversations.map(c=>{
    const active = c.id === currentChatId ? ' active' : '';
    const count = (c.messages || []).length;
    const time = new Date(Number(c.updated_at || c.created_at || Date.now())).toLocaleString();
    const model = c.model || $('#chatModel')?.value || 'gpt-5';
    return `<div class="chat-list-item${active}" data-id="${c.id}"><div class="chat-list-main"><div class="chat-list-title">${escapeHtml(c.title || '新聊天')}</div><div class="chat-list-meta">${count} 条 · ${escapeHtml(time)} · ${escapeHtml(model)}</div></div><button class="chat-delete-btn" data-id="${c.id}" title="删除聊天">×</button></div>`;
  }).join('');
  $$('#chatList .chat-list-main').forEach(el=>el.addEventListener('click',()=>switchChat(el.closest('.chat-list-item').dataset.id)));
  $$('#chatList .chat-delete-btn').forEach(btn=>btn.addEventListener('click',e=>{ e.stopPropagation(); deleteChatConversation(btn.dataset.id); }));
}
function deleteChatConversation(id){
  const c = chatConversations.find(x=>x.id===id);
  if(!c) return;
  if(!confirm(`确定删除聊天“${c.title || '新聊天'}”？
删除后会同时清除本地聊天消息和附件缓存。`)) return;
  chatConversations = chatConversations.filter(x=>x.id !== id);
  if(currentChatId === id){ currentChatId = chatConversations[0]?.id || ''; chatImages = []; }
  if(!chatConversations.length) createNewChat(false);
  persistChatHistory();
  renderChatList();
  renderChat();
  toast('聊天已删除');
}

function renderChat(){
  const box = $('#chatMessages');
  if(!box) return;
  const c = getCurrentChat();
  if($('#currentChatTitle')) $('#currentChatTitle').textContent = c.title || '聊天窗口';
  if(!chatMessages.length){
    box.innerHTML = '<div class="chat-empty">暂无聊天记录。输入问题或添加附件后点击发送。</div>';
  }else{
    box.innerHTML = chatMessages.map(m=>{
      const time = m.created_at ? new Date(Number(m.created_at)).toLocaleTimeString() : '';
      const think = m.thinkSeconds ? `<div class="chat-meta-small">${m.role === 'user' ? '本次思考用时' : '思考用时'}：${Number(m.thinkSeconds).toFixed(1)} 秒</div>` : '';
      const atts = Array.isArray(m.attachments) ? m.attachments : [];
      const attachHtml = (!chatContextFullscreen && atts.length) ? `<div class="chat-msg-files">${atts.map(a=>{
        if(String(a.type||'').startsWith('image/') && a.data){ return `<div class="chat-msg-file image"><img loading="lazy" src="${a.data}" data-preview="${a.data}"><span>${escapeHtml(a.name||'图片')}</span></div>`; }
        return `<div class="chat-msg-file"><b>${fileIcon(a)}</b><span>${escapeHtml(a.name||'文件')} · ${prettyBytes(a.size)}</span></div>`;
      }).join('')}</div>` : '';
      return `<div class="chat-msg ${m.role}"><div class="chat-role">${m.role === 'user' ? '你' : 'AI'}</div><div class="chat-bubble"><div class="chat-message-text">${escapeHtml(m.text || '').replace(/\n/g,'<br>')}</div>${attachHtml}${think}<div class="chat-time">${escapeHtml(time)}</div></div></div>`;
    }).join('');
    $$('#chatMessages img[data-preview]').forEach(img=>img.addEventListener('click',()=>showPreview(img.dataset.preview)));
  }
  box.scrollTop = box.scrollHeight;
  renderChatAttachments();
}
function updateStreamingChatMessage(message){
  const box = $('#chatMessages');
  const row = box?.querySelector('.chat-msg.assistant:last-of-type');
  const text = row?.querySelector('.chat-message-text');
  if(!row || !text){ renderChat(); return; }
  text.innerHTML = escapeHtml(message?.text || '').replace(/\n/g,'<br>');
  const time = row.querySelector('.chat-time');
  if(time) time.textContent = new Date(Number(message?.created_at || Date.now())).toLocaleTimeString();
  box.scrollTop = box.scrollHeight;
}
function renderChatAttachments(){
  const box = $('#chatAttachments');
  if(!box) return;
  box.innerHTML = chatImages.map((it,i)=>{
    const isImg = String(it.type || '').startsWith('image/');
    const preview = isImg ? `<img class="chat-file-thumb" loading="lazy" src="${it.data}" data-preview="${it.data}">` : `<div class="chat-file-icon">${fileIcon(it)}</div>`;
    return `<div class="chat-file-card">${preview}<div class="chat-file-info"><b>${escapeHtml(it.name||'文件')}</b><span>${escapeHtml(it.type||'未知类型')} · ${prettyBytes(it.size)}</span></div><button class="thumb-del" data-i="${i}">×</button></div>`;
  }).join('');
  $$('#chatAttachments [data-preview]').forEach(img=>img.addEventListener('click',()=>showPreview(img.dataset.preview)));
  $$('#chatAttachments .thumb-del').forEach(btn=>btn.addEventListener('click',e=>{ e.stopPropagation(); chatImages.splice(Number(btn.dataset.i),1); renderChatAttachments(); }));
}
async function addChatImages(files){
  const list = [...files].filter(Boolean);
  const arr = [];
  for(const f of list){
    const item = await fileToData(f);
    if(isTextLike(f)) item.textContent = await fileToText(f);
    arr.push(item);
  }
  chatImages.push(...arr);
  renderChatAttachments();
}
function buildChatApiMessages(userText, historyMessages){
  const system = ($('#chatSystemPrompt')?.value || '').trim();
  const messages = [];
  if(system) messages.push({role:'system', content:system});
  // 只带最近几轮有效上下文；过滤旧版 bug 产生的 raw JSON / 请求失败文本，避免再次传给 /v1/chat/completions。
  (historyMessages || []).slice(-10).forEach(m=>{
    const text = String(m.text || '').trim();
    if(!text) return;
    if(/^请求失败[:：]/.test(text)) return;
    if(/^\{\s*"raw"\s*:/i.test(text) || /^\[\s*\{\s*"raw"\s*:/i.test(text)) return;
    if(text.length > 6000) return;
    const role = (m.role === 'assistant' || m.role === 'user' || m.role === 'system') ? m.role : 'user';
    messages.push({role, content:text});
  });
  if(chatImages.length){
    const content = [{type:'input_text', text:userText}];
    chatImages.forEach(file=>{
      if(String(file.type||'').startsWith('image/')){
        content.push({type:'input_image', image_url:file.data});
      }else{
        const textPreview = file.textContent ? `\n内容预览：\n${file.textContent}` : '\n说明：该文件已作为附件上传；如果模型不支持非图片二进制文件，请根据文件名和用户描述进行回答。';
        const info = `\n\n[附件文件] ${file.name || '未命名'}\n类型：${file.type || 'unknown'}\n大小：${prettyBytes(file.size)}${textPreview}`;
        content.push({type:'text', text:info});
      }
    });
    messages.push({role:'user', content});
  }else{
    messages.push({role:'user', content:userText});
  }
  return messages;
}
function startThinkingTimer(){
  stopThinkingTimer('');
  chatThinkingStart = performance.now();
  const badge = $('#chatThinkingBadge');
  if(!badge) return;
  badge.textContent = '思考中 0.0s';
  badge.classList.add('show');
  chatThinkingTimer = setInterval(()=>{
    const sec = (performance.now() - chatThinkingStart) / 1000;
    badge.textContent = `思考中 ${sec.toFixed(1)}s`;
  }, 100);
}
function stopThinkingTimer(finalText){
  if(chatThinkingTimer){ clearInterval(chatThinkingTimer); chatThinkingTimer = null; }
  const badge = $('#chatThinkingBadge');
  if(badge){ badge.textContent = finalText || ''; badge.classList.toggle('show', !!finalText); }
}

async function streamChatCompletionRequest(payload, onEvent){
  const res = await fetch('/api/chat_completions_stream', {
    method:'POST',
    headers:{'Content-Type':'application/json','X-Client-Id':getClientId(),'X-Public-Access':getPublicAccess()},
    body:JSON.stringify(payload)
  });
  if(!res.ok){
    let msg = await res.text();
    try{ msg = JSON.parse(msg).error || msg; }catch(e){}
    throw new Error(msg || 'Stream 请求失败');
  }
  const reader = res.body?.getReader();
  if(!reader) throw new Error('当前环境不支持 Stream 读取');
  const decoder = new TextDecoder('utf-8');
  let buf = '';
  let content = '';
  let finalElapsed = 0;
  let errorText = '';
  let completed = false;
  const handleLine = (line) => {
    const m = String(line || '').match(/^\s*data:\s*(.*)\s*$/);
    if(!m) return;
    const raw = m[1].trim();
    if(!raw || raw === '[DONE]') return;
    let ev;
    try{ ev = JSON.parse(raw); }catch(e){ return; }
    if(!ev || typeof ev !== 'object') return;
    if(ev.error){ errorText = ev.error; return; }
    if(ev.delta){
      content += ev.delta;
      onEvent && onEvent({delta:ev.delta, content, elapsed:Number(ev.elapsed || 0)});
    }
    if(ev.elapsed) finalElapsed = Number(ev.elapsed || finalElapsed);
    if(ev.done){
      completed = true;
      if(typeof ev.content === 'string' && ev.content) content = ev.content;
      onEvent && onEvent({done:true, content, elapsed:Number(ev.elapsed || finalElapsed || 0)});
    }
  };
  try{
    while(true){
      const {value, done} = await reader.read();
      if(done) break;
      buf += decoder.decode(value, {stream:true});
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for(const line of lines) handleLine(line);
      if(errorText) break;
    }
    buf += decoder.decode();
    if(buf) handleLine(buf);
    if(errorText) throw new Error(errorText);
    if(!completed) throw new Error('回复连接已中断，已保留收到的文字，请重试');
    if(!content.trim()) throw new Error('模型没有返回可用的文字内容');
    return {content, elapsed:finalElapsed};
  }finally{
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

async function sendChat(){
  const input = $('#chatInput');
  const text = (input?.value || '').trim();
  if(!text && !chatImages.length) return toast('请输入问题或添加附件');
  const c = getCurrentChat();
  const history = (c.messages || []).slice();
  const sendBtn = $('#sendChatBtn');
  if(sendBtn){ sendBtn.disabled = true; sendBtn.classList.add('sending'); sendBtn.setAttribute('aria-label','发送中'); }
  const userText = text || '请分析这些附件';
  const attachments = chatImages.map(f=>({name:f.name,type:f.type,size:f.size,data:String(f.type||'').startsWith('image/')?f.data:''}));
  const imageCount = chatImages.length;
  const payloadMessages = buildChatApiMessages(userText, history);
  const now = Date.now();
  const userMessage = {role:'user', text:userText, imageCount, attachments, created_at:now};
  c.messages.push(userMessage);
  if(c.title === '新聊天') c.title = chatTitleFromText(userText);
  c.updated_at = now;
  chatMessages = c.messages;
  input.value = '';
  renderChatList();
  renderChat();
  startThinkingTimer();
  const started = performance.now();
  try{
    const payload = {
      api_endpoint: $('#apiEndpoint')?.value || 'https://api.apimart.ai',
      api_key: $('#apiKey')?.value || '',
      model: $('#chatModel')?.value || 'gpt-5.5',
      messages: payloadMessages,
      attachments: chatImages,
      stream: true,
      options: collectChatOptions()
    };
    const shouldStream = !!payload.stream;
    if(shouldStream){
      const assistantMessage = {role:'assistant', text:'', streaming:true, created_at:Date.now()};
      c.messages.push(assistantMessage);
      chatMessages = c.messages;
      renderChat();
      let lastPaint = 0;
      const ret = await streamChatCompletionRequest(payload, (ev = {}) => {
        const elapsed = Number(ev.elapsed || ((performance.now() - started) / 1000));
        userMessage.thinkSeconds = elapsed;
        if(typeof ev.content === 'string') assistantMessage.text = ev.content;
        if(ev.delta && !ev.content) assistantMessage.text += ev.delta;
        c.updated_at = Date.now();
        const nowMs = performance.now();
        if(ev.done || nowMs - lastPaint > 120){
          lastPaint = nowMs;
          chatMessages = c.messages;
          updateStreamingChatMessage(assistantMessage);
          updateThinkingBadge(`Stream 输出中 ${elapsed.toFixed(1)}s`);
        }
      });
      const thinkSeconds = (performance.now() - started) / 1000;
      userMessage.thinkSeconds = thinkSeconds;
      assistantMessage.streaming = false;
      assistantMessage.text = assistantMessage.text || ret.content || 'Stream 已结束，但没有解析到文本回复。请查看实时日志。';
      c.updated_at = Date.now();
      chatImages = [];
      chatMessages = c.messages;
      persistChatHistory();
      renderChatList();
      renderChat();
      stopThinkingTimer(`消耗时长 ${thinkSeconds.toFixed(1)}s`);
      setTimeout(()=>stopThinkingTimer(''), 2600);
    }else{
      const ret = await api('/api/chat_completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const thinkSeconds = (performance.now() - started) / 1000;
      const reply = ret.content || ret?.response?.content || '接口已返回，但没有解析到文本回复。请查看实时日志。';
      userMessage.thinkSeconds = thinkSeconds;
      c.messages.push({role:'assistant', text:reply, created_at:Date.now()});
      c.updated_at = Date.now();
      chatImages = [];
      chatMessages = c.messages;
      persistChatHistory();
      renderChatList();
      renderChat();
      stopThinkingTimer(`消耗时长 ${thinkSeconds.toFixed(1)}s`);
      setTimeout(()=>stopThinkingTimer(''), 2600);
    }
  }catch(e){
    const thinkSeconds = (performance.now() - started) / 1000;
    userMessage.thinkSeconds = thinkSeconds;
    c.messages.push({role:'assistant', text:'请求失败：' + (e.message || e), created_at:Date.now()});
    c.updated_at = Date.now();
    chatMessages = c.messages;
    persistChatHistory();
    renderChatList();
    renderChat();
    stopThinkingTimer('请求失败');
    setTimeout(()=>stopThinkingTimer(''), 2600);
  }finally{
    if(sendBtn){ sendBtn.disabled = false; sendBtn.classList.remove('sending'); sendBtn.setAttribute('aria-label','发送'); }
  }
}
function readAgentConfig(){
  try{
    const raw = JSON.parse(localStorage.getItem(AGENT_CONFIG_KEY) || '{}') || {};
    const savedPrompt = String(raw.system_prompt || '').trim();
    const legacyPrompt = /不要声称已经执行|目前无法直接替你|只能提供建议/i.test(savedPrompt);
    return {
      model: String(raw.model || '').trim(),
      image_model: String(raw.image_model || '').trim(),
      video_model: String(raw.video_model || '').trim(),
      system_prompt: legacyPrompt ? AGENT_DEFAULT_SYSTEM_PROMPT : (savedPrompt || AGENT_DEFAULT_SYSTEM_PROMPT)
    };
  }catch(e){ return {model:'',image_model:'',video_model:'',system_prompt:AGENT_DEFAULT_SYSTEM_PROMPT}; }
}
function saveAgentConfig(){
  agentConfig = {
    model: String($('#agentModelPreset')?.value || agentConfig.model || $('#chatModel')?.value || 'gpt-5.5').trim(),
    image_model: String($('#agentImageModelPreset')?.value || agentConfig.image_model || '').trim(),
    video_model: String($('#agentVideoModelPreset')?.value || agentConfig.video_model || '').trim(),
    system_prompt: String(agentConfig.system_prompt || '').trim()
  };
  localStorage.setItem(AGENT_CONFIG_KEY, JSON.stringify(agentConfig));
}
function renderAgentModelOptions(){
  const select = $('#agentModelPreset');
  if(!select) return;
  const models = Array.isArray(chatModelCatalog) ? chatModelCatalog : [];
  const current = agentConfig.model || $('#chatModel')?.value || 'gpt-5.5';
  const rows = models.length ? models : [{id:current,name:current}];
  const options = rows.map(model=>`<option value="${escapeHtml(model.id || model.name || '')}">${escapeHtml(model.name || model.id || '')}</option>`);
  if(!rows.some(model=>String(model.id || model.name || '') === current)) options.unshift(`<option value="${escapeHtml(current)}">${escapeHtml(current)}（当前）</option>`);
  select.innerHTML = options.join('');
  select.value = current;
}
const AGENT_IMAGE_MODEL_PLACEHOLDERS = new Set([
  '', '自由选择', 'agent 自由选择', 'agent自由选择', 'auto', 'automatic', 'default'
]);
function isAgentImageModelPlaceholder(value=''){
  return AGENT_IMAGE_MODEL_PLACEHOLDERS.has(String(value || '').trim().toLowerCase());
}
function isApimartImageModel(value=''){
  const model = String(value || '').trim().toLowerCase();
  return !!model && APIMART_MODEL_OPTIONS.some(([id]) => String(id).toLowerCase() === model);
}
function agentSelectedImageModel(){
  const model = String($('#agentImageModelPreset')?.value || agentConfig.image_model || '').trim();
  return isAgentImageModelPlaceholder(model) ? '' : model;
}
function resolveAgentImageModel(requestedModel=''){
  const selected = agentSelectedImageModel();
  const requested = String(requestedModel || '').trim();
  if(selected && !isAgentImageModelPlaceholder(selected)) return selected;
  if(requested && !isAgentImageModelPlaceholder(requested)) return requested;
  const homepageModel = String($('#model')?.value || $('#modelPreset')?.value || '').trim();
  return isApimartImageModel(homepageModel) ? homepageModel : 'gpt-image-2';
}
function agentSelectedVideoModel(){
  const model = String($('#agentVideoModelPreset')?.value || agentConfig.video_model || '').trim();
  return APIMART_VIDEO_MODEL_RULES_UI[model.toLowerCase()]?.catalogRemoved ? '' : model;
}
function setAgentSelectValue(select, value){
  if(!select) return;
  const next = String(value || '').trim();
  select.value = [...select.options].some(option => option.value === next) ? next : '';
}
function agentVideoModelOptionsHtml(){
  const grouped = new Set();
  const groups = APIMART_VIDEO_MODEL_GROUPS_UI.map(([label, models])=>{
    const options = models.map(model=>{
      const rule = APIMART_VIDEO_MODEL_RULES_UI[String(model).toLowerCase()];
      if(!rule) return '';
      grouped.add(String(model).toLowerCase());
      return `<option value="${escapeHtml(model)}">${escapeHtml(rule.label || model)}</option>`;
    }).join('');
    return options ? `<optgroup label="${escapeHtml(label)}">${options}</optgroup>` : '';
  }).join('');
  const remaining = Object.entries(APIMART_VIDEO_MODEL_RULES_UI)
    .filter(([model, rule])=>!rule.catalogRemoved && !grouped.has(String(model).toLowerCase()))
    .map(([model, rule])=>`<option value="${escapeHtml(model)}">${escapeHtml(rule.label || model)}</option>`)
    .join('');
  return groups + (remaining ? `<optgroup label="其他 APIMart 视频模型">${remaining}</optgroup>` : '');
}
function renderAgentGenerationModelOptions(){
  const imageSelect = $('#agentImageModelPreset');
  const videoSelect = $('#agentVideoModelPreset');
  if(imageSelect){
    imageSelect.innerHTML = '<option value="">Agent 自由选择</option>' + APIMART_MODEL_OPTIONS.map(([model, label])=>`<option value="${escapeHtml(model)}">${escapeHtml(label)}</option>`).join('');
    setAgentSelectValue(imageSelect, agentConfig.image_model);
  }
  if(videoSelect){
    videoSelect.innerHTML = '<option value="">Agent 自由选择</option>' + agentVideoModelOptionsHtml();
    setAgentSelectValue(videoSelect, agentConfig.video_model);
  }
}
function agentApimartCredentials(){
  const saved = loadClientConfig('apimart');
  const currentEndpoint = String($('#apiEndpoint')?.value || '').trim();
  const runtimeKey = (typeof runtimeConfigSnapshot !== 'undefined' && runtimeConfigSnapshot) ? String(runtimeConfigSnapshot.api_key || '').trim() : '';
  const currentKey = currentImagePlatform() === 'apimart' ? String($('#apiKey')?.value || '').trim() : '';
  const apiKey = String(saved.api_key || currentKey || runtimeKey || '').trim();
  const apiEndpoint = String(saved.api_endpoint || (isApimartEndpoint(currentEndpoint) ? currentEndpoint : '') || 'https://api.apimart.ai').trim();
  return {api_endpoint:apiEndpoint, api_key:apiKey};
}
function updateAgentApiStatus(){
  const status = $('#agentApiStatus');
  if(!status) return;
  const credentials = agentApimartCredentials();
  const ready = !!credentials.api_key;
  status.textContent = ready ? 'APIMart API Key：已配置' : 'APIMart API Key：未填写';
  status.classList.toggle('ready', ready);
  status.classList.toggle('missing', !ready);
}
function agentImageMediaUrl(row = {}){
  const raw = String(row.full_url || row.original_url || row.url || row.local_url || row.remote_url || '').trim();
  return raw ? withPublicAccess(raw) : '';
}
function agentImageThumbUrl(row = {}){
  const raw = String(row.thumb_url || row.url || row.full_url || row.local_url || row.remote_url || '').trim();
  return raw ? withPublicAccess(raw) : '';
}
function agentVideoMediaUrl(row = {}){
  const raw = String(row.stream_url || row.url || row.remote_url || row.download_url || '').trim();
  return raw ? withPublicAccess(raw) : '';
}
function agentImageTaskIsTerminal(row = {}){
  return /(completed|succeeded|failed|cancelled|canceled|完成|失败|取消|停止|错误)/i.test(String(row.status || row.progress_text || ''));
}
function agentImageTaskFailed(row = {}){
  return /(failed|fail|error|cancelled|canceled|失败|取消|停止|错误)/i.test(String(row.status || row.progress_text || row.error_message || ''));
}
function agentImageTaskSucceeded(row = {}){
  return /(completed|succeeded|success|done|完成|成功)/i.test(String(row.status || row.progress_text || '')) && !agentImageTaskFailed(row);
}
function agentGenerationGroupIsTerminal(group = {}){
  if(['completed','failed','partial_failed','cancelled','needs_input'].includes(String(group.state || '').trim())) return true;
  return /(已完成|生成失败|已取消|任务已完成|completed|failed|cancelled|[，,]\s*失败)/i.test(String(group.status || ''));
}
function agentGenerationLabel(kind = ''){
  return ({
    image_batch:'图片生成',
    video_batch:'视频生成',
    midjourney_task:'Midjourney 生成'
  })[kind] || '生成结果';
}
function agentResultTextOutputsHtml(values = []){
  const rows = Array.isArray(values) ? values.map(value=>String(value || '').trim()).filter(Boolean).slice(0, 12) : [];
  if(!rows.length) return '';
  return `<div class="agent-result-texts">${rows.map((value, index)=>`<button type="button" class="agent-result-text" data-agent-copy-result="${escapeHtml(value)}" title="点击复制结果 ${index + 1}">${escapeHtml(value)}</button>`).join('')}</div>`;
}
function agentMessageMediaHtml(message = {}){
  const groups = Array.isArray(message.generation_results) ? message.generation_results : [];
  if(!groups.length) return '';
  return groups.map(group=>{
    const items = Array.isArray(group.items) ? group.items : [];
    const cards = items.map(item=>{
      const full = String(item.full_url || item.url || '').trim();
      const thumb = String(item.thumb_url || full).trim();
      if(!full || !thumb) return '';
      if(String(item.media_type || group.media_type || '').toLowerCase() === 'video'){
        return `<button type="button" class="agent-result-thumb agent-result-video" data-agent-video-preview="${escapeHtml(full)}" title="点击预览视频"><video preload="metadata" muted playsinline src="${escapeHtml(thumb)}"></video><span class="agent-result-play" aria-hidden="true">▶</span></button>`;
      }
      return `<button type="button" class="agent-result-thumb" data-agent-preview="${escapeHtml(full)}" title="点击查看原图"><img loading="lazy" src="${escapeHtml(thumb)}" alt="生成结果预览" /></button>`;
    }).join('');
    const label = agentGenerationLabel(group.kind);
    const state = String(group.state || '').trim();
    const status = String(group.status || (items.length ? `已返回 ${items.length} 张` : '等待结果')).trim();
    const error = String(group.error_message || '').trim();
    const pendingText = state === 'failed'
      ? '此批次生成失败，失败原因已同步到这里。'
      : (state === 'partial_failed'
        ? '部分任务失败，已返回的结果仍可继续查看。'
        : (state === 'needs_input' ? '该 Midjourney 任务需要补充参数后才能继续。' : '生成任务已提交，结果会自动显示在这里。'));
    return `<div class="agent-result-group${state ? ` ${escapeHtml(state)}` : ''}"><div class="agent-result-head"><span>${label}</span><small title="${escapeHtml(status)}">${escapeHtml(status)}</small></div>${cards ? `<div class="agent-result-grid">${cards}</div>` : `<div class="agent-result-pending">${pendingText}</div>`}${agentResultTextOutputsHtml(group.text_outputs)}${error ? `<div class="agent-result-error" title="${escapeHtml(error)}">${escapeHtml(error)}</div>` : ''}</div>`;
  }).join('');
}
function renderAgentMessages(){
  const box = $('#agentMessages');
  if(!box) return;
  if(!agentMessages.length){
    box.innerHTML = '<div class="agent-empty"><b>Agent 已就绪</b><span>选择一个 AI聊天模型，告诉我你要完成的任务。</span></div>';
    return;
  }
  box.innerHTML = agentMessages.map((message, index)=>{
    const role = message.role === 'user' ? '你' : 'Agent';
    const text = escapeHtml(message.text || '').replace(/\n/g,'<br>');
    const status = message.streaming ? escapeHtml(message.stream_status || '等待模型回复') : '';
    return `<div class="agent-message ${message.role === 'user' ? 'user' : 'assistant'}" data-agent-message-index="${index}"><div class="agent-message-role">${role}</div><div class="agent-message-bubble"><div class="agent-message-text">${text}</div><div class="agent-message-status" role="status" ${status ? '' : 'hidden'}>${status}</div>${agentMessageMediaHtml(message)}</div></div>`;
  }).join('');
  $$('#agentMessages [data-agent-preview]').forEach(button=>button.addEventListener('click',()=>showPreview(button.dataset.agentPreview)));
  $$('#agentMessages [data-agent-video-preview]').forEach(button=>button.addEventListener('click',()=>showVideoPreview({url:button.dataset.agentVideoPreview,stream_url:button.dataset.agentVideoPreview,remote_url:button.dataset.agentVideoPreview})));
  $$('#agentMessages [data-agent-copy-result]').forEach(button=>button.addEventListener('click',()=>copyTextSmart(button.dataset.agentCopyResult || '', '生成结果').then(()=>toast('已复制生成结果'))));
  box.scrollTop = box.scrollHeight;
}
function legacyPersistAgentHistory(){
  try{ localStorage.setItem(AGENT_HISTORY_KEY, JSON.stringify(agentMessages.slice(-80))); }catch(e){}
}
function legacyLoadAgentHistory(){
  try{
    const rows = JSON.parse(localStorage.getItem(AGENT_HISTORY_KEY) || '[]');
    agentMessages = Array.isArray(rows) ? rows.filter(row=>row && (row.role === 'user' || row.role === 'assistant') && typeof row.text === 'string').slice(-80) : [];
  }catch(e){ agentMessages = []; }
  renderAgentMessages();
}
function agentConversationTitle(messages = []){
  const first = (messages || []).find(message => message && message.role === 'user' && String(message.text || '').trim());
  const text = String(first?.text || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 32) : '新对话';
}
function normalizeAgentConversation(row = {}){
  const messages = Array.isArray(row.messages)
    ? row.messages.filter(message => message && (message.role === 'user' || message.role === 'assistant') && typeof message.text === 'string').slice(-80)
    : [];
  const savedTitle = String(row.title || '').trim();
  const customTitle = !!row.custom_title && !!savedTitle;
  return {
    id: String(row.id || `agent_chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`),
    title: customTitle ? savedTitle : (savedTitle || agentConversationTitle(messages) || '新对话'),
    custom_title: customTitle,
    messages,
    created_at: Number(row.created_at || Date.now()),
    updated_at: Number(row.updated_at || row.created_at || Date.now())
  };
}
function syncCurrentAgentConversation(){
  if(!currentAgentConversationId) return;
  const current = agentConversations.find(row => row.id === currentAgentConversationId);
  if(!current) return;
  current.messages = agentMessages.slice(-80);
  if(!current.custom_title) current.title = agentConversationTitle(current.messages);
  current.updated_at = Date.now();
}
function updateAgentConversationLabel(){
  const label = $('#agentCurrentConversation');
  if(!label) return;
  const current = agentConversations.find(row => row.id === currentAgentConversationId);
  label.textContent = current?.title || '新对话';
  label.title = current?.title || '新对话';
}
function renderAgentHistory(){
  const panel = $('#agentHistoryPanel');
  const list = $('#agentHistoryList');
  if(!panel || !list) return;
  const rows = [...agentConversations].sort((a,b) => Number(b.updated_at || 0) - Number(a.updated_at || 0));
  list.innerHTML = rows.map(row => {
    const active = row.id === currentAgentConversationId ? ' active' : '';
    const count = Array.isArray(row.messages) ? row.messages.length : 0;
    const time = row.updated_at ? new Date(row.updated_at).toLocaleString() : '';
    return `<div class="agent-history-item${active}" data-agent-conversation-id="${escapeHtml(row.id)}" role="button" tabindex="0"><span class="agent-history-item-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14v11a2 2 0 0 1-2 2H9l-4 3V5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></span><span class="agent-history-item-copy"><strong>${escapeHtml(row.title || '新对话')}</strong><small>${escapeHtml(time)} · ${count} 条消息</small></span><button type="button" class="agent-history-delete" data-delete-agent-conversation="${escapeHtml(row.id)}" title="删除对话" aria-label="删除对话"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13M10 11v5m4-5v5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`;
  }).join('') || '<div class="agent-history-empty">暂无对话历史</div>';
  updateAgentConversationLabel();
}
function mergeAgentConversationLists(localList = [], remoteList = []){
  const merged = new Map();
  [...remoteList, ...localList].forEach(row=>{
    if(!row?.id) return;
    const current = merged.get(row.id);
    if(!current || Number(row.updated_at || row.created_at || 0) >= Number(current.updated_at || current.created_at || 0)) merged.set(row.id, normalizeAgentConversation(row));
  });
  let rows = [...merged.values()].sort((a,b)=>Number(b.updated_at || b.created_at || 0) - Number(a.updated_at || a.created_at || 0));
  if(rows.length > 1) rows = rows.filter(row => (row.messages || []).length || row.custom_title || row.title !== '新对话');
  return rows;
}
function agentHistoryPayload(){
  return {
    current_agent_conversation_id: currentAgentConversationId,
    conversations: agentConversations.slice(0, 60).map(row => ({...row, messages:agentPersistableMessages(row.messages || [])}))
  };
}
function updateAgentHistoryStorageStatus(info = agentHistoryStorageInfo){
  const status = $('#agentHistoryStorageStatus');
  if(!status) return;
  const configured = !!info?.output_configured;
  const file = String(info?.storage_file || '').trim();
  status.classList.toggle('missing', !configured);
  status.classList.toggle('pending', !!info?.output_sync_pending);
  if(!configured){
    status.textContent = '对话记录：请先在设置中心配置输出目录';
    status.title = status.textContent;
    return;
  }
  status.textContent = info?.output_sync_pending
    ? '对话记录：输出目录暂时不可写入，将自动重试'
    : `对话记录：${file}`;
  status.title = file || status.textContent;
}
async function flushAgentHistorySync(){
  if(!agentHistoryHydrated){ agentHistorySyncQueued = true; return; }
  if(agentHistorySyncing){ agentHistorySyncQueued = true; return; }
  agentHistorySyncing = true;
  agentHistorySyncQueued = false;
  try{
    const result = await api('/api/agent_history',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(agentHistoryPayload())});
    agentHistoryStorageInfo = result || agentHistoryStorageInfo;
    updateAgentHistoryStorageStatus();
    if(result?.output_sync_pending) queueAgentHistorySync(5000);
  }catch(error){
    console.warn('Agent 历史写入输出目录失败，已保留浏览器本地缓存', error);
  }finally{
    agentHistorySyncing = false;
    if(agentHistorySyncQueued){ agentHistorySyncQueued = false; queueAgentHistorySync(500); }
  }
}
function queueAgentHistorySync(delay = 450){
  if(!agentHistoryHydrated){ agentHistorySyncQueued = true; return; }
  clearTimeout(agentHistorySyncTimer);
  agentHistorySyncTimer = window.setTimeout(()=>{ agentHistorySyncTimer = 0; flushAgentHistorySync(); }, Math.max(0, Number(delay || 0)));
}
async function hydrateAgentHistoryFromOutput(){
  if(agentHistoryHydrated) return;
  if(agentHistoryHydrationPromise) return agentHistoryHydrationPromise;
  agentHistoryHydrationPromise = api('/api/agent_history').then(ret=>{
    agentHistoryStorageInfo = ret || agentHistoryStorageInfo;
    const remoteRows = Array.isArray(ret?.conversations) ? ret.conversations.map(normalizeAgentConversation) : [];
    const merged = mergeAgentConversationLists(agentConversations, remoteRows);
    agentConversations = merged.length ? merged : [normalizeAgentConversation({})];
    const preferred = String(currentAgentConversationId || ret?.current_agent_conversation_id || '');
    currentAgentConversationId = agentConversations.some(row=>row.id === preferred) ? preferred : agentConversations[0].id;
    agentMessages = (agentConversations.find(row=>row.id === currentAgentConversationId)?.messages || []).slice(-80);
    agentHistoryHydrated = true;
    persistAgentHistory({immediate:true});
    renderAgentMessages();
    renderAgentHistory();
    resumeAgentGenerationTracking();
    updateAgentHistoryStorageStatus();
    return ret;
  }).catch(error=>{
    console.warn('读取 Agent 输出目录历史失败，继续使用浏览器本地缓存', error);
    // Keep future changes eligible for sync. Otherwise one temporary NAS/network
    // error leaves this renderer permanently stuck in the pre-hydration state.
    agentHistoryHydrated = true;
    updateAgentHistoryStorageStatus();
    return null;
  }).finally(()=>{ agentHistoryHydrationPromise = null; });
  return agentHistoryHydrationPromise;
}
function persistAgentHistory(opts = {}){
  syncCurrentAgentConversation();
  try{
    const persisted = agentHistoryPayload().conversations;
    localStorage.setItem(AGENT_CONVERSATIONS_KEY, JSON.stringify(persisted));
    localStorage.setItem(AGENT_HISTORY_KEY, JSON.stringify(agentPersistableMessages(agentMessages.slice(-80))));
  }catch(e){}
  queueAgentHistorySync(opts.immediate ? 0 : 450);
  renderAgentHistory();
}
function loadAgentHistory(){
  let rows = [];
  try{
    const saved = JSON.parse(localStorage.getItem(AGENT_CONVERSATIONS_KEY) || '[]');
    if(Array.isArray(saved)) rows = saved.map(normalizeAgentConversation);
  }catch(e){}
  if(!rows.length){
    try{
      const legacy = JSON.parse(localStorage.getItem(AGENT_HISTORY_KEY) || '[]');
      if(Array.isArray(legacy) && legacy.length) rows = [normalizeAgentConversation({id:`agent_chat_legacy_${Date.now()}`, messages:legacy, title:agentConversationTitle(legacy)})];
    }catch(e){}
  }
  if(!rows.length) rows = [normalizeAgentConversation({})];
  agentConversations = rows;
  if(!currentAgentConversationId || !agentConversations.some(row => row.id === currentAgentConversationId)) currentAgentConversationId = agentConversations[0].id;
  agentMessages = (agentConversations.find(row => row.id === currentAgentConversationId)?.messages || []).slice(-80);
  renderAgentMessages();
  renderAgentHistory();
  resumeAgentGenerationTracking();
  hydrateAgentHistoryFromOutput().catch(()=>{});
}
function createNewAgentConversation(){
  if(agentSending) return toast('当前 Agent 正在执行，请完成后再新建对话');
  persistAgentHistory();
  const next = normalizeAgentConversation({title:'新对话', messages:[]});
  agentConversations.unshift(next);
  currentAgentConversationId = next.id;
  agentMessages = [];
  persistAgentHistory();
  renderAgentMessages();
  renderAgentHistory();
  $('#agentHistoryPanel')?.classList.remove('show');
  if($('#agentHistoryPanel')) $('#agentHistoryPanel').hidden = true;
  $('#agentInput')?.focus();
  toast('已新建 Agent 对话');
}
function selectAgentConversation(id){
  if(agentSending) return toast('当前 Agent 正在执行，请完成后再切换对话');
  const nextId = String(id || '');
  const next = agentConversations.find(row => row.id === nextId);
  if(!next) return;
  persistAgentHistory();
  currentAgentConversationId = next.id;
  agentMessages = next.messages.slice(-80);
  renderAgentMessages();
  renderAgentHistory();
  $('#agentHistoryPanel')?.classList.remove('show');
  if($('#agentHistoryPanel')) $('#agentHistoryPanel').hidden = true;
}
function renameAgentConversation(id, item){
  if(agentSending) return toast('当前 Agent 正在执行，请完成后再重命名');
  const current = agentConversations.find(row => row.id === String(id || ''));
  const strong = item?.querySelector('.agent-history-item-copy strong');
  if(!current || !strong || item.dataset.renaming === '1') return;
  item.dataset.renaming = '1';
  const input = document.createElement('input');
  input.className = 'agent-history-rename-input';
  input.value = current.title || '新对话';
  input.maxLength = 80;
  strong.replaceWith(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = save => {
    if(finished) return;
    finished = true;
    const next = String(input.value || '').replace(/\s+/g, ' ').trim();
    if(save && next){
      current.title = next;
      current.custom_title = true;
    }
    current.updated_at = Date.now();
    persistAgentHistory();
    renderAgentHistory();
  };
  input.addEventListener('keydown', event => {
    if(event.key === 'Enter'){ event.preventDefault(); finish(true); }
    if(event.key === 'Escape'){ event.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}
function deleteAgentConversation(id){
  if(agentSending) return toast('当前 Agent 正在执行，请完成后再删除');
  const targetId = String(id || '');
  if(!targetId) return;
  agentConversations = agentConversations.filter(row => row.id !== targetId);
  if(!agentConversations.length) agentConversations = [normalizeAgentConversation({title:'新对话', messages:[]})];
  if(currentAgentConversationId === targetId){
    currentAgentConversationId = agentConversations[0].id;
    agentMessages = agentConversations[0].messages.slice(-80);
    renderAgentMessages();
  }
  persistAgentHistory();
  renderAgentHistory();
  toast('对话已删除');
}
function toggleAgentHistory(){
  const panel = $('#agentHistoryPanel');
  if(!panel) return;
  const open = !panel.classList.contains('show');
  if(open) persistAgentHistory();
  panel.classList.toggle('show', open);
  panel.hidden = !open;
  if(open) renderAgentHistory();
}
const AGENT_TOOL_CATALOG = [
  {name:'get_app_status', description:'读取当前程序状态、运行任务统计和主机/访问端权限。'},
  {name:'list_batches', description:'查看当前权限范围内的图片生成批次。'},
  {name:'list_images', description:'查看当前权限范围内的生成图片记录。'},
  {name:'list_video_tasks', description:'查看当前权限范围内的视频任务。'},
  {name:'get_prompt_library', description:'读取提示词库分组和模板。'},
  {name:'get_asset_library', description:'读取资产库分组和最近素材。'},
  {name:'list_assets', description:'读取指定资产库分组中的素材。'},
  {name:'navigate', description:'打开程序内页面，支持 home、midjourney、history、images、video、video-manage、chat、settings、api、lan、public、logs。'},
  {name:'open_prompt_library', description:'打开提示词库悬浮窗口。'},
  {name:'open_asset_library', description:'打开资产库悬浮窗口。'},
  {name:'set_current_image_prompt', description:'填写首页当前图片生成提示词。'},
  {name:'set_current_image_model', description:'设置首页当前图片模型。'},
  {name:'create_image_batch', description:'按参数直接创建图片生成批次；需要提供 prompts、模型、图片或使用当前表单。'},
  {name:'start_current_image_batch', description:'提交首页当前图片生成任务，使用当前页面已填写的图片、参数和 API Key。'},
  {name:'set_current_video_prompt', description:'填写视频编辑页面当前提示词。'},
  {name:'set_current_video_model', description:'设置视频编辑页面当前视频模型。'},
  {name:'create_video_batch', description:'按参数直接创建视频生成批次；需要提供视频模型、提示词和当前页面上传的视频或公开参考 URL。'},
  {name:'start_current_video_batch', description:'提交视频编辑页面当前任务，使用当前页面已上传的视频和参数。'},
  {name:'submit_midjourney', description:'提交 Midjourney 操作，参数必须符合当前 Midjourney 表单和后端接口。'},
  {name:'query_midjourney_task', description:'查询 Midjourney 任务状态和结果。'},
  {name:'stop_batch', description:'停止当前权限范围内的图片批次。'},
  {name:'delete_batch', description:'删除当前权限范围内的图片批次。'},
  {name:'repeat_batch', description:'重复当前权限范围内的图片批次。'},
  {name:'asset_group_create', description:'创建资产库分组，后端会校验拥有者权限。'},
  {name:'asset_group_rename', description:'重命名资产库分组，后端会校验拥有者权限。'},
  {name:'asset_group_delete', description:'删除资产库分组，后端会校验拥有者权限。'},
  {name:'asset_share', description:'共享资产或分组，后端会校验权限。'},
  {name:'asset_unshare', description:'取消共享资产或分组，后端会校验权限。'},
  {name:'asset_delete', description:'删除资产，后端会校验权限。'},
  {name:'prompt_template_create', description:'创建提示词模板，后端会校验权限。'},
  {name:'prompt_template_update', description:'修改提示词模板，后端会校验权限。'},
  {name:'prompt_template_delete', description:'删除提示词模板，后端会校验权限。'},
  {name:'call_program_api', description:'调用已允许的程序内部 API；只能使用同源 /api 路径，不能访问外部网址或系统命令。'}
];
const AGENT_PROGRAM_API_ALLOWLIST = new Set([
  '/api/health','/api/status','/api/config','/api/chat_models','/api/batches','/api/batch_status','/api/images','/api/history_batches',
  '/api/video_tasks','/api/prompt_library','/api/assets/init','/api/assets/groups','/api/assets/list',
  '/api/announcements','/api/mj_describe_recent','/api/mj_task','/api/shortcuts',
  '/api/batches','/api/stop_batch','/api/delete_batch','/api/repeat_batch','/api/update_batch_note',
  '/api/video_submit','/api/video_batch_submit','/api/video_delete_selected','/api/video_export_selected',
  '/api/mj_submit','/api/prompt_library/group','/api/prompt_library/template',
  '/api/assets/groups/create','/api/assets/groups/rename','/api/assets/groups/delete','/api/assets/groups/move','/api/assets/upload',
  '/api/assets/delete','/api/assets/rename','/api/assets/update','/api/assets/move','/api/assets/reorder','/api/assets/share',
  '/api/assets/unshare','/api/assets/copy_source','/api/assets/export_zip','/api/config',
  '/api/clear_all_cache'
]);
function buildAgentSystemPrompt(){
  const role = isLocalClient ? 'host（主机端）' : (isPublicClient ? 'public_client（公网访问端）' : 'lan_client（局域网访问端）');
  const permission = isLocalClient
    ? '主机端拥有程序内全部管理权限，可以操作所有任务、资产、分组和设置。'
    : '访问端只能操作当前访问端和后端授权范围内的数据；任何越权写操作必须接受后端拒绝，不能绕过权限。';
  const imageModel = agentSelectedImageModel() || '自由选择';
  const videoModel = agentSelectedVideoModel() || '自由选择';
  return [
    agentConfig.system_prompt,
    `当前访问角色：${role}。${permission}`,
    `生成模型偏好：图片=${imageModel}；视频=${videoModel}。当用户在 Agent 窗口指定图片或视频模型时，调用 set_current_*_model、create_*_batch 时必须使用该模型，不得自行替换。图片“自由选择”仅是界面状态，绝不是 APIMart 模型 ID；禁止把“自由选择”、“Agent 自由选择”或“auto”写入 model 参数。未指定图片模型时请省略 model，让程序回退到首页当前有效 APIMart 模型或 GPT-Image-2。`,
    '你可以真正调用 TENYING AI 程序工具，不要只给操作建议。',
    '每次只能输出一个纯 JSON 对象，不要使用 Markdown 代码块。',
    '需要操作时输出：{"type":"tool_call","message":"给用户看的简短行动说明","tool":"工具名","args":{}}。message 放在 args 之前，描述将要做的操作，不要输出内部思考过程。',
    '操作完成或无需操作时输出：{"type":"final","message":"给用户的最终答复"}。',
    '工具失败时不要编造成功，读取 tool_result 后继续处理或说明失败原因。',
    `可用工具：${JSON.stringify(AGENT_TOOL_CATALOG)}`
  ].join('\n');
}
function buildAgentMessages(userText='', history=agentMessages){
  const messages = [{role:'system', content:buildAgentSystemPrompt()}];
  (history || []).slice(-14).forEach(message=>{
    const text = String(message.text || '').trim();
    if(!text && !Array.isArray(message.attachments)) return;
    const attachments = Array.isArray(message.attachments) ? message.attachments : [];
    if(message.role === 'user' && attachments.length){
      const content = [{type:'input_text', text:text.slice(0,10000)}];
      attachments.forEach(file=>{
        if(String(file.type || '').startsWith('image/') && file.data){
          content.push({type:'input_image', image_url:file.data});
          return;
        }
        const preview = file.textContent ? `\n内容预览：\n${String(file.textContent).slice(0,8000)}` : '';
        content.push({type:'text', text:`\n[附件] ${file.name || '未命名文件'}\n类型：${file.type || 'unknown'}\n大小：${prettyBytes(file.size || 0)}${preview}`});
      });
      messages.push({role:'user', content});
    }else if(text){
      messages.push({role:message.role === 'assistant' ? 'assistant' : 'user', content:text.slice(0,10000)});
    }
  });
  if(userText) messages.push({role:'user', content:userText});
  return messages;
}
function parseAgentDirective(raw=''){
  const text = String(raw || '').trim();
  if(!text) return {type:'final', message:'Agent 没有返回可用内容。'};
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  if(candidate && candidate.startsWith('{') && candidate.endsWith('}')){
    try{
      const parsed = JSON.parse(candidate);
      if(parsed.type === 'tool_call' || parsed.tool || parsed.action === 'tool_call') return {type:'tool_call', message:String(parsed.message || '').trim(), tool:String(parsed.tool || '').trim(), args:parsed.args && typeof parsed.args === 'object' ? parsed.args : {}};
      if(parsed.type === 'final') return {type:'final', message:String(parsed.message || parsed.content || '').trim() || 'Agent 已完成。'};
    }catch(e){}
  }
  return {type:'final', message:text};
}
function agentApiLimit(value, fallback=30){
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(1, Math.min(200, Math.round(n))) : fallback;
}
async function agentCallProgramApi(args={}){
  const rawPath = String(args.path || '').trim();
  const parsed = new URL(rawPath, location.href);
  if(parsed.origin !== location.origin || !AGENT_PROGRAM_API_ALLOWLIST.has(parsed.pathname)) throw new Error('Agent 不允许调用该程序接口');
  const method = String(args.method || 'GET').toUpperCase();
  if(!['GET','POST','PUT','PATCH','DELETE'].includes(method)) throw new Error('Agent 接口方法不受支持');
  const opts = {method, headers:{'Content-Type':'application/json'}};
  if(method !== 'GET' && method !== 'HEAD') opts.body = JSON.stringify(args.body && typeof args.body === 'object' ? args.body : {});
  return api(parsed.pathname + parsed.search, opts);
}
async function runAgentTool(tool='', args={}){
  const name = String(tool || '').trim();
  if(name === 'get_app_status') return api('/api/status');
  if(name === 'list_batches') return api(`/api/batches?limit=${agentApiLimit(args.limit,30)}`);
  if(name === 'list_images') return api(`/api/images?limit=${agentApiLimit(args.limit,30)}&fast=1`);
  if(name === 'list_video_tasks') return api(`/api/video_tasks?limit=${agentApiLimit(args.limit,30)}`);
  if(name === 'get_prompt_library') return api('/api/prompt_library');
  if(name === 'get_asset_library') return api('/api/assets/init');
  if(name === 'list_assets') return api(`/api/assets/list?group_id=${encodeURIComponent(String(args.group_id || ''))}&search=${encodeURIComponent(String(args.search || ''))}`);
  if(name === 'navigate'){
    const page = String(args.page || 'home');
    if(!['home','midjourney','history','images','video','video-manage','chat','settings','api','lan','public','logs'].includes(page)) throw new Error('不支持打开该页面');
    setPage(page);
    return {ok:true,page};
  }
  if(name === 'open_prompt_library'){ openPromptLibrary(); return {ok:true,window:'prompt_library'}; }
  if(name === 'open_asset_library'){ openAssetLibrary(); return {ok:true,window:'asset_library'}; }
  if(name === 'set_current_image_prompt'){
    const value = String(args.prompt || '');
    if(!$('#prompts')) throw new Error('首页提示词输入框不可用');
    $('#prompts').value = value; calcEstimate();
    return {ok:true,prompt:value};
  }
  if(name === 'set_current_image_model'){
    const model = resolveAgentImageModel(args.model);
    if(!model) throw new Error('缺少图片模型');
    applyModelToUI(model);
    return {ok:true,model};
  }
  if(name === 'create_image_batch'){
    const body = {...(args || {})};
    const useCurrentForm = body.use_current_form === true;
    delete body.use_current_form;
    if(useCurrentForm){
      Object.assign(body, {...collectConfig(), prompts:String(body.prompts || $('#prompts')?.value || ''), main_images:mainImages, reference_images:refImages, client_id:getClientId()});
      body.prompt_mentions = imagePromptMentions?.submission(imageMentionRows(), body.prompts) || [];
    }
    body.image_api_platform = 'apimart';
    body.model = resolveAgentImageModel(body.model);
    body.api_endpoint = agentApimartCredentials().api_endpoint;
    if(!body.api_key) body.api_key = agentApimartCredentials().api_key;
    return api('/api/batches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  }
  if(name === 'start_current_image_batch'){
    if(!$('#startBatchBtn')) throw new Error('首页生成按钮不可用');
    return submitCurrentImageBatch({fromAgent:true});
  }
  if(name === 'set_current_video_prompt'){
    const value = String(args.prompt || '');
    if(!$('#videoPrompt')) throw new Error('视频提示词输入框不可用');
    $('#videoPrompt').value = value; updateVideoTaskEstimate();
    return {ok:true,prompt:value};
  }
  if(name === 'set_current_video_model'){
    const model = agentSelectedVideoModel() || String(args.model || '').trim();
    if(!model || !$('#videoModel')) throw new Error('视频模型输入框不可用');
    if(APIMART_VIDEO_MODEL_RULES_UI[model.toLowerCase()]?.catalogRemoved) throw new Error('该模型已从 APIMart 当前目录移除，请选择其他模型。');
    $('#videoModel').value = model; updateVideoResolutionOptions(); updateVideoDurationOptions(); updateVideoModeUI(); updateVideoTaskEstimate();
    return {ok:true,model};
  }
  if(name === 'create_video_batch'){
    const body = {...(args || {})};
    delete body.use_current_form;
    const videoModel = agentSelectedVideoModel();
    if(videoModel){
      body.video_platform = 'apimart';
      body.video_model = videoModel;
      body.api_endpoint = agentApimartCredentials().api_endpoint;
    }
    if(APIMART_VIDEO_MODEL_RULES_UI[String(body.video_model || '').toLowerCase()]?.catalogRemoved) throw new Error('该模型已从 APIMart 当前目录移除，请选择其他模型。');
    if(!body.api_key) body.api_key = String($('#videoApiKey')?.value || $('#apiKey')?.value || agentApimartCredentials().api_key || '').trim();
    return api('/api/video_batch_submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  }
  if(name === 'start_current_video_batch'){
    if(!$('#startVideoBtn')) throw new Error('视频生成按钮不可用');
    return submitVideoTask({fromAgent:true});
  }
  if(name === 'submit_midjourney'){
    const body = {...(args || {})};
    if(!body.api_key) body.api_key = agentApimartCredentials().api_key;
    return api('/api/mj_submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  }
  if(name === 'query_midjourney_task') return api('/api/mj_task',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args || {})});
  if(name === 'stop_batch') return api('/api/stop_batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batch_id:String(args.batch_id || '')})});
  if(name === 'delete_batch') return api('/api/delete_batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batch_id:String(args.batch_id || '')})});
  if(name === 'repeat_batch') return api('/api/repeat_batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batch_id:String(args.batch_id || ''),repeat_count:agentApiLimit(args.repeat_count,1)})});
  if(name === 'asset_group_create') return api('/api/assets/groups/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({parent_id:args.parent_id || null,name:String(args.name || '新建分组')})});
  if(name === 'asset_group_rename') return api('/api/assets/groups/rename',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({group_id:String(args.group_id || ''),name:String(args.name || '')})});
  if(name === 'asset_group_delete') return api('/api/assets/groups/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({group_id:String(args.group_id || '')})});
  if(name === 'asset_share' || name === 'asset_unshare') return api(`/api/assets/${name === 'asset_share' ? 'share' : 'unshare'}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args || {})});
  if(name === 'asset_delete') return api('/api/assets/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args || {})});
  if(name === 'prompt_template_create' || name === 'prompt_template_update' || name === 'prompt_template_delete'){
    const body = {...(args || {})};
    if(name === 'prompt_template_create') body.action = 'create';
    if(name === 'prompt_template_update') body.action = 'update';
    if(name === 'prompt_template_delete') body.action = 'delete';
    return api('/api/prompt_library/template',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  }
  if(name === 'call_program_api') return agentCallProgramApi(args);
  throw new Error(`未知 Agent 工具：${name}`);
}
function trackAgentImageBatch(message, batchId, expectedCount = 0){
  const id = String(batchId || '').trim();
  const timerKey = `image_batch:${id}`;
  if(!message || !id || agentResultTimers.has(timerKey)) return;
  const groups = Array.isArray(message.generation_results) ? message.generation_results : (message.generation_results = []);
  let group = groups.find(item=>item.kind === 'image_batch' && item.batch_id === id);
  if(!group){
    group = {kind:'image_batch', batch_id:id, expected_count:Math.max(0, Number(expectedCount || 0)), state:'pending', status:'任务已提交，等待生成结果', items:[]};
    groups.push(group);
  }else if(Number(expectedCount || 0) > Number(group.expected_count || 0)){
    group.expected_count = Number(expectedCount || 0);
  }
  let attempts = 0;
  const poll = async()=>{
    try{
      const [ret, taskStatus] = await Promise.all([
        api(`/api/images?batch_id=${encodeURIComponent(id)}&limit=80&fast=1`),
        api(`/api/batch_status?batch_id=${encodeURIComponent(id)}`)
      ]);
      const rows = Array.isArray(ret) ? ret : (Array.isArray(ret?.rows) ? ret.rows : []);
      const tasks = Array.isArray(taskStatus?.tasks) ? taskStatus.tasks : [];
      const batch = taskStatus?.batch || {};
      const items = rows.map(row=>({
        id:String(row.id || row.task_id || row.full_url || row.url || ''),
        thumb_url:agentImageThumbUrl(row),
        full_url:agentImageMediaUrl(row),
        status:String(row.status || row.progress_text || '')
      })).filter(item=>item.full_url);
      const expected = Math.max(Number(group.expected_count || 0), Number(batch.task_count || 0), tasks.length);
      const terminalTasks = tasks.length > 0 && tasks.every(agentImageTaskIsTerminal);
      const batchTerminal = agentImageTaskIsTerminal(batch);
      const terminal = terminalTasks || (batchTerminal && expected > 0);
      const failures = tasks.filter(agentImageTaskFailed);
      const successes = tasks.filter(agentImageTaskSucceeded);
      const batchFailed = agentImageTaskFailed(batch);
      const failureCount = Math.max(failures.length, batchFailed ? 1 : 0);
      const errorMessage = String(failures.map(row=>row.error_message || row.progress_text || row.status).find(Boolean) || batch.error_message || batch.progress_text || '').trim();
      const waitForSavedImage = terminal && successes.length > 0 && !items.length && attempts < 24;
      const pending = !terminal || waitForSavedImage;
      const state = pending ? 'pending' : (failureCount ? (items.length ? 'partial_failed' : 'failed') : 'completed');
      let status = '';
      if(pending){
        status = items.length ? `已返回 ${items.length} 张，继续生成中` : '生成中，结果会自动显示';
      }else if(failureCount){
        const total = expected || failureCount;
        status = items.length ? `已返回 ${items.length} 张，失败 ${failureCount}/${total}` : `生成失败：${failureCount}/${total}`;
      }else if(items.length){
        status = `已完成，返回 ${items.length} 张`;
      }else{
        status = '任务已完成，但未返回可预览图片';
      }
      const changed = JSON.stringify(group.items) !== JSON.stringify(items)
        || group.status !== status
        || group.state !== state
        || group.error_message !== errorMessage
        || Number(group.expected_count || 0) !== expected;
      group.items = items;
      group.status = status;
      group.state = state;
      group.error_message = errorMessage;
      group.expected_count = expected;
      if(changed){
        renderAgentMessages();
        persistAgentHistory();
      }
      attempts += 1;
      if(pending && attempts < 360){
        agentResultTimers.set(timerKey, setTimeout(poll, 2500));
      }else{
        agentResultTimers.delete(timerKey);
      }
    }catch(e){
      attempts += 1;
      if(attempts < 24) agentResultTimers.set(timerKey, setTimeout(poll, 3500));
      else agentResultTimers.delete(timerKey);
    }
  };
  agentResultTimers.set(timerKey, 0);
  poll();
}
function agentUniqueValues(values = []){
  const seen = new Set();
  return (values || []).map(value=>String(value || '').trim()).filter(value=>value && !seen.has(value) && seen.add(value));
}
function updateAgentGenerationGroup(group, next = {}){
  const changed = Object.keys(next).some(key=>JSON.stringify(group[key]) !== JSON.stringify(next[key]));
  if(!changed) return false;
  Object.assign(group, next);
  renderAgentMessages();
  persistAgentHistory();
  return true;
}
function trackAgentVideoBatch(message, sourceRows = [], batchId = '', expectedCount = 0){
  const initialRows = Array.isArray(sourceRows) ? sourceRows.filter(Boolean) : [];
  const ids = agentUniqueValues(initialRows.map(row=>row.id || row.local_task_id || row.task_id));
  const resolvedBatchId = String(batchId || initialRows.find(row=>row.video_batch_id)?.video_batch_id || '').trim();
  const trackerId = resolvedBatchId || ids.slice().sort().join(',');
  const timerKey = `video_batch:${trackerId}`;
  if(!message || !trackerId || agentResultTimers.has(timerKey)) return;
  const groups = Array.isArray(message.generation_results) ? message.generation_results : (message.generation_results = []);
  let group = groups.find(item=>item.kind === 'video_batch' && item.tracker_id === trackerId);
  if(!group){
    group = {
      kind:'video_batch',
      tracker_id:trackerId,
      video_batch_id:resolvedBatchId,
      task_ids:ids,
      expected_count:Math.max(Number(expectedCount || 0), ids.length),
      state:'pending',
      status:'视频任务已提交，等待生成结果',
      items:[]
    };
    groups.push(group);
  }else{
    group.task_ids = agentUniqueValues([...(group.task_ids || []), ...ids]);
    group.video_batch_id = group.video_batch_id || resolvedBatchId;
    group.expected_count = Math.max(Number(group.expected_count || 0), Number(expectedCount || 0), group.task_ids.length);
  }
  let attempts = 0;
  const poll = async()=>{
    try{
      const ret = await api('/api/video_tasks?limit=500');
      const taskIds = new Set(agentUniqueValues(group.task_ids || []));
      const rows = (Array.isArray(ret?.rows) ? ret.rows : []).filter(row=>
        taskIds.has(String(row.id || ''))
        || taskIds.has(String(row.local_task_id || ''))
        || taskIds.has(String(row.task_id || ''))
        || (group.video_batch_id && String(row.video_batch_id || '') === String(group.video_batch_id))
      );
      const expected = Math.max(Number(group.expected_count || 0), taskIds.size, rows.length);
      const terminal = rows.length >= expected && rows.length > 0 && rows.every(agentImageTaskIsTerminal);
      const failures = rows.filter(agentImageTaskFailed);
      const successes = rows.filter(agentImageTaskSucceeded);
      const items = rows.map(row=>({
        id:String(row.id || row.task_id || ''),
        media_type:'video',
        thumb_url:agentVideoMediaUrl(row),
        full_url:agentVideoMediaUrl(row),
        status:String(row.status || row.progress_text || ''),
        prompt:String(row.prompt || '')
      })).filter(item=>item.full_url);
      const errorMessage = String(failures.map(row=>row.error_message || row.progress_text || row.status).find(Boolean) || '').trim();
      const waitForSavedVideo = terminal && successes.length > 0 && !items.length && attempts < 24;
      const pending = !terminal || waitForSavedVideo;
      const state = pending ? 'pending' : (failures.length ? (items.length ? 'partial_failed' : 'failed') : 'completed');
      let status = '';
      if(pending) status = items.length ? `已返回 ${items.length} 个视频，继续生成中` : '视频生成中，结果会自动显示在这里';
      else if(failures.length) status = items.length ? `已返回 ${items.length} 个视频，失败 ${failures.length}/${expected || failures.length}` : `视频生成失败：${failures.length}/${expected || failures.length}`;
      else if(items.length) status = `已完成，返回 ${items.length} 个视频`;
      else status = '视频任务已完成，但未返回可预览视频';
      updateAgentGenerationGroup(group, {task_ids:agentUniqueValues([...taskIds]), expected_count:expected, items, status, state, error_message:errorMessage});
      attempts += 1;
      if(pending && attempts < 360) agentResultTimers.set(timerKey, setTimeout(poll, 2800));
      else agentResultTimers.delete(timerKey);
    }catch(e){
      attempts += 1;
      if(attempts < 24) agentResultTimers.set(timerKey, setTimeout(poll, 4000));
      else agentResultTimers.delete(timerKey);
    }
  };
  agentResultTimers.set(timerKey, 0);
  poll();
}
function trackAgentMidjourneyTask(message, taskId = '', localTaskId = ''){
  const remoteId = String(taskId || '').trim();
  const localId = String(localTaskId || '').trim();
  const trackerId = localId || remoteId;
  const timerKey = `midjourney_task:${trackerId}`;
  if(!message || !remoteId || !trackerId || agentResultTimers.has(timerKey)) return;
  const groups = Array.isArray(message.generation_results) ? message.generation_results : (message.generation_results = []);
  let group = groups.find(item=>item.kind === 'midjourney_task' && item.tracker_id === trackerId);
  if(!group){
    group = {kind:'midjourney_task', tracker_id:trackerId, task_id:remoteId, local_task_id:localId, state:'pending', status:'Midjourney 任务已提交，等待生成结果', items:[], text_outputs:[]};
    groups.push(group);
  }
  let attempts = 0;
  const poll = async()=>{
    try{
      const credentials = agentApimartCredentials();
      const ret = await api('/api/mj_task', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({task_id:group.task_id, local_task_id:group.local_task_id || '', api_key:credentials.api_key || ''})});
      const imageUrls = agentUniqueValues([
        ret?.grid_image_url,
        ...(Array.isArray(ret?.all_image_urls) ? ret.all_image_urls : []),
        ...(Array.isArray(ret?.image_urls) ? ret.image_urls : [])
      ]);
      const videoUrls = agentUniqueValues(Array.isArray(ret?.video_urls) ? ret.video_urls : []);
      const items = [
        ...imageUrls.map((url, index)=>({id:`image_${index}_${url}`, media_type:'image', thumb_url:withPublicAccess(url), full_url:withPublicAccess(url)})),
        ...videoUrls.map((url, index)=>({id:`video_${index}_${url}`, media_type:'video', thumb_url:withPublicAccess(url), full_url:withPublicAccess(url)}))
      ];
      const textOutputs = Array.isArray(ret?.text_outputs) ? ret.text_outputs.map(value=>String(value || '').trim()).filter(Boolean) : [];
      const needsInput = /modal|等待补充参数/i.test(String(ret?.status || ret?.progress_text || ''));
      const failed = agentImageTaskFailed(ret || {});
      const succeeded = agentImageTaskSucceeded(ret || {});
      const terminal = needsInput || failed || succeeded;
      const errorMessage = String(ret?.error_message || ret?.fail_reason || ret?.error || '').trim();
      const waitForSavedResult = terminal && succeeded && !items.length && !textOutputs.length && attempts < 24;
      const pending = !terminal || waitForSavedResult;
      const state = pending ? 'pending' : (needsInput ? 'needs_input' : (failed ? 'failed' : 'completed'));
      let status = '';
      if(pending) status = `Midjourney ${ret?.progress ? `${Number(ret.progress).toFixed(0)}%` : '生成中'}，结果会自动显示在这里`;
      else if(needsInput) status = '任务等待补充参数';
      else if(failed) status = 'Midjourney 生成失败';
      else if(items.length || textOutputs.length) status = `已完成，返回 ${items.length + textOutputs.length} 项结果`;
      else status = '任务已完成，但未返回可预览结果';
      updateAgentGenerationGroup(group, {task_id:String(ret?.task_id || group.task_id), local_task_id:String(ret?.local_task_id || group.local_task_id || ''), items, text_outputs:textOutputs, status, state, error_message:errorMessage});
      attempts += 1;
      if(pending && attempts < 360) agentResultTimers.set(timerKey, setTimeout(poll, 3000));
      else agentResultTimers.delete(timerKey);
    }catch(e){
      attempts += 1;
      if(attempts < 24) agentResultTimers.set(timerKey, setTimeout(poll, 4500));
      else agentResultTimers.delete(timerKey);
    }
  };
  agentResultTimers.set(timerKey, 0);
  poll();
}
function resumeAgentGenerationTracking(){
  for(const conversation of agentConversations){
    for(const message of (conversation?.messages || [])){
      for(const group of (Array.isArray(message?.generation_results) ? message.generation_results : [])){
        if(agentGenerationGroupIsTerminal(group)) continue;
        if(group?.kind === 'image_batch' && group.batch_id) trackAgentImageBatch(message, group.batch_id, group.expected_count || 0);
        if(group?.kind === 'video_batch') trackAgentVideoBatch(message, (group.task_ids || []).map(id=>({id})), group.video_batch_id || '', group.expected_count || 0);
        if(group?.kind === 'midjourney_task' && group.task_id) trackAgentMidjourneyTask(message, group.task_id, group.local_task_id || '');
      }
    }
  }
}
function agentProgramApiPath(args = {}){
  try{ return new URL(String(args.path || ''), location.href).pathname; }catch(e){ return ''; }
}
function attachAgentGenerationResult(message, tool, result, args = {}){
  const path = tool === 'call_program_api' ? agentProgramApiPath(args) : '';
  const method = String(args.method || 'POST').toUpperCase();
  const isImage = tool === 'create_image_batch' || tool === 'start_current_image_batch' || tool === 'repeat_batch' || (tool === 'call_program_api' && method === 'POST' && ['/api/batches','/api/repeat_batch'].includes(path));
  const isVideo = tool === 'create_video_batch' || tool === 'start_current_video_batch' || (tool === 'call_program_api' && method === 'POST' && ['/api/video_submit','/api/video_batch_submit'].includes(path));
  const isMidjourney = tool === 'submit_midjourney' || (tool === 'call_program_api' && method === 'POST' && path === '/api/mj_submit');
  if(isImage){
    const batchId = String(result?.id || result?.batch_id || result?.batch?.id || '').trim();
    if(batchId) trackAgentImageBatch(message, batchId, result?.task_count || result?.taskCount || 0);
  }
  if(isVideo){
    const rows = Array.isArray(result?.rows) ? result.rows : (result?.task ? [result.task] : []);
    const batchId = String(result?.video_batch_id || result?.batch_id || rows.find(row=>row?.video_batch_id)?.video_batch_id || '').trim();
    if(rows.length || batchId) trackAgentVideoBatch(message, rows, batchId, result?.count || result?.task_count || rows.length);
  }
  if(isMidjourney){
    const tasks = result?.multi && Array.isArray(result?.tasks) ? result.tasks : [result];
    tasks.forEach(task=>trackAgentMidjourneyTask(message, task?.task_id || task?.remote_task_id || '', task?.local_task_id || ''));
  }
  if(isImage || isVideo || isMidjourney){
    renderAgentMessages();
    persistAgentHistory();
  }
}
async function runAgentLoop(userText, assistantMessage, badge, started, attachments = []){
  const working = buildAgentMessages('', agentMessages.filter(message=>message !== assistantMessage));
  const maxSteps = 8;
  let phase = '等待模型回复';
  let lastPaint = -Infinity;
  let paintTimer = 0;
  const paint = (force = false)=>{
    const now = performance.now();
    if(!force && now - lastPaint < 50){
      if(!paintTimer) paintTimer = setTimeout(()=>{paintTimer = 0; paint(true);}, 50 - (now-lastPaint));
      return;
    }
    clearTimeout(paintTimer);
    paintTimer = 0;
    lastPaint = now;
    assistantMessage.stream_status = `${phase} · ${Math.floor((now-started)/1000)} 秒`;
    if(badge) badge.textContent = assistantMessage.stream_status;
    updateAgentStreamingMessage(assistantMessage);
  };
  const timer = setInterval(()=>paint(), 500);
  try{
  for(let step=0; step<maxSteps; step++){
    phase = step ? '操作已返回，等待 Agent 回复' : '等待模型回复';
    const previousText = assistantMessage.text.trimEnd();
    const showReply = raw=>{
      const progress = AgentReplyStream.read(raw);
      if(progress.text){
        assistantMessage.text = [previousText, progress.text].filter(Boolean).join('\n\n');
        phase = progress.type === 'tool_call' ? '正在准备操作' : '正在回复';
      }else if(progress.structured){
        phase = '正在准备操作或回复';
      }
    };
    paint(true);
    const credentials = agentApimartCredentials();
    const model = String($('#agentModelPreset')?.value || agentConfig.model || $('#chatModel')?.value || 'gpt-5.5').trim();
    const ret = await streamChatCompletionRequest({
      api_endpoint:credentials.api_endpoint,
      api_key:credentials.api_key,
      model,
      messages:working,
      attachments:step === 0 ? attachments : [],
      stream:true,
      options:{}
    }, event=>{
      if(typeof event.content === 'string') showReply(event.content);
      paint(!!event.done);
    });
    const rawReply = String(ret.content || ret?.response?.content || '').trim();
    if(!rawReply) throw new Error('模型没有返回可用内容，请重试或切换对话模型');
    showReply(rawReply);
    const directive = parseAgentDirective(rawReply);
    if(directive.type !== 'tool_call' || !directive.tool){
      assistantMessage.text = [previousText, directive.message || rawReply].filter(Boolean).join('\n\n');
      paint(true);
      return;
    }
    const label = AGENT_TOOL_CATALOG.find(tool=>tool.name === directive.tool)?.description.split(/[。；]/)[0] || directive.tool;
    phase = `正在执行：${label}（${step + 1}/${maxSteps}）`;
    paint(true);
    persistAgentHistory();
    working.push({role:'assistant',content:rawReply});
    try{
      const result = await runAgentTool(directive.tool, directive.args || {});
      attachAgentGenerationResult(assistantMessage, directive.tool, result, directive.args || {});
      working.push({role:'user',content:JSON.stringify({type:'tool_result',tool:directive.tool,ok:true,result})});
    }catch(error){
      working.push({role:'user',content:JSON.stringify({type:'tool_result',tool:directive.tool,ok:false,error:String(error.message || error)})});
      assistantMessage.text = [assistantMessage.text, `操作失败：${error.message || error}`].filter(Boolean).join('\n\n');
      paint(true);
    }
  }
  assistantMessage.text = [assistantMessage.text, 'Agent 已达到本次最多 8 步操作，请查看已完成的操作后继续下达下一步任务。'].filter(Boolean).join('\n\n');
  }finally{
    clearInterval(timer);
    clearTimeout(paintTimer);
    delete assistantMessage.stream_status;
  }
}
function updateAgentStreamingMessage(message){
  const box = $('#agentMessages');
  const index = agentMessages.indexOf(message);
  if(!box || index < 0) return;
  const row = box.querySelector(`[data-agent-message-index="${index}"]`);
  const text = row?.querySelector('.agent-message-text');
  const status = row?.querySelector('.agent-message-status');
  if(!text || !status) return renderAgentMessages();
  const follow = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  text.textContent = message.text || '';
  status.textContent = message.streaming ? message.stream_status || '等待模型回复' : '';
  status.hidden = !status.textContent;
  if(follow) box.scrollTop = box.scrollHeight;
}
function renderAgentAttachments(){
  const box = $('#agentAttachmentStrip');
  if(!box) return;
  box.innerHTML = agentAttachments.map((file, index) => `<span class="agent-attachment-chip" title="${escapeHtml(file.name || '附件')}"><span class="agent-attachment-chip-icon">${String(file.type || '').startsWith('image/') ? 'IMG' : 'FILE'}</span><span class="agent-attachment-chip-name">${escapeHtml(file.name || '未命名文件')}</span><small>${prettyBytes(file.size || 0)}</small><button type="button" data-agent-attachment-index="${index}" aria-label="移除附件">×</button></span>`).join('');
  $$('#agentAttachmentStrip [data-agent-attachment-index]').forEach(button => button.addEventListener('click', event => {
    event.stopPropagation();
    agentAttachments.splice(Number(button.dataset.agentAttachmentIndex), 1);
    renderAgentAttachments();
  }));
}
async function addAgentFiles(files){
  const list = [...(files || [])].filter(Boolean);
  if(!list.length) return;
  const existing = new Set(agentAttachments.map(file => `${file.name}|${file.size}|${file.type}|${file.lastModified || 0}`));
  for(const file of list){
    const key = `${file.name}|${file.size}|${file.type}|${file.lastModified || 0}`;
    if(existing.has(key)) continue;
    const item = await fileToData(file);
    item.lastModified = Number(file.lastModified || 0);
    if(isTextLike(file)) item.textContent = await fileToText(file);
    agentAttachments.push(item);
    existing.add(key);
  }
  renderAgentAttachments();
}
function agentPersistableMessages(messages = []){
  return (messages || []).map(message => {
    const next = {...message};
    delete next.stream_status;
    next.streaming = false;
    if(Array.isArray(next.attachments)){
      next.attachments = next.attachments.map(file => ({
        name:file.name || '',
        type:file.type || '',
        size:Number(file.size || 0),
        textContent:String(file.textContent || '').slice(0, 8000)
      }));
    }
    return next;
  });
}
async function sendAgentMessage(){
  if(agentSending) return;
  const input = $('#agentInput');
  const text = String(input?.value || '').trim();
  if(!text && !agentAttachments.length) return toast('请输入 Agent 任务或添加附件');
  const credentials = agentApimartCredentials();
  if(!credentials.api_key) return toast('请先在首页或设置中心填写 APIMart API Key');
  agentSending = true;
  const sendBtn = $('#sendAgentBtn');
  if(sendBtn){ sendBtn.disabled = true; sendBtn.textContent = '执行中...'; }
  // Finish history hydration before creating a live reply, or it can replace its object.
  await hydrateAgentHistoryFromOutput();
  const started = performance.now();
  const attachments = agentAttachments.slice();
  const userMessage = {role:'user', text, attachments, created_at:Date.now()};
  const assistantMessage = {role:'assistant', text:'', streaming:true, created_at:Date.now()};
  agentMessages.push(userMessage, assistantMessage);
  persistAgentHistory();
  input.value = '';
  renderAgentMessages();
  const badge = $('#agentThinkingBadge');
  if(badge) badge.textContent = '思考中...';
  try{
    const model = String($('#agentModelPreset')?.value || agentConfig.model || $('#chatModel')?.value || 'gpt-5.5').trim();
    agentConfig.model = model;
    saveAgentConfig();
    await runAgentLoop(text, assistantMessage, badge, started, attachments);
    assistantMessage.streaming = false;
    assistantMessage.text = assistantMessage.text || 'Agent 已完成请求，但没有返回文本结果。';
    persistAgentHistory();
    renderAgentMessages();
    agentAttachments = [];
    renderAgentAttachments();
    if(badge) badge.textContent = `完成 ${(Number((performance.now()-started)/1000)).toFixed(1)}s`;
    setTimeout(()=>{ if($('#agentThinkingBadge')) $('#agentThinkingBadge').textContent = ''; }, 2600);
  }catch(error){
    assistantMessage.streaming = false;
    assistantMessage.text = [assistantMessage.text, '请求失败：' + (error.message || error)].filter(Boolean).join('\n\n');
    persistAgentHistory();
    renderAgentMessages();
    agentAttachments = [];
    renderAgentAttachments();
    if(badge) badge.textContent = '请求失败';
  }finally{
    agentSending = false;
    if(sendBtn){ sendBtn.disabled = false; sendBtn.textContent = '发送'; }
  }
}
async function openAgentWindow(){
  const modal = $('#agentPopoutModal');
  const win = $('#agentFloatingWindow');
  if(!modal || !win) return;
  restoreAgentWindowSize();
  await loadChatModels().catch(()=>{});
  agentConfig = readAgentConfig();
  renderAgentModelOptions();
  renderAgentGenerationModelOptions();
  if(!agentSending) loadAgentHistory();
  updateAgentApiStatus();
  modal.classList.add('active');
  $('#agentOrb')?.classList.remove('show');
  bringFloatingLayer('#agentPopoutModal', '#agentFloatingWindow');
  win.style.display = '';
  win.style.left = win.style.left || 'calc(100vw - 760px)';
  win.style.top = win.style.top || '92px';
}
function closeAgentWindow(){
  $('#agentPopoutModal')?.classList.remove('active');
  $('#agentOrb')?.classList.remove('show');
}
function minimizeAgentWindow(){
  if(!$('#agentPopoutModal')?.classList.contains('active')) openAgentWindow();
  $('#agentFloatingWindow')?.style.setProperty('display','none');
  $('#agentOrb')?.classList.add('show');
}
function restoreAgentWindowFromOrb(){
  if(!$('#agentPopoutModal')?.classList.contains('active')) openAgentWindow();
  $('#agentFloatingWindow')?.style.setProperty('display','');
  $('#agentOrb')?.classList.remove('show');
  bringFloatingLayer('#agentPopoutModal', '#agentFloatingWindow');
}
function setupAgentFloatingWindow(){
  makeFloatingBox('agentFloatingWindow','agentFloatingHead',null);
  setupAgentWindowResize();
  const orb = $('#agentOrb');
  if(orb && !orb.dataset.dragReady){
    orb.dataset.dragReady = '1';
    orb.addEventListener('mousedown', e=>{
      agentOrbDragging = true;
      const r = orb.getBoundingClientRect();
      agentOrbDrag = {sx:e.clientX, sy:e.clientY, sl:r.left, st:r.top};
      e.preventDefault();
    });
    orb.addEventListener('click', e=>{
      if(Math.abs(e.clientX-agentOrbDrag.sx) < 4 && Math.abs(e.clientY-agentOrbDrag.sy) < 4) restoreAgentWindowFromOrb();
    });
    document.addEventListener('mousemove', e=>{
      if(!agentOrbDragging) return;
      const maxL = Math.max(0, window.innerWidth - 72), maxT = Math.max(0, window.innerHeight - 72);
      orb.style.left = Math.min(maxL, Math.max(0, agentOrbDrag.sl + e.clientX - agentOrbDrag.sx)) + 'px';
      orb.style.top = Math.min(maxT, Math.max(0, agentOrbDrag.st + e.clientY - agentOrbDrag.sy)) + 'px';
      orb.style.right = 'auto'; orb.style.bottom = 'auto';
    });
    document.addEventListener('mouseup', ()=>{ agentOrbDragging = false; });
  }
}
function setupAgentWindowResize(){
  const win = $('#agentFloatingWindow');
  const handle = $('#agentFloatingResize');
  if(!win || !handle || handle.dataset.resizeReady) return;
  handle.dataset.resizeReady = '1';
  let resizing = false;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let startWidth = 0;
  let startHeight = 0;
  let nextWidth = 0;
  let nextHeight = 0;
  const begin = event => {
    if(resizing || (event.button !== undefined && event.button !== 0)) return;
    const rect = win.getBoundingClientRect();
    resizing = true;
    pointerId = event.pointerId ?? null;
    startX = event.clientX;
    startY = event.clientY;
    startWidth = rect.width;
    startHeight = rect.height;
    nextWidth = startWidth;
    nextHeight = startHeight;
    win.classList.add('agent-resizing');
    document.body.classList.add('agent-resize-active');
    if(pointerId !== null){
      try{ handle.setPointerCapture(pointerId); }catch(e){}
    }
    event.preventDefault();
    event.stopPropagation();
  };
  const move = event => {
    if(!resizing || (pointerId !== null && event.pointerId !== undefined && event.pointerId !== pointerId)) return;
    const rect = win.getBoundingClientRect();
    const maxWidth = Math.max(540, window.innerWidth - rect.left - 12);
    const maxHeight = Math.max(480, window.innerHeight - rect.top - 12);
    nextWidth = Math.min(maxWidth, Math.max(540, startWidth + event.clientX - startX));
    nextHeight = Math.min(maxHeight, Math.max(480, startHeight + event.clientY - startY));
    applyAgentWindowSize(nextWidth, nextHeight, false);
    event.preventDefault();
  };
  const finish = event => {
    if(!resizing || (pointerId !== null && event?.pointerId !== undefined && event.pointerId !== pointerId)) return;
    resizing = false;
    if(pointerId !== null){
      try{ handle.releasePointerCapture(pointerId); }catch(e){}
    }
    pointerId = null;
    win.classList.remove('agent-resizing');
    document.body.classList.remove('agent-resize-active');
    applyAgentWindowSize(nextWidth, nextHeight, true);
  };
  handle.addEventListener('pointerdown', begin, true);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', finish, true);
  window.addEventListener('pointercancel', finish, true);
  handle.addEventListener('contextmenu', event => event.preventDefault());
}
function applyAgentWindowSize(width, height, persist = false){
  const win = $('#agentFloatingWindow');
  if(!win) return;
  const maxWidth = Math.max(540, window.innerWidth - 20);
  const maxHeight = Math.max(480, window.innerHeight - 20);
  const nextWidth = Math.max(540, Math.min(maxWidth, Math.round(Number(width) || 720)));
  const nextHeight = Math.max(480, Math.min(maxHeight, Math.round(Number(height) || 650)));
  win.classList.add('agent-resized');
  win.style.setProperty('--agent-window-width', `${nextWidth}px`);
  win.style.setProperty('--agent-window-height', `${nextHeight}px`);
  if(persist) localStorage.setItem(AGENT_WINDOW_SIZE_KEY, JSON.stringify({width:nextWidth,height:nextHeight}));
}
function restoreAgentWindowSize(){
  try{
    const saved = JSON.parse(localStorage.getItem(AGENT_WINDOW_SIZE_KEY) || '{}');
    if(Number(saved.width) > 0 && Number(saved.height) > 0) applyAgentWindowSize(saved.width, saved.height, false);
  }catch(e){}
}
function setupAgent(){
  const agentWindow = $('#agentFloatingWindow');
  if(agentWindow && !$('#agentHistoryPanel')){
    agentWindow.insertAdjacentHTML('beforeend','<div class="agent-history-panel" id="agentHistoryPanel" hidden><div class="agent-history-head"><strong>对话历史</strong><button class="agent-history-close" id="closeAgentHistoryBtn" title="关闭对话历史" aria-label="关闭对话历史">×</button></div><div class="agent-history-list" id="agentHistoryList"></div></div>');
  }
  const toolbar = $('.agent-toolbar');
  if(toolbar && !toolbar.dataset.layoutReady){
    const status = $('#agentApiStatus');
    const statusRow = document.createElement('div');
    const current = document.createElement('span');
    const storage = document.createElement('span');
    statusRow.className = 'agent-toolbar-status';
    current.className = 'agent-current-conversation';
    current.id = 'agentCurrentConversation';
    current.textContent = '新对话';
    storage.className = 'agent-history-storage-status';
    storage.id = 'agentHistoryStorageStatus';
    if(status) statusRow.appendChild(status);
    statusRow.appendChild(current);
    statusRow.appendChild(storage);
    toolbar.replaceChildren(statusRow);
    toolbar.dataset.layoutReady = '1';
  }
  setupAgentFloatingWindow();
  loadAgentHistory();
  renderAgentGenerationModelOptions();
  $('#agentBtn')?.addEventListener('click', openAgentWindow);
  $('#newAgentConversationBtn')?.addEventListener('click', createNewAgentConversation);
  $('#agentHistoryBtn')?.addEventListener('click', toggleAgentHistory);
  $('#closeAgentHistoryBtn')?.addEventListener('click', ()=>{ $('#agentHistoryPanel')?.classList.remove('show'); if($('#agentHistoryPanel')) $('#agentHistoryPanel').hidden = true; });
  let historySelectTimer = null;
  $('#agentHistoryList')?.addEventListener('click', event=>{
    const deleteButton = event.target.closest('[data-delete-agent-conversation]');
    if(deleteButton){
      event.preventDefault();
      event.stopPropagation();
      deleteAgentConversation(deleteButton.dataset.deleteAgentConversation);
      return;
    }
    const item = event.target.closest('[data-agent-conversation-id]');
    if(!item || item.dataset.renaming === '1' || event.target.closest('.agent-history-rename-input')) return;
    clearTimeout(historySelectTimer);
    historySelectTimer = setTimeout(()=>{
      if(item.isConnected && item.dataset.renaming !== '1') selectAgentConversation(item.dataset.agentConversationId);
    }, 220);
  });
  $('#agentHistoryList')?.addEventListener('dblclick', event=>{
    const item = event.target.closest('[data-agent-conversation-id]');
    if(!item || event.target.closest('[data-delete-agent-conversation]')) return;
    clearTimeout(historySelectTimer);
    event.preventDefault();
    event.stopPropagation();
    renameAgentConversation(item.dataset.agentConversationId, item);
  });
  $('#closeAgentWindow')?.addEventListener('click', closeAgentWindow);
  $('#minimizeAgentWindow')?.addEventListener('click', minimizeAgentWindow);
  $('#agentOrb')?.addEventListener('dblclick', restoreAgentWindowFromOrb);
  $('#sendAgentBtn')?.addEventListener('click', sendAgentMessage);
  $('#agentInput')?.addEventListener('keydown', e=>{
    if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendAgentMessage(); }
  });
  const composer = $('#agentInput')?.closest('.agent-composer');
  if(composer && !composer.dataset.fileReady){
    composer.dataset.fileReady = '1';
    ['dragenter','dragover'].forEach(type=>composer.addEventListener(type, event=>{ event.preventDefault(); composer.classList.add('drag-active'); }));
    ['dragleave','drop'].forEach(type=>composer.addEventListener(type, event=>{ event.preventDefault(); composer.classList.remove('drag-active'); }));
    composer.addEventListener('drop', event=>{ addAgentFiles(event.dataTransfer?.files || []).catch(error=>toast(error.message || '附件读取失败')); });
  }
  composer?.addEventListener('paste', event=>{
    const files = event.clipboardData?.files;
    if(files && files.length){
      event.preventDefault();
      addAgentFiles(files).catch(error=>toast(error.message || '剪贴板文件读取失败'));
    }
  });
  renderAgentAttachments();
  updateAgentHistoryStorageStatus();
  $('#agentModelPreset')?.addEventListener('change', ()=>{ agentConfig.model = $('#agentModelPreset').value; saveAgentConfig(); });
  $('#agentImageModelPreset')?.addEventListener('change', ()=>{ agentConfig.image_model = $('#agentImageModelPreset').value; saveAgentConfig(); });
  $('#agentVideoModelPreset')?.addEventListener('change', ()=>{ agentConfig.video_model = $('#agentVideoModelPreset').value; saveAgentConfig(); });
  $('#agentPopoutModal')?.addEventListener('pointerdown', ()=>bringFloatingLayer('#agentPopoutModal','#agentFloatingWindow'), true);
}
function clearChat(){
  const c = getCurrentChat();
  if(!confirm('确定清空当前聊天？')) return;
  c.messages = [];
  c.updated_at = Date.now();
  chatImages = [];
  chatMessages = c.messages;
  persistChatHistory();
  renderChatList();
  renderChat();
}
function clearChatImages(){ chatImages = []; renderChatAttachments(); }


function applyPermissionUI(){
  document.body.classList.toggle('remote-client', !isLocalClient);
  const blocked = ['lan','settings']; // 公网访问页允许局域网/公网访问端查看只读信息
  $$('.nav').forEach(btn => {
    if(blocked.includes(btn.dataset.page)) btn.style.display = isLocalClient ? '' : 'none';
  });
  // 手机端主要用于局域网/公网访问，永远不显示设置入口；本机管理设置请使用 PC 端。
  $$('.mobile-ui .nav[data-page="settings"]').forEach(btn => btn.style.display = 'none');
  ['saveLanBtn','saveSettingsBtn','startPublicBtn','stopPublicBtn','checkUpdateBtn'].forEach(id => {
    const el = document.getElementById(id);
    if(el) el.disabled = !isLocalClient;
  });
  const clearAllBtn = $('#clearAllCacheBtn');
  if(clearAllBtn){
    clearAllBtn.disabled = !isLocalClient;
    clearAllBtn.title = isLocalClient ? '清除软件所有数据' : '只有主机端可以清除所有数据';
    clearAllBtn.textContent = isLocalClient ? '清除软件所有数据' : '只有主机端可以清除所有数据';
  }
  ['publicProvider','publicPassword','publicPermission','cloudflaredPath','ngrokPath','manualPublicUrl','lanEnabled','servicePort','appName','outputDir'].forEach(id => {
    const el = document.getElementById(id);
    if(el && !isLocalClient) el.disabled = true;
  });
  if($('#saveConfigBtn')) $('#saveConfigBtn').textContent = '保存当前设置';
  $('#publicHelpCard')?.classList.toggle('hidden', !isLocalClient);
  $('#publicAdminGrid')?.classList.toggle('hidden', !isLocalClient);
  $('#publicReadonlyCard')?.classList.toggle('hidden', isLocalClient);
  updateVideoOwnerScopeUi();
  if(!isLocalClient && ($('#page-lan')?.classList.contains('active') || $('#page-settings')?.classList.contains('active'))){
    setPage('home');
  }
}

function setPage(name){
  const previousPage = document.querySelector('.page.active')?.id || '';
  if(name === 'midjourney' && previousPage !== 'page-midjourney'){
    // Midjourney always opens on Imagine; each tab's saved form values remain intact.
    mjState.tab = 'imagine';
  }
  $$('.nav').forEach(n => {
    const active = n.dataset.page === name;
    n.classList.toggle('active', active);
    if(active) n.setAttribute('aria-current', 'page');
    else n.removeAttribute('aria-current');
  });
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
  repairMobileBottomNav();
  setRealtimePanelMode((name === 'video' || name === 'video-manage') ? 'video' : 'image');
  updateVideoOwnerScopeUi();
  if(name === 'images') loadImages();
  if(name === 'video'){ syncVideoApiKeyFromHome(); loadVideoTasks(); }
  if(name === 'video-manage') { lastVideoManageSignature = ''; renderVideoLibrary(); loadVideoTasks(); }
  if(name === 'history') { currentBatchFilter = currentBatchFilter || 'all'; loadBatches({history:true}).finally(forceRenderHistory); }
  if(name === 'api') loadLogs();
  if(name === 'logs') loadLogs();
  if(name === 'tools') syncToolConfigFromHome();
  if(name === 'chat') { syncChatConfigFromHome(); renderChat(); setPanelCollapsed(true); }
  if(name === 'public') refreshPublicStatus();
  if(name === 'midjourney') renderMidjourneyTab();
}

$$('#sidebar .nav').forEach(btn => btn.setAttribute('aria-label', btn.title || btn.textContent.trim()));
$$('.nav[data-page]').forEach(btn => btn.addEventListener('click', () => setPage(btn.dataset.page === 'batches' ? 'history' : btn.dataset.page)));
$$('[data-appearance-open]').forEach(button=>button.addEventListener('click',cycleThemeMode));
$$('#themePopover [data-theme]').forEach(btn=>btn.addEventListener('click',()=>setThemeModeAndSave(btn.dataset.theme)));
$('#themePanelCloseBtn')?.addEventListener('click',()=>$('#themePopover')?.classList.remove('show'));
document.addEventListener('click', e=>{ if(!e.target.closest('[data-appearance-open]') && !e.target.closest('#themePopover')) $('#themePopover')?.classList.remove('show'); });
document.addEventListener('click', async e=>{ const btn=e.target.closest('.icon-copy[data-copy-target]'); if(!btn) return; e.preventDefault(); const el=$('#'+btn.dataset.copyTarget); await copyTextSmart(el?.value || el?.textContent || '', '内容'); toast('已复制'); });


function ensurePublicLoginUI(){
  let box = $('#publicLoginOverlay');
  if(box) return box;
  box = document.createElement('div');
  box.id = 'publicLoginOverlay';
  box.className = 'public-login-overlay';
  box.innerHTML = `<div class="public-login-card">
    <div class="brand">公网访问验证</div>
    <p>请输入访问密码，验证通过后本设备 7 天内不用重复输入。</p>
    <input id="publicLoginPassword" type="password" placeholder="访问密码" />
    <button id="publicLoginBtn" class="primary">进入系统</button>
    <div id="publicLoginError" class="public-login-error"></div>
  </div>`;
  document.body.appendChild(box);
  $('#publicLoginBtn').addEventListener('click', submitPublicLogin);
  $('#publicLoginPassword').addEventListener('keydown', e=>{ if(e.key==='Enter') submitPublicLogin(); });
  return box;
}
function showPublicLogin(message=''){
  const box = ensurePublicLoginUI();
  box.classList.add('active');
  if($('#publicLoginError')) $('#publicLoginError').textContent = message || '';
  setTimeout(()=>$('#publicLoginPassword')?.focus(), 80);
}
function hidePublicLogin(){ $('#publicLoginOverlay')?.classList.remove('active'); }
async function submitPublicLogin(){
  const password = $('#publicLoginPassword')?.value || '';
  try{
    const res = await fetch('/api/public_login', {method:'POST', headers:{'Content-Type':'application/json','X-Client-Id':getClientId()}, body:JSON.stringify({password})});
    const data = await res.json().catch(()=>({}));
    if(!res.ok || !data.ok) throw new Error(data.error || '密码验证失败');
    rememberPublicAccess(data.access || password, data.remember_days || 7);
    hidePublicLogin();
    await startup();
    toast('公网访问已登录，本设备 7 天内免输入密码');
  }catch(e){
    if($('#publicLoginError')) $('#publicLoginError').textContent = e.message || '密码错误';
  }
}

async function loadConfig(){
  let c = await api('/api/config');
  isLocalClient = c.is_local_client !== false;
  isPublicClient = c.is_public_client === true;
  c = mergeClientSettings(c);
  runtimeConfigSnapshot = {...c};
  // The Midjourney entry page is always Imagine, regardless of the tab used last time.
  mjState.tab = 'imagine';
  // 局域网访问端使用自己的本地 API Key 配置，不覆盖服务端全局设置。
  if(!isLocalClient){
    const localDeviceCfg = loadClientConfig();
    c = {...c, ...localDeviceCfg, api_key: localDeviceCfg.api_key || c.api_key || ''};
    c.public_password = '';
  }
  const rootClientCfg = loadLegacyClientConfig();
  const initialPlatform = normalizeImagePlatformValue(localStorage.getItem(IMAGE_PLATFORM_ACTIVE_KEY) || 'apimart');
  $$('#imageApiPlatformSwitch .platform-btn').forEach(btn=>btn.classList.toggle('active', normalizeImagePlatformValue(btn.dataset.platform) === initialPlatform));
  localStorage.setItem(IMAGE_PLATFORM_ACTIVE_KEY, initialPlatform);
  const savedPlatformCfg = loadClientConfig(initialPlatform);
  const serverPlatform = normalizeImagePlatformValue(c.image_api_platform || (/grsaiapi\.com|grsai\.dakka\.com\.cn/i.test(c.api_endpoint || '') ? 'grsai' : 'apimart'));
  const useServerAsSeed = isLocalClient && serverPlatform === initialPlatform && !Object.keys(savedPlatformCfg).length;
  const platformCfg = sanitizePlatformEndpoint({ ...defaultPlatformConfig(initialPlatform), ...(useServerAsSeed ? c : {}), ...savedPlatformCfg, image_api_platform: initialPlatform }, initialPlatform);
  applyImagePlatformFields(platformCfg, initialPlatform);
  updateOfficialImageOptions();
  window.localAppearance?.refresh();
  window.liquidGlassSettings?.load(c.liquid_glass);
  $('#concurrency').value = c.concurrency || 30;
  $('#retryTimes').value = c.retry_times || 2;
  $('#repeatCount').value = c.repeat_count || 1;
  $('#lanEnabled').checked = !!c.lan_enabled;
  if($('#appName')) $('#appName').value = c.app_name || 'TENYING_AI 1.0';
  $('#outputDir').value = c.output_dir || '';
  updateRuntimeDataDirHint(c);
  $('#logKeepDays').value = c.log_keep_days || 3;
  $('#pollInterval').value = c.poll_interval_ms || 800;
  $('#timeoutSeconds').value = c.timeout_seconds || 1200;
  if($('#apimartProxyUrl')) $('#apimartProxyUrl').value = c.apimart_proxy_url || '';
  if($('#backgroundKeepalive')) $('#backgroundKeepalive').checked = c.background_keepalive !== false;
  if($('#deviceDataIsolation')) $('#deviceDataIsolation').checked = c.device_data_isolation !== false;
  if($('#promptMultilineTasks')) $('#promptMultilineTasks').checked = c.prompt_multiline_tasks !== false;
  if($('#promptLibraryPermissionShared')) $('#promptLibraryPermissionShared').checked = c.prompt_library_permission_shared === true;
  if($('#announcementUrl')) $('#announcementUrl').value = c.announcement_url || 'https://apimart.ai/zh/log-updates';
  if($('#announcementCustomEnabled')) $('#announcementCustomEnabled').checked = c.announcement_custom_enabled === true;
  if($('#appVersionText')) $('#appVersionText').textContent = c.app_version || c.version || '-';
  if($('#updateAutoCheck')) $('#updateAutoCheck').checked = c.update_auto_check !== false;
  if(c.update_last_check){
    softwareUpdateInfo = c.update_last_check;
    renderSoftwareUpdateInfo(c.update_last_check);
  }
  renderAnnouncementCustomEditor(Array.isArray(c.announcement_custom_items) && c.announcement_custom_items.length ? c.announcement_custom_items : ((c.announcement_custom_title || c.announcement_custom_content) ? [{ title:c.announcement_custom_title || '', content:c.announcement_custom_content || '', tag:'自定义' }] : []));
  updateAppTitle(c.app_name || 'TENYING_AI 1.0');
  updateLanDisplay(c);
  if($('#publicProvider')) $('#publicProvider').value = c.public_provider || 'cloudflare';
  if($('#publicPassword')) $('#publicPassword').value = c.public_password || '';
  if($('#publicPermission')) $('#publicPermission').value = c.public_permission || 'generate';
  if($('#cloudflaredPath')) $('#cloudflaredPath').value = c.cloudflared_path || 'cloudflared';
  if($('#ngrokPath')) $('#ngrokPath').value = c.ngrok_path || 'ngrok';
  if($('#manualPublicUrl')) $('#manualPublicUrl').value = (c.public_url || '').split('?')[0] || '';
  updatePublicStatus(c.public_status || {running: !!c.public_enabled, url: c.public_url || '', logs: []}, c);
  syncToolConfigFromHome();
  loadChatConfig(c);
  applyPermissionUI();
  enableKeepAlive($('#backgroundKeepalive')?.checked);
}

function fileToData(file){
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = () => resolve({name:file.name, type:file.type, size:file.size || 0, data:reader.result});
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
function updateRuntimeDataDirHint(cfgOrDir){
  const input = $('#outputDir');
  if(!input) return;
  let hint = $('#runtimeDataDirHint');
  if(!hint){
    hint = document.createElement('div');
    hint.id = 'runtimeDataDirHint';
    hint.className = 'field-help runtime-data-dir-hint';
    input.insertAdjacentElement('afterend', hint);
  }
  const isObj = cfgOrDir && typeof cfgOrDir === 'object';
  const outDir = String(isObj ? (cfgOrDir.output_dir || '') : (cfgOrDir || input.value || '')).trim();
  const runtimeDir = String(isObj ? (cfgOrDir.output_runtime_data_dir || '') : '').trim()
    || (outDir ? `${outDir.replace(/[\\\/]+$/, '')}\\运行数据目录` : '');
  hint.textContent = runtimeDir
    ? `运行数据目录：${runtimeDir}`
    : '设置输出目录后，程序运行数据会同步到输出目录里的“运行数据目录”文件夹。';
}
function getVideoDurationSeconds(file){
  return new Promise((resolve)=>{
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let done = false;
    let triedSeek = false;
    const finish = (val)=>{
      if(done) return;
      const n = Number(val);
      if(!Number.isFinite(n) || n <= 0) return;
      done=true; clearTimeout(timer); URL.revokeObjectURL(url); resolve(n);
    };
    const giveUp = ()=>{ if(done) return; done=true; URL.revokeObjectURL(url); resolve(NaN); };
    const tryRead = ()=>{
      if(done) return;
      if(Number.isFinite(Number(v.duration)) && Number(v.duration) > 0) return finish(v.duration);
      // 部分 mp4/mov 在 Windows/Electron loadedmetadata 会先返回 0/Infinity，seek 到极大时间后才给真实 duration。
      if(!triedSeek){
        triedSeek = true;
        try { v.currentTime = 1e101; } catch {}
        setTimeout(()=>finish(v.duration), 900);
      }
    };
    const timer = setTimeout(giveUp, 15000);
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = tryRead;
    v.onloadeddata = tryRead;
    v.oncanplay = tryRead;
    v.ondurationchange = tryRead;
    v.ontimeupdate = tryRead;
    v.onerror = ()=>giveUp();
    v.src = url;
  });
}
function videoDurationText(sec){
  if(!Number.isFinite(Number(sec))) return '';
  return `${Number(sec).toFixed(1)} 秒`;
}
function fileToText(file){
  return new Promise((resolve)=>{
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').slice(0, 120000));
    reader.onerror = () => resolve('');
    reader.readAsText(file);
  });
}
function isTextLike(file){
  const name = (file.name || '').toLowerCase();
  return /^text\//.test(file.type || '') || /\.(txt|md|csv|json|xml|html|css|js|ts|py|log|yaml|yml)$/i.test(name);
}
function prettyBytes(n){
  n = Number(n || 0);
  if(n < 1024) return n + ' B';
  if(n < 1024*1024) return (n/1024).toFixed(1) + ' KB';
  return (n/1024/1024).toFixed(1) + ' MB';
}
function mjFileKey(file){ return [file?.name || '', file?.size || 0, file?.lastModified || 0, file?.type || ''].join('::'); }
function getMjInputFiles(input){ return Array.isArray(input?._mjFiles) ? input._mjFiles.slice() : Array.from(input?.files || []); }
function setMjInputFiles(input, files=[]){
  if(!input) return;
  const dt = new DataTransfer();
  const list = Array.isArray(files) ? files : [];
  list.forEach(file=>{ try{ dt.items.add(file); }catch{} });
  input.files = dt.files;
  input._mjFiles = list.slice();
}
function mergeMjInputFiles(input, incoming=[]){
  if(!input) return;
  const base = input.multiple ? getMjInputFiles(input) : [];
  const seen = new Set(base.map(mjFileKey));
  const list = input.multiple ? base.slice() : [];
  Array.from(incoming || []).forEach(file=>{
    const key = mjFileKey(file);
    if(input.multiple){ if(seen.has(key)) return; seen.add(key); list.push(file); }
    else { list.splice(0, list.length, file); }
  });
  setMjInputFiles(input, list);
  try { input.value = ''; } catch {}
}
function removeMjInputFile(input, idx){
  if(!input) return;
  const list = getMjInputFiles(input);
  list.splice(Number(idx || 0), 1);
  setMjInputFiles(input, list);
  try { input.value = ''; } catch {}
}
function fileIcon(it){
  const t = String(it.type || '').toLowerCase();
  const n = String(it.name || '').toLowerCase();
  if(t.startsWith('image/')) return '🖼';
  if(t.includes('pdf') || n.endsWith('.pdf')) return '📕';
  if(/\.(doc|docx)$/i.test(n)) return '📘';
  if(/\.(xls|xlsx|csv)$/i.test(n)) return '📊';
  if(/\.(zip|rar|7z)$/i.test(n)) return '🗜';
  return '📄';
}

// V1.0.66: file-backed recent uploads; large video/audio files stay in the output runtime directory.
function normalizeRecentUploadLimit(value, fallback=RECENT_UPLOAD_DEFAULT_LIMIT){
  const parsed = Math.round(Number(value));
  if(!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, parsed));
}
function queueRecentUploadWrite(work){
  const next = recentUploadWriteChain.then(work, work);
  recentUploadWriteChain = next.catch(()=>{});
  return next;
}
function recentUploadSourceUrl(row={}){
  return withPublicAccess(row.source_url || row.url || row.download_url || '');
}
function recentUploadSourceLabel(row={}){
  return row.source === 'ref' ? '参考图' : '主图';
}
function applyRecentUploadSettings(settings={}){
  recentUploadSettings = {
    image_limit: normalizeRecentUploadLimit(settings?.image_limit, recentUploadSettings.image_limit || RECENT_UPLOAD_DEFAULT_LIMIT),
    video_limit: normalizeRecentUploadLimit(settings?.video_limit, recentUploadSettings.video_limit || RECENT_UPLOAD_DEFAULT_LIMIT),
    audio_limit: normalizeRecentUploadLimit(settings?.audio_limit, recentUploadSettings.audio_limit || RECENT_UPLOAD_DEFAULT_LIMIT),
    reference_image_limit: normalizeRecentUploadLimit(settings?.reference_image_limit, recentUploadSettings.reference_image_limit || RECENT_UPLOAD_DEFAULT_LIMIT)
  };
}
function recentUploadItemsForKind(kind=''){
  return kind === 'image' ? recentUploadItems : (recentVideoUploadItems[kind] || []);
}
function recentUploadLimitForKind(kind=''){
  if(kind === 'image') return recentUploadSettings.image_limit;
  if(kind === 'video') return recentUploadSettings.video_limit;
  if(kind === 'audio') return recentUploadSettings.audio_limit;
  return recentUploadSettings.reference_image_limit;
}
function setRecentUploadItemsForKind(kind='', rows=[]){
  const list = Array.isArray(rows) ? rows : [];
  if(kind === 'image') recentUploadItems = list;
  else if(['video','audio','reference_image'].includes(kind)) recentVideoUploadItems[kind] = list;
}
function renderRecentUploadPanels(){
  renderRecentUploadPanel();
  renderRecentVideoUploadPanel();
}
function mergeRecentUploadItem(item={}, options={}){
  const kind = String(item?.kind || '');
  if(!['image','video','audio','reference_image'].includes(kind) || !item?.id) return false;
  const next = [item, ...recentUploadItemsForKind(kind).filter(row=>String(row?.id || '') !== String(item.id))]
    .sort((a,b)=>Number(b?.created_at || 0) - Number(a?.created_at || 0))
    .slice(0, recentUploadLimitForKind(kind));
  setRecentUploadItemsForKind(kind, next);
  if(options.render !== false) renderRecentUploadPanels();
  return true;
}
function removeRecentUploadItem(id='', kind='', options={}){
  const key = String(id || '');
  if(!key || !['image','video','audio','reference_image'].includes(kind)) return false;
  const rows = recentUploadItemsForKind(kind);
  const next = rows.filter(row=>String(row?.id || '') !== key);
  const changed = next.length !== rows.length;
  setRecentUploadItemsForKind(kind, next);
  const blobUrl = recentUploadPendingBlobUrls.get(key);
  if(blobUrl){
    recentUploadPendingBlobUrls.delete(key);
    try{ URL.revokeObjectURL(blobUrl); }catch{}
  }
  if(changed && options.render !== false) renderRecentUploadPanels();
  return changed;
}
function addPendingRecentUploadItem(file, kind='', source=''){
  if(kind !== 'image' || !(file instanceof Blob)) return '';
  const id = `pending_recent_${Date.now().toString(36)}_${(++recentUploadPendingSequence).toString(36)}`;
  const blobUrl = URL.createObjectURL(file);
  recentUploadPendingBlobUrls.set(id, blobUrl);
  mergeRecentUploadItem({
    id,
    kind,
    source,
    name:String(file.name || 'uploaded-image'),
    mime_type:String(file.type || 'image/*'),
    size:Number(file.size || 0),
    created_at:Date.now(),
    source_url:blobUrl,
    pending:true
  });
  return id;
}
function settlePendingRecentUploadItem(id='', kind='', payload={}){
  if(payload?.settings) applyRecentUploadSettings(payload.settings);
  removeRecentUploadItem(id, kind, {render:false});
  if(payload?.item) mergeRecentUploadItem(payload.item, {render:false});
  renderRecentUploadPanels();
}
function applyRecentUploadResponse(payload={}){
  const all = Array.isArray(payload.items) ? payload.items : [];
  applyRecentUploadSettings(payload.settings);
  recentUploadItems = all.filter(row=>row?.kind === 'image').slice(0, recentUploadSettings.image_limit);
  recentVideoUploadItems = {
    video: all.filter(row=>row?.kind === 'video').slice(0, recentUploadSettings.video_limit),
    audio: all.filter(row=>row?.kind === 'audio').slice(0, recentUploadSettings.audio_limit),
    reference_image: all.filter(row=>row?.kind === 'reference_image').slice(0, recentUploadSettings.reference_image_limit)
  };
  renderRecentUploadPanels();
}
function renderRecentUploadPanel(){
  const grid = $('#recentUploadGrid');
  const count = $('#recentUploadCount');
  const clear = $('#clearRecentUploadsBtn');
  if(count) count.textContent = `${recentUploadItems.length} / ${recentUploadSettings.image_limit}`;
  if(clear) clear.disabled = !recentUploadItems.length;
  if(!grid) return;
  if(!recentUploadItems.length){
    grid.innerHTML = '<div class="recent-upload-empty">暂无上传图片</div>';
    return;
  }
  grid.innerHTML = recentUploadItems.map(row=>{
    const source = recentUploadSourceLabel(row);
    const src = recentUploadSourceUrl(row);
    const name = escapeHtml(row.name || 'uploaded-image.png');
    const pending = row.pending === true;
    const actionText = pending ? '正在保存到最近上传缓存' : '可拖到图片上传区复用，左键单击预览，左键双击添加为主图，右键双击添加为参考图';
    return `<button class="recent-upload-item${pending ? ' is-pending' : ''}" type="button" draggable="${pending ? 'false' : 'true'}" data-recent-upload-id="${escapeHtml(row.id)}" title="${name} · ${actionText}" aria-busy="${pending ? 'true' : 'false'}"><span class="recent-upload-item-media"><img src="${src}" alt="${name}" loading="eager" fetchpriority="high" decoding="async" draggable="false" /></span><span class="recent-upload-item-source ${row.source === 'ref' ? 'is-ref' : ''}">${source}</span><span class="recent-upload-item-name">${name}</span></button>`;
  }).join('');
}
function recentVideoUploadAudioIcon(){
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4zm12.2-2.4a1 1 0 0 1 1.4.1 6.3 6.3 0 0 1 0 8.6 1 1 0 1 1-1.5-1.3 4.3 4.3 0 0 0 0-6 1 1 0 0 1 .1-1.4zm2.7-2.5a1 1 0 0 1 1.4.1 10 10 0 0 1 0 13.4 1 1 0 1 1-1.5-1.3 8 8 0 0 0 0-10.8 1 1 0 0 1 .1-1.4z"/></svg>';
}
function renderRecentVideoUploadLane(kind, selector, emptyText){
  const grid = $(selector);
  if(!grid) return;
  const rows = recentVideoUploadItems[kind] || [];
  if(!rows.length){
    grid.innerHTML = `<div class="recent-video-upload-empty">${emptyText}</div>`;
    return;
  }
  grid.innerHTML = rows.map(row=>{
    const name = escapeHtml(row.name || 'uploaded-media');
    const source = recentUploadSourceUrl(row);
    if(kind === 'video'){
      return `<button class="recent-video-upload-item is-video" type="button" draggable="true" data-recent-video-upload-id="${escapeHtml(row.id)}" title="${name} · 可拖到主任务视频区复用，单击预览，双击加入主任务视频"><span class="recent-video-upload-media"><span class="video-first-frame" data-src="${source}"><span class="video-lazy-icon">▶</span><small>加载封面</small></span><span class="recent-video-upload-badge">视频</span></span><span class="recent-video-upload-name">${name}</span></button>`;
    }
    if(kind === 'audio'){
      return `<button class="recent-video-upload-item is-audio" type="button" draggable="true" data-recent-video-upload-id="${escapeHtml(row.id)}" title="${name} · 可拖到主任务视频区作为参考音频，单击预览，双击加入参考音频"><span class="recent-video-upload-media recent-video-upload-audio">${recentVideoUploadAudioIcon()}<span class="recent-video-upload-badge">音频</span></span><span class="recent-video-upload-name">${name}</span></button>`;
    }
    return `<button class="recent-video-upload-item is-reference" type="button" draggable="true" data-recent-video-upload-id="${escapeHtml(row.id)}" title="${name} · 可拖到参考图区复用，单击预览，双击加入参考图"><span class="recent-video-upload-media"><img src="${source}" alt="${name}" loading="lazy" decoding="async" draggable="false" /><span class="recent-video-upload-badge">参考图</span></span><span class="recent-video-upload-name">${name}</span></button>`;
  }).join('');
  if(kind === 'video') initLazyVideoFirstFrames(grid);
}
function renderRecentVideoUploadPanel(){
  const panel = $('#recentVideoUploadPanel');
  if(!panel) return;
  const total = Object.values(recentVideoUploadItems).reduce((sum, rows)=>sum + rows.length, 0);
  const count = $('#recentVideoUploadCount');
  const clear = $('#clearRecentVideoUploadsBtn');
  if(count) count.textContent = `${total} 条`;
  if(clear) clear.disabled = !total;
  renderRecentVideoUploadLane('video', '#recentVideoUploadVideos', '暂无最近上传视频');
  renderRecentVideoUploadLane('audio', '#recentVideoUploadAudios', '暂无最近上传音频');
  renderRecentVideoUploadLane('reference_image', '#recentVideoUploadReferences', '暂无最近上传参考图');
}
async function refreshRecentUploadPanel(){
  try{
    applyRecentUploadResponse(await api('/api/recent_uploads'));
  }catch(error){
    recentUploadItems = [];
    recentVideoUploadItems = { video: [], audio: [], reference_image: [] };
    renderRecentUploadPanel();
    renderRecentVideoUploadPanel();
    console.warn('[recent-upload-cache] load failed:', error);
  }
}
function recentUploadQuery(file, kind, source){
  const query = new URLSearchParams({
    name:String(file?.name || 'uploaded-file'),
    kind,
    source
  });
  return `/api/recent_uploads/upload?${query.toString()}`;
}
function cacheRecentMediaFiles(files, kind, source){
  const list = [...(files || [])].filter(file=>file instanceof Blob && Number(file.size || 0) > 0);
  if(!list.length) return Promise.resolve();
  const pendingIds = list.map(file=>addPendingRecentUploadItem(file, kind, source));
  return queueRecentUploadWrite(async()=>{
    for(let index = 0; index < list.length; index += 1){
      const file = list[index];
      const pendingId = pendingIds[index];
      try{
        const result = await api(recentUploadQuery(file, kind, source), {
          method:'POST',
          headers:{'Content-Type':String(file.type || 'application/octet-stream')},
          body:file
        });
        if(pendingId) settlePendingRecentUploadItem(pendingId, kind, result);
        else if(result?.item) {
          if(result?.settings) applyRecentUploadSettings(result.settings);
          mergeRecentUploadItem(result.item);
        }
      }catch(error){
        if(pendingId) removeRecentUploadItem(pendingId, kind);
        console.warn('[recent-upload-cache] save failed:', error);
      }
    }
    await refreshRecentUploadPanel();
  }).catch(error=>console.warn('[recent-upload-cache] refresh failed:', error));
}
function cacheRecentUploadedFiles(files, source='main'){
  const imageFiles = [...(files || [])].filter(file=>file instanceof Blob && (String(file.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(String(file.name || ''))));
  return cacheRecentMediaFiles(imageFiles, 'image', source === 'ref' ? 'ref' : 'main');
}
function cacheRecentVideoUploadedFiles(files, kind){
  return cacheRecentMediaFiles(files, kind, kind === 'reference_image' ? 'video_ref' : kind);
}
async function recentUploadFileFromRow(row={}){
  const url = recentUploadSourceUrl(row);
  if(!url) throw new Error('最近上传素材源文件不存在');
  const response = await fetch(url, { headers:assetSourceHeaders() });
  if(!response.ok) throw new Error(`读取最近上传素材失败 (${response.status})`);
  const blob = await response.blob();
  return new File([blob], row.name || 'uploaded-file', {
    type:blob.type || row.mime_type || 'application/octet-stream',
    lastModified:Number(row.created_at || Date.now())
  });
}
function recentUploadDragPayload(dataTransfer){
  try{
    const raw = dataTransfer?.getData('application/x-laig-recent-upload') || '';
    const payload = raw ? JSON.parse(raw) : null;
    return payload && payload.id ? payload : null;
  }catch{ return null; }
}
function recentUploadDragRowById(id=''){
  const needle = String(id || '');
  if(!needle) return null;
  return recentUploadItems.find(row=>String(row?.id || '') === needle)
    || recentVideoUploadRowById(needle)
    || null;
}
function setRecentUploadDragData(event, row={}){
  const source = recentUploadSourceUrl(row);
  const name = String(row.name || 'recent-upload');
  const kind = String(row.kind || '').trim();
  if(!source || !kind || !event?.dataTransfer) return false;
  const payload = JSON.stringify({ id:String(row.id || ''), kind, name });
  try{ event.dataTransfer.setData('application/x-laig-recent-upload', payload); }catch{}
  try{ event.dataTransfer.setData('text/uri-list', withPublicAccess(source)); }catch{}
  try{ event.dataTransfer.setData('text/plain', withPublicAccess(source)); }catch{}
  try{
    const mime = row.mime_type || (kind === 'audio' ? 'audio/*' : kind === 'video' ? 'video/*' : 'image/*');
    event.dataTransfer.setData('DownloadURL', `${mime}:${name}:${new URL(withPublicAccess(source), location.href).href}`);
  }catch{}
  if(kind === 'image' || kind === 'reference_image'){
    setImageDragData(event, { fullUrl:source, filename:name, skipNativeDrag:true });
    showDragOriginalBadge(event);
  }else{
    try{ event.dataTransfer.effectAllowed = 'copy'; }catch{}
    toast('拖动中：将使用原始素材');
  }
  return true;
}
async function handleRecentUploadDrop(event, target=''){
  const payload = recentUploadDragPayload(event?.dataTransfer);
  if(!payload) return false;
  event.preventDefault();
  const row = recentUploadDragRowById(payload.id);
  if(!row){
    toast('该最近上传素材已过期或已被清理');
    return true;
  }
  const kind = String(row.kind || '');
  const isImage = kind === 'image' || kind === 'reference_image';
  try{
    if(target === 'main' || target === 'ref'){
      if(!isImage){
        toast('视频和音频请拖到视频编辑的主任务视频区');
        return true;
      }
      const before = target === 'main' ? mainImages.length : refImages.length;
      await addFiles([await recentUploadFileFromRow(row)], target, {cache:false});
      if((target === 'main' ? mainImages.length : refImages.length) > before) toast(`已将“${row.name || '图片'}”加入${target === 'main' ? '主图' : '参考图'}`);
      return true;
    }
    if(target === 'video'){
      if(kind !== 'video' && kind !== 'audio'){
        toast('图片请拖到视频编辑的参考图区');
        return true;
      }
      const before = kind === 'video' ? videoFilesData.length : videoAudioFilesData.length;
      await handleVideoFile([await recentUploadFileFromRow(row)], {cache:false});
      const after = kind === 'video' ? videoFilesData.length : videoAudioFilesData.length;
      if(after > before) toast(`已将“${row.name || '素材'}”加入${kind === 'video' ? '主任务视频' : '参考音频'}`);
      return true;
    }
    if(target === 'video_ref'){
      if(!isImage){
        toast('视频和音频请拖到主任务视频区');
        return true;
      }
      const before = videoRefImages.length;
      await handleVideoRefs([await recentUploadFileFromRow(row)], {cache:false, silent:true});
      if(videoRefImages.length > before) toast(`已将“${row.name || '图片'}”加入视频参考图`);
      return true;
    }
  }catch(error){
    toast(error.message || '读取最近上传素材失败');
    return true;
  }
  return false;
}
function cancelRecentUploadPreview(id){
  const timer = recentUploadPreviewTimers.get(id);
  if(timer) window.clearTimeout(timer);
  recentUploadPreviewTimers.delete(id);
}
function previewRecentUploadImage(id){
  const row = recentUploadItems.find(item=>item.id === id);
  const src = row ? recentUploadSourceUrl(row) : '';
  if(!src){ toast('最近上传图片源文件不存在'); return; }
  showPreview(src, { model:'最近上传图片', fullUrl:src, filename:row.name || 'uploaded-image.png' });
}
function scheduleRecentUploadPreview(id){
  cancelRecentUploadPreview(id);
  const timer = window.setTimeout(()=>{
    recentUploadPreviewTimers.delete(id);
    previewRecentUploadImage(id);
  }, 220);
  recentUploadPreviewTimers.set(id, timer);
}
async function addRecentUploadAsMain(id){
  return addRecentUploadToTarget(id, 'main');
}
async function addRecentUploadAsReference(id){
  return addRecentUploadToTarget(id, 'ref');
}
async function addRecentUploadToTarget(id, target='main'){
  const row = recentUploadItems.find(item=>item.id === id);
  if(!row) return;
  try{
    const file = await recentUploadFileFromRow(row);
    const item = await batchImageFileToItem(file);
    const isReference = target === 'ref';
    (isReference ? refImages : mainImages).push(item);
    renderThumbs();
    calcEstimate();
    prestagePublicBatchMedia([item]);
    toast(`已将“${row.name || '图片'}”添加为${isReference ? '参考图' : '主图'}`);
  }catch(error){
    toast(error.message || '读取最近上传图片失败');
  }
}
function registerRecentUploadReferenceClick(id=''){
  const key = String(id || '');
  if(!key) return;
  const previous = recentUploadReferenceClickTimers.get(key);
  if(previous){
    window.clearTimeout(previous);
    recentUploadReferenceClickTimers.delete(key);
    addRecentUploadAsReference(key);
    return;
  }
  recentUploadReferenceClickTimers.set(key, window.setTimeout(()=>recentUploadReferenceClickTimers.delete(key), 480));
}
function recentVideoUploadRowById(id){
  return ['video','audio','reference_image']
    .flatMap(kind=>recentVideoUploadItems[kind] || [])
    .find(item=>item.id === id) || null;
}
function cancelRecentVideoUploadPreview(id){
  const timer = recentVideoUploadPreviewTimers.get(id);
  if(timer) window.clearTimeout(timer);
  recentVideoUploadPreviewTimers.delete(id);
}
function closeRecentAudioPreview(){
  const player = $('#recentAudioPreviewPlayer');
  if(player){
    player.pause?.();
    player.removeAttribute('src');
    player.load?.();
  }
  const modal = $('#recentAudioPreviewModal');
  modal?.classList.remove('active');
  modal?.setAttribute('aria-hidden', 'true');
}
function showRecentAudioPreview(row={}){
  const source = recentUploadSourceUrl(row);
  if(!source){ toast('最近上传音频源文件不存在'); return; }
  const player = $('#recentAudioPreviewPlayer');
  const name = $('#recentAudioPreviewName');
  if(name) name.textContent = row.name || '最近上传音频';
  if(player){
    player.pause?.();
    player.src = source;
    player.load?.();
  }
  const modal = $('#recentAudioPreviewModal');
  modal?.classList.add('active');
  modal?.setAttribute('aria-hidden', 'false');
}
function previewRecentVideoUpload(id){
  const row = recentVideoUploadRowById(id);
  const source = row ? recentUploadSourceUrl(row) : '';
  if(!row || !source){ toast('最近上传素材源文件不存在'); return; }
  if(row.kind === 'video'){
    showVideoPreview({
      url:source,
      stream_url:source,
      download_url:source,
      status:'最近上传素材',
      progress_text:'单击预览，双击加入当前任务',
      model:'最近上传视频',
      filename:row.name || 'uploaded-video',
      created_at:row.created_at
    });
    return;
  }
  if(row.kind === 'audio'){
    showRecentAudioPreview(row);
    return;
  }
  showPreview(source, { model:'最近上传参考图', fullUrl:source, filename:row.name || 'uploaded-reference.png' });
}
function scheduleRecentVideoUploadPreview(id){
  cancelRecentVideoUploadPreview(id);
  const timer = window.setTimeout(()=>{
    recentVideoUploadPreviewTimers.delete(id);
    previewRecentVideoUpload(id);
  }, 220);
  recentVideoUploadPreviewTimers.set(id, timer);
}
async function addRecentVideoUploadToInputs(id){
  const row = recentVideoUploadRowById(id);
  if(!row) return;
  try{
    const file = await recentUploadFileFromRow(row);
    if(row.kind === 'reference_image') await handleVideoRefs([file], {cache:false, silent:true});
    else await handleVideoFile([file], {cache:false});
    toast(`已将“${row.name || '素材'}”重新加入当前视频任务`);
  }catch(error){
    toast(error.message || '读取最近上传素材失败');
  }
}
async function clearRecentUploadedImages(){
  const ret = await api('/api/recent_uploads/clear', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({kind:'image'})});
  applyRecentUploadResponse(ret);
}
function setRecentUploadSettingsHelp(message='', isError=false){
  const help = $('#recentUploadSettingsHelp');
  if(!help) return;
  help.textContent = message || `默认保留最近 ${RECENT_UPLOAD_DEFAULT_LIMIT} 张；可设置任意正整数。`;
  help.classList.toggle('is-error', !!isError);
}
function openRecentUploadSettings(){
  const modal = $('#recentUploadSettingsModal');
  if(!modal) return;
  const input = $('#recentUploadLimitInput');
  if(input) input.value = String(recentUploadSettings.image_limit);
  setRecentUploadSettingsHelp();
  modal.classList.add('active');
  modal.setAttribute('aria-hidden', 'false');
  setTimeout(()=>input?.focus(), 0);
}
function closeRecentUploadSettings(){
  const modal = $('#recentUploadSettingsModal');
  modal?.classList.remove('active');
  modal?.setAttribute('aria-hidden', 'true');
}
async function saveRecentUploadLimit(){
  const raw = String($('#recentUploadLimitInput')?.value || '').trim();
  const value = Number(raw);
  if(!Number.isSafeInteger(value) || value < 1){
    setRecentUploadSettingsHelp('请输入大于 0 的整数。', true);
    return;
  }
  const ret = await api('/api/recent_uploads/settings', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({image_limit:value})});
  applyRecentUploadResponse(ret);
  closeRecentUploadSettings();
  toast(`最近上传图片缓存已设置为 ${value} 张`);
}
function setRecentVideoUploadSettingsHelp(message='', isError=false){
  const help = $('#recentVideoUploadSettingsHelp');
  if(!help) return;
  help.textContent = message || `默认每类保留最近 ${RECENT_UPLOAD_DEFAULT_LIMIT} 条；可设置任意正整数。`;
  help.classList.toggle('is-error', !!isError);
}
function openRecentVideoUploadSettings(){
  const modal = $('#recentVideoUploadSettingsModal');
  if(!modal) return;
  const fields = [
    ['#recentVideoUploadLimitInput', 'video_limit'],
    ['#recentAudioUploadLimitInput', 'audio_limit'],
    ['#recentVideoReferenceUploadLimitInput', 'reference_image_limit']
  ];
  fields.forEach(([selector, key])=>{
    const input = $(selector);
    if(input) input.value = String(recentUploadSettings[key]);
  });
  setRecentVideoUploadSettingsHelp();
  modal.classList.add('active');
  modal.setAttribute('aria-hidden', 'false');
  setTimeout(()=>$('#recentVideoUploadLimitInput')?.focus(), 0);
}
function closeRecentVideoUploadSettings(){
  const modal = $('#recentVideoUploadSettingsModal');
  modal?.classList.remove('active');
  modal?.setAttribute('aria-hidden', 'true');
}
function recentVideoUploadSettingsPatch(){
  const fields = [
    ['#recentVideoUploadLimitInput', 'video_limit', '视频'],
    ['#recentAudioUploadLimitInput', 'audio_limit', '音频'],
    ['#recentVideoReferenceUploadLimitInput', 'reference_image_limit', '参考图']
  ];
  return fields.reduce((patch, [selector, key, label])=>{
    const value = Number(String($(selector)?.value || '').trim());
    if(!Number.isSafeInteger(value) || value < 1) throw new Error(`${label}缓存数量请输入大于 0 的整数。`);
    patch[key] = value;
    return patch;
  }, {});
}
async function saveRecentVideoUploadSettings(){
  const patch = recentVideoUploadSettingsPatch();
  const ret = await api('/api/recent_uploads/settings', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(patch)});
  applyRecentUploadResponse(ret);
  closeRecentVideoUploadSettings();
  toast('最近上传视频素材缓存已保存');
}
async function clearRecentVideoUploads(){
  let ret = null;
  for(const kind of ['video', 'audio', 'reference_image']){
    ret = await api('/api/recent_uploads/clear', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({kind})});
  }
  if(ret) applyRecentUploadResponse(ret);
}
function setupRecentUploadPanel(){
  renderRecentUploadPanel();
  renderRecentVideoUploadPanel();
  const grid = $('#recentUploadGrid');
  if(grid && grid.dataset.bound !== '1'){
    grid.dataset.bound = '1';
    grid.addEventListener('dragstart', event=>{
      const item = event.target.closest('[data-recent-upload-id]');
      if(!item) return;
      const row = recentUploadItems.find(entry=>entry.id === item.dataset.recentUploadId);
      if(!setRecentUploadDragData(event, row)) event.preventDefault();
      else item.classList.add('dragging');
    });
    grid.addEventListener('dragend', event=>{
      event.target.closest('[data-recent-upload-id]')?.classList.remove('dragging');
      hideDragOriginalBadge();
    });
    grid.addEventListener('click', event=>{
      const item = event.target.closest('[data-recent-upload-id]');
      if(item && event.detail === 1) scheduleRecentUploadPreview(item.dataset.recentUploadId);
    });
    grid.addEventListener('dblclick', event=>{
      const item = event.target.closest('[data-recent-upload-id]');
      if(!item) return;
      event.preventDefault();
      cancelRecentUploadPreview(item.dataset.recentUploadId);
      addRecentUploadAsMain(item.dataset.recentUploadId);
    });
    grid.addEventListener('contextmenu', event=>{
      const item = event.target.closest('[data-recent-upload-id]');
      if(!item) return;
      event.preventDefault();
      cancelRecentUploadPreview(item.dataset.recentUploadId);
      registerRecentUploadReferenceClick(item.dataset.recentUploadId);
    });
    grid.addEventListener('keydown', event=>{
      const item = event.target.closest('[data-recent-upload-id]');
      if(!item || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      previewRecentUploadImage(item.dataset.recentUploadId);
    });
  }
  const videoPanel = $('#recentVideoUploadPanel');
  if(videoPanel && videoPanel.dataset.bound !== '1'){
    videoPanel.dataset.bound = '1';
    videoPanel.addEventListener('dragstart', event=>{
      const item = event.target.closest('[data-recent-video-upload-id]');
      if(!item) return;
      const row = recentVideoUploadRowById(item.dataset.recentVideoUploadId);
      if(!setRecentUploadDragData(event, row)) event.preventDefault();
      else item.classList.add('dragging');
    });
    videoPanel.addEventListener('dragend', event=>{
      event.target.closest('[data-recent-video-upload-id]')?.classList.remove('dragging');
      hideDragOriginalBadge();
    });
    videoPanel.addEventListener('click', event=>{
      const item = event.target.closest('[data-recent-video-upload-id]');
      if(item && event.detail === 1) scheduleRecentVideoUploadPreview(item.dataset.recentVideoUploadId);
    });
    videoPanel.addEventListener('dblclick', event=>{
      const item = event.target.closest('[data-recent-video-upload-id]');
      if(!item) return;
      event.preventDefault();
      cancelRecentVideoUploadPreview(item.dataset.recentVideoUploadId);
      addRecentVideoUploadToInputs(item.dataset.recentVideoUploadId);
    });
    videoPanel.addEventListener('keydown', event=>{
      const item = event.target.closest('[data-recent-video-upload-id]');
      if(!item || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      cancelRecentVideoUploadPreview(item.dataset.recentVideoUploadId);
      previewRecentVideoUpload(item.dataset.recentVideoUploadId);
    });
  }
  $('#recentUploadSettingsBtn')?.addEventListener('click', openRecentUploadSettings);
  $('#recentUploadSettingsCloseBtn')?.addEventListener('click', closeRecentUploadSettings);
  $('#cancelRecentUploadSettingsBtn')?.addEventListener('click', closeRecentUploadSettings);
  $('#saveRecentUploadSettingsBtn')?.addEventListener('click', ()=>saveRecentUploadLimit().catch(error=>setRecentUploadSettingsHelp(error.message || '保存缓存设置失败', true)));
  $('#clearRecentUploadsBtn')?.addEventListener('click', ()=>clearRecentUploadedImages().then(()=>{ setRecentUploadSettingsHelp('已清空最近上传的图片。'); toast('最近上传图片已清空'); }).catch(error=>setRecentUploadSettingsHelp(error.message || '清空缓存失败', true)));
  $('#recentUploadLimitInput')?.addEventListener('keydown', event=>{ if(event.key === 'Enter'){ event.preventDefault(); saveRecentUploadLimit().catch(error=>setRecentUploadSettingsHelp(error.message || '保存缓存设置失败', true)); } });
  $('#recentUploadSettingsModal')?.addEventListener('click', event=>{ if(event.target === event.currentTarget) closeRecentUploadSettings(); });
  $('#recentVideoUploadSettingsBtn')?.addEventListener('click', openRecentVideoUploadSettings);
  $('#recentVideoUploadSettingsCloseBtn')?.addEventListener('click', closeRecentVideoUploadSettings);
  $('#cancelRecentVideoUploadSettingsBtn')?.addEventListener('click', closeRecentVideoUploadSettings);
  $('#saveRecentVideoUploadSettingsBtn')?.addEventListener('click', ()=>saveRecentVideoUploadSettings().catch(error=>setRecentVideoUploadSettingsHelp(error.message || '保存缓存设置失败', true)));
  $('#clearRecentVideoUploadsBtn')?.addEventListener('click', ()=>clearRecentVideoUploads().then(()=>{ setRecentVideoUploadSettingsHelp('已清空最近上传的视频、音频与参考图。'); toast('最近上传视频素材已清空'); }).catch(error=>setRecentVideoUploadSettingsHelp(error.message || '清空缓存失败', true)));
  $$('#recentVideoUploadSettingsModal input[type="number"]').forEach(input=>input.addEventListener('keydown', event=>{ if(event.key === 'Enter'){ event.preventDefault(); saveRecentVideoUploadSettings().catch(error=>setRecentVideoUploadSettingsHelp(error.message || '保存缓存设置失败', true)); } }));
  $('#recentVideoUploadSettingsModal')?.addEventListener('click', event=>{ if(event.target === event.currentTarget) closeRecentVideoUploadSettings(); });
  $('#closeRecentAudioPreview')?.addEventListener('click', closeRecentAudioPreview);
  $('#recentAudioPreviewModal')?.addEventListener('click', event=>{ if(event.target === event.currentTarget) closeRecentAudioPreview(); });
  refreshRecentUploadPanel();
}

async function addFiles(files, target, options={}){
  const imageFiles = [...files].filter(f => f.type.startsWith('image/'));
  const arr = await Promise.all(imageFiles.map(batchImageFileToItem));
  if(!arr.length) return;
  if(target === 'main') mainImages.push(...arr); else refImages.push(...arr);
  renderThumbs(); calcEstimate();
  prestagePublicBatchMedia(arr);
  if(options.cache !== false) cacheRecentUploadedFiles(imageFiles, target);
}

function renderThumbs(){
  renderThumbList('#mainThumbs', mainImages, 'main');
  renderThumbList('#refThumbs', refImages, 'ref');
  imagePromptMentions?.refresh();
}
function batchUploadStateMarkup(item){
  if(!isPublicClient) return '';
  if(item.batch_upload_state === 'done') return '<span class="batch-upload-state done">已上传</span>';
  if(item.batch_upload_state === 'failed') return '<span class="batch-upload-state failed">重试</span>';
  if(item.batch_upload_state === 'queued') return '<span class="batch-upload-state queued">等待上传</span>';
  return '<span class="batch-upload-state">上传中</span>';
}
function renderThumbList(sel, arr, type){
  $(sel).innerHTML = arr.map((it,i)=>`<div class="thumb-wrap"><img class="thumb draggable-generated-thumb" draggable="true" src="${it.data}" data-preview="${it.data}" data-full-url="${it.data}" data-id="input_${type}_${i}" data-name="${escapeHtml(it.name||'input-image.png')}">${imagePromptMentions ? `<span class="input-image-label">${imagePromptMentions.label(it)}</span>` : ''}${batchUploadStateMarkup(it)}<button class="thumb-del" data-type="${type}" data-i="${i}">×</button></div>`).join('');
  $$(sel+' .thumb').forEach(img => img.addEventListener('click', () => showPreview(img.dataset.preview)));
  $$(sel+' .thumb').forEach(img => img.addEventListener('dragstart', e => {
    setImageDragData(e, {fullUrl: img.dataset.fullUrl || img.dataset.preview, filename: img.dataset.name || 'input-image.png'});
  }));
  $$(sel+' .thumb-del').forEach(btn => btn.addEventListener('click', (e)=>{
    e.stopPropagation();
    const i = Number(btn.dataset.i);
    const removed = btn.dataset.type === 'main' ? mainImages.splice(i,1) : refImages.splice(i,1);
    releaseBatchMediaItem(removed[0]);
    renderThumbs(); calcEstimate();
  }));
}

function getPromptUnits(){
  const promptsRaw = $('#prompts').value.trim();
  const multi = isPromptMultilineTasksEnabled();
  if(!promptsRaw) return {count:1, mode: multi ? '多行多任务' : '完整提示词'};
  if(!multi) return {count:1, mode:'完整提示词'};
  const blankParts = promptsRaw.split(/\n\s*\n+/).map(x=>x.trim()).filter(Boolean);
  const lineParts = promptsRaw.split('\n').map(x=>x.trim()).filter(Boolean);
  return {count:(blankParts.length > 1 ? blankParts.length : (lineParts.length || 1)), mode:'多行多任务'};
}
function calcEstimate(){
  const promptInfo = getPromptUnits();
  const mainCount = Math.max(1, mainImages.length);
  const repeatCount = Math.max(1, Number($('#repeatCount').value || 1));
  $('#taskEstimate').textContent = `当前模式：${promptInfo.mode}｜预计任务：${mainCount} × ${promptInfo.count} × ${repeatCount} = ${mainCount * promptInfo.count * repeatCount}`;
  const warning = $('#mainImageTaskWarning');
  if(warning){
    const multipleMainTasks = mainImages.length >= 2;
    warning.classList.toggle('hidden', !multipleMainTasks);
    warning.textContent = multipleMainTasks ? `已上传 ${mainImages.length} 张主图，将创建 ${mainImages.length} 个独立主任务` : '';
  }
}

$('#clearMainImagesBtn')?.addEventListener('click',()=>{ releaseBatchMediaItems(mainImages); mainImages=[]; renderThumbs(); calcEstimate(); toast('主图已清空'); });
$('#clearRefImagesBtn')?.addEventListener('click',()=>{ releaseBatchMediaItems(refImages); refImages=[]; renderThumbs(); calcEstimate(); toast('参考图已清空'); });
$('#clearAllInputImagesBtn')?.addEventListener('click',()=>{ releaseBatchMediaItems(mainImages); releaseBatchMediaItems(refImages); mainImages=[]; refImages=[]; renderThumbs(); calcEstimate(); toast('全部图片已清空'); });

$('#prompts').addEventListener('input', calcEstimate);
$('#promptMultilineTasks')?.addEventListener('change', calcEstimate);
$('#repeatCount').addEventListener('input', calcEstimate);
$('#outputDir')?.addEventListener('input', ()=>updateRuntimeDataDirHint($('#outputDir')?.value || ''));
$('#modelPreset').addEventListener('change', updateModelFromPreset);
$('#model')?.addEventListener('input', ()=>{ updateSizeHint(); updateOfficialImageOptions(); renderModelUsageEstimate(); });
$('#size').addEventListener('change', ()=>{ updateSizeHint(); renderModelUsageEstimate(); });
$('#customWidth').addEventListener('input', ()=>{ updateSizeHint(); renderModelUsageEstimate(); });
$('#customHeight').addEventListener('input', ()=>{ updateSizeHint(); renderModelUsageEstimate(); });
$('#servicePort')?.addEventListener('input', ()=>updateLanDisplay({lan_enabled: $('#lanEnabled').checked, port:Number($('#servicePort').value||7868)}));
$('#backgroundKeepalive')?.addEventListener('change', ()=>enableKeepAlive($('#backgroundKeepalive').checked));
$('#themeMode')?.addEventListener('change', ()=>setThemeModeAndSave($('#themeMode').value));
$('#themeModeQuick')?.addEventListener('change', ()=>setThemeModeAndSave($('#themeModeQuick').value));
$('#clarity')?.addEventListener('change', ()=>{ if($('#claritySettings')) $('#claritySettings').value = $('#clarity').value; if(isNanoBanana3Model(currentImageModelId())) updateOfficialImageOptions(); updateSizeHint(); renderModelUsageEstimate(); });
$('#claritySettings')?.addEventListener('change', ()=>{ if($('#clarity')) $('#clarity').value = $('#claritySettings').value; updateSizeHint(); renderModelUsageEstimate(); });
$('#imageQuality')?.addEventListener('change', renderModelUsageEstimate);
$('#imageN')?.addEventListener('change', renderModelUsageEstimate);
$('#imageBackground')?.addEventListener('change', ()=>{ updateOfficialImageOptions(); renderModelUsageEstimate(); });
$('#outputFormat')?.addEventListener('change', ()=>{ updateOfficialImageOptions(); renderModelUsageEstimate(); });
for(const id of ['klingImageSeries','klingLongSkill','klingLongLength']){
  $('#'+id)?.addEventListener('change', ()=>{ updateOfficialImageOptions(); updateSizeHint(); renderModelUsageEstimate(); });
}
$('#gpt26EditMode')?.addEventListener('change', updateOfficialImageOptions);
$('#apiKey')?.addEventListener('input', updateApiKeyWarning);
$('#apiKey')?.addEventListener('change', ()=>{
  const validation = updateApiKeyWarning();
  if(validation.ok){
    try{ saveClientConfig(readCurrentImageFormConfig()); }catch(e){}
  }
});
$('#apiEndpoint')?.addEventListener('change', ()=>{ try{ saveClientConfig(readCurrentImageFormConfig()); }catch(e){} });
$('#addAnnouncementItemBtn')?.addEventListener('click', ()=>{
  const enabled = $('#announcementCustomEnabled');
  if(enabled) enabled.checked = true;
  const items = getAnnouncementEditorItemsFromDom();
  items.push({_id:`ann_${Date.now()}`, title:'', tag:'自定义', content:''});
  renderAnnouncementCustomEditor(items);
  const cards = $$('#announcementCustomList .announcement-item-card');
  cards[cards.length - 1]?.querySelector('[data-ann-field="title"]')?.focus();
});
document.addEventListener('click', (e)=>{ const btn=e.target.closest('[data-remove-announcement]'); if(!btn) return; const items=getAnnouncementEditorItemsFromDom().filter(it=>it._id !== btn.dataset.removeAnnouncement); renderAnnouncementCustomEditor(items); });

function setupDrop(id, inputId, target){
  const dz = $(id), input = $(inputId);
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', async e => { e.preventDefault(); dz.classList.remove('drag'); if(await handleRecentUploadDrop(e, target)) return; if(await handleGeneratedImageDrop(e, target)) return; addFiles(e.dataTransfer.files, target); });
  input.addEventListener('change', () => addFiles(input.files, target));
}
setupDrop('#mainDrop', '#mainFiles', 'main');
setupDrop('#refDrop', '#refFiles', 'ref');
function setupChatDrop(){
  const dz = $('#chatDrop'), input = $('#chatFiles');
  if(!dz || !input) return;
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', async e => { e.preventDefault(); dz.classList.remove('drag'); if(await handleGeneratedImageDrop(e, 'chat')) return; addChatImages(e.dataTransfer.files); });
  input.addEventListener('change', () => addChatImages(input.files));
}
setupChatDrop();

let homepageReferencePasteUntil = 0;
function canPasteHomepageReferences(){
  if(!$('#page-home')?.classList.contains('active') || shortcutState.recording) return false;
  return !document.querySelector('#assetLibraryLayer.active, #promptLibraryLayer.active, #agentPopoutModal.active, #chatPopoutModal.active, #shortcutSettingsLayer.active, .modal.active, .modal.show');
}
function markHomepageReferencePaste(){
  homepageReferencePasteUntil = canPasteHomepageReferences() ? Date.now() + 1500 : 0;
}
function clearHomepageReferencePaste(){ homepageReferencePasteUntil = 0; }
function consumeHomepageReferencePaste(){
  const requested = homepageReferencePasteUntil > Date.now() && canPasteHomepageReferences();
  clearHomepageReferencePaste();
  return requested;
}
// Ctrl+Shift+V normally strips images. Desktop shells request a gesture-gated native paste.
document.addEventListener('keydown', event=>{
  clearHomepageReferencePaste();
  if(event.defaultPrevented || event.isComposing || !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey || !(event.code === 'KeyV' || String(event.key).toLowerCase() === 'v') || !canPasteHomepageReferences()) return;
  markHomepageReferencePaste();
  const nativePaste = window.electronAPI?.pasteReferenceImages || window.lanClient?.pasteReferenceImages;
  if(typeof nativePaste === 'function'){
    event.preventDefault();
    nativePaste();
  }else if(!window.isSecureContext || typeof navigator.clipboard?.read !== 'function'){
    event.preventDefault();
    clearHomepageReferencePaste();
    $('#refDrop')?.focus({preventScroll:true});
    toast('当前浏览器限制图片快捷粘贴，请在参考图区按 Ctrl+V，或使用桌面客户端');
  }
}, true);
document.addEventListener('pointerdown', clearHomepageReferencePaste, true);
window.addEventListener('blur', clearHomepageReferencePaste);

document.addEventListener('paste', async e => {
  const pasteIntoReferences = consumeHomepageReferencePaste() || (canPasteHomepageReferences() && !!e.target?.closest?.('#refDrop'));
  if(e.defaultPrevented) return;
  const items = [...(e.clipboardData?.items || [])];
  const clipboardFiles = [...(e.clipboardData?.files || [])];
  if(pasteIntoReferences && !clipboardFiles.some(file=>String(file.type).startsWith('image/')) && !items.some(item=>String(item.type).startsWith('image/')) && window.isSecureContext && typeof navigator.clipboard?.read === 'function'){
    // Secure browser access needs the Clipboard API because native plain-text paste hides image MIME types.
    try{
      const clipboardItems = await navigator.clipboard.read();
      const files = [];
      for(const item of clipboardItems){
        const type = item.types.find(type=>type.startsWith('image/'));
        if(type){
          const blob = await item.getType(type);
          files.push(new File([blob], `clipboard-${Date.now()}-${files.length}.${type.split('/')[1] || 'png'}`, {type}));
        }
      }
      if(files.length){ await addFiles(files, 'ref'); toast(`已粘贴 ${files.length} 张附加参考图`); }
    }catch(error){ toast('无法读取剪贴板图片，请允许浏览器剪贴板权限，或在参考图区使用 Ctrl+V'); }
    return;
  }
  if(!items.length && !clipboardFiles.length) return;
  if($('#assetLibraryLayer')?.classList.contains('active')){
    const assetFiles = [...clipboardFiles];
    if(!assetFiles.length){
      items.forEach(it=>{ const file = typeof it.getAsFile === 'function' ? it.getAsFile() : null; if(file) assetFiles.push(file); });
    }
    if(assetFiles.length){
      e.preventDefault();
      e.stopImmediatePropagation();
      await assetUploadFiles(assetFiles);
    }
    return;
  }
  const imageFiles = [];
  const videoFiles = [];
  const audioFiles = [];
  const otherFiles = [];
  const pastedFiles = clipboardFiles.length
    ? clipboardFiles
    : items.map(it=>typeof it.getAsFile === 'function' ? it.getAsFile() : null).filter(Boolean);
  for(const file of pastedFiles){
    const type = String(file.type || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    if(type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif|tiff?)$/.test(name)) imageFiles.push(file);
    else if(type.startsWith('video/')) videoFiles.push(file);
    else if(type.startsWith('audio/')) audioFiles.push(file);
    else otherFiles.push(file);
  }
  if(!imageFiles.length && !videoFiles.length && !audioFiles.length && !otherFiles.length) return;

  if(pasteIntoReferences && imageFiles.length){
    e.preventDefault();
    try{
      await addFiles(imageFiles, 'ref');
      toast(`已粘贴 ${imageFiles.length} 张附加参考图`);
    }catch(error){ toast(error.message || '参考图粘贴失败，请重试'); }
    return;
  }

  if($('#page-video')?.classList.contains('active')){
    e.preventDefault();
    let addedVideo = 0, addedAudio = 0, addedImage = 0, addedAttachment = 0;
    const ignoreMainFiles = videoMultiFirstFrameEnabled() && (videoFiles.length || audioFiles.length || otherFiles.length);
    if(ignoreMainFiles) toast('多首帧模式仅接收下方参考图区的图片，其他文件未加入');
    if(!ignoreMainFiles && (videoFiles.length || audioFiles.length || otherFiles.length)){
      await handleVideoFile([...videoFiles, ...audioFiles, ...otherFiles]);
      addedVideo = videoFiles.length;
      addedAudio = audioFiles.length;
      addedAttachment = otherFiles.length;
    }
    if(imageFiles.length){
      await handleVideoRefs(imageFiles);
      addedImage = imageFiles.length;
    }
    if(addedVideo || addedAudio || addedImage || addedAttachment){
      const msg = [];
      if(addedVideo) msg.push(`主任务视频 ${addedVideo} 个`);
      if(addedAudio) msg.push(`参考音频 ${addedAudio} 段`);
      if(addedAttachment) msg.push(`附件 ${addedAttachment} 个`);
      if(addedImage) msg.push(`参考图 ${addedImage} 张`);
      toast(`已通过粘贴加入：${msg.join('，')}`);
    }
    return;
  }

  if($('#page-chat')?.classList.contains('active')){
    e.preventDefault();
    await addChatImages([...imageFiles, ...videoFiles]);
    return;
  }
  if(!imageFiles.length) return;
  e.preventDefault();
  addFiles(imageFiles, 'main');
});


function normalizePublicAccessUrl(raw=''){
  const s = String(raw || '').trim();
  if(!s) return '';
  try{
    const u = new URL(s, location.origin);
    if(!/^https?:$/i.test(u.protocol)) return s;
    return u.origin;
  }catch{
    return s.replace(/(https?:\/\/[^\s\/]+).*/i, '$1');
  }
}

function updatePublicStatus(status = {}, cfg = {}){
  const running = !!(status.running || cfg.public_enabled || isPublicClient);
  // 公网访问端始终显示当前浏览器打开的访问端链接；主机端只显示公网访问入口 origin，不显示 /public-video 临时上传链接。
  const url = isPublicClient ? window.location.origin : normalizePublicAccessUrl(status.url || cfg.public_url || '');
  const provider = status.provider || cfg.public_provider || '';
  if($('#publicStatusBox')) $('#publicStatusBox').textContent = running ? `已开启：${provider}` : '未开启';
  if($('#publicUrl')) $('#publicUrl').value = url || '';
  if($('#publicLogs')) $('#publicLogs').textContent = (status.logs || []).join('\n') || status.last_error || '-';
  if($('#publicReadonlyStatus')) $('#publicReadonlyStatus').value = running ? `已开启${provider ? '：' + provider : ''}` : '未开启';
  if($('#publicReadonlyUrl')) $('#publicReadonlyUrl').value = url || '';
  if($('#publicReadonlyPassword')) $('#publicReadonlyPassword').value = isLocalClient ? (cfg.public_password || '') : '已通过访问密码验证';
  // 局域网/公网访问公网页面只看公网访问状态，不展示使用说明和本机配置。
  $('#publicHelpCard')?.classList.toggle('hidden', !isLocalClient);
}
async function refreshPublicStatus(){
  // 局域网/公网访问端也允许查看公网状态，但只显示只读区域。
  try{
    const ret = await api('/api/public_status');
    updatePublicStatus(ret.status, ret.config);
  }catch(e){ if($('#publicLogs')) $('#publicLogs').textContent = e.message || String(e); }
}
function collectPublicConfig(){
  return {
    provider: $('#publicProvider')?.value || 'cloudflare',
    public_password: $('#publicPassword')?.value?.trim() || '',
    public_permission: $('#publicPermission')?.value || 'generate',
    cloudflared_path: $('#cloudflaredPath')?.value?.trim() || 'cloudflared',
    ngrok_path: $('#ngrokPath')?.value?.trim() || 'ngrok',
    manual_url: $('#manualPublicUrl')?.value?.trim() || ''
  };
}

function collectConfig(){
  const imagePlatform = currentImagePlatform();
  const endpointValue = 'https://api.apimart.ai';
  const announcementItems = normalizeAnnouncementItems(getAnnouncementEditorItemsFromDom());
  return {
    image_api_platform: imagePlatform,
    api_endpoint: endpointValue,
    api_key: $('#apiKey')?.value?.trim() || '',
    model: $('#model').value.trim() || 'gemini-3.1-flash-image-preview',
    size: getSizeValue(),
    clarity: $('#clarity')?.value || $('#claritySettings')?.value || '1K',
    quality: $('#imageQuality')?.value || 'auto',
    background: $('#imageBackground')?.value || 'auto',
    moderation: $('#moderation')?.value || 'auto',
    output_format: $('#outputFormat')?.value || 'png',
    output_compression: Number($('#outputCompression')?.value || 90),
    complexity: $('#gpt26Complexity')?.value || 'auto',
    frame_count: Number($('#gpt26GifFrames')?.value || 9),
    frame_duration_ms: Number($('#gpt26GifDuration')?.value || 200),
    svg_model: $('#gpt26SvgModel')?.value?.trim() || 'gpt-5.4-mini',
    svg_effort: $('#gpt26SvgEffort')?.value || 'auto',
    image_n: Math.max(1, Math.min(15, Number($('#imageN')?.value || 1))),
    sequential_image_generation: currentImageModelId() === 'kling-v4-image' ? $('#klingImageSeries')?.value : undefined,
    kling_long_skill: currentImageModelId() === 'kling-v4-long-image' ? $('#klingLongSkill')?.value : undefined,
    kling_long_length: currentImageModelId() === 'kling-v4-long-image' ? $('#klingLongLength')?.value : undefined,
    minimax_prompt_optimizer: isMiniMaxH3ImageModel(currentImageModelId()) ? $('#minimaxImageOptimizer')?.checked : undefined,
    concurrency: Number($('#concurrency').value || 30),
    retry_times: Number($('#retryTimes').value || 0),
    repeat_count: Math.max(1, Number($('#repeatCount').value || 1)),
    poll_interval_ms: Number($('#pollInterval').value || 800),
    timeout_seconds: Number($('#timeoutSeconds').value || 1200),
    apimart_proxy_url: $('#apimartProxyUrl')?.value?.trim() || '',
    app_name: $('#appName')?.value?.trim() || 'TENYING_AI 1.0',
    background_keepalive: $('#backgroundKeepalive') ? $('#backgroundKeepalive').checked : true,
    device_data_isolation: $('#deviceDataIsolation') ? $('#deviceDataIsolation').checked : true,
    prompt_multiline_tasks: isPromptMultilineTasksEnabled(),
    prompt_library_permission_shared: $('#promptLibraryPermissionShared') ? $('#promptLibraryPermissionShared').checked : false,
    announcement_url: $('#announcementUrl')?.value?.trim() || 'https://apimart.ai/zh/log-updates',
    announcement_custom_enabled: $('#announcementCustomEnabled') ? $('#announcementCustomEnabled').checked : false,
    announcement_custom_items: announcementItems,
    announcement_custom_title: announcementItems[0]?.title || '',
    announcement_custom_content: announcementItems[0]?.content || '',
    update_auto_check: $('#updateAutoCheck') ? $('#updateAutoCheck').checked : true,
    mj_settings: collectMjCurrentSettings(),
    mj_tab: mjState?.tab || 'imagine',
    output_dir: $('#outputDir').value.trim(),
    log_keep_days: Number($('#logKeepDays').value || 3),
    lan_enabled: $('#lanEnabled').checked,
    port: Number($('#servicePort')?.value || 7868)
  };
}

async function handleConfigSave(payload, successMsg='当前设置已保存'){
  try{
    const currentApiKey = $('#apiKey')?.value?.trim() || payload.api_key || '';
    const validation = validateImageApiKey(currentApiKey, payload.image_api_platform || currentImagePlatform());
    updateApiKeyWarning();
    if(!validation.ok){
      toast(validation.message);
      return {ok:false, error:validation.message};
    }
    payload = { ...payload, api_key: currentApiKey };
    for(const key of ['theme_mode','skin_id','mascot_enabled','liquid_glass']) delete payload[key];
    saveClientConfig(payload);
    saveCurrentClientSettings(payload);
    if(!isLocalClient){
      toast('当前设置已保存到此设备浏览器，不会共享给其他用户');
      return {ok:true, client_only:true};
    }
    const ret = await api('/api/config',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    toast(successMsg || '当前设置已保存到主机本地');
    if(ret.config){
      const previousOutputDir = String(runtimeConfigSnapshot?.output_dir || '').trim();
      runtimeConfigSnapshot = {...runtimeConfigSnapshot, ...ret.config};
      updateLanDisplay(ret.config);
      updateAppTitle(ret.config.app_name || payload.app_name || 'TENYING_AI 1.0');
      if($('#appName')) $('#appName').value = ret.config.app_name || payload.app_name || 'TENYING_AI 1.0';
      if($('#backgroundKeepalive')) $('#backgroundKeepalive').checked = ret.config.background_keepalive !== false;
      if($('#clarity')) $('#clarity').value = ret.config.clarity || payload.clarity || '1K';
      if($('#claritySettings')) $('#claritySettings').value = ret.config.clarity || payload.clarity || '1K';
      updateRuntimeDataDirHint(ret.config);
      if(previousOutputDir !== String(ret.config.output_dir || '').trim()){
        agentHistoryStorageInfo = null;
        // A configured output directory is also the durable home for Agent
        // conversations. Push the current in-memory history to a new location
        // immediately rather than waiting for the next chat message.
        if(agentHistoryHydrated) queueAgentHistorySync(0);
        else hydrateAgentHistoryFromOutput().catch(()=>{});
      }
      window.localAppearance?.refresh();
      enableKeepAlive($('#backgroundKeepalive')?.checked);
      loadAnnouncements(true, false).catch(()=>{});
    }
    if($('#apiKey') && currentApiKey) $('#apiKey').value = currentApiKey;
    updateApiKeyWarning();
    if(ret.runtime?.port_changed && ret.config?.port){
      const target = `${window.location.protocol}//${window.location.hostname}:${ret.config.port}`;
      toast(`端口已切换到 ${ret.config.port}，正在自动跳转...`);
      setTimeout(()=>{ window.location.href = target; }, 1800);
      return ret;
    }
    return ret;
  }catch(e){
    alert(e.message || '保存失败');
    throw e;
  }
}

$('#apiKey')?.addEventListener('input', updateApiKeyWarning);
$('#saveConfigBtn').addEventListener('click', async()=>{ updateApiKeyWarning(); await handleConfigSave(collectConfig(), isLocalClient ? '当前设置已保存到主机本地' : '当前设置已保存到此设备浏览器，不会共享给其他用户'); });
$('#saveLanBtn').addEventListener('click', async()=>{ await handleConfigSave({lan_enabled:$('#lanEnabled').checked, port:Number($('#servicePort').value||7868)}, '局域网设置已保存，已立即生效'); });
$('#saveSettingsBtn').addEventListener('click', async()=>{ await handleConfigSave(collectConfig(), '设置已保存'); });
$('#checkUpdateBtn')?.addEventListener('click', checkSoftwareUpdate);
const CLEAR_ALL_CONFIRM_TEXT = '清空所有数据';
function setClearAllModalError(text=''){
  const el = $('#clearAllDataError');
  if(!el) return;
  el.textContent = text || '';
  el.classList.toggle('hidden', !text);
}
function updateClearAllConfirmButton(){
  const input = $('#clearAllDataConfirmInput');
  const btn = $('#confirmClearAllDataBtn');
  if(btn) btn.disabled = !isLocalClient || (input?.value || '').trim() !== CLEAR_ALL_CONFIRM_TEXT;
}
function openClearAllDataModal(){
  if(!isLocalClient){ toast('只有主机端可以清除所有数据'); return; }
  setClearAllModalError('');
  const input = $('#clearAllDataConfirmInput');
  const btn = $('#confirmClearAllDataBtn');
  if(input) input.value = '';
  if(btn){ btn.disabled = true; btn.textContent = '确认清空'; }
  $('#clearAllDataModal')?.classList.add('active');
  setTimeout(()=>input?.focus(), 80);
}
function closeClearAllDataModal(){
  $('#clearAllDataModal')?.classList.remove('active');
  setClearAllModalError('');
}
async function clearBrowserProjectCaches(){
  try{
    localStorage.clear();
    sessionStorage.clear();
    document.cookie.split(';').forEach(c=>{ document.cookie = c.replace(/^ +/,'').replace(/=.*/, '=;expires=' + new Date(0).toUTCString() + ';path=/'); });
    if(window.indexedDB && indexedDB.databases){
      const dbs = await indexedDB.databases().catch(()=>[]);
      for(const db of dbs || []) if(db && db.name) indexedDB.deleteDatabase(db.name);
    }
  }catch(_e){}
}
async function executeClearAllData(){
  const input = $('#clearAllDataConfirmInput');
  const btn = $('#confirmClearAllDataBtn');
  const text = (input?.value || '').trim();
  if(text !== CLEAR_ALL_CONFIRM_TEXT) { updateClearAllConfirmButton(); return; }
  setClearAllModalError('');
  if(btn){ btn.disabled = true; btn.textContent = '清空中...'; }
  try{
    const ret = await api('/api/clear_all_cache',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirm_text:CLEAR_ALL_CONFIRM_TEXT})});
    await clearBrowserProjectCaches();
    selectedImages?.clear?.();
    mainImages = [];
    refImages = [];
    chatImages = [];
    chatConversations = [];
    currentChatId = '';
    batches = [];
    $('#batchList') && ($('#batchList').innerHTML = '');
    $('#historyRows') && ($('#historyRows').innerHTML = '');
    $('#imageGrid') && ($('#imageGrid').innerHTML = '');
    $('#miniBatches') && ($('#miniBatches').innerHTML = '');
    $('#miniImages') && ($('#miniImages').innerHTML = '');
    $('#bottomLogs') && ($('#bottomLogs').innerHTML = '');
    $('#statTotal').textContent = '0';
    $('#statDone').textContent = '0';
    $('#statFail').textContent = '0';
    $('#statRunning').textContent = '0';
    closeClearAllDataModal();
    toast('所有数据已清除，正在恢复默认状态...');
    setTimeout(()=>window.location.reload(), 1000);
  }catch(e){
    setClearAllModalError(e.message || '清除失败');
    if(btn){ btn.disabled = false; btn.textContent = '确认清空'; }
    updateClearAllConfirmButton();
  }
}
$('#clearAllCacheBtn')?.addEventListener('click', openClearAllDataModal);
$('#cancelClearAllDataBtn')?.addEventListener('click', closeClearAllDataModal);
$('#clearAllDataConfirmInput')?.addEventListener('input', updateClearAllConfirmButton);
$('#confirmClearAllDataBtn')?.addEventListener('click', executeClearAllData);
$('#clearAllDataModal')?.addEventListener('click', (e)=>{ if(e.target?.id === 'clearAllDataModal') closeClearAllDataModal(); });
$('#startPublicBtn')?.addEventListener('click', async()=>{
  try{
    const ret = await api('/api/public_start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(collectPublicConfig())});
    updatePublicStatus(ret, ret.config || {});
    toast('公网访问已启动，等待公网链接生成');
    setTimeout(refreshPublicStatus, 2500);
    setTimeout(refreshPublicStatus, 6000);
  }catch(e){ alert(e.message || '开启失败'); }
});
$('#stopPublicBtn')?.addEventListener('click', async()=>{
  try{ const ret = await api('/api/public_stop',{method:'POST'}); updatePublicStatus(ret.status || {}, {}); toast('公网访问已关闭'); }
  catch(e){ alert(e.message || '关闭失败'); }
});
$('#refreshPublicBtn')?.addEventListener('click', refreshPublicStatus);
$('#copyPublicUrlBtn')?.addEventListener('click', async()=>{
  const u = $('#publicUrl')?.value || '';
  if(!u) return alert('还没有公网链接');
  await copyTextSmart(u, '公网链接'); toast('公网链接已复制');
});
$('#openPublicUrlBtn')?.addEventListener('click', ()=>{
  const u = $('#publicUrl')?.value || '';
  if(u) window.open(u, '_blank');
});
$('#fillToolConfigBtn')?.addEventListener('click', ()=>{ syncToolConfigFromHome(); toast('已同步首页 API 配置'); });
$('#chatModelPreset')?.addEventListener('change', ()=>{ updateChatModelFromPreset(); saveChatConfig(); });
$('#chatModelSearch')?.addEventListener('input', handleChatModelSearchInput);
$$('#chatStream,#chatMaxTokens,#chatTemperature,#chatTopP,#chatTopK,#chatPresencePenalty,#chatFrequencyPenalty,#chatModel,#chatSystemPrompt').forEach(el=>el?.addEventListener('change', saveChatConfig));
$('#chatFullscreenBtn')?.addEventListener('click', toggleChatContextFullscreen);
$('#toggleChatWindowMax')?.addEventListener('click', toggleChatContextFullscreen);
$('#sendChatBtn')?.addEventListener('click', sendChat);
$('#clearChatBtn')?.addEventListener('click', clearChat);
$('#newChatBtn')?.addEventListener('click', ()=>createNewChat(true));
$('#clearChatImagesBtn')?.addEventListener('click', clearChatImages);
$('#chatInput')?.addEventListener('keydown', e=>{ if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendChat(); } });

async function submitCurrentImageBatch(opts = {}){
  const keyValidation = updateApiKeyWarning();
  if(!keyValidation.ok){
    if(opts.fromAgent) throw new Error(keyValidation.message);
    toast(keyValidation.message);
    return null;
  }
  if(isLtx23TextImageModel($('#model')?.value || $('#modelPreset')?.value) && (mainImages.length || refImages.length)){
    const message = 'LTX 2.3 Text Image 仅支持文生图，请先清空主图和参考图';
    if(opts.fromAgent) throw new Error(message);
    toast(message);
    return null;
  }
  const inputs = {main:[...mainImages], ref:[...refImages]};
  const model = $('#model')?.value || '';
  const fmt = String($('#outputFormat')?.value || 'png').toLowerCase();
  const editMode = isGptImage26Model(model) && !isGptImage26ExtModel(model) && !['gif','svg'].includes(fmt) ? $('#gpt26EditMode')?.value : 'none';
  const editFile = editMode !== 'none' ? $('#gpt26EditFile')?.files?.[0] : null;
  if(editMode !== 'none' && (!editFile || !(inputs.main.length || inputs.ref.length))){
    const message = '局部编辑需要上传主图或参考图，并选择对应的 PNG 蒙版或标注层';
    if(opts.fromAgent) throw new Error(message); toast(message); return null;
  }
  if(editFile && (editFile.size > 50 * 1024 * 1024 || !/\.png$/i.test(editFile.name))){
    const message = '蒙版或标注层须为不超过 50 MB 的 PNG 文件';
    if(opts.fromAgent) throw new Error(message); toast(message); return null;
  }
  if(fmt === 'gif' && isGptImage26ExtModel(model) && (inputs.main.length || inputs.ref.length)){
    const message = 'GPT Image 2.6 Ext 的 GIF 仅支持文生图，请清空主图和参考图';
    if(opts.fromAgent) throw new Error(message); toast(message); return null;
  }
  let promptMentions;
  try{ promptMentions = imagePromptMentions?.submission(imageMentionRows(inputs)) || []; }
  catch(error){ if(opts.fromAgent) throw error; toast(error.message); return null; }
  const body = {...collectConfig(), client_id:getClientId(), prompts: $('#prompts').value, prompt_mentions:promptMentions, prompt_multiline_tasks: isPromptMultilineTasksEnabled(), main_images: inputs.main, reference_images: inputs.ref};
  const button = $('#startBatchBtn');
  if(!opts.fromAgent && button){ button.disabled = true; button.textContent = '提交中...'; }
  try{
    if(editFile){
      body.gpt26_edit_mode = editMode;
      body.gpt26_edit_image = {name:editFile.name, data:await new Promise((resolve,reject)=>{
        const reader = new FileReader(); reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(new Error('无法读取 PNG 文件')); reader.readAsDataURL(editFile);
      })};
    }
    if(isPublicClient){
      const allCount = inputs.main.length + inputs.ref.length;
      const progressText = (done,total)=>{ if(!opts.fromAgent && button) button.textContent = total ? `上传素材 ${done}/${total}` : '创建批次...'; };
      await ensurePublicBatchMediaUploaded([...inputs.main, ...inputs.ref], progressText);
      body.main_image_upload_ids = inputs.main.map(item=>item.batch_upload_id).filter(Boolean);
      body.reference_image_upload_ids = inputs.ref.map(item=>item.batch_upload_id).filter(Boolean);
      body.main_images = [];
      body.reference_images = [];
      if(!opts.fromAgent && button) button.textContent = '创建批次...';
    }
    const ret = await api('/api/batches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const realtimeRefresh = {immediate:true, forceBatches:true};
    if(isPublicClient) refreshAll(realtimeRefresh).catch(()=>{}); else await refreshAll(realtimeRefresh);
    window.setTimeout(()=>refreshAll(realtimeRefresh).catch(()=>{}), 450);
    if(!opts.fromAgent) toast(`批次已创建：${ret.task_count} 个任务，已在右侧实时面板运行`);
    return ret;
  }catch(e){
    if(opts.fromAgent) throw e;
    toast('创建失败：' + (e.message || e));
    return null;
  }finally{
    if(!opts.fromAgent && button){ button.disabled = false; button.textContent = '开始生成新批次'; }
  }
}
$('#startBatchBtn').addEventListener('click', async()=>{
  await submitCurrentImageBatch();
});

async function refreshAll(options = {}){
  // V14.5.6：防止 3 秒定时刷新发生重入。网络慢/下载多时，旧版会堆叠多个 refreshAll，导致界面无响应。
  if(refreshAllInFlight){
    refreshAllQueued = true;
    refreshAllQueuedOptions = {...(refreshAllQueuedOptions || {}), ...options};
    return;
  }
  const busyWithUser = Date.now() - lastUserInputAt < 900;
  if(!options.immediate && busyWithUser && !$('#page-api')?.classList.contains('active') && !$('#page-logs')?.classList.contains('active')){
    clearTimeout(refreshDeferredTimer);
    refreshDeferredTimer = setTimeout(()=>refreshAll({...options, immediate:true}).catch(error=>console.warn('[status-refresh] deferred refresh failed', error)), 1100);
    return;
  }
  refreshAllInFlight = true;
  try{
    const logsActive = $('#page-api')?.classList.contains('active') || $('#page-logs')?.classList.contains('active');
    const needLogs = logsActive
      ? Date.now() - lastLogsLoadAt > 2500
      : Date.now() - lastLogsLoadAt > 45000;
    const historyActive = $('#page-history')?.classList.contains('active');
    const batchesPanelActive = $('#batchList')?.closest('.page')?.classList.contains('active');
    const needBatches = !isInlineNoteEditing && (options.forceBatches === true || historyActive || batchesPanelActive || (!batches.length && Date.now() - lastBatchesLoadAt > 30000));
    // Core task status is refreshed first. A slow logs/history endpoint must not
    // prevent completed tasks from leaving the realtime panel.
    await loadStatus();
    const secondaryJobs = [];
    if(needBatches) secondaryJobs.push(loadBatches({history:historyActive}));
    if(needLogs){ lastLogsLoadAt = Date.now(); secondaryJobs.push(loadLogs()); }
    if(secondaryJobs.length){
      const results = await Promise.allSettled(secondaryJobs);
      for(const result of results){
        if(result.status === 'rejected') console.warn('[status-refresh] secondary refresh failed', result.reason);
      }
    }
    const imagesActive = $('#page-images')?.classList.contains('active');
    if(imagesActive && !document.body.classList.contains('mobile-ui') && !imageRowsCache.length) await loadImages();
    if($('#page-history')?.classList.contains('active')) renderHistory();
    if($('#page-video')?.classList.contains('active')) await loadVideoTasks();
  } finally {
    refreshAllInFlight = false;
    if(refreshAllQueued){
      const queuedOptions = refreshAllQueuedOptions || {};
      refreshAllQueued = false;
      refreshAllQueuedOptions = null;
      setTimeout(()=>refreshAll(queuedOptions).catch(error=>console.warn('[status-refresh] queued refresh failed', error)), queuedOptions.immediate ? 100 : 600);
    }
  }
}


function isVideoRealtimeMode(){ return !$('#videoRealtimePanel')?.classList.contains('hidden'); }
function setRightPanelStatLabels(video=false){
  const stats = $$('.right-panel .stats div span');
  if(stats[0]) stats[0].textContent = video ? '今日视频任务' : '今日总任务';
  if(stats[1]) stats[1].textContent = '今日已完成';
  if(stats[2]) stats[2].textContent = '今日失败';
  if(stats[3]) stats[3].textContent = '今日处理中';
}
function updateRightPanelStats(data, video=false){
  setRightPanelStatLabels(video);
  $('#statTotal').textContent = data?.total ?? 0;
  $('#statDone').textContent = data?.done ?? 0;
  $('#statFail').textContent = data?.fail ?? 0;
  $('#statRunning').textContent = data?.running ?? 0;
}
async function loadStatus(){
  const s = await api('/api/status');
  const balanceTaskSignature = [s.total, s.done, s.fail, s.running, s.video_stats?.total, s.video_stats?.done, s.video_stats?.fail, s.video_stats?.running].join('|');
  if(apimartBalanceLastTaskSignature && balanceTaskSignature !== apimartBalanceLastTaskSignature) scheduleApimartBalanceRefresh(180);
  apimartBalanceLastTaskSignature = balanceTaskSignature;
  if(isVideoRealtimeMode() && s.video_stats) updateRightPanelStats(s.video_stats, true);
  else updateRightPanelStats(s, false);
  const globalRunning = Number(s.global_active_tasks ?? s.host_cumulative?.running_tasks ?? s.running ?? 0);
  $('#runningState').textContent = `运行：${globalRunning}`;
  $('#apiMetricStatus').textContent = s.api.status;
  const hc = s.host_cumulative || {};
  const hostStats = typeof hc.total_tasks !== 'undefined';
  $('#apiMetricRunning').textContent = hostStats ? hc.running_tasks : s.running;
  $('#apiMetricDone').textContent = hostStats ? hc.completed_tasks : s.done;
  if($('#apiMetricImages')) $('#apiMetricImages').textContent = hostStats ? hc.total_tasks : (s.total || 0);
  $('#apiMetricFail').textContent = hostStats ? hc.failed_tasks : s.fail;
  if($('#apiMetricImageTasks')) $('#apiMetricImageTasks').textContent = hostStats ? (hc.image_tasks || 0) : (s.total || 0);
  if($('#apiMetricVideoTasks')) $('#apiMetricVideoTasks').textContent = hostStats ? (hc.video_tasks || 0) : (s.video_stats?.total || 0);
  if(typeof s.is_local_client !== 'undefined'){ isLocalClient = s.is_local_client !== false; isPublicClient = s.is_public_client === true; applyPermissionUI(); }
  if(s.local_url || s.lan_url) updateLanDisplay({lan_enabled: $('#lanEnabled').checked, ...s});
  // V9.1: API监控中心保持简化；右侧实时任务面板保留最近图片和最近批次。
  renderMiniBatches(s.batches || []);
  renderImageTaskProgress(s.image_task_progress || []);
  loadMiniImages(s.image_task_progress || []);
}

async function refreshGlobalRunningState(){
  if(globalRunningPollInFlight || document.hidden || $('#publicLoginOverlay')?.classList.contains('active')) return;
  globalRunningPollInFlight = true;
  try{
    const summary = await api('/api/status?summary=1');
    const running = Number(summary.global_active_tasks ?? summary.host_cumulative?.running_tasks ?? 0);
    if($('#runningState')) $('#runningState').textContent = `运行：${running}`;
    if($('#apiMetricRunning')) $('#apiMetricRunning').textContent = String(running);
  }catch(error){
    console.warn('[global-running] refresh failed', error);
  }finally{
    globalRunningPollInFlight = false;
  }
}

async function loadBatches(opts = {}){
  lastBatchesLoadAt = Date.now();
  const historyRequest = opts.history === true
    ? api('/api/history_batches').catch(()=>null)
    : Promise.resolve(null);
  const [next, historyRows] = await Promise.all([
    api('/api/batches?limit=600'),
    historyRequest
  ]);
  if(opts.history === true){
    historyBatches = Array.isArray(historyRows) ? historyRows : next.map(b=>({...b,batch_type:'image'}));
  }
  const sig = stableSig(next.map(b=>[b.id,b.status,b.task_count,b.success_count,b.fail_count,b.running_count,b.note,b.updated_at]));
  batches = next;
  if(sig !== lastBatchesSignature){
    lastBatchesSignature = sig;
    renderBatches();
    fillBatchSelect();
  } else {
    updateBatchDurationBadges();
  }
}
function renderBatches(){
  if(!$('#batchList')) return;
  let list = batches;
  if(currentBatchFilter !== 'all') list = list.filter(b => b.status === currentBatchFilter || (currentBatchFilter==='生成中' && ['生成中','等待中'].includes(b.status)));
  $('#batchList').innerHTML = list.map(batchCard).join('') || '<div class="card">暂无批次</div>';
  $$('.act-delete').forEach(b=>b.addEventListener('click',()=>deleteBatch(b.dataset.id, b)));
  $$('.act-repeat').forEach(b=>b.addEventListener('click',()=>repeatBatch(b.dataset.id)));
  $$('.act-zip').forEach(b=>b.addEventListener('click',()=>exportZip(b.dataset.id)));
  $$('.act-images').forEach(b=>b.addEventListener('click',()=>{ currentImageBatch=b.dataset.id; setPage('images'); loadImages(); }));
  $$('.batch-edit-note').forEach(el=>el.addEventListener('dblclick',()=>beginInlineNoteEdit(el, el.dataset.id))); 
  updateBatchDurationBadges();
}
function batchCard(b){
  const p = percent(b);
  const note = (b.note || '').trim();
  return `<div class="batch-card">
    <div class="batch-top"><div><div class="batch-name batch-edit-note" data-id="${b.id}" title="双击修改备注">${escapeHtml(b.name)}</div><div class="batch-meta">创建：${formatBeijingTime(b.created_at)}</div><div class="batch-note batch-edit-note" data-id="${b.id}" title="双击修改备注">备注：${escapeHtml(note || '双击这里添加备注名')}</div></div><div class="batch-top-status">${batchDurationMarkup(b)}<span class="status ${statusClass(b.status)}">${b.status}</span></div></div>
    <div class="progress"><div class="bar" style="width:${p}%"></div></div>
    <div class="batch-meta"><span>模型：${escapeHtml(b.model)}</span><span>尺寸：${b.size}</span><span>并发：${b.concurrency}</span><span>任务：${b.task_count}</span><span>成功：${b.success_count}</span><span>失败：${b.fail_count}</span><span>进度：${p}%</span></div>
    <div class="actions"><button class="secondary act-images" data-id="${b.id}">查看图片</button><button class="secondary act-repeat" data-id="${b.id}">重复批次</button><button class="primary act-zip" data-id="${b.id}">保存全部到文件夹</button><button class="danger act-delete" data-id="${b.id}">删除</button></div>
  </div>`;
}
$$('.filters:not(.history-filters) .chip').forEach(c=>c.addEventListener('click',()=>{ $$('.filters:not(.history-filters) .chip').forEach(x=>x.classList.remove('active')); c.classList.add('active'); currentBatchFilter = c.dataset.filter; renderBatches(); }));
function setBatchDeleteButtonState(btn, state){
  if(!btn) return;
  if(btn.classList.contains('history-action')){
    if(!btn.dataset.idleMarkup) btn.dataset.idleMarkup = btn.innerHTML;
    btn.innerHTML = state === 'idle' ? btn.dataset.idleMarkup : (state === 'confirm' ? '确认' : '...');
    const label = state === 'confirm' ? '再次点击确认删除' : (state === 'busy' ? '删除中' : '删除');
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }else{
    btn.textContent = state === 'confirm' ? '再次点击确认删除' : (state === 'busy' ? '删除中...' : '删除');
  }
}
async function deleteBatch(id, btn){
  if(!id) return;
  const now = Date.now();
  if(!btn || btn.dataset.confirmDelete !== '1' || now > Number(btn.dataset.confirmUntil || 0)){
    if(btn){
      btn.dataset.confirmDelete = '1';
      btn.dataset.confirmUntil = String(now + 3000);
      setBatchDeleteButtonState(btn, 'confirm');
      btn.classList.add('confirming');
      setTimeout(()=>{ if(btn.dataset.confirmDelete === '1' && Date.now() > Number(btn.dataset.confirmUntil || 0)){ btn.dataset.confirmDelete='0'; setBatchDeleteButtonState(btn, 'idle'); btn.classList.remove('confirming'); } }, 3100);
    }
    return;
  }
  btn.disabled = true;
  setBatchDeleteButtonState(btn, 'busy');
  try{
    await api('/api/delete_batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batch_id:id})});
    toast('批次及对应图片缓存已删除');
    await refreshAll();
  }catch(e){ alert(e.message || '删除失败'); btn.disabled=false; setBatchDeleteButtonState(btn, 'idle'); btn.dataset.confirmDelete='0'; btn.classList.remove('confirming'); }
}
async function stopBatch(id){ return deleteBatch(id); }
async function repeatBatch(id){ const r = await api('/api/repeat_batch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batch_id:id, api_key:$('#apiKey')?.value?.trim() || ''})}); await refreshAll(); toast('已重复创建新批次'); }
async function exportZip(id){ return downloadToFolder({batch_ids:[id]}); }
async function exportDescribeXlsx(id){
  const r = await api('/api/export_describe_xlsx',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batch_id:id})});
  if(r.url) window.open(withPublicAccess(r.url),'_blank');
}
function ensureDescribeResultModal(){
  let modal = $('#describeResultModal');
  if(modal) return modal;
  modal = document.createElement('div');
  modal.id = 'describeResultModal';
  modal.className = 'describe-result-modal';
  modal.innerHTML = `<div class="describe-result-card"><button class="describe-result-close" type="button">×</button><div class="describe-result-head"><div><h2>图生文提示词结果</h2><div class="describe-result-summary" id="describeResultSummary"></div></div><button class="primary" id="describeResultExportBtn" type="button">下载表格</button></div><div class="describe-result-list" id="describeResultList"></div></div>`;
  document.body.appendChild(modal);
  modal.querySelector('.describe-result-close')?.addEventListener('click',()=>modal.classList.remove('active'));
  modal.addEventListener('click', e=>{ if(e.target === modal) modal.classList.remove('active'); });
  return modal;
}
function bindDescribeImageFallback(root){
  root?.querySelectorAll('img[data-describe-fallback]').forEach(img=>{
    img.addEventListener('error', ()=>{
      const fallback = img.dataset.describeFallback || '';
      if(fallback){
        delete img.dataset.describeFallback;
        img.src = fallback;
        return;
      }
      const empty = document.createElement('span');
      empty.textContent = '图片加载失败';
      img.replaceWith(empty);
    });
  });
}
async function showDescribeBatchResults(id){
  const modal = ensureDescribeResultModal();
  const list = modal.querySelector('#describeResultList');
  modal.dataset.batchId = id;
  list.innerHTML = '<div class="mj-inline-note">正在加载图生文结果...</div>';
  modal.classList.add('active');
  const exportBtn = $('#describeResultExportBtn');
  if(exportBtn) exportBtn.onclick = ()=>exportDescribeXlsx(modal.dataset.batchId || id);
  try{
    const ret = await api('/api/mj_describe_batch?batch_id=' + encodeURIComponent(id));
    const rows = Array.isArray(ret.rows) ? ret.rows : [];
    const done = rows.filter(r=>/已完成|success|completed|done/i.test(String(r.status||''))).length;
    const fail = rows.filter(r=>/失败|fail|error|cancel/i.test(String(r.status||''))).length;
    const summary = $('#describeResultSummary');
    if(summary) summary.textContent = `批次：${ret.batch?.note || ret.batch?.name || id} · 总图片数：${rows.length} · 已完成：${done} · 失败：${fail}`;
    list.innerHTML = rows.map((row, idx)=>{
      const texts = Array.isArray(row.result_texts) ? row.result_texts : [];
      const fullUrl = row.full_url ? withPublicAccess(row.full_url) : '';
      const thumbUrl = row.thumb_url ? withPublicAccess(row.thumb_url) : fullUrl;
      return `<div class="describe-result-item">
        <div class="describe-result-thumb-wrap" ${fullUrl ? `data-full-url="${escapeHtml(fullUrl)}"` : ''}>${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" data-describe-fallback="${escapeHtml(fullUrl && fullUrl !== thumbUrl ? fullUrl : '')}" loading="lazy" />` : '<span>无预览图</span>'}</div>
        <div class="describe-result-body">
          <h3>图片 ${idx+1}</h3>
          <div class="small-note">状态：${escapeHtml(row.status || '-')} · 任务ID：${escapeHtml(row.task_id || row.local_task_id || '-')}</div>
          ${row.error_message ? `<div class="describe-error">${escapeHtml(row.error_message)}</div>` : ''}
          <div class="describe-prompts"><h4>提示词结果：</h4>${texts.map((txt,i)=>`<div class="describe-prompt-row"><b>${i+1}.</b><p>${escapeHtml(txt)}</p></div>`).join('') || '<div class="mj-inline-note">暂无提示词结果</div>'}</div>
          <div class="describe-copy-actions">${texts.map((txt,i)=>`<button class="secondary" type="button" data-copy-describe="${escapeHtml(txt)}">复制结果${i+1}</button>`).join('')}<button class="secondary" type="button" data-copy-describe="${escapeHtml(texts.join('\\n\\n'))}">复制全部</button></div>
        </div>
      </div>`;
    }).join('') || '<div class="mj-inline-note">该批次暂无图生文结果</div>';
    bindDescribeImageFallback(list);
    list.querySelectorAll('[data-copy-describe]').forEach(btn=>btn.addEventListener('click',()=>copyTextSmart(btn.dataset.copyDescribe || '', '提示词结果')));
    list.querySelectorAll('.describe-result-thumb-wrap[data-full-url]').forEach(el=>el.addEventListener('click',()=>showPreview(el.dataset.fullUrl, {fullUrl:el.dataset.fullUrl, model:'Midjourney Describe'})));
  }catch(e){
    list.innerHTML = `<div class="describe-error">${escapeHtml(e.message || '加载失败')}</div>`;
  }
}
async function exportSelectedBatchesZip(){
  const ids = Array.from(selectedHistoryBatches);
  if(!ids.length){ toast('请先选择批次'); return; }
  const btn = $('#downloadSelectedBatchesBtn');
  if(btn){ btn.disabled = true; btn.textContent = '正在保存...'; }
  try{
    const videoIds = ids.flatMap(id=>videoHistoryBatchById(id)?.video_ids || []);
    const imageIds = ids.filter(id=>!videoHistoryBatchById(id));
    await downloadToFolder({batch_ids:imageIds, video_ids:videoIds});
  }catch(e){
    toast(e.message || '下载选中批次失败');
  }finally{
    if(btn){ btn.disabled = false; btn.textContent = '下载选中批次'; }
  }
}
async function deleteSelectedHistoryBatches(){
  const ids = Array.from(selectedHistoryBatches);
  if(!ids.length){ toast('请先选择要删除的批次'); return; }
  if(!confirm(`确定删除选中的 ${ids.length} 个批次吗？批次内的图片、视频和本地缓存文件也会删除，此操作不可恢复。`)) return;
  const btn = $('#deleteSelectedBatchesBtn');
  if(btn){ btn.disabled = true; btn.textContent = '删除中...'; }
  try{
    const result = await api('/api/delete_batches', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({batch_ids:ids})});
    const deletedIds = new Set(result.deleted_batch_ids || ids);
    deletedIds.forEach(id=>selectedHistoryBatches.delete(id));
    await refreshAll({forceBatches:true, immediate:true});
    toast(`已删除 ${result.deleted_batches || deletedIds.size} 个批次（图片 ${result.deleted_image_batches || 0}，视频 ${result.deleted_video_batches || 0}）`);
  }catch(error){
    toast(error.message || '批量删除失败');
  }finally{
    if(btn){ btn.disabled = false; btn.textContent = '删除选中'; }
    updateHistorySelectionUi();
  }
}
function currentBatchNote(id){
  const b = batches.find(x=>x.id===id);
  return b?.note || '';
}

function beginInlineNoteEdit(el, id){
  if(!el || el.dataset.editing === '1') return;
  isInlineNoteEditing = true;
  el.dataset.editing = '1';
  const oldHTML = el.innerHTML;
  const input = document.createElement('input');
  input.className = 'inline-note-input';
  input.value = currentBatchNote(id);
  input.placeholder = '输入备注名，下载文件夹会使用这个名字';
  el.innerHTML = '';
  el.appendChild(input);
  input.focus();
  input.select();
  let done = false;
  function restore(){
    done = true;
    isInlineNoteEditing = false;
    el.innerHTML = oldHTML;
    el.dataset.editing = '0';
  }
  async function save(){
    if(done) return;
    done = true;
    const val = input.value.trim();
    try{
      await api('/api/update_batch_note',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batch_id:id,note:val})});
      isInlineNoteEditing = false;
      await refreshAll();
      toast('备注已更新');
    }catch(e){
      isInlineNoteEditing = false;
      el.innerHTML = oldHTML;
      el.dataset.editing = '0';
      alert(e.message || '备注保存失败');
    }
  }
  input.addEventListener('keydown', e=>{
    if(e.key === 'Enter') input.blur();
    if(e.key === 'Escape'){ restore(); }
  });
  input.addEventListener('blur', save, {once:true});
}

function renderHistory(){
  const q = ($('#historySearch').value || '').toLowerCase();
  const filter = currentBatchFilter || 'all';
  const list = batches.filter(b => {
    const status = String(b.status || '');
    const okFilter = filter === 'all' || status.includes(filter) || (filter === '生成中' && ['等待中','提交生成中','生成中'].includes(status));
    return okFilter && (!q || JSON.stringify(b).toLowerCase().includes(q));
  });
  const historySig = stableSig(list.map(b=>[b.id,b.status,b.task_count,b.success_count,b.fail_count,b.note,b.updated_at]));
  if(historySig === lastHistorySignature){ updateBatchDurationBadges(); return; }
  lastHistorySignature = historySig;
  $('#historyRows').innerHTML = list.map(b=>`<tr>
    <td>${formatBeijingTime(b.created_at)}</td>
    <td class="history-batch-cell history-edit-note" data-id="${b.id}" title="双击修改备注"><div>${escapeHtml(b.name)}</div><div class="small-note">备注：${escapeHtml((b.note||'').trim() || '双击添加备注名')}</div><div class="small-note history-duration-line">${batchDurationMarkup(b)} · 状态：${escapeHtml(b.status || '-')}</div></td>
    <td>${escapeHtml(b.model)}</td><td>${b.size}</td><td>${b.task_count}</td><td>${b.success_count}</td><td>${b.fail_count}</td>
    <td><button class="secondary" onclick="currentImageBatch='${b.id}';setPage('images');loadImages()">查看图片</button> <button class="secondary" onclick="repeatBatch('${b.id}')">重复</button> <button class="primary" onclick="exportZip('${b.id}')">下载全部</button> <button class="danger history-delete" data-id="${b.id}">删除</button></td>
  </tr>`).join('');
  $$('.history-edit-note').forEach(el=>el.addEventListener('dblclick',()=>beginInlineNoteEdit(el, el.dataset.id)));
  $$('.history-delete').forEach(btn=>btn.addEventListener('click',()=>deleteBatch(btn.dataset.id, btn)));
  updateBatchDurationBadges();
}
$('#historySearch').addEventListener('input', forceRenderHistory);
$$('.history-filters .chip').forEach(btn=>btn.addEventListener('click',()=>{ $$('.history-filters .chip').forEach(x=>x.classList.remove('active')); btn.classList.add('active'); currentBatchFilter = btn.dataset.filter || 'all'; forceRenderHistory(); }));

function updateHistorySelectionUi(){
  const count = selectedHistoryBatches.size;
  const bar = $('#historyBulkBar');
  if(bar) bar.classList.toggle('hidden', count === 0);
  if($('#historyBulkCount')) $('#historyBulkCount').textContent = `已选择 ${count} 个批次`;
  $$('.history-batch-check').forEach(ch=>{ ch.checked = selectedHistoryBatches.has(ch.dataset.historyBatchId); });
  $$('#historyRows tr[data-history-batch-id]').forEach(tr=>tr.classList.toggle('history-row-selected', selectedHistoryBatches.has(tr.dataset.historyBatchId)));
  const all = $('#historySelectAllBatches');
  if(all){
    const checks = $$('.history-batch-check');
    const checked = checks.filter(ch=>ch.checked).length;
    all.checked = checks.length > 0 && checked === checks.length;
    all.indeterminate = checked > 0 && checked < checks.length;
    const compact = $('#historySelectAllCompact');
    if(compact){
      compact.disabled = checks.length === 0;
      compact.textContent = all.checked ? '取消全选' : '全选';
      compact.setAttribute('aria-pressed', String(all.checked));
    }
  }
}
function forceRenderHistory(){ historyVisibleCount = 160; lastHistorySignature = ''; renderHistory(); }
function isDescribeBatch(b={}){
  try{
    const cfg = JSON.parse(b.config_json || '{}') || {};
    return String(cfg.action || '').toLowerCase() === 'describe' || String(cfg.batch_type || '').toLowerCase() === 'mj_describe' || /^MJ_describe_/i.test(String(b.name || ''));
  }catch{
    return /^MJ_describe_/i.test(String(b.name || ''));
  }
}
function isVideoBatch(b={}){ return String(b.batch_type || '').toLowerCase() === 'video' || String(b.id || '').startsWith('video_batch_'); }
function videoHistoryBatchById(id){ return historyBatches.find(b=>b.id === id && isVideoBatch(b)) || null; }
async function openVideoBatchFromHistory(id){
  setPage('video-manage');
  await loadVideoTasks();
  setTimeout(()=>document.querySelector(`#videoManageGrid [data-video-batch="${CSS.escape(id)}"]`)?.scrollIntoView({behavior:'smooth', block:'start'}), 120);
}
async function exportVideoHistoryBatch(id){
  const b = videoHistoryBatchById(id);
  const ids = b?.video_ids || [];
  if(!ids.length) return toast('该视频批次没有可导出的视频任务');
  return downloadToFolder({video_ids:ids});
}
async function deleteVideoHistoryBatch(id, btn){
  const b = videoHistoryBatchById(id);
  const ids = b?.video_ids || [];
  if(!ids.length) return toast('该视频批次没有可删除的视频任务');
  if(!confirm(`确定删除视频批次「${b.name || id}」里的 ${ids.length} 个视频任务吗？本地视频文件也会删除。`)) return;
  if(btn){ btn.disabled = true; setBatchDeleteButtonState(btn, 'busy'); }
  try{
    await api('/api/video_delete_selected',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});
    selectedHistoryBatches.delete(id);
    await refreshAll();
    toast('视频批次已删除');
  }catch(e){
    if(btn){ btn.disabled = false; setBatchDeleteButtonState(btn, 'idle'); }
    alert(e.message || '删除视频批次失败');
  }
}
// Lucide icons, distributed under the licenses in static/licenses/lucide.txt.
const HISTORY_ICONS = {
  eye:'<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  repeat:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  download:'<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  trash:'<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>'
};
function historyActionButton(action, label, icon, text=''){
  const extra = text ? ' history-open' : (action.startsWith('delete') ? ' history-delete-action' : '');
  return `<button type="button" class="history-action${extra}" data-history-action="${action}" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HISTORY_ICONS[icon]}</svg>${text ? `<span>${text}</span>` : ''}</button>`;
}
function historyBatchActions(b){
  const video = isVideoBatch(b);
  const describe = !video && isDescribeBatch(b);
  const actions = [historyActionButton(video ? 'view-video' : (describe ? 'view-describe' : 'view-image'), video ? '查看视频' : (describe ? '查看提示词结果' : '查看图片'), 'eye', video ? '查看视频' : (describe ? '查看结果' : '查看图片'))];
  if(!video) actions.push(historyActionButton('repeat', '重复批次', 'repeat'));
  actions.push(historyActionButton(video ? 'download-video' : (describe ? 'download-describe' : 'download-image'), describe ? '下载表格' : '下载全部', 'download'));
  actions.push(historyActionButton(video ? 'delete-video' : 'delete-image', '删除', 'trash'));
  return `<div class="history-actions">${actions.join('')}</div>`;
}

function historyBatchRowMarkup(b){
  const video = isVideoBatch(b);
  const id = escapeHtml(b.id);
  const time = String(formatBeijingTime(b.created_at) || '-').split(' ');
  const type = video ? '视频生成 / 视频编辑' : (isDescribeBatch(b) ? '图生文 / Midjourney Describe' : '图片生成');
  const note = (b.note || '').trim() || (video ? '视频批次' : '双击添加备注名');
  const duration = video ? `${escapeHtml(b.task_count ?? 0)} 个视频任务` : batchDurationMarkup(b);
  const failures = Number(b.fail_count || 0);
  return `<tr data-history-batch-id="${id}" class="${selectedHistoryBatches.has(b.id)?'history-row-selected':''}">
    <td class="history-select-col"><input type="checkbox" class="history-batch-check" data-history-batch-id="${id}" aria-label="选择批次 ${escapeHtml(b.name || b.id)}" ${selectedHistoryBatches.has(b.id)?'checked':''} /></td>
    <td class="history-time" data-label="时间"><span>${escapeHtml(time[0])}</span>${time[1] ? `<span>${escapeHtml(time.slice(1).join(' '))}</span>` : ''}</td>
    <td class="history-batch-cell ${video?'':'history-edit-note'}" data-id="${id}" title="${video?'视频批次':'双击修改备注'}"><div class="history-batch-name">${escapeHtml(b.name || '-')}</div><div class="small-note">${escapeHtml(type)} · 备注：${escapeHtml(note)}</div><div class="small-note history-duration-line">${duration}<span>状态：${escapeHtml(b.status || '-')}</span></div></td>
    <td class="history-model" data-label="模型">${escapeHtml(b.model || '-')}</td><td class="history-size" data-label="尺寸">${escapeHtml(b.size || '-')}</td><td class="history-count history-task-count" data-label="任务">${escapeHtml(b.task_count ?? 0)}</td><td class="history-count history-count-success" data-label="成功">${escapeHtml(b.success_count ?? 0)}</td><td class="history-count history-count-fail ${failures > 0?'has-failures':''}" data-label="失败">${escapeHtml(b.fail_count ?? 0)}</td>
    <td class="history-action-cell">${historyBatchActions(b)}</td>
  </tr>`;
}

function renderHistory(){
  const q = ($('#historySearch').value || '').toLowerCase();
  const filter = currentBatchFilter || 'all';
  const source = historyBatches.length ? historyBatches : batches.map(b=>({...b,batch_type:'image'}));
  const list = source.filter(b => {
    const status = String(b.status || '');
    const okFilter = filter === 'all' || status.includes(filter) || (filter === '生成中' && ['等待中','提交生成中','生成中'].includes(status));
    return okFilter && (!q || JSON.stringify(b).toLowerCase().includes(q));
  });
  const visibleList = list.slice(0, historyVisibleCount);
  selectedHistoryBatches.forEach(id=>{ if(!source.some(b=>b.id === id)) selectedHistoryBatches.delete(id); });
  if($('#historyResultSummary')) $('#historyResultSummary').textContent = `${list.length} 条记录${list.length !== source.length ? ` / 共 ${source.length} 条` : ''}`;
  const historySig = stableSig([q, filter, list.length, historyVisibleCount, visibleList.map(b=>[b.id,b.name,b.batch_type,isDescribeBatch(b),b.status,b.model,b.size,b.created_at,b.finished_at,b.task_count,b.success_count,b.fail_count,b.note,b.updated_at,selectedHistoryBatches.has(b.id)])]);
  if(historySig === lastHistorySignature){ updateBatchDurationBadges(); updateHistorySelectionUi(); return; }
  lastHistorySignature = historySig;
  const moreRow = visibleList.length < list.length
    ? `<tr id="historyLoadMoreRow"><td colspan="9"><button class="secondary" id="historyLoadMoreBtn" type="button">继续加载（已显示 ${visibleList.length} / ${list.length}）</button></td></tr>`
    : '';
  $('#historyRows').innerHTML = (visibleList.length ? visibleList.map(historyBatchRowMarkup).join('') : `<tr class="history-empty-row"><td class="history-empty-cell" colspan="9">${q || filter !== 'all' ? '没有找到匹配的记录' : '暂无历史记录'}</td></tr>`) + moreRow;
  $$('.history-batch-check').forEach(ch=>ch.addEventListener('change',()=>{
    if(ch.checked) selectedHistoryBatches.add(ch.dataset.historyBatchId);
    else selectedHistoryBatches.delete(ch.dataset.historyBatchId);
    updateHistorySelectionUi();
  }));
  $$('.history-edit-note').forEach(el=>el.addEventListener('dblclick',()=>beginInlineNoteEdit(el, el.dataset.id)));
  const loadMore = ()=>{
    if(historyVisibleCount >= list.length) return;
    historyVisibleCount = Math.min(list.length, historyVisibleCount + 160);
    lastHistorySignature = '';
    renderHistory();
  };
  $('#historyLoadMoreBtn')?.addEventListener('click', loadMore);
  if(historyLoadMoreObserver) historyLoadMoreObserver.disconnect();
  const marker = $('#historyLoadMoreRow');
  if(marker && 'IntersectionObserver' in window){
    historyLoadMoreObserver = new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)) loadMore();
    }, {root:null, rootMargin:'700px 0px'});
    historyLoadMoreObserver.observe(marker);
  }
  updateBatchDurationBadges();
  updateHistorySelectionUi();
}

$('#historyRows')?.addEventListener('click', event=>{
  const button = event.target.closest('[data-history-action]');
  const id = button?.closest('tr[data-history-batch-id]')?.dataset.historyBatchId;
  if(!button || !id) return;
  switch(button.dataset.historyAction){
    case 'view-image': currentImageBatch = id; setPage('images'); loadImages(); break;
    case 'view-video': openVideoBatchFromHistory(id); break;
    case 'view-describe': showDescribeBatchResults(id); break;
    case 'repeat': repeatBatch(id); break;
    case 'download-image': exportZip(id); break;
    case 'download-video': exportVideoHistoryBatch(id); break;
    case 'download-describe': exportDescribeXlsx(id); break;
    case 'delete-image': deleteBatch(id, button); break;
    case 'delete-video': deleteVideoHistoryBatch(id, button); break;
  }
});

$('#historySelectAllBatches')?.addEventListener('change', e=>{
  $$('.history-batch-check').forEach(ch=>{
    if(e.target.checked) selectedHistoryBatches.add(ch.dataset.historyBatchId);
    else selectedHistoryBatches.delete(ch.dataset.historyBatchId);
  });
  updateHistorySelectionUi();
});
$('#historySelectAllCompact')?.addEventListener('click', ()=>{
  const all = $('#historySelectAllBatches');
  if(!all) return;
  all.checked = !all.checked;
  all.dispatchEvent(new Event('change', {bubbles:true}));
});
$('#clearHistoryBatchSelectionBtn')?.addEventListener('click',()=>{ selectedHistoryBatches.clear(); updateHistorySelectionUi(); });
$('#downloadSelectedBatchesBtn')?.addEventListener('click', exportSelectedBatchesZip);
$('#deleteSelectedBatchesBtn')?.addEventListener('click', deleteSelectedHistoryBatches);

function fillBatchSelect(){
  const sel = $('#imageBatchSelect');
  const old = currentImageBatch || sel.value;
  sel.innerHTML = '<option value="">全部批次</option>' + batches.map(b=>`<option value="${b.id}">${escapeHtml((b.note||'').trim() || b.name)}</option>`).join('');
  if(old) sel.value = old;
}
$('#imageBatchSelect').addEventListener('change',()=>{ currentImageBatch = $('#imageBatchSelect').value; selectedImages.clear(); loadImages(); });

const IMAGE_PAGE_SIZE = 96;
function bindImageGridEvents(){
  const grid = $('#imageGrid');
  if(!grid || imageGridEventsBound) return;
  imageGridEventsBound = true;
  grid.addEventListener('click', e=>{
    const card = e.target.closest('.image-card');
    if(!card) return;
    const id = card.dataset.id;
    if(e.ctrlKey || e.metaKey || e.shiftKey){ toggleImage(id); return; }
    if(!card.dataset.url){ toast('原图文件不存在，无法预览'); return; }
    showPreview(card.dataset.url, {...(imageMetaMap.get(id) || {}), fullUrl:card.dataset.url, thumbUrl:card.dataset.thumbUrl});
  });
  grid.addEventListener('dragstart', e=>{
    const card = e.target.closest('.image-card');
    if(!card) return;
    const id = card.dataset.id;
    const meta = imageMetaMap.get(id) || {fullUrl:card.dataset.url, thumbUrl:card.dataset.thumbUrl};
    setImageDragData(e, meta);
  });
  grid.addEventListener('error', e=>{
    const img = e.target.closest?.('.image-card img');
    if(!img) return;
    const full = img.dataset.fullUrl || img.closest('.image-card')?.dataset.url || '';
    if(full && img.dataset.fullFallback !== '1' && img.src !== new URL(full, location.href).href){
      img.dataset.fullFallback = '1';
      img.src = withPublicAccess(full);
      return;
    }
    const remote = img.dataset.remoteUrl || img.closest('.image-card')?.dataset.remoteUrl || '';
    if(remote && img.dataset.remoteFallback !== '1' && img.src !== remote){
      img.dataset.remoteFallback = '1';
      img.src = withPublicAccess(remote);
      return;
    }
    img.classList.add('is-broken');
    img.parentElement?.querySelector?.('.img-fallback')?.classList.add('active');
  }, true);
  grid.addEventListener('load', e=>{
    const img = e.target.closest?.('.image-card img');
    if(!img) return;
    img.parentElement?.querySelector?.('.img-fallback')?.classList.remove('active');
  }, true);
}
function bindImageInfiniteScroll(){
  const root = $('#imageGrid') || document.querySelector('.main') || window;
  if(imageGridScrollBound && imageGridScrollRoot === root) return;
  if(imageGridScrollBound && imageGridScrollRoot && imageGridScrollRoot.__laigImageScrollHandler){
    imageGridScrollRoot.removeEventListener('scroll', imageGridScrollRoot.__laigImageScrollHandler);
  }
  imageGridScrollBound = true;
  imageGridScrollRoot = root;
  const onScroll = ()=>{
    if(imageGridScrollTimer) return;
    imageGridScrollTimer = window.setTimeout(()=>{
      imageGridScrollTimer = 0;
      if(!$('#page-images')?.classList.contains('active') || !imageHasMore || imageLoading) return;
      const el = root === window ? document.documentElement : root;
      const remain = el.scrollHeight - el.scrollTop - el.clientHeight;
      if(remain < 900) loadImages({append:true});
    }, 120);
  };
  root.__laigImageScrollHandler = onScroll;
  root.addEventListener('scroll', onScroll, {passive:true});
}
function observeImageLoadMore(){
  const grid = $('#imageGrid');
  const sentinel = $('#imageLoadMoreSentinel');
  if(!grid || !sentinel || !imageHasMore) return;
  if(imageLoadMoreObserver) imageLoadMoreObserver.disconnect();
  imageLoadMoreObserver = new IntersectionObserver(entries=>{
    if(entries.some(entry=>entry.isIntersecting) && imageHasMore && !imageLoading) loadImages({append:true});
  }, {root:grid, rootMargin:'900px 0px', threshold:0.01});
  imageLoadMoreObserver.observe(sentinel);
}
async function loadImages(opts = {}){
  const append = opts.append === true;
  if(imageLoading) return;
  fillBatchSelect();
  if(currentImageBatch) $('#imageBatchSelect').value = currentImageBatch;
  bindImageGridEvents();
  bindImageInfiniteScroll();
  if(!append){
    imageRowsCache = [];
    imagePage = 1;
    imageHasMore = false;
    const grid = $('#imageGrid');
    if(grid) grid.scrollTop = 0;
    if($('#imageGrid')) $('#imageGrid').innerHTML = '<div class="card">正在加载图片...</div>';
  }
  imageLoading = true;
  try{
    const params = new URLSearchParams({fast:'1', meta:'1', limit:String(IMAGE_PAGE_SIZE), page:String(imagePage)});
    if(currentImageBatch) params.set('batch_id', currentImageBatch);
    const ret = await api('/api/images?' + params.toString());
    const imgs = Array.isArray(ret) ? ret : (Array.isArray(ret?.rows) ? ret.rows : []);
    imageRowsCache = append ? imageRowsCache.concat(imgs) : imgs;
    imageHasMore = typeof ret?.has_more === 'boolean' ? ret.has_more : (Array.isArray(imgs) && imgs.length >= IMAGE_PAGE_SIZE);
    if(imageHasMore) imagePage += 1;
    renderImages(append ? imgs : imageRowsCache, {append});
  }finally{
    imageLoading = false;
    observeImageLoadMore();
  }
}
function imageCardMarkup(img){
  const thumb = img.thumb_url || img.url || img.remote_url || '';
  const full = img.full_url || img.original_url || img.url || img.remote_url || '';
  const remote = img.remote_url || '';
  const meta = imageRowToPreviewMeta(img);
  imageMetaMap.set(img.id, meta);
  const selected = selectedImages.has(img.id) ? 'selected' : '';
  const missing = img.missing || !(thumb || full);
  const media = missing ? '<div class="img-fallback active">文件缺失</div>' : '<img loading="lazy" decoding="async" src="' + thumb + '" draggable="false" data-full-url="' + full + '" data-remote-url="' + remote + '" data-id="' + img.id + '" alt="" title="点击预览原图 / 右键复制 url 或提示词"><div class="img-fallback">图片加载失败</div>';
  return '<div class="image-card ' + selected + (missing ? ' missing' : '') + '" draggable="' + (!missing) + '" data-id="' + img.id + '" data-url="' + full + '" data-thumb-url="' + thumb + '" data-remote-url="' + remote + '" title="点击预览原图，Ctrl/Shift 多选"><div class="check">' + (selectedImages.has(img.id) ? '✓' : '') + '</div>' + media + '<div class="cap">' + escapeHtml(img.filename) + '</div></div>';
}
function renderImages(imgs, opts={}){
  const rows = Array.isArray(imgs) ? imgs : [];
  const grid = $('#imageGrid');
  if(!grid) return;
  grid.querySelector('#imageLoadMoreSentinel')?.remove();
  if(opts.append){
    if(rows.length) grid.insertAdjacentHTML('beforeend', rows.map(imageCardMarkup).join(''));
  }else{
    grid.innerHTML = rows.map(imageCardMarkup).join('') || '<div class="card">暂无图片</div>';
  }
  if(imageHasMore) grid.insertAdjacentHTML('beforeend', '<div class="image-load-more-hint" id="imageLoadMoreSentinel">继续向下滚动加载更多图片...</div>');
}
function syncImageSelectionUI(){
  $$('#imageGrid .image-card').forEach(card=>{
    const selected = selectedImages.has(card.dataset.id);
    card.classList.toggle('selected', selected);
    const check = card.querySelector('.check');
    if(check) check.textContent = selected ? '✓' : '';
  });
}
function attachBatchMediaSource(item, source, objectUrl=''){
  if(!item || !source) return item;
  Object.defineProperty(item, '__batchMediaSource', {value:source, configurable:true});
  if(objectUrl) Object.defineProperty(item, '__batchPreviewObjectUrl', {value:objectUrl, configurable:true});
  return item;
}
function releaseBatchMediaItem(item){
  const objectUrl = item?.__batchPreviewObjectUrl;
  if(objectUrl){
    try{ URL.revokeObjectURL(objectUrl); }catch{}
    try{ delete item.__batchPreviewObjectUrl; }catch{}
  }
}
function releaseBatchMediaItems(items=[]){ for(const item of items || []) releaseBatchMediaItem(item); }
function canvasToBlob(canvas, type, quality){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob ? resolve(blob) : reject(new Error('浏览器图片转换失败')), type, quality));
}
async function normalizeBatchImageFile(file){
  const isWebp = String(file?.type || '').toLowerCase() === 'image/webp' || /\.webp$/i.test(String(file?.name || ''));
  if(!isWebp) return file;
  let bitmap;
  try{
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', {alpha:true});
    if(!context) throw new Error('浏览器无法创建图片转换画布');
    context.drawImage(bitmap, 0, 0);
    let blob = await canvasToBlob(canvas, 'image/png');
    let extension = '.png';
    let mime = 'image/png';
    if(blob.size > 19 * 1024 * 1024){
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.96);
      extension = '.jpg';
      mime = 'image/jpeg';
    }
    const baseName = String(file.name || 'input').replace(/\.webp$/i, '') || 'input';
    return new File([blob], `${baseName}${extension}`, {type:mime, lastModified:file.lastModified || Date.now()});
  }catch(error){
    throw new Error(`WebP 图片“${file?.name || '未命名'}”无法转换：${error.message || error}`);
  }finally{
    try{ bitmap?.close?.(); }catch{}
  }
}
async function batchImageFileToItem(file){
  const uploadFile = await normalizeBatchImageFile(file);
  if(!isPublicClient) return attachBatchMediaSource(await fileToData(uploadFile), uploadFile);
  const objectUrl = URL.createObjectURL(uploadFile);
  return attachBatchMediaSource({name:uploadFile.name, type:uploadFile.type, size:uploadFile.size || 0, data:objectUrl}, uploadFile, objectUrl);
}
function schedulePublicBatchThumbRender(){
  if(publicBatchThumbRenderRaf) return;
  publicBatchThumbRenderRaf = requestAnimationFrame(()=>{ publicBatchThumbRenderRaf=0; renderThumbs(); });
}
async function publicBatchMediaBlob(item){
  if(item?.__batchMediaSource instanceof Blob) return item.__batchMediaSource;
  const src = String(item?.data || '');
  if(!/^(?:data:|blob:)/i.test(src)) throw new Error('图片没有可上传的原始数据');
  const response = await fetch(src);
  if(!response.ok) throw new Error('读取待上传图片失败');
  return response.blob();
}
function drainPublicBatchUploadQueue(){
  while(publicBatchUploadsActive < PUBLIC_BATCH_UPLOAD_CONCURRENCY && publicBatchUploadQueue.length){
    const job = publicBatchUploadQueue.shift();
    if(job.item.batch_upload_id){ job.resolve(job.item.batch_upload_id); continue; }
    publicBatchUploadsActive += 1;
    job.item.batch_upload_state = 'uploading';
    schedulePublicBatchThumbRender();
    (async()=>{
      const blob = await publicBatchMediaBlob(job.item);
      const ret = await api(`/api/batch_media_upload?name=${encodeURIComponent(job.item.name || 'input.png')}`, {method:'POST',headers:{'Content-Type':job.item.type || blob.type || 'application/octet-stream'},body:blob});
      job.item.batch_upload_id = ret.upload_id || '';
      if(!job.item.batch_upload_id) throw new Error('素材预上传没有返回 upload_id');
      job.item.batch_upload_state = 'done';
      job.item.batch_upload_error = '';
      job.resolve(job.item.batch_upload_id);
    })().catch(error=>{
      job.item.batch_upload_state = 'failed';
      job.item.batch_upload_error = error.message || String(error);
      publicBatchUploadPromises.delete(job.item);
      job.reject(error);
    }).finally(()=>{
      publicBatchUploadsActive = Math.max(0, publicBatchUploadsActive - 1);
      schedulePublicBatchThumbRender();
      drainPublicBatchUploadQueue();
    });
  }
}
function stagePublicBatchMedia(item){
  if(!isPublicClient || !item) return Promise.resolve(item?.batch_upload_id || '');
  if(item.batch_upload_id) return Promise.resolve(item.batch_upload_id);
  const existing = publicBatchUploadPromises.get(item);
  if(existing) return existing;
  let resolveUpload;
  let rejectUpload;
  const promise = new Promise((resolve,reject)=>{ resolveUpload=resolve; rejectUpload=reject; });
  publicBatchUploadPromises.set(item, promise);
  item.batch_upload_state = 'queued';
  publicBatchUploadQueue.push({item, resolve:resolveUpload, reject:rejectUpload});
  schedulePublicBatchThumbRender();
  drainPublicBatchUploadQueue();
  return promise;
}
function prestagePublicBatchMedia(items=[]){
  if(!isPublicClient) return;
  for(const item of items) stagePublicBatchMedia(item).catch(()=>{});
}
async function ensurePublicBatchMediaUploaded(items=[], onProgress=()=>{}){
  const list = (items || []).filter(Boolean);
  let completed = list.filter(item=>item.batch_upload_id).length;
  onProgress(completed, list.length);
  const pending = list.filter(item=>!item.batch_upload_id);
  await Promise.all(pending.map(async item=>{
      await stagePublicBatchMedia(item);
      completed += 1;
      onProgress(completed, list.length);
  }));
  return list.map(item=>item.batch_upload_id).filter(Boolean);
}
function toggleImage(id){ if(selectedImages.has(id)) selectedImages.delete(id); else selectedImages.add(id); syncImageSelectionUI(); }
$('#selectAllBtn').addEventListener('click',()=>{ imageRowsCache.forEach(i=>selectedImages.add(i.id)); syncImageSelectionUI(); });
$('#clearSelectBtn').addEventListener('click',()=>{ selectedImages.clear(); syncImageSelectionUI(); });
$('#invertSelectBtn').addEventListener('click',()=>{ imageRowsCache.forEach(i=> selectedImages.has(i.id) ? selectedImages.delete(i.id) : selectedImages.add(i.id)); syncImageSelectionUI(); });
$('#exportSelectedBtn').addEventListener('click',async()=>{
  if(!selectedImages.size) return alert('先选择图片');
  return downloadToFolder({image_ids:[...selectedImages]});
});
$('#deleteSelectedBtn').addEventListener('click',async()=>{
  if(!selectedImages.size) return alert('先选择图片');
  if(!confirm('确定删除选中图片？')) return;
  await api('/api/delete_images',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image_ids:[...selectedImages]})});
  selectedImages.clear(); loadImages();
});

function recentMiniImageSourceUrl(value){
  const raw = String(value || '').trim();
  if(!raw) return '';
  try{
    const url = new URL(raw, location.href);
    return url.origin === location.origin ? withPublicAccess(raw) : url.href;
  }catch(e){ return raw; }
}
function bindRecentMiniImageFallback(img){
  if(!img || img.dataset.fallbackBound) return;
  img.dataset.fallbackBound = '1';
  img.addEventListener('error',()=>{
    let sources = [];
    try{ sources = JSON.parse(img.dataset.fallbackUrls || '[]'); }catch(e){}
    const next = Array.isArray(sources) ? sources.shift() : '';
    img.dataset.fallbackUrls = JSON.stringify(sources);
    if(next){
      img.dataset.usedFallback = '1';
      img.dataset.previewUrl = next;
      img.src = next;
      return;
    }
    img.closest('.mini-image-cell')?.classList.add('is-broken');
  });
  img.addEventListener('load',()=>{
    const cell = img.closest('.mini-image-cell');
    cell?.classList.remove('is-broken');
    if(img.dataset.usedFallback !== '1') return;
    img.dataset.fullUrl = img.currentSrc || img.src;
    const meta = imageMetaMap.get(img.dataset.id);
    if(meta){ meta.fullUrl = img.dataset.fullUrl; meta.originalUrl = img.dataset.fullUrl; }
  });
}
async function loadMiniImages(activeTasks = []){
  const now = Date.now();
  let imgs = miniImagesCache;
  if(now - miniImagesFetchedAt > 12000 || !miniImagesCache.length){
    miniImagesFetchPromise = miniImagesFetchPromise || api('/api/images?limit=6&panel_only=1&fast=1')
      .then(rows=>{ miniImagesCache = Array.isArray(rows) ? rows : []; miniImagesFetchedAt = Date.now(); return miniImagesCache; })
      .finally(()=>{ miniImagesFetchPromise = null; });
    imgs = await miniImagesFetchPromise;
  }
  const active = (activeTasks || []).filter(shouldShowInRecentImages).slice(0, 6).map(t=>({ ...t, __kind:'task' }));
  const completed = imgs.slice(0, Math.max(0, 6 - active.length)).map(i=>({ ...i, __kind:'image' }));
  const items = [...active, ...completed].slice(0, 6);
  // V13.8: 右侧“最近图片”同时显示正在生成中的图片任务状态；无变化时不重绘，避免闪动。
  const signature = items.map(i => {
    if(i.__kind === 'task') return ['task', i.id, i.status, i.progress, i.progress_text, i.remote_task_id, i.updated_at].join('|');
    return ['img', i.id, i.thumb_url || i.url, i.full_url || i.original_url || i.url, i.remote_url || '', i.filename || ''].join('|');
  }).join(';;');
  items.forEach(i=>{
    if(i.__kind !== 'image') return;
    const thumb = recentMiniImageSourceUrl(i.thumb_url || i.url || i.remote_url || '');
    const full = recentMiniImageSourceUrl(i.full_url || i.original_url || i.url || i.remote_url || '');
    const remote = recentMiniImageSourceUrl(i.remote_url || '');
    const key = 'mini_' + i.id;
    imageMetaMap.set(key,{...imageRowToPreviewMeta(i),fullUrl:full || thumb,originalUrl:full || thumb,thumbUrl:thumb,remoteUrl:remote});
  });
  if(signature === lastMiniImagesSignature){
    return;
  }
  lastMiniImagesSignature = signature;
  const miniHtml = items.map(i=>{
    if(i.__kind === 'task'){
      const meta = storeImageTaskPreview(i) || {};
      const p = Math.max(0, Math.min(100, Number(i.progress || 0)));
      const elapsed = formatMiniElapsed(i.created_at || i.updated_at || '');
      const taskId = meta.taskId || '';
      return `<div class="mini-task-card clickable" data-image-task-id="${escapeHtml(i.id)}" title="点击查看生成信息">
        <span class="mini-task-elapsed" data-created-at="${escapeHtml(i.created_at || i.updated_at || '')}">${escapeHtml(elapsed)}</span>
        ${taskId ? `<span class="mini-task-id" title="任务ID：${escapeHtml(taskId)}">ID：${escapeHtml(taskId)}</span>` : ''}
        <div class="mini-task-center">
          <div class="mini-task-percent">${p}%</div>
          <div class="mini-task-label">${escapeHtml(i.status || '生成中')}</div>
        </div>
        <div class="mini-task-progress"><i style="width:${p}%"></i></div>
      </div>`;
    }
    const thumb = recentMiniImageSourceUrl(i.thumb_url || i.url || i.remote_url || '');
    const full = recentMiniImageSourceUrl(i.full_url || i.original_url || i.url || i.remote_url || '');
    const remote = recentMiniImageSourceUrl(i.remote_url || '');
    const key = 'mini_' + i.id;
    const sources = [...new Set([thumb,full,remote].filter(Boolean))];
    if(!sources.length) return '<div class="mini-image-cell is-broken"><span class="mini-image-fallback">图片暂不可用</span></div>';
    const [src,...fallbacks] = sources;
    return `<div class="mini-image-cell"><img class="mini-draggable-image draggable-generated-thumb" draggable="true" loading="eager" decoding="async" src="${escapeHtml(src)}" data-full-url="${escapeHtml(full || src)}" data-fallback-urls="${escapeHtml(JSON.stringify(fallbacks))}" data-id="${escapeHtml(key)}" data-name="${escapeHtml(i.filename||'generated-image.png')}" title="拖动使用原图 / 右键复制返回 url 或提示词" alt=""><span class="mini-image-fallback" aria-hidden="true">图片暂不可用</span></div>`;
  }).join('') || '<span class="hint">暂无图片</span>';
  if($('#miniImages')) $('#miniImages').innerHTML = miniHtml;
  if($('#mobileMiniImages')) $('#mobileMiniImages').innerHTML = miniHtml;
  $$('#miniImages .mini-draggable-image, #mobileMiniImages .mini-draggable-image').forEach(img=>{
    img.draggable = true;
    img.style.webkitUserDrag = 'element';
    bindRecentMiniImageFallback(img);
    img.addEventListener('click',()=>{
      if(img.closest('.mini-image-cell')?.classList.contains('is-broken')) return;
      showPreview(img.dataset.previewUrl || img.dataset.fullUrl || img.src, imageMetaMap.get(img.dataset.id) || {});
    });
    img.addEventListener('dragstart', e=>{
      const meta = {...(imageMetaMap.get(img.dataset.id) || {}),fullUrl:img.dataset.fullUrl, filename:img.dataset.name || 'generated-image.png'};
      setImageDragData(e, meta);
    });
  });
  // 右侧最近图片使用事件委托兜底，保证动态刷新后仍然可拖动，实际拖拽数据始终为原图。
  ['miniImages','mobileMiniImages'].forEach(id=>{
    const miniBox = $('#'+id);
    if(miniBox && !miniBox.dataset.dragDelegateBound){
      miniBox.dataset.dragDelegateBound = '1';
      miniBox.addEventListener('dragstart', e=>{
        const img = e.target?.closest?.('.mini-draggable-image,[data-full-url]');
        if(!img) return;
        const meta = {...(imageMetaMap.get(img.dataset.id) || {}),fullUrl:img.dataset.fullUrl || img.src, filename:img.dataset.name || 'generated-image.png'};
        setImageDragData(e, meta);
      }, true);
    }
  });
}

function shouldShowInRecentImages(item = {}){
  const fields = [item.action, item.batch_type, item.mj_action, item.type, item.task_type, item.mj_source_type].map(v=>String(v || '').toLowerCase());
  if(fields.some(v => v === 'describe' || v === 'mj_describe' || v.includes('describe'))) return false;
  if(item.hidden_in_recent) return false;
  const isMidjourney = String(item.mj_source || '').toLowerCase() === 'midjourney' || fields.some(v=>v.startsWith('mj_') || v === 'imagine');
  if(isMidjourney) return !!item.mj_is_grid && !!(item.mj_grid_local_url || item.mj_grid_remote_url || item.full_url || item.fullUrl);
  return true;
}

function storeImageTaskPreview(task = {}){
  if(!task || !task.id) return;
  const full = withPublicAccess(task.full_url || task.fullUrl || task.mj_grid_local_url || task.mj_grid_remote_url || task.remote_url || '');
  const meta = {
    id: task.id,
    taskId: task.remote_task_id || task.task_id || task.id,
    remote_task_id: task.remote_task_id || '',
    model: task.model || '',
    batch: task.batch_name || '',
    batch_id: task.batch_id || '',
    status: task.status || '',
    progress: Math.max(0, Math.min(100, Number(task.progress || 0))),
    progress_text: task.progress_text || '',
    prompt: task.prompt || '',
    created_at: task.created_at || '',
    updated_at: task.updated_at || '',
    time: formatBeijingTime(task.updated_at || task.created_at || ''),
    fullUrl: full,
    originalUrl: full,
    remoteUrl: task.remote_url || task.mj_grid_remote_url || '',
    mj_source: task.mj_source || '',
    mj_action: task.mj_action || '',
    mj_is_grid: !!task.mj_is_grid,
    mj_images: Array.isArray(task.mj_images) ? task.mj_images : [],
    mj_buttons: Array.isArray(task.mj_buttons) ? task.mj_buttons : [],
    mj_grid_remote_url: task.mj_grid_remote_url || '',
    mj_grid_local_url: task.mj_grid_local_url || ''
  };
  imageTaskPreviewMap.set(task.id, meta);
  return meta;
}
function showImageTaskPreviewById(id){
  const meta = imageTaskPreviewMap.get(id);
  if(!meta) return false;
  showPreview(meta.fullUrl || '', meta);
  return true;
}

document.addEventListener('click', (e)=>{
  const taskCard = e.target?.closest?.('[data-image-task-id]');
  if(!taskCard) return;
  const id = taskCard.dataset.imageTaskId || '';
  if(id && showImageTaskPreviewById(id)) e.preventDefault();
});

function renderImageTaskProgress(list = []){
  const box = $('#imageTaskProgressPanel');
  if(!box) return;
  const top = (list || []).slice(0, 8);
  const sig = stableSig(top.map(t=>[t.id,t.status,t.progress,t.progress_text,t.remote_task_id,t.updated_at]));
  if(sig === lastImageTaskProgressSignature) return;
  lastImageTaskProgressSignature = sig;
  if(!top.length){ box.innerHTML = '<span class="hint">暂无进行中的图片任务</span>'; return; }
  box.innerHTML = top.map(t=>{
    const meta = storeImageTaskPreview(t) || {};
    const p = Math.max(0, Math.min(100, Number(t.progress || 0)));
    const title = t.batch_name ? `${t.batch_name} · #${t.task_index}` : `任务 #${t.task_index}`;
    const statusText = String(t.status || '').toLowerCase();
    const mascotState = /fail|error|失败|cancel/.test(statusText) ? 'warning' : (/success|complete|done|完成/.test(statusText) ? 'success' : (/upload|submit|pending|上传|提交/.test(statusText) || p < 8 ? 'upload' : 'working'));
    return `<div class="task-progress-item clickable" data-mascot-state="${mascotState}" data-image-task-id="${escapeHtml(t.id)}" title="点击查看生成信息">
      <div class="task-progress-top"><b>${escapeHtml(title)}</b><span>${escapeHtml(t.status || '')}</span></div>
      <div class="progress"><div class="bar" style="width:${p}%"></div></div>
      <div class="task-progress-meta"><span>${p}%</span><span>${escapeHtml(t.progress_text || '')}</span></div>
      ${(meta.taskId || t.remote_task_id) ? `<small>ID：${escapeHtml(meta.taskId || t.remote_task_id)}</small>` : ''}
    </div>`;
  }).join('');
}

function renderMiniBatches(list){
  const top = list.slice(0,4);
  const sig = stableSig(top.map(b=>[b.id,b.status,b.success_count,b.task_count,b.fail_count,b.updated_at]));
  if(sig === lastMiniBatchesSignature) return;
  lastMiniBatchesSignature = sig;
  const html = top.map(b=>`<div class="mini-batch clickable" role="button" tabindex="0" data-mini-batch-id="${escapeHtml(b.id)}" title="点击进入该批次的图片管理"><strong>${escapeHtml(b.name)}</strong><div class="progress"><div class="bar" style="width:${percent(b)}%"></div></div><small>${b.status} · ${b.success_count}/${b.task_count}</small></div>`).join('') || '<span class="hint">暂无批次</span>';
  if($('#miniBatches')) $('#miniBatches').innerHTML = html;
  if($('#mobileMiniBatches')) $('#mobileMiniBatches').innerHTML = html;
}

function openImageBatch(batchId){
  if(!batchId) return;
  currentImageBatch = batchId;
  selectedImages.clear();
  setPage('images');
  loadImages();
}
document.addEventListener('click', e=>{
  const card = e.target?.closest?.('[data-mini-batch-id]');
  if(card) openImageBatch(card.dataset.miniBatchId || '');
});
document.addEventListener('keydown', e=>{
  const card = e.target?.closest?.('[data-mini-batch-id]');
  if(card && (e.key === 'Enter' || e.key === ' ')){
    e.preventDefault();
    openImageBatch(card.dataset.miniBatchId || '');
  }
});

async function loadLogs(){
  const logs = await api('/api/logs?limit=60');
  const sig = stableSig(logs.map(l=>[l.id,l.level,l.message,l.created_at]));
  if(sig === lastLogsSignature) return;
  lastLogsSignature = sig;
  const html = logs.map(l=>`<div class="log-${l.level}">[${formatBeijingTime(l.created_at)}] ${escapeHtml(l.message)}</div>`).join('');
  if($('#bottomLogs')) $('#bottomLogs').innerHTML = html || '暂无日志';
  if($('#apiLogs')) $('#apiLogs').innerHTML = html || '暂无日志';
  if($('#pageLogs')) $('#pageLogs').innerHTML = html || '暂无日志';
}

function removeImageContextMenu(){ document.querySelector('.img-context-menu')?.remove(); }
function showImageContextMenu(e, fullUrl, remoteUrl, promptText=''){
  e.preventDefault();
  removeImageContextMenu();
  const menu = document.createElement('div');
  menu.className = 'img-context-menu';
  menu.style.left = e.clientX + 'px';
  menu.style.top = e.clientY + 'px';
  const allowCopyOriginal = isLocalClient || isPublicClient;
  menu.innerHTML = `${allowCopyOriginal ? '<button data-act="copy-img">复制图片（原图）</button>' : ''}<button data-act="copy-url">复制图片链接（返回 url）</button><button data-act="copy-prompt">复制提示词</button><button data-act="preview">打开预览</button>`;
  document.body.appendChild(menu);
  const close = () => setTimeout(removeImageContextMenu, 0);
  menu.querySelector('[data-act="copy-url"]').onclick = async () => {
    await copyTextSmart(remoteUrl || fullUrl, '图片链接');
    toast('图片链接已复制'); close();
  };
  menu.querySelector('[data-act="copy-prompt"]').onclick = async () => {
    await copyTextSmart(promptText || '', '提示词');
    toast(promptText ? '提示词已复制' : '该图片没有记录提示词'); close();
  };
  menu.querySelector('[data-act="preview"]').onclick = async () => { showPreview(fullUrl, {fullUrl, remoteUrl, prompt:promptText}); close(); };
  const copyImgBtn = menu.querySelector('[data-act="copy-img"]');
  if(copyImgBtn) copyImgBtn.onclick = async () => {
    try{ const mode = await copyImageFromUrl(fullUrl); toast(mode === 'image' ? '原图已复制到剪贴板' : '浏览器限制无法直接复制图片，已复制图片链接'); }
    catch(err){ await copyTextSmart(remoteUrl || fullUrl, '图片链接'); toast('浏览器限制无法直接复制图片，已复制图片链接'); }
    close();
  };
}
document.addEventListener('click', removeImageContextMenu);
document.addEventListener('contextmenu', e => {
  const img = e.target.closest('img[data-full-url], .image-card[data-url]');
  if(!img) return;
  const card = img.closest('.image-card');
  const key = img.dataset.id || card?.dataset.id || '';
  const meta = imageMetaMap.get(key) || {};
  const full = img.dataset.fullUrl || img.dataset.url || card?.dataset.url || img.getAttribute('src');
  const remote = meta.remoteUrl || img.dataset.remoteUrl || '';
  showImageContextMenu(e, full, remote, meta.prompt || '');
});

function previewZoomLabel(){
  const pct = previewScale * 100;
  return pct >= 10000 ? `${(pct/100).toFixed(1)}x` : `${Math.round(pct)}%`;
}
function applyPreviewTransformNow(){
  const img = $('#previewImg');
  if(img) img.style.transform = `translate(${previewX}px, ${previewY}px) scale(${previewScale})`;
  const reset = $('#zoomReset');
  if(reset) reset.textContent = previewZoomLabel();
}
function applyPreviewTransform(){
  if(previewTransformRaf) return;
  previewTransformRaf = requestAnimationFrame(()=>{
    previewTransformRaf = 0;
    applyPreviewTransformNow();
  });
}
function clampPreviewBgOpacity(value){
  const n = Number(value);
  if(!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}
function loadPreviewBgSettings(){
  try{
    const raw = JSON.parse(localStorage.getItem(PREVIEW_BG_STORAGE_KEY) || '{}');
    previewBgSettings = {
      color: raw.color === 'white' ? 'white' : 'black',
      opacity: clampPreviewBgOpacity(raw.opacity)
    };
  }catch(_e){
    previewBgSettings = { color:'black', opacity:0 };
  }
}
function savePreviewBgSettings(){
  try{ localStorage.setItem(PREVIEW_BG_STORAGE_KEY, JSON.stringify(previewBgSettings)); }catch(_e){}
}
function applyPreviewBgSettings(){
  const stage = $('#previewStage');
  const opacity = clampPreviewBgOpacity(previewBgSettings.opacity);
  previewBgSettings.opacity = opacity;
  const rgb = previewBgSettings.color === 'white' ? '255,255,255' : '0,0,0';
  if(stage) stage.style.setProperty('--preview-bg', `rgba(${rgb},${opacity / 100})`);
  const input = $('#previewBgOpacity');
  if(input && document.activeElement !== input) input.value = String(opacity);
  $('#previewBgBlack')?.classList.toggle('active', previewBgSettings.color !== 'white');
  $('#previewBgWhite')?.classList.toggle('active', previewBgSettings.color === 'white');
}
function setPreviewBgColor(color){
  previewBgSettings.color = color === 'white' ? 'white' : 'black';
  applyPreviewBgSettings();
  savePreviewBgSettings();
}
function getPreviewViewportRect(){
  const stage = $('#previewStage');
  return stage ? stage.getBoundingClientRect() : { width: window.innerWidth * .82, height: window.innerHeight * .82, left:0, top:0 };
}
function fitPreviewToViewport(){
  const img = $('#previewImg');
  if(!img || img.classList.contains('hidden')) return;
  const rect = getPreviewViewportRect();
  const naturalW = previewNaturalWidth || img.naturalWidth || 1;
  const naturalH = previewNaturalHeight || img.naturalHeight || 1;
  const maxW = Math.max(1, Math.min(rect.width, window.innerWidth * .82));
  const maxH = Math.max(1, Math.min(rect.height, window.innerHeight * .82));
  previewFitScale = Math.min(maxW / naturalW, maxH / naturalH, 1);
  previewScale = previewFitScale;
  previewX = (rect.width - naturalW * previewScale) / 2;
  previewY = (rect.height - naturalH * previewScale) / 2;
  applyPreviewTransform();
}
function clampPreviewScale(value){
  if(!Number.isFinite(value) || value <= 0) return Math.max(PREVIEW_MIN_SCALE, previewFitScale * .5 || PREVIEW_MIN_SCALE);
  const minScale = Math.max(PREVIEW_MIN_SCALE, (previewFitScale || 1) * .5);
  const maxScale = Number.isFinite(PREVIEW_MAX_SCALE) ? PREVIEW_MAX_SCALE : 12;
  return Math.min(maxScale, Math.max(minScale, value));
}
function zoomPreviewAt(viewportX, viewportY, nextScale){
  const oldScale = previewScale || previewFitScale || 1;
  const imageX = (viewportX - previewX) / oldScale;
  const imageY = (viewportY - previewY) / oldScale;
  previewScale = clampPreviewScale(nextScale);
  previewX = viewportX - imageX * previewScale;
  previewY = viewportY - imageY * previewScale;
  applyPreviewTransform();
}
function isMjRegionButton(item={}){
  const label = String(item?.label || '').trim().toLowerCase();
  return /vary\s*\(region\)|vary\s*region|局部重绘/.test(label);
}
function isMjUpscaleContext(meta={}){
  const action = String(meta.mj_action || '').toLowerCase();
  return !meta.mj_is_grid && (/upscale/.test(action) || Number(meta.mj_variant_index || 0) === 0);
}
function isMjSingleActionContext(meta={}){
  return !!meta.mj_is_jump_single || isMjUpscaleContext(meta);
}
function isMjGridAllowedButton(item={}){
  const label = String(item?.label || '').trim();
  const combo = `${label} ${item?.custom_id || ''}`.toLowerCase();
  return /^u[1-4]$/i.test(label) || /^v[1-4]$/i.test(label) || /reroll|re-roll|redo/.test(combo);
}
function isMjUpscaleOnlyButton(item={}){
  const label = String(item?.label || '').trim().toLowerCase();
  const combo = `${label} ${item?.custom_id || ''}`.toLowerCase();
  return isMjRegionButton(item) || /vary|variation|zoom|pan|remix|customzoom|video|animate|motion/.test(combo);
}
function filterMjButtonsForPreview(meta={}, buttons=[]){
  const list = Array.isArray(buttons) ? buttons.filter(Boolean) : [];
  if(meta.mj_is_grid) return list.filter(isMjGridAllowedButton);
  if(meta.mj_is_jump_single) return buildMjSingleFallbackButtons().map(item=>({...item, display_label:mjButtonDisplayLabel(item)}));
  if(isMjSingleActionContext(meta)){
    return mergeMjSingleButtons(list);
  }
  return list.filter(btn => !isMjRegionButton(btn) && !isMjUpscaleOnlyButton(btn));
}
function buildMjSingleFallbackButtons(){
  return [
    {label:'Vary Region（局部重绘）'},
    {label:'Vary Strong（强变体）'},
    {label:'Vary Subtle（弱变体）'},
    {label:'Zoom Out 1.5x（缩放扩图 1.5x）'},
    {label:'Zoom Out 2x（缩放扩图 2x）'},
    {label:'Pan Left（向左扩展）'},
    {label:'Pan Right（向右扩展）'},
    {label:'Pan Up（向上扩展）'},
    {label:'Pan Down（向下扩展）'},
    {label:'Video Low Motion（图生视频 · 低运动）'},
    {label:'Video High Motion（图生视频 · 高运动）'},
    {label:'Remix Strong（强重塑）'},
    {label:'Remix Subtle（弱重塑）'}
  ];
}
function mjButtonDisplayLabel(item={}){
  const label = String(item?.label || '').trim();
  const combo = `${label} ${item?.custom_id || ''}`.toLowerCase();
  if(/reroll|re-roll|redo|🔄/.test(combo)) return '重新生成';
  if(/vary\s*\(region\)|vary\s*region|inpaint|局部重绘/.test(combo)) return 'Vary Region（局部重绘）';
  if(/strong/.test(combo) && /vary|variation/.test(combo)) return 'Vary Strong（强变体）';
  if(/subtle|weak|low/.test(combo) && /vary|variation/.test(combo)) return 'Vary Subtle（弱变体）';
  if(/zoom/.test(combo) && /1\.5/.test(combo)) return 'Zoom Out 1.5x（缩放扩图 1.5x）';
  if(/zoom/.test(combo) && /2/.test(combo)) return 'Zoom Out 2x（缩放扩图 2x）';
  if(/pan[_\s-]?left|\bleft\b|←|⬅/.test(combo)) return 'Pan Left（向左扩展）';
  if(/pan[_\s-]?right|\bright\b|→|➡/.test(combo)) return 'Pan Right（向右扩展）';
  if(/pan[_\s-]?up|\bup\b|↑|⬆/.test(combo)) return 'Pan Up（向上扩展）';
  if(/pan[_\s-]?down|\bdown\b|↓|⬇/.test(combo)) return 'Pan Down（向下扩展）';
  if(/video|animate|motion|动态|视频/.test(combo) && /high|高/.test(combo)) return 'Video High Motion（图生视频 · 高运动）';
  if(/video|animate|motion|动态|视频/.test(combo)) return 'Video Low Motion（图生视频 · 低运动）';
  if(/remix/.test(combo) && /subtle|weak|low/.test(combo)) return 'Remix Subtle（弱重塑）';
  if(/remix/.test(combo)) return 'Remix Strong（强重塑）';
  return label || 'MJ';
}
function mjButtonKey(item={}){
  const label = mjButtonDisplayLabel(item).toLowerCase();
  if(label.includes('vary region')) return 'vary-region';
  if(label.includes('vary strong')) return 'vary-strong';
  if(label.includes('vary subtle')) return 'vary-subtle';
  if(label.includes('1.5') && label.includes('zoom')) return 'zoom-1.5';
  if(label.includes('2') && label.includes('zoom')) return 'zoom-2';
  if(label.includes('pan left')) return 'pan-left';
  if(label.includes('pan right')) return 'pan-right';
  if(label.includes('pan up')) return 'pan-up';
  if(label.includes('pan down')) return 'pan-down';
  if(label.includes('video high')) return 'video-high';
  if(label.includes('video low') || label.includes('video')) return 'video-low';
  if(label.includes('remix subtle')) return 'remix-subtle';
  if(label.includes('remix strong')) return 'remix-strong';
  return String(item?.custom_id || item?.label || label || Math.random()).toLowerCase();
}
function mergeMjSingleButtons(buttons=[]){
  const out = [];
  const seen = new Set();
  const add = (item)=>{
    if(!item) return;
    const key = mjButtonKey(item);
    if(seen.has(key)) return;
    seen.add(key);
    out.push({...item, display_label:mjButtonDisplayLabel(item)});
  };
  buildMjSingleFallbackButtons().forEach(add);
  (Array.isArray(buttons) ? buttons : []).filter(Boolean).forEach(add);
  return out;
}
function imageRowToPreviewMeta(img={}){
  const full = img.full_url || img.url || img.remote_url || ''; 
  const thumb = img.thumb_url || img.url || full;
  return {id:img.id, fullUrl:full, originalUrl:img.original_url||full, thumbUrl:thumb, remoteUrl:img.remote_url||'', prompt:img.prompt||'', model:img.model||'', size:img.size||'', imageSize:img.image_size||'', size_bytes:Number(img.size_bytes||0), batch:img.batch_name||'', time:formatBeijingTime(img.generated_at||''), filename:img.filename||'generated-image.png', status:img.status||'', progress:img.progress||0, progress_text:img.progress_text||'', taskId:img.task_id||'', local_task_id:img.local_task_id||'', batch_id:img.batch_id||'', mj_source:img.mj_source||'', mj_action:img.mj_action||'', mj_parent_task_id:img.mj_parent_task_id||'', mj_parent_remote_task_id:img.mj_parent_remote_task_id||'', mj_is_grid:!!img.mj_is_grid, mj_variant_index:img.mj_variant_index||0, mj_images:img.mj_images||[], mj_buttons:img.mj_buttons||[], mj_executed_buttons:img.mj_executed_buttons||[], mj_grid_remote_url:img.mj_grid_remote_url||'', mj_grid_local_url:img.mj_grid_local_url||''};
}
function mjJumpItemAt(meta={}, index=1){
  const idx = Number(index || 1);
  const images = Array.isArray(meta.mj_images) ? meta.mj_images.filter(Boolean) : [];
  return images.find((item, position)=>Number(item.index || item.mj_variant_index || position + 1) === idx) || null;
}
function mjJumpItemUrl(item={}){
  const direct = String(item.full_url || item.url || item.local_url || item.remote_url || '').trim();
  if(direct) return direct;
  const localPath = String(item.local_path || '').trim();
  return localPath ? `/file?path=${encodeURIComponent(localPath)}` : '';
}
async function openMjJumpImage(meta={}, index=1){
  const idx = Number(index || 1);
  const item = mjJumpItemAt(meta, idx);
  const url = item ? mjJumpItemUrl(item) : '';
  if(!url) return toast(`跳转图片 ${idx} 不存在`);
  const parentTaskId = meta.taskId || meta.remote_task_id || meta.remoteTaskId || '';
  const gridUrl = meta.mj_grid_local_url || meta.mj_grid_remote_url || meta.mj_parent_grid_url || meta.parentGridUrl || '';
  const selectedUrl = withPublicAccess(url);
  const selectedThumb = String(item.thumb_url || item.thumbnail_url || '').trim();
  const singleMeta = {
    ...meta,
    id: item.image_id || item.id || meta.id,
    fullUrl: selectedUrl,
    originalUrl: selectedUrl,
    thumbUrl: selectedThumb ? withPublicAccess(selectedThumb) : selectedUrl,
    remoteUrl: item.remote_url || url,
    filename: item.filename || `mj-image-${idx}.png`,
    size_bytes: Number(item.size_bytes || 0),
    mj_is_grid: false,
    mj_is_jump_single: true,
    view_type: 'mj_single',
    image_index: idx,
    mj_variant_index: idx,
    mj_jump_label: `跳转图片 ${idx}`,
    mj_action: 'image_url_single',
    mj_buttons: Array.isArray(meta.mj_buttons) ? meta.mj_buttons : [],
    mj_parent_grid_url: gridUrl,
    parentGridUrl: gridUrl,
    parent_task_id: parentTaskId,
    parent_local_task_id: meta.local_task_id || meta.mj_parent_task_id || '',
    taskId: parentTaskId,
    local_task_id: meta.local_task_id || '',
    mj_parent_task_id: meta.local_task_id || meta.mj_parent_task_id || '',
    mj_parent_remote_task_id: parentTaskId
  };
  await showPreview(singleMeta.fullUrl || url, singleMeta);
  return singleMeta;
}
async function openMjGridFromSingle(meta={}){
  const gridUrl = meta.mj_parent_grid_url || meta.parentGridUrl || meta.mj_grid_local_url || meta.mj_grid_remote_url || (meta.mj_is_grid ? (meta.fullUrl || meta.originalUrl || meta.remoteUrl || '') : '');
  if(!gridUrl) return toast('当前任务没有可回到的四宫格图');
  const gridMeta = {
    ...meta,
    fullUrl: withPublicAccess(gridUrl),
    originalUrl: withPublicAccess(gridUrl),
    remoteUrl: meta.mj_grid_remote_url || gridUrl,
    mj_is_grid: true,
    mj_is_jump_single: false,
    view_type: 'mj_grid',
    image_index: 0,
    mj_variant_index: 0,
    mj_action: 'imagine',
    taskId: meta.mj_parent_remote_task_id || meta.parent_task_id || meta.taskId || '',
    local_task_id: meta.mj_parent_task_id || meta.parent_local_task_id || meta.local_task_id || ''
  };
  await showPreview(gridMeta.fullUrl || gridUrl, gridMeta);
  return gridMeta;
}
function mjApiKey(){ return $('#apiKey')?.value?.trim() || $('#videoApiKey')?.value?.trim() || ''; }
async function submitMjDirect(body={}){
  const payload = { ...(body || {}), api_key: mjApiKey() };
  if(!payload.api_key) throw new Error('请先在首页填写并保存 APIMart API Key');
  return api('/api/mj_submit', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload) });
}
function setMjRegionStatus(text=''){ if($('#mjRegionStatus')) $('#mjRegionStatus').textContent = text || ''; }
function updateMjRegionPanCursor(){
  const wrap = $('#mjRegionCanvasWrap'); const stage = $('#mjRegionStage');
  const panReady = !!mjRegionState.spacePressed;
  const panning = !!mjRegionState.panning;
  wrap?.classList.toggle('mj-pan-ready', panReady && !panning);
  wrap?.classList.toggle('mj-panning', panning);
  stage?.classList.toggle('mj-pan-ready', panReady && !panning);
  stage?.classList.toggle('mj-panning', panning);
}
function syncMjRegionBrushUi(){
  const size = Math.max(1, Number(mjRegionState.brushSize || 42));
  if($('#mjRegionBrushSize')) $('#mjRegionBrushSize').value = String(size);
  if($('#mjRegionBrushSizeValue')) $('#mjRegionBrushSizeValue').textContent = `${size} px`;
  $('#mjRegionBrushBtn')?.classList.toggle('active', !mjRegionState.erase);
  $('#mjRegionEraseBtn')?.classList.toggle('active', !!mjRegionState.erase);
  updateMjRegionPanCursor();
  if(!mjRegionState.spacePressed && !mjRegionState.panning) updateMjRegionBrushCursor(); else hideMjRegionBrushCursor();
}
function mjRegionCanvas(){ return $('#mjRegionMaskCanvas'); }
function mjRegionCanvasCtx(){ return mjRegionCanvas()?.getContext('2d'); }
function mjRegionBrushCursor(){ return $('#mjRegionBrushCursor'); }
function updateMjRegionBrushCursor(evt=null){
  const cursor = mjRegionBrushCursor(); const canvas = mjRegionCanvas(); const wrap = $('#mjRegionCanvasWrap');
  if(!cursor || !canvas || !wrap) return;
  if(!$('#mjRegionModal')?.classList.contains('active') || mjRegionState.spacePressed || mjRegionState.panning){ cursor.classList.add('hidden'); return; }
  const wrapRect = wrap.getBoundingClientRect();
  const z = Math.max(0.05, Number(mjRegionState.zoom || 1));
  const diameter = Math.max(8, Math.max(1, Number(mjRegionState.brushSize || 42)) * z);
  cursor.style.width = `${diameter}px`; cursor.style.height = `${diameter}px`;
  if(evt){
    const point = evt.touches?.[0] || evt.changedTouches?.[0] || evt;
    const x = Math.max(0, Math.min(wrapRect.width, point.clientX - wrapRect.left));
    const y = Math.max(0, Math.min(wrapRect.height, point.clientY - wrapRect.top));
    cursor.style.left = `${x}px`;
    cursor.style.top = `${y}px`;
    cursor.classList.remove('hidden');
    mjRegionState.cursorVisible = true;
  }else if(mjRegionState.cursorVisible){
    cursor.classList.remove('hidden');
  }
}
function hideMjRegionBrushCursor(){ const cursor = mjRegionBrushCursor(); if(cursor) cursor.classList.add('hidden'); mjRegionState.cursorVisible = false; }
function getMjRegionPointerPos(evt){
  const wrap = $('#mjRegionCanvasWrap');
  if(!wrap) return {x:0,y:0};
  const rect = wrap.getBoundingClientRect();
  const point = evt.touches?.[0] || evt.changedTouches?.[0] || evt;
  const z = Math.max(0.05, Number(mjRegionState.zoom || 1));
  const x = (point.clientX - rect.left - Number(mjRegionState.panX || 0)) / z;
  const y = (point.clientY - rect.top - Number(mjRegionState.panY || 0)) / z;
  return { x, y };
}
function paintMjRegionPoint(x, y, prev=null){
  const ctx = mjRegionCanvasCtx();
  if(!ctx) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, Number(mjRegionState.brushSize || 42));
  if(mjRegionState.erase){
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
  }else{
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = 'rgba(0,0,0,0.26)';
  }
  ctx.beginPath();
  if(prev){ ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); }
  else { ctx.moveTo(x, y); ctx.lineTo(x + 0.01, y + 0.01); }
  ctx.stroke();
  ctx.restore();
}
function clearMjRegionMask(){ const ctx = mjRegionCanvasCtx(); if(ctx){ ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height); } }
function getMjRegionSnapshot(){
  const canvas = mjRegionCanvas();
  if(!canvas || !canvas.width || !canvas.height) return null;
  try { return canvas.toDataURL('image/png'); } catch { return null; }
}
function restoreMjRegionSnapshot(dataUrl=''){
  const canvas = mjRegionCanvas(); const ctx = mjRegionCanvasCtx();
  if(!canvas || !ctx) return;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(!dataUrl) { updateMjRegionHistoryButtons(); return; }
  const img = new Image();
  img.onload = ()=>{ ctx.clearRect(0,0,canvas.width,canvas.height); ctx.drawImage(img,0,0,canvas.width,canvas.height); updateMjRegionHistoryButtons(); };
  img.src = dataUrl;
}
function updateMjRegionHistoryButtons(){
  const undo = $('#mjRegionUndoBtn'); const redo = $('#mjRegionRedoBtn');
  if(undo) undo.disabled = mjRegionState.undoStack.length <= 1;
  if(redo) redo.disabled = mjRegionState.redoStack.length <= 0;
}
function resetMjRegionHistory(){
  mjRegionState.undoStack = [];
  mjRegionState.redoStack = [];
  const snap = getMjRegionSnapshot();
  if(snap) mjRegionState.undoStack.push(snap);
  updateMjRegionHistoryButtons();
}
function pushMjRegionHistory(){
  const snap = getMjRegionSnapshot();
  if(!snap) return;
  const last = mjRegionState.undoStack[mjRegionState.undoStack.length - 1];
  if(last === snap) { updateMjRegionHistoryButtons(); return; }
  mjRegionState.undoStack.push(snap);
  if(mjRegionState.undoStack.length > 60) mjRegionState.undoStack.shift();
  mjRegionState.redoStack = [];
  updateMjRegionHistoryButtons();
}
function undoMjRegionMask(){
  if(mjRegionState.undoStack.length <= 1) return;
  const current = mjRegionState.undoStack.pop();
  if(current) mjRegionState.redoStack.push(current);
  restoreMjRegionSnapshot(mjRegionState.undoStack[mjRegionState.undoStack.length - 1] || '');
  updateMjRegionHistoryButtons();
}
function redoMjRegionMask(){
  const next = mjRegionState.redoStack.pop();
  if(!next) return;
  mjRegionState.undoStack.push(next);
  restoreMjRegionSnapshot(next);
  updateMjRegionHistoryButtons();
}
function hasMjRegionMask(){
  const canvas = mjRegionCanvas(); const ctx = mjRegionCanvasCtx();
  if(!canvas || !ctx || !canvas.width || !canvas.height) return false;
  const data = ctx.getImageData(0,0,canvas.width,canvas.height).data;
  for(let i=3;i<data.length;i+=4){ if(data[i] > 8) return true; }
  return false;
}
async function exportMjRegionMaskToData(){
  const canvas = mjRegionCanvas(); const ctx = mjRegionCanvasCtx();
  if(!canvas || !ctx || !hasMjRegionMask()) return null;
  const mask = document.createElement('canvas');
  mask.width = canvas.width; mask.height = canvas.height;
  const mctx = mask.getContext('2d');
  mctx.fillStyle = '#000';
  mctx.fillRect(0,0,mask.width,mask.height);
  const src = ctx.getImageData(0,0,canvas.width,canvas.height);
  const out = mctx.getImageData(0,0,mask.width,mask.height);
  const s = src.data, d = out.data;
  for(let i=0;i<s.length;i+=4){
    const a = s[i+3];
    if(a > 8){ d[i]=255; d[i+1]=255; d[i+2]=255; d[i+3]=255; }
    else { d[i]=0; d[i+1]=0; d[i+2]=0; d[i+3]=255; }
  }
  mctx.putImageData(out,0,0);
  const blob = await new Promise(resolve=>mask.toBlob(resolve,'image/png'));
  if(!blob) return null;
  const file = new File([blob], 'mj-region-mask.png', { type:'image/png' });
  return fileToData(file);
}
function clampMjRegionPan(){
  const stage = $('#mjRegionStage'); const wrap = $('#mjRegionCanvasWrap');
  if(!stage || !wrap) return;
  const z = Math.max(0.05, Number(mjRegionState.zoom || 1));
  const wrapRect = wrap.getBoundingClientRect();
  const baseW = parseFloat(stage.style.width) || stage.offsetWidth || 1;
  const baseH = parseFloat(stage.style.height) || stage.offsetHeight || 1;
  const scaledW = baseW * z;
  const scaledH = baseH * z;
  const fitScale = Math.max(0.05, Number(mjRegionState.fitScale || 0.05));
  const clampAxis = (pan, viewportSize, scaledSize) => {
    const edge = 12;
    const oppositeEdge = viewportSize - scaledSize - edge;
    const min = Math.min(edge, oppositeEdge);
    const max = Math.max(edge, oppositeEdge);
    return Math.max(min, Math.min(max, Number(pan || 0)));
  };
  if(z <= fitScale * 1.0001){
    mjRegionState.panX = (wrapRect.width - scaledW) / 2;
    mjRegionState.panY = (wrapRect.height - scaledH) / 2;
  }else{
    mjRegionState.panX = clampAxis(mjRegionState.panX, wrapRect.width, scaledW);
    mjRegionState.panY = clampAxis(mjRegionState.panY, wrapRect.height, scaledH);
  }
}
function applyMjRegionZoom(){
  const z = Math.max(0.05, Number(mjRegionState.zoom || 1));
  const stage = $('#mjRegionStage');
  clampMjRegionPan();
  if(stage) stage.style.transform = `translate(${Number(mjRegionState.panX || 0)}px, ${Number(mjRegionState.panY || 0)}px) scale(${z})`;
  if($('#mjRegionZoomSlider')) $('#mjRegionZoomSlider').value = String(Math.round(z * 100));
  if($('#mjRegionZoomValue')) $('#mjRegionZoomValue').textContent = `${Math.round(z * 100)}%`;
  updateMjRegionPanCursor();
}
function clampMjRegionZoom(value){
  return Math.max(0.05, Math.min(20, Number(value || 1)));
}
function zoomMjRegionAt(viewportX, viewportY, nextScale){
  const oldScale = clampMjRegionZoom(mjRegionState.zoom || 1);
  const imageX = (Number(viewportX || 0) - Number(mjRegionState.panX || 0)) / oldScale;
  const imageY = (Number(viewportY || 0) - Number(mjRegionState.panY || 0)) / oldScale;
  const next = clampMjRegionZoom(nextScale);
  mjRegionState.zoom = next;
  mjRegionState.panX = Number(viewportX || 0) - imageX * next;
  mjRegionState.panY = Number(viewportY || 0) - imageY * next;
  applyMjRegionZoom();
}
function setMjRegionZoom(value){
  const wrap = $('#mjRegionCanvasWrap');
  const rect = wrap?.getBoundingClientRect();
  zoomMjRegionAt((rect?.width || 0) / 2, (rect?.height || 0) / 2, value);
}
function stepMjRegionZoom(delta){ setMjRegionZoom((mjRegionState.zoom || 1) * (delta > 0 ? 1.12 : 1/1.12)); }

function fitMjRegionCanvas(){
  const img = $('#mjRegionBaseImg'); const canvas = mjRegionCanvas(); const wrap = $('#mjRegionCanvasWrap'); const stage = $('#mjRegionStage');
  if(!img || !canvas || !wrap || !stage || !img.naturalWidth || !img.naturalHeight) return;
  const rect = wrap.getBoundingClientRect();
  const safeW = Math.max(120, rect.width || wrap.clientWidth || 640);
  const safeH = Math.max(120, rect.height || wrap.clientHeight || 480);
  let fitScale = Math.min(safeW / img.naturalWidth, safeH / img.naturalHeight, 1) * 0.98;
  fitScale = Math.max(0.05, Math.min(fitScale, 1));
  stage.style.width = `${img.naturalWidth}px`;
  stage.style.height = `${img.naturalHeight}px`;
  stage.style.left = '0';
  stage.style.top = '0';
  img.style.width = `${img.naturalWidth}px`;
  img.style.height = `${img.naturalHeight}px`;
  img.style.maxWidth = 'none';
  img.style.maxHeight = 'none';
  const sameCanvasSize = canvas.width === img.naturalWidth && canvas.height === img.naturalHeight;
  const keepMask = sameCanvasSize ? getMjRegionSnapshot() : null;
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.style.width = `${img.naturalWidth}px`;
  canvas.style.height = `${img.naturalHeight}px`;
  mjRegionState.zoom = fitScale;
  mjRegionState.fitScale = fitScale;
  mjRegionState.panX = (safeW - img.naturalWidth * fitScale) / 2;
  mjRegionState.panY = (safeH - img.naturalHeight * fitScale) / 2;
  if(keepMask) restoreMjRegionSnapshot(keepMask);
  else { clearMjRegionMask(); resetMjRegionHistory(); }
  applyMjRegionZoom();
}
function fitMjRegionToViewport(){
  const img = $('#mjRegionBaseImg');
  if(img && img.naturalWidth) fitMjRegionCanvas();
}
function closeMjRegionModal(){
  mjRegionState.meta = null; mjRegionState.button = null; mjRegionState.drawing = false; mjRegionState.panning = false; mjRegionState.spacePressed = false; mjRegionState.cursorVisible = false; mjRegionState.panX = 0; mjRegionState.panY = 0; mjRegionState.submitting = false; mjRegionState.strokeChanged = false; mjRegionState.undoStack = []; mjRegionState.redoStack = [];
  $('#mjRegionModal')?.classList.remove('active');
  clearMjRegionMask();
  if($('#mjRegionBaseImg')){ $('#mjRegionBaseImg').removeAttribute('src'); $('#mjRegionBaseImg').style.width=''; $('#mjRegionBaseImg').style.height=''; }
  if($('#mjRegionStage')){ $('#mjRegionStage').style.transform=''; $('#mjRegionStage').style.width=''; $('#mjRegionStage').style.height=''; $('#mjRegionStage').style.left=''; $('#mjRegionStage').style.top=''; }
  if(mjRegionCanvas()){ mjRegionCanvas().style.width=''; mjRegionCanvas().style.height=''; }
  updateMjRegionPanCursor();
  updateMjRegionHistoryButtons();
}
function openMjRegionModal(meta={}, button={}){
  if(!isMjSingleActionContext(meta)){
    toast('Vary Region 需要基于单图执行，请先从四宫格点击“跳转图片 1/2/3/4”进入单图详情。');
    return;
  }
  const src = meta.originalUrl || meta.original_url || meta.fullUrl || meta.full_url || meta.remoteUrl || '';
  if(!src) return toast('当前图片还没有可用的预览图，无法打开变化区域编辑器');
  closePreview();
  mjRegionState.meta = meta; mjRegionState.button = button; mjRegionState.erase = false; mjRegionState.brushSize = 42; mjRegionState.zoom = 1; mjRegionState.panX = 0; mjRegionState.panY = 0; mjRegionState.panning = false; mjRegionState.spacePressed = false; mjRegionState.cursorVisible = false; mjRegionState.submitting = false; mjRegionState.strokeChanged = false; mjRegionState.undoStack = []; mjRegionState.redoStack = [];
  syncMjRegionBrushUi();
  if($('#mjRegionPrompt')) $('#mjRegionPrompt').value = '';
  if($('#mjRegionSpeed')) $('#mjRegionSpeed').value = 'relax';
  if($('#mjRegionSourceTask')) $('#mjRegionSourceTask').textContent = meta.taskId || meta.remote_task_id || meta.remoteTaskId || '-';
  if($('#mjRegionActionLabel')) $('#mjRegionActionLabel').textContent = button?.label || 'Vary (Region)';
  setMjRegionStatus('请直接在原图上涂抹需要变化的区域。编辑器使用原图像素渲染，缩放不会基于缩略图放大；提交时自动导出黑白遮罩图并上传。按住空格可拖动图片。');
  const img = $('#mjRegionBaseImg');
  img.onload = ()=>{ requestAnimationFrame(()=>requestAnimationFrame(fitMjRegionCanvas)); };
  $('#mjRegionModal')?.classList.add('active');
  img.src = withPublicAccess(src);
}
function mjTaskHasModalStatus(obj){
  let found = false;
  const seen = new Set();
  const walk = (x)=>{
    if(found || !x) return;
    if(typeof x === 'string'){ if(/modal/i.test(x)) found = true; return; }
    if(typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if(/modal/i.test(String(x.status || x.action || x.state || ''))) { found = true; return; }
    Object.values(x).forEach(walk);
  };
  walk(obj);
  return found;
}

async function waitForMjModalReady(taskId='', localTaskId=''){
  const id = String(taskId || '').trim();
  if(!id) throw new Error('局部重绘入口没有返回 task_id');
  for(let i=0;i<600;i++){
    const ret = await api('/api/mj_task', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ task_id:id, local_task_id: localTaskId || '', api_key: mjApiKey() }) });
    const st = String(ret.status || '').toLowerCase();
    if(/modal/.test(st) || mjTaskHasModalStatus(ret.raw || ret)) return ret;
    if(/failed|fail|error|cancel/.test(st)) throw new Error(ret.error || ret.status || '局部重绘入口执行失败');
    const hint = i >= 10 ? '\\n提示：APIMart 文档要求 Vary (Region) 的父任务通常是已完成的 Upscale 单图；如果源任务不是单图，可能一直无法进入 MODAL。' : '';
    setMjRegionStatus(`正在等待变化区域任务进入 MODAL 状态...（${i+1}/600）
当前状态：${ret.status || '处理中'}  进度：${typeof ret.progress !== 'undefined' ? ret.progress + '%' : '-'}${hint}`);
    await new Promise(r=>setTimeout(r, 3000));
  }
  throw new Error('等待变化区域进入 MODAL 状态超时。请确认来源任务是已完成的 Upscale 单图，并稍后在任务面板中继续查询。');
}

async function submitMjRegionModal(){
  if(mjRegionState.submitting) return;
  const meta = mjRegionState.meta || {}; const button = mjRegionState.button || {};
  const sourceTaskId = meta.taskId || meta.remote_task_id || meta.remoteTaskId || '';
  const sourceLocalTaskId = meta.local_task_id || '';
  const batchId = meta.batch_id || '';
  if(!sourceTaskId) return toast('当前图片没有任务 ID，无法执行变化区域');
  const prompt = $('#mjRegionPrompt')?.value?.trim() || '';
  const speed = $('#mjRegionSpeed')?.value?.trim() || 'relax';
  if(!hasMjRegionMask()) return toast('请先在图上涂抹需要变化的区域');
  const maskData = await exportMjRegionMaskToData();
  if(!maskData) return toast('遮罩图导出失败，请重试');
  mjRegionState.submitting = true;
  $('#mjRegionGoBtn') && ($('#mjRegionGoBtn').disabled = true);
  try{
    setMjRegionStatus('第一步：正在提交变化区域入口...');
    const regionPayload = { action:'inpaint', task_id: sourceTaskId, local_task_id: sourceLocalTaskId, source_task_local_id: sourceLocalTaskId, batch_id: batchId, custom_id: button.custom_id || '', button_label: button.label || 'Vary (Region)', speed, pending_modal_prompt:prompt, pending_modal_mask:maskData, pending_modal_speed:speed };
    if(!regionPayload.custom_id) regionPayload.index = Number(meta.mj_variant_index || 0) || '';
    const first = await submitMjDirect(regionPayload);
    const firstTaskId = first.task_id || '';
    const firstLocalTaskId = first.local_task_id || '';
    mjState.lastJson = first;
    if(firstTaskId) mjState.lastTaskId = firstTaskId;
    if(firstLocalTaskId) mjState.lastLocalTaskId = firstLocalTaskId;
    if(first.batch_id) mjState.lastBatchId = first.batch_id;
    updateMjStatus('submitted', 5, '已提交局部重绘，主进程将自动续传遮罩', first.batch_name || first.batch_id || '', firstTaskId);
    if(firstTaskId) startMjPolling(firstTaskId, firstLocalTaskId);
    toast('变化区域任务已提交，关闭窗口后也会继续处理');
    closeMjRegionModal();
    refreshAll();
  }catch(e){
    setMjRegionStatus(`提交失败：${e.message || e}`);
    toast(e.message || '变化区域提交失败');
  }finally{
    mjRegionState.submitting = false;
    $('#mjRegionGoBtn') && ($('#mjRegionGoBtn').disabled = false);
  }
}
function initMjRegionModal(){
  const wrap = $('#mjRegionCanvasWrap');
  const cursor = $('#mjRegionBrushCursor');
  if(wrap && cursor && cursor.parentElement !== wrap) wrap.appendChild(cursor);
  $('#closeMjRegionModal')?.addEventListener('click', closeMjRegionModal);
  $('#cancelMjRegionBtn')?.addEventListener('click', closeMjRegionModal);
  $('#mjRegionBrushBtn')?.addEventListener('click', ()=>{ mjRegionState.erase = false; syncMjRegionBrushUi(); });
  $('#mjRegionEraseBtn')?.addEventListener('click', ()=>{ mjRegionState.erase = true; syncMjRegionBrushUi(); });
  $('#mjRegionUndoBtn')?.addEventListener('click', undoMjRegionMask);
  $('#mjRegionRedoBtn')?.addEventListener('click', redoMjRegionMask);
  $('#mjRegionClearBtn')?.addEventListener('click', ()=>{ clearMjRegionMask(); pushMjRegionHistory(); setMjRegionStatus('遮罩已清空，请继续在原图上重新涂抹需要变化的区域。'); hideMjRegionBrushCursor(); });
  $('#mjRegionBrushSize')?.addEventListener('input', (e)=>{ mjRegionState.brushSize = Number(e.target.value || 42) || 42; syncMjRegionBrushUi(); });
  $('#mjRegionGoBtn')?.addEventListener('click', submitMjRegionModal);
  $('#mjRegionZoomIn')?.addEventListener('click', ()=>stepMjRegionZoom(1));
  $('#mjRegionZoomOut')?.addEventListener('click', ()=>stepMjRegionZoom(-1));
  $('#mjRegionFitBtn')?.addEventListener('click', fitMjRegionToViewport);
  $('#mjRegionZoomSlider')?.addEventListener('input', (e)=>setMjRegionZoom(Number(e.target.value || 100) / 100));
  $('#mjRegionCanvasWrap')?.addEventListener('wheel', (e)=>{
    if(!$('#mjRegionModal')?.classList.contains('active')) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 1/1.12;
    zoomMjRegionAt(mouseX, mouseY, (mjRegionState.zoom || 1) * factor);
    updateMjRegionBrushCursor(e);
  }, { passive:false });
  const beginPan = (evt)=>{
    if(!$('#mjRegionModal')?.classList.contains('active')) return false;
    if(!mjRegionState.spacePressed || mjRegionState.submitting) return false;
    const point = evt.touches?.[0] || evt;
    mjRegionState.panning = true;
    mjRegionState.panStartX = point.clientX;
    mjRegionState.panStartY = point.clientY;
    mjRegionState.panOriginX = Number(mjRegionState.panX || 0);
    mjRegionState.panOriginY = Number(mjRegionState.panY || 0);
    updateMjRegionPanCursor();
    return true;
  };
  const doPan = (evt)=>{
    if(!mjRegionState.panning) return false;
    const point = evt.touches?.[0] || evt;
    mjRegionState.panX = mjRegionState.panOriginX + (point.clientX - mjRegionState.panStartX);
    mjRegionState.panY = mjRegionState.panOriginY + (point.clientY - mjRegionState.panStartY);
    applyMjRegionZoom();
    return true;
  };
  const endPan = ()=>{ if(mjRegionState.panning){ mjRegionState.panning = false; updateMjRegionPanCursor(); } };
  const canvas = $('#mjRegionMaskCanvas');
  if(canvas){
    let prev = null;
    const start = (evt)=>{ evt.preventDefault(); if(mjRegionState.submitting) return; updateMjRegionBrushCursor(evt); if(beginPan(evt)){ prev = null; return; } mjRegionState.drawing = true; mjRegionState.strokeChanged = true; prev = getMjRegionPointerPos(evt); paintMjRegionPoint(prev.x, prev.y, null); };
    const move = (evt)=>{ updateMjRegionBrushCursor(evt); if(mjRegionState.panning){ evt.preventDefault(); doPan(evt); return; } if(!mjRegionState.drawing) return; evt.preventDefault(); const cur = getMjRegionPointerPos(evt); paintMjRegionPoint(cur.x, cur.y, prev); prev = cur; mjRegionState.strokeChanged = true; };
    const end = ()=>{ if(mjRegionState.drawing && mjRegionState.strokeChanged) pushMjRegionHistory(); mjRegionState.drawing = false; mjRegionState.strokeChanged = false; prev = null; endPan(); };
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    canvas.addEventListener('mouseenter', updateMjRegionBrushCursor);
    window.addEventListener('mouseup', end);
    canvas.addEventListener('mouseleave', ()=>{ if(!mjRegionState.panning){ mjRegionState.drawing = false; prev = null; } hideMjRegionBrushCursor(); });
    canvas.addEventListener('touchstart', start, { passive:false });
    canvas.addEventListener('touchmove', move, { passive:false });
    window.addEventListener('touchend', ()=>{ end(); hideMjRegionBrushCursor(); }, { passive:false });
  }
  window.addEventListener('keydown', (e)=>{
    if($('#mjRegionModal')?.classList.contains('active') && (e.ctrlKey || e.metaKey) && e.code === 'KeyZ'){
      e.preventDefault();
      if(e.shiftKey) redoMjRegionMask(); else undoMjRegionMask();
      return;
    }
    if(e.code === 'Space' && $('#mjRegionModal')?.classList.contains('active')){ e.preventDefault(); mjRegionState.spacePressed = true; updateMjRegionPanCursor(); hideMjRegionBrushCursor(); }
  });
  window.addEventListener('keyup', (e)=>{
    if(e.code === 'Space'){ mjRegionState.spacePressed = false; endPan(); updateMjRegionPanCursor(); }
  });
  window.addEventListener('blur', ()=>{ mjRegionState.spacePressed = false; endPan(); updateMjRegionPanCursor(); hideMjRegionBrushCursor(); });
  window.addEventListener('resize', ()=>{ if($('#mjRegionModal')?.classList.contains('active')){ const img = $('#mjRegionBaseImg'); if(img && img.naturalWidth) fitMjRegionCanvas(); } });
}

function renderPreviewMjExtras(meta = {}){
  const jumpRow = $('#previewMjJumpRow');
  const jumpBox = $('#previewMjJump');
  const btnRow = $('#previewMjButtonsRow');
  const btnBox = $('#previewMjButtons');
  if(jumpBox) jumpBox.innerHTML = '';
  if(btnBox) btnBox.innerHTML = '';
  const mjImages = Array.isArray(meta.mj_images) ? meta.mj_images.filter(Boolean) : [];
  const isMj = !!meta.mj_source || !!mjImages.length;
  const jumpIndices = [...new Set(mjImages.map((item, position)=>Number(item.index || item.mj_variant_index || position + 1)).filter(index=>Number.isInteger(index) && index > 0))].sort((a,b)=>a-b);
  const gridUrl = meta.mj_parent_grid_url || meta.parentGridUrl || meta.mj_grid_local_url || meta.mj_grid_remote_url || (meta.mj_is_grid ? (meta.fullUrl || meta.originalUrl || meta.remoteUrl || '') : '');
  const canJump = isMj && (jumpIndices.length > 1 || (!!gridUrl && jumpIndices.length > 0));
  if(jumpRow) jumpRow.classList.toggle('hidden', !canJump);
  const visibleButtons = filterMjButtonsForPreview(meta, meta.mj_buttons);
  if(btnRow) btnRow.classList.toggle('hidden', !isMj || !visibleButtons.length);
  if(jumpBox && canJump){
    if(gridUrl){
      const gridBtn = document.createElement('button');
      gridBtn.type = 'button';
      gridBtn.textContent = '宫格';
      gridBtn.title = '回到四宫格图';
      gridBtn.classList.toggle('active', !!meta.mj_is_grid);
      gridBtn.addEventListener('click', async(e)=>{ e.preventDefault(); e.stopPropagation(); await openMjGridFromSingle(meta); });
      jumpBox.appendChild(gridBtn);
    }
    jumpIndices.forEach((idx)=>{
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = String(idx);
      btn.title = `打开 image_urls 第 ${idx} 张单图`;
      btn.classList.toggle('active', !meta.mj_is_grid && Number(meta.mj_variant_index || meta.image_index || 0) === idx);
      btn.addEventListener('click', async(e)=>{
        e.preventDefault();
        e.stopPropagation();
        jumpBox.querySelectorAll('button').forEach(x=>x.classList.remove('mj-last-clicked'));
        btn.classList.add('mj-last-clicked');
        try { await openMjJumpImage(meta, idx); }
        catch(e){ toast(e.message || `跳转图片 ${idx} 失败`); btn.classList.remove('mj-last-clicked'); }
      });
      jumpBox.appendChild(btn);
    });
  }
  if(btnBox && visibleButtons.length){
    visibleButtons.forEach((item)=>{
      const btn = document.createElement('button');
      btn.textContent = item.display_label || mjButtonDisplayLabel(item);
      btn.addEventListener('click', async()=>{
        if(isMjRegionButton(item)){
          openMjRegionModal(meta, item);
          return;
        }
        btnBox.querySelectorAll('button').forEach(x=>x.classList.remove('mj-last-clicked'));
        btn.classList.add('mj-last-clicked');
        try{
          const actionPayload = { task_id: meta.taskId || meta.remote_task_id || meta.remoteTaskId || '', local_task_id: meta.local_task_id || '', source_task_local_id: meta.local_task_id || '', batch_id: meta.batch_id || '', custom_id: item.custom_id || '', button_label: item.label || '' };
          if(!actionPayload.custom_id) actionPayload.index = Number(meta.mj_variant_index || 0) || '';
          await submitMjAction('button', actionPayload);
          refreshAll();
        }catch(e){ btn.classList.remove('mj-last-clicked'); }
      });
      btnBox.appendChild(btn);
    });
  }
}
function setPreviewLabel(id, text){ const el=$('#'+id); if(el) el.textContent=text; }
function previewAssetLocation(meta={}){ return meta.localPath || meta.local_path || meta.sourcePath || meta.source_url || meta.fullUrl || meta.url || '-'; }
function updatePreviewAssetDimensions(width, height){
  if(!currentPreviewMeta?.assetPreview || !width || !height) return;
  const dimensions = `${width} × ${height} px`;
  currentPreviewMeta.dimensions = dimensions;
  if($('#previewStatus')) $('#previewStatus').textContent = dimensions;
}
function setPreviewInfo(meta = {}){
  currentPreviewMeta = meta || {};
  const assetMode = !!meta.assetPreview;
  $('#previewInfo')?.classList.toggle('asset-file-mode', assetMode);
  if(assetMode){
    const hasVisualPreview = meta.fileType === 'image' || !!meta.hasVisualPreview || !!meta.thumbUrl || !!meta.thumb_url;
    setPreviewLabel('previewInfoTitle', '文件信息');
    setPreviewLabel('previewModelLabel', '文件名');
    setPreviewLabel('previewSizeLabel', '文件类型');
    setPreviewLabel('previewBatchLabel', '文件大小');
    setPreviewLabel('previewStatusLabel', hasVisualPreview ? '预览尺寸' : '预览信息');
    setPreviewLabel('previewProgressLabel', '所在分类');
    setPreviewLabel('previewTaskIdLabel', '所有者 / 权限');
    setPreviewLabel('previewTimeLabel', '上传时间');
    setPreviewLabel('previewPromptLabel', '文件位置');
    if($('#previewModel')) $('#previewModel').textContent = meta.filename || meta.name || meta.original_name || '未命名素材';
    if($('#previewSize')) $('#previewSize').textContent = meta.fileTypeLabel || [meta.fileType || meta.type, meta.mimeType || meta.mime_type].filter(Boolean).join(' · ') || '图片';
    if($('#previewBatch')) $('#previewBatch').textContent = meta.fileSizeLabel || assetFormatSize(meta.size_bytes || meta.sizeBytes || meta.fileSize || 0);
    if($('#previewStatus')) $('#previewStatus').textContent = meta.dimensions || (hasVisualPreview ? '读取中…' : '当前类型无内置画面预览');
    if($('#previewProgress')) $('#previewProgress').textContent = meta.groupPath || meta.groupName || '-';
    if($('#previewTaskId')) $('#previewTaskId').textContent = meta.accessLabel || meta.ownerName || '-';
    if($('#previewTime')) $('#previewTime').textContent = meta.time || formatBeijingTime(meta.created_at || meta.updated_at || '') || '-';
    if($('#previewPrompt')) $('#previewPrompt').textContent = previewAssetLocation(meta);
    if($('#togglePreviewPrompt')) $('#togglePreviewPrompt').textContent = '展开文件位置';
    if($('#copyPreviewPromptBtn')) $('#copyPreviewPromptBtn').textContent = '复制文件路径';
    if($('#copyPreviewUrlBtn')) $('#copyPreviewUrlBtn').textContent = '复制资产链接';
  }else{
    setPreviewLabel('previewInfoTitle', '生成信息');
    setPreviewLabel('previewModelLabel', '模型');
    setPreviewLabel('previewSizeLabel', '尺寸');
    setPreviewLabel('previewBatchLabel', '批次');
    setPreviewLabel('previewStatusLabel', '状态');
    setPreviewLabel('previewProgressLabel', '进度');
    setPreviewLabel('previewTaskIdLabel', '任务ID');
    setPreviewLabel('previewTimeLabel', '时间');
    setPreviewLabel('previewPromptLabel', '提示词');
    if($('#previewModel')) $('#previewModel').textContent = meta.model || '-';
    if($('#previewSize')) $('#previewSize').textContent = [meta.size, meta.imageSize].filter(Boolean).join(' / ') || '-';
    if($('#previewBatch')) $('#previewBatch').textContent = meta.batch || meta.batch_name || meta.batch_id || '-';
    if($('#previewStatus')) $('#previewStatus').textContent = meta.status || '-';
    if($('#previewProgress')) $('#previewProgress').textContent = (meta.progress_text || typeof meta.progress !== 'undefined') ? [typeof meta.progress !== 'undefined' ? `${meta.progress}%` : '', meta.progress_text || ''].filter(Boolean).join(' · ') : '-';
    if($('#previewTaskId')) $('#previewTaskId').textContent = meta.taskId || meta.remote_task_id || meta.remoteTaskId || meta.id || '-';
    if($('#previewTime')) $('#previewTime').textContent = meta.time || formatBeijingTime(meta.created_at || meta.updated_at || '') || '-';
    if($('#previewPrompt')) $('#previewPrompt').textContent = meta.prompt || '该图片没有记录提示词';
    if($('#togglePreviewPrompt')) $('#togglePreviewPrompt').textContent = '展开提示词';
    if($('#copyPreviewPromptBtn')) $('#copyPreviewPromptBtn').textContent = '复制提示词';
    if($('#copyPreviewUrlBtn')) $('#copyPreviewUrlBtn').textContent = '复制图片链接';
  }
  $('#previewPromptBox')?.classList.add('collapsed');
  renderPreviewMjExtras(meta);
}
async function previewUrlContentLength(src){
  try{
    const url = withPublicAccess(src || '');
    if(!url || /^data:/i.test(url) || /^blob:/i.test(url)) return 0;
    const res = await fetch(url, {method:'HEAD', headers:assetSourceHeaders(), cache:'no-store'});
    if(!res.ok) return 0;
    return Number(res.headers.get('content-length') || 0) || 0;
  }catch(_e){
    return 0;
  }
}
function shouldAutoLoadFullPreview(src, meta = {}){
  if(meta.skipFullAutoLoad) return false;
  const value = String(src || '');
  if(!value || /^data:/i.test(value) || /^blob:/i.test(value)) return false;
  return true;
}
function previewProxyMaxDim(){
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const target = Math.max(window.innerWidth || 1200, window.innerHeight || 900) * dpr * 1.45;
  return Math.max(1200, Math.min(3200, Math.round(target)));
}
function previewProxyUrlFor(src, meta = {}){
  if(meta.forceProxyPreview !== true){
    const bytes = Number(meta.size_bytes || meta.sizeBytes || 0);
    if(bytes > 0 && bytes <= PREVIEW_PROXY_MIN_BYTES) return '';
    if(!bytes) return '';
  }
  try{
    const u = new URL(withPublicAccess(src || ''), location.href);
    if(u.pathname !== '/file' && u.pathname !== '/download') return '';
    const filePath = u.searchParams.get('path') || '';
    if(!filePath) return '';
    if (/\.(?:svg|gif)$/i.test(filePath)) return '';
    const out = new URL('/preview-image', location.href);
    out.searchParams.set('path', filePath);
    out.searchParams.set('max', String(previewProxyMaxDim()));
    return withPublicAccess(out.pathname + out.search);
  }catch(_e){
    return '';
  }
}
function mediaCacheStatusUrlFor(src){
  try{
    const u = new URL(withPublicAccess(src || ''), location.href);
    if(u.pathname !== '/file' && u.pathname !== '/download') return '';
    const filePath = u.searchParams.get('path') || '';
    if(!filePath) return '';
    const out = new URL('/api/media_cache_status', location.href);
    out.searchParams.set('path', filePath);
    return withPublicAccess(out.pathname + out.search);
  }catch(_e){
    return '';
  }
}
async function waitForLocalHotMedia(src, timeoutMs = 60000){
  const statusUrl = mediaCacheStatusUrlFor(src);
  if(!statusUrl) return src;
  const started = Date.now();
  let delay = 350;
  while(Date.now() - started < timeoutMs){
    try{
      const res = await fetch(statusUrl, {headers:assetSourceHeaders(), cache:'no-store'});
      const data = await res.json().catch(()=>null);
      if(data && data.ok && data.ready) return src;
    }catch(_e){}
    await new Promise(resolve => setTimeout(resolve, delay));
    delay = Math.min(1200, Math.round(delay * 1.25));
  }
  return '';
}
async function showPreview(src, meta = {}){
  previewScale = 1; previewFitScale = 1; previewX = 0; previewY = 0; previewNaturalWidth = 0; previewNaturalHeight = 0;
  applyPreviewBgSettings();
  const img = $('#previewImg');
  const empty = $('#previewEmptyNote');
  const finalSrc = src || meta.fullUrl || '';
  const thumbSrc = meta.thumbUrl || meta.thumb_url || '';
  const remoteSrc = meta.remoteUrl || meta.remote_url || '';
  const proxySrc = previewProxyUrlFor(finalSrc, meta);
  const displaySrc = thumbSrc && finalSrc && thumbSrc !== finalSrc ? thumbSrc : (proxySrc || finalSrc);
  const token = ++previewLoadToken;
  const fitLoadedImage = ()=>{
    if(token !== previewLoadToken) return;
    previewNaturalWidth = img.naturalWidth || previewNaturalWidth || 1;
    previewNaturalHeight = img.naturalHeight || previewNaturalHeight || 1;
    if(meta.assetPreview) updatePreviewAssetDimensions(previewNaturalWidth, previewNaturalHeight);
    requestAnimationFrame(fitPreviewToViewport);
  };
  const previewModal = $('#previewModal');
  previewModal?.classList.toggle('asset-file-preview', !!meta.assetPreview);
  previewModal?.classList.add('active');
  if(img){
    img.onload = null;
    img.onerror = null;
    img.decoding = 'async';
    img.loading = 'eager';
    if(finalSrc){
      img.onload = fitLoadedImage;
      img.onerror = ()=>{
        if(token !== previewLoadToken) return;
        if(remoteSrc && img.dataset.previewRemoteFallback !== '1'){
          img.dataset.previewRemoteFallback = '1';
          img.src = withPublicAccess(remoteSrc);
          return;
        }
      };
      img.dataset.previewRemoteFallback = '0';
      img.src = withPublicAccess(displaySrc || finalSrc);
      img.classList.remove('hidden');
      if(displaySrc && displaySrc !== finalSrc){
        (async()=>{
          let hiSrc = proxySrc;
          if(!hiSrc){
            const knownSize = Number(meta.size_bytes || meta.sizeBytes || 0);
            if(knownSize > 0 && knownSize <= PREVIEW_FULL_AUTO_LOAD_MAX_BYTES) hiSrc = await waitForLocalHotMedia(finalSrc);
            else {
              const finalSize = await previewUrlContentLength(finalSrc);
              if(shouldAutoLoadFullPreview(finalSrc, meta) && finalSize && finalSize <= PREVIEW_FULL_AUTO_LOAD_MAX_BYTES) hiSrc = await waitForLocalHotMedia(finalSrc);
              else if(shouldAutoLoadFullPreview(finalSrc, meta) && !finalSize) hiSrc = '';
            }
          }
          if(token === previewLoadToken && hiSrc){
            const hi = new Image();
            hi.decoding = 'async';
            hi.loading = 'eager';
            hi.onload = ()=>{
              if(token !== previewLoadToken || !$('#previewModal')?.classList.contains('active')) return;
              img.onload = fitLoadedImage;
              img.src = withPublicAccess(hiSrc);
            };
            hi.src = withPublicAccess(hiSrc);
          }
        })();
      }
    }else{
      img.removeAttribute('src');
      img.classList.add('hidden');
    }
  }
  if(empty){
    if(finalSrc){
      empty.classList.add('hidden');
      empty.textContent = '';
    }else{
      const statusText = meta.assetPreview
        ? '当前文件类型不支持内置画面预览，请在右侧查看文件信息。'
        : (meta.status === '失败' ? '该任务生成失败，当前没有可预览图片。' : '该任务仍在生成中，当前还没有可预览图片。');
      empty.textContent = meta.assetPreview ? statusText : `${statusText}

你仍然可以在右侧查看完整生成信息与任务 ID。任务完成后，图片会自动出现在“最近图片”里。`;
      empty.classList.remove('hidden');
    }
  }
  if(token !== previewLoadToken) return;
  setPreviewInfo({...meta, fullUrl:finalSrc});
  if((displaySrc || finalSrc) && img?.complete && img.naturalWidth){
    previewNaturalWidth = img.naturalWidth;
    previewNaturalHeight = img.naturalHeight;
    if(meta.assetPreview) updatePreviewAssetDimensions(previewNaturalWidth, previewNaturalHeight);
    requestAnimationFrame(fitPreviewToViewport);
  }else{
    applyPreviewTransform();
  }
}
function closePreview(){
  previewLoadToken++;
  if(previewTransformRaf){ cancelAnimationFrame(previewTransformRaf); previewTransformRaf = 0; }
  const img=$('#previewImg');
  if(img){
    img.onload = null;
    img.onerror = null;
    img.removeAttribute('src');
    img.classList.remove('hidden');
  }
  $('#previewEmptyNote')?.classList.add('hidden');
  $('#previewModal')?.classList.remove('active', 'asset-file-preview');
}
function zoomPreview(delta){
  const factor = delta > 0 ? 1.25 : 0.8;
  const rect = getPreviewViewportRect();
  zoomPreviewAt(rect.width / 2, rect.height / 2, previewScale * factor);
}

$('#togglePreviewPrompt')?.addEventListener('click',()=>{ const box=$('#previewPromptBox'); if(!box) return; const collapsed=box.classList.toggle('collapsed'); const noun=currentPreviewMeta.assetPreview?'文件位置':'提示词'; $('#togglePreviewPrompt').textContent = `${collapsed?'展开':'折叠'}${noun}`; });
$('#copyPreviewPromptBtn')?.addEventListener('click',async()=>{ if(currentPreviewMeta.assetPreview){ const location=previewAssetLocation(currentPreviewMeta); await copyTextSmart(location==='-'?'':location, '文件路径'); toast(location && location!=='-' ? '文件路径已复制' : '该资产没有可复制的本地路径'); return; } await copyTextSmart(currentPreviewMeta.prompt || '', '提示词'); toast(currentPreviewMeta.prompt ? '提示词已复制' : '该图片没有记录提示词'); });
$('#copyPreviewUrlBtn')?.addEventListener('click',async()=>{ const source=currentPreviewMeta.remoteUrl || currentPreviewMeta.fullUrl || $('#previewImg')?.src || ''; await copyTextSmart(source ? publicCopyUrl(source) : '', currentPreviewMeta.assetPreview?'资产链接':'图片链接'); toast(currentPreviewMeta.assetPreview?'资产链接已复制':'图片链接已复制'); });
function applyChatContextFullscreen(enabled){
  chatContextFullscreen = !!enabled;
  // 只在当前聊天卡片内部进入“上下文全屏”，不再覆盖整个程序窗口；
  // 单独窗口中也只在自定义窗口尺寸内部展示聊天上下文。
  document.body.classList.toggle('chat-context-fullscreen', chatContextFullscreen);
  $('#chatMainCard')?.classList.toggle('context-fullscreen', chatContextFullscreen);
  $('#chatFloatingWindow')?.classList.toggle('context-only', chatContextFullscreen && $('#chatPopoutModal')?.classList.contains('active'));
  const icon = chatContextFullscreen ? '▣' : '⛶';
  const title = chatContextFullscreen ? '缩小还原' : '只看聊天上下文';
  if($('#chatFullscreenBtn')){ $('#chatFullscreenBtn').textContent = icon; $('#chatFullscreenBtn').title = title; }
  if($('#toggleChatWindowMax')){ $('#toggleChatWindowMax').textContent = icon; $('#toggleChatWindowMax').title = title; }
  renderChat();
}
function toggleChatContextFullscreen(){
  applyChatContextFullscreen(!chatContextFullscreen);
}

function openChatWindow(){
  const modal = $('#chatPopoutModal'), wrap = $('#chatPopoutWrap'), card = $('#chatMainCard'), win = $('#chatFloatingWindow');
  if(!modal || !wrap || !card || !win) return;
  if(!chatCardPlaceholder && card.parentNode){ chatCardPlaceholder = document.createComment('chat-card-placeholder'); card.parentNode.insertBefore(chatCardPlaceholder, card); }
  wrap.appendChild(card);
  modal.classList.add('active');
  card.classList.add('in-popout');
  win.classList.toggle('context-only', chatContextFullscreen);
  win.style.display = '';
  $('#aiOrb')?.classList.remove('show');
  win.style.left = win.style.left || 'calc(100vw - 760px)';
  win.style.top = win.style.top || '92px';
}
function minimizeChatWindow(){
  const modal = $('#chatPopoutModal'), win = $('#chatFloatingWindow'), orb = $('#aiOrb');
  if(!modal?.classList.contains('active')) openChatWindow();
  if(win) win.style.display = 'none';
  if(orb) orb.classList.add('show');
}
function restoreChatWindowFromOrb(){
  const modal = $('#chatPopoutModal'), win = $('#chatFloatingWindow'), orb = $('#aiOrb');
  if(!modal?.classList.contains('active')) openChatWindow();
  if(win) win.style.display = '';
  if(orb) orb.classList.remove('show');
}
function closeChatWindow(){
  const modal = $('#chatPopoutModal'), card = $('#chatMainCard');
  if(chatCardPlaceholder && card && chatCardPlaceholder.parentNode){ chatCardPlaceholder.parentNode.insertBefore(card, chatCardPlaceholder); }
  modal?.classList.remove('active'); card?.classList.remove('in-popout');
  $('#chatFloatingWindow')?.classList.remove('maximized','context-only');
  $('#aiOrb')?.classList.remove('show');
}
function setupChatFloatingWindow(){
  const win = $('#chatFloatingWindow'), head = $('#chatFloatingHead'), orb = $('#aiOrb');
  if(win && head && !win.dataset.dragReady){
    win.dataset.dragReady = '1';
    let dragging=false, sx=0, sy=0, sl=0, st=0;
    head.addEventListener('mousedown', e=>{
      if(e.target.closest('button')) return;
      dragging=true; sx=e.clientX; sy=e.clientY; const r=win.getBoundingClientRect(); sl=r.left; st=r.top; e.preventDefault();
    });
    document.addEventListener('mousemove', e=>{
      if(!dragging) return;
      const maxL = Math.max(0, window.innerWidth - 120), maxT = Math.max(0, window.innerHeight - 80);
      win.style.left = Math.min(maxL, Math.max(0, sl + e.clientX - sx)) + 'px';
      win.style.top = Math.min(maxT, Math.max(0, st + e.clientY - sy)) + 'px';
    });
    document.addEventListener('mouseup', ()=>dragging=false);
  }
  const resize = $('#chatFloatingResize');
  if(win && resize && !resize.dataset.resizeReady){
    resize.dataset.resizeReady = '1';
    let resizing=false, sx=0, sy=0, sw=0, sh=0;
    resize.addEventListener('mousedown', e=>{
      resizing=true; sx=e.clientX; sy=e.clientY; const r=win.getBoundingClientRect(); sw=r.width; sh=r.height; e.preventDefault(); e.stopPropagation();
    });
    document.addEventListener('mousemove', e=>{
      if(!resizing) return;
      const nw = Math.max(520, Math.min(window.innerWidth - 20, sw + e.clientX - sx));
      const nh = Math.max(480, Math.min(window.innerHeight - 20, sh + e.clientY - sy));
      win.style.width = nw + 'px';
      win.style.height = nh + 'px';
    });
    document.addEventListener('mouseup', ()=>{ resizing=false; });
  }
  if(orb && !orb.dataset.dragReady){
    orb.dataset.dragReady = '1';
    orb.addEventListener('mousedown', e=>{
      aiOrbDragging = true;
      const r = orb.getBoundingClientRect();
      aiOrbDrag = {sx:e.clientX, sy:e.clientY, sl:r.left, st:r.top};
      e.preventDefault();
    });
    orb.addEventListener('click', e=>{
      if(Math.abs(e.clientX-aiOrbDrag.sx) < 4 && Math.abs(e.clientY-aiOrbDrag.sy) < 4) restoreChatWindowFromOrb();
    });
    document.addEventListener('mousemove', e=>{
      if(!aiOrbDragging) return;
      const maxL = Math.max(0, window.innerWidth - 72), maxT = Math.max(0, window.innerHeight - 72);
      orb.style.left = Math.min(maxL, Math.max(0, aiOrbDrag.sl + e.clientX - aiOrbDrag.sx)) + 'px';
      orb.style.top = Math.min(maxT, Math.max(0, aiOrbDrag.st + e.clientY - aiOrbDrag.sy)) + 'px';
      orb.style.right = 'auto'; orb.style.bottom = 'auto';
    });
    document.addEventListener('mouseup', ()=>{ aiOrbDragging=false; });
  }
}
$('#openChatWindowBtn')?.addEventListener('click', ()=>{ setupChatFloatingWindow(); openChatWindow(); });
$('#closeChatWindow')?.addEventListener('click', closeChatWindow);
$('#minimizeChatWindow')?.addEventListener('click', minimizeChatWindow);
$('#aiOrb')?.addEventListener('dblclick', restoreChatWindowFromOrb);

$('#closePreview').addEventListener('click', closePreview);
$('#zoomIn').addEventListener('click',()=>zoomPreview(0.25));
$('#zoomOut').addEventListener('click',()=>zoomPreview(-0.25));
$('#zoomReset').addEventListener('click',fitPreviewToViewport);
$('#previewBgOpacity')?.addEventListener('input', e=>{
  previewBgSettings.opacity = clampPreviewBgOpacity(e.target.value);
  applyPreviewBgSettings();
});
$('#previewBgOpacity')?.addEventListener('blur', e=>{
  previewBgSettings.opacity = clampPreviewBgOpacity(e.target.value);
  applyPreviewBgSettings();
  savePreviewBgSettings();
});
$('#previewBgBlack')?.addEventListener('click',()=>setPreviewBgColor('black'));
$('#previewBgWhite')?.addEventListener('click',()=>setPreviewBgColor('white'));
$('#previewModal').addEventListener('click',e=>{ if(e.target.id === 'previewModal' || e.target.id === 'previewStage') closePreview(); });
$('#previewStage').addEventListener('wheel',e=>{
  e.preventDefault();
  const rect = $('#previewStage').getBoundingClientRect();
  const mouseX = e.clientX - rect.left;
  const mouseY = e.clientY - rect.top;
  const factor = e.deltaY < 0 ? 1.1 : 0.9;
  zoomPreviewAt(mouseX, mouseY, previewScale * factor);
}, {passive:false});

$('#previewImg')?.addEventListener('dragstart', e=>{
  const meta = currentPreviewMeta || {};
  const fullUrl = meta.fullUrl || $('#previewImg')?.src || '';
  setImageDragData(e, {...meta, fullUrl});
});
$('#previewImg').addEventListener('mousedown',e=>{ e.preventDefault(); previewDragging=true; previewStart={x:e.clientX,y:e.clientY,px:previewX,py:previewY}; $('#previewImg').classList.add('dragging'); });
$('#previewImg').addEventListener('dblclick',e=>{ e.preventDefault(); fitPreviewToViewport(); });
document.addEventListener('mousemove',e=>{ if(!previewDragging) return; previewX=previewStart.px+(e.clientX-previewStart.x); previewY=previewStart.py+(e.clientY-previewStart.y); applyPreviewTransform(); });
document.addEventListener('mouseup',()=>{ previewDragging=false; $('#previewImg').classList.remove('dragging'); });
window.addEventListener('resize',()=>{ if($('#previewModal')?.classList.contains('active')) fitPreviewToViewport(); });


// V8.6: mobile preview gestures: pinch zoom, one-finger pan, double tap reset/zoom.
let previewTouchState = {mode:'', startDist:0, startScale:1, startX:0, startY:0, startPX:0, startPY:0, lastTap:0, lastTapX:0, lastTapY:0};
function touchDistance(touches){
  const a = touches[0], b = touches[1];
  return Math.hypot((a.clientX-b.clientX), (a.clientY-b.clientY));
}
$('#previewStage')?.addEventListener('touchstart', e=>{
  if(!$('#previewModal')?.classList.contains('active')) return;
  if(e.touches.length === 2){
    e.preventDefault();
    previewTouchState.mode='pinch';
    previewTouchState.startDist=touchDistance(e.touches);
    previewTouchState.startScale=previewScale;
  }else if(e.touches.length === 1){
    const t=e.touches[0];
    const now=Date.now();
    if(now-previewTouchState.lastTap < 300 && Math.hypot(t.clientX-previewTouchState.lastTapX,t.clientY-previewTouchState.lastTapY)<38){
      e.preventDefault();
      if(previewScale > (previewFitScale || 1) * 1.15) fitPreviewToViewport();
      else {
        const rect = $('#previewStage').getBoundingClientRect();
        zoomPreviewAt(t.clientX - rect.left, t.clientY - rect.top, Math.max((previewFitScale || 1) * 2.2, 1));
      }
      previewTouchState.lastTap=0;
      return;
    }
    previewTouchState.lastTap=now; previewTouchState.lastTapX=t.clientX; previewTouchState.lastTapY=t.clientY;
    previewTouchState.mode='pan';
    previewTouchState.startX=t.clientX; previewTouchState.startY=t.clientY; previewTouchState.startPX=previewX; previewTouchState.startPY=previewY;
  }
},{passive:false});
$('#previewStage')?.addEventListener('touchmove', e=>{
  if(!$('#previewModal')?.classList.contains('active')) return;
  if(e.touches.length === 2 && previewTouchState.mode==='pinch'){
    e.preventDefault();
    const ratio = touchDistance(e.touches) / Math.max(1, previewTouchState.startDist);
    const rect = $('#previewStage').getBoundingClientRect();
    const cx = ((e.touches[0].clientX + e.touches[1].clientX) / 2) - rect.left;
    const cy = ((e.touches[0].clientY + e.touches[1].clientY) / 2) - rect.top;
    zoomPreviewAt(cx, cy, previewTouchState.startScale * ratio);
  }else if(e.touches.length === 1 && previewTouchState.mode==='pan' && previewScale > 1.01){
    e.preventDefault();
    const t=e.touches[0];
    previewX = previewTouchState.startPX + (t.clientX-previewTouchState.startX);
    previewY = previewTouchState.startPY + (t.clientY-previewTouchState.startY);
    applyPreviewTransform();
  }
},{passive:false});
$('#previewStage')?.addEventListener('touchend', e=>{ if(e.touches.length===0) previewTouchState.mode=''; }, {passive:true});

// V10.1 Video Editing / Omni-Flash-Ext
let videoRefImages = [];
let videoFilesData = [];
let videoAudioFilesData = [];
let wan3DocumentFileData = null;
let videoAttachmentFileData = null;
let videoTasksCache = [];
let videoSelectedIds = new Set();
let lastBatchesSignature = '';
let lastHistorySignature = '';
let lastLogsSignature = '';
let lastMiniBatchesSignature = '';
let lastImageTaskProgressSignature = '';
let lastVideoTasksSignature = '';
let lastVideoRightSignature = '';
let lastVideoManageSignature = '';
let lastVideoBatchSignature = '';
let videoManageVisibleCount = 160;
let videoManageScrollBound = false;
let videoManageScrollRoot = null;
let videoManageScrollTimer = 0;
let videoResumePendingInFlight = false;
let videoResumePendingLastAt = 0;
const VIDEO_RESUME_ACTIVE_STATUSES = new Set(['已提交', '生成中', '查询中', '下载中']);
function stableSig(obj){ try{return JSON.stringify(obj);}catch{return String(Date.now());} }
let currentVideoPreviewMeta = null;
const imageTaskPreviewMap = new Map();
function getHomeApiKey(){ return ($('#apiKey')?.value || '').trim(); }
const VIDEO_PLATFORM_KEY = CLIENT_CONFIG_KEY + '_active_video_platform';
const VIDEO_OWNER_SCOPE_KEY = CLIENT_CONFIG_KEY + '_video_owner_scope_all';
let videoAllOwnersMode = localStorage.getItem(VIDEO_OWNER_SCOPE_KEY) === '1';
function currentVideoPlatform(){ return 'apimart'; }
function isVideoAllOwnersScope(){
  return isLocalClient && videoAllOwnersMode && $('#page-video-manage')?.classList.contains('active');
}
function updateVideoOwnerScopeUi(){
  const btn = $('#videoOwnerScopeToggle');
  if(!btn) return;
  if(!isLocalClient){
    videoAllOwnersMode = false;
    btn.classList.add('hidden');
    return;
  }
  btn.classList.remove('hidden');
  btn.classList.toggle('active', !!videoAllOwnersMode);
  btn.textContent = videoAllOwnersMode ? '全部设备视频' : '我的视频';
  btn.title = videoAllOwnersMode ? '当前主机端正在查看全部访问设备的视频' : '当前只查看本机视频';
}
const APIMART_VIDEO_MODEL_RULES_UI = {
  'omni-flash-ext': {
    label:'Omni Flash（视频编辑）',
    resolutions:['720p','1080p','4k'], defaultResolution:'720p',
    aspects:['16:9','9:16'], defaultAspect:'16:9',
    durations:[4,6,8,10], defaultDuration:'6', durationMode:'discrete'
  },
  'doubao-seedance-1-0-pro-fast': {
    label:'Doubao Seedance 1.0 Pro Fast',
    resolutions:['480p','720p','1080p'], defaultResolution:'1080p',
    aspects:['16:9','9:16','1:1','4:3','3:4','21:9'], defaultAspect:'16:9',
    durations:[2,3,4,5,6,7,8,9,10,11,12], defaultDuration:'5', durationMode:'range'
  },
  'doubao-seedance-1-0-pro-quality': {
    label:'Doubao Seedance 1.0 Pro Quality',
    resolutions:['480p','720p','1080p'], defaultResolution:'1080p',
    aspects:['16:9','9:16','1:1','4:3','3:4','21:9'], defaultAspect:'16:9',
    durations:[2,3,4,5,6,7,8,9,10,11,12], defaultDuration:'5', durationMode:'range'
  }
};
function videoRange(min, max){ return Array.from({length:Math.max(0, max - min + 1)}, (_, i)=>min + i); }
function registerApimartVideoUiRules(items = []){
  items.forEach(item=>{
    const model = String(item.model || '').trim();
    if(!model) return;
    const hasDurationRange = Number.isFinite(Number(item.durationMin)) && Number.isFinite(Number(item.durationMax));
    const durations = Array.isArray(item.durations)
      ? item.durations
      : videoRange(hasDurationRange ? Number(item.durationMin) : 4, hasDurationRange ? Number(item.durationMax) : 10);
    const defaultDuration = item.defaultDuration ?? durations[0] ?? 0;
    APIMART_VIDEO_MODEL_RULES_UI[model.toLowerCase()] = {
      label:item.label || model,
      resolutions:item.resolutions || ['720p'],
      defaultResolution:item.defaultResolution || (item.resolutions || ['720p'])[0],
      aspects:item.aspects || ['16:9','9:16','1:1'],
      defaultAspect:item.defaultAspect || '16:9',
      durations,
      defaultDuration:String(defaultDuration),
      durationMode:hasDurationRange ? 'range' : 'discrete',
      note:item.note || '',
      durationWithVideo:item.durationWithVideo === true,
      supportsDuration:item.supportsDuration !== false,
      supportsAutoDuration:item.supportsAutoDuration === true,
      supportsAspect:item.supportsAspect !== false,
      videoDurationRange:item.videoDurationRange || null,
      referenceVideoDurationRange:item.referenceVideoDurationRange || null,
      referenceVideoTotalDurationMin:Number(item.referenceVideoTotalDurationMin || 0),
      referenceVideoTotalDurationMax:Number(item.referenceVideoTotalDurationMax || 0),
      referenceVideoDurationPlusOutputMax:Number(item.referenceVideoDurationPlusOutputMax || 0),
      firstLastDurations:item.firstLastDurations || null,
      resolutionDurationRules:item.resolutionDurationRules || null,
      resolutionAspectRatios:item.resolutionAspectRatios || null,
      supportsImages:item.supportsImages !== false,
      supportsVideo:item.supportsVideo === true,
      videoDisallowsImages:item.videoDisallowsImages === true,
      promptMaxLength:Number(item.promptMaxLength || 0),
      maxVideoCount:Number(item.maxVideoCount || 1),
      minImageCount:Number(item.minImageCount || 0),
      maxImageCount:Number(item.maxImageCount || 0),
      allowedImageCounts:Array.isArray(item.allowedImageCounts) ? item.allowedImageCounts.map(Number).filter(Number.isFinite) : null,
      frameOnlyImages:item.frameOnlyImages === true,
      referenceOnlyImages:item.referenceOnlyImages === true,
      allowedModes:Array.isArray(item.allowedModes) ? item.allowedModes : null,
      videoMaxImageCount:Number(item.videoMaxImageCount || 0),
      requiredVideo:item.requiredVideo === true,
      disallowFrameReferenceMix:item.disallowFrameReferenceMix === true,
      outputDurationAtMostReferenceVideo:item.outputDurationAtMostReferenceVideo === true,
      supportsSourceAudioSetting:item.supportsSourceAudioSetting === true,
      promptOptionalWithMedia:item.promptOptionalWithMedia === true,
      promptOptionalModes:Array.isArray(item.promptOptionalModes) ? item.promptOptionalModes.map(String) : [],
      supportsDocumentReference:item.supportsDocumentReference === true,
      supportsLinkReference:item.supportsLinkReference === true,
      characterOrientation:item.characterOrientation === true,
      referenceVideoDurationRangeByOrientation:item.referenceVideoDurationRangeByOrientation || null,
      referenceVideoDurationRangeByType:item.referenceVideoDurationRangeByType || null,
      supportsVideoExtension:item.supportsVideoExtension === true,
      referenceOnlyVideo:item.referenceOnlyVideo === true,
      aspectFollowsFrames:item.aspectFollowsFrames === true,
      supportsAudioReference:item.supportsAudioReference === true,
      maxAudioCount:Number(item.maxAudioCount || 0),
      audioReferenceParam:item.audioReferenceParam || '',
      audioRequiresReference:item.audioRequiresReference === true,
      audioRequiresImage:item.audioRequiresImage === true,
      audioMinDuration:Number(item.audioMinDuration || 0),
      audioMaxDuration:Number(item.audioMaxDuration || 0),
      audioTotalDuration:Number(item.audioTotalDuration || 0),
      audioDurationAtMostVideo:item.audioDurationAtMostVideo === true,
      audioDisallowsVideo:item.audioDisallowsVideo === true,
      audioDisallowsImages:item.audioDisallowsImages === true,
      audioRequiresResolution:item.audioRequiresResolution || '',
      audioDisallowsLastFrame:item.audioDisallowsLastFrame === true,
      supportsGeneratedAudio:item.supportsGeneratedAudio === true,
      defaultGeneratedAudio:item.defaultGeneratedAudio !== false,
      forceGeneratedAudio:item.forceGeneratedAudio === true,
      lastFrameRequiresResolution:item.lastFrameRequiresResolution || '',
      forceAdaptiveForVideoEdit:item.forceAdaptiveForVideoEdit === true,
      forceAdaptiveForFrameModes:item.forceAdaptiveForFrameModes === true,
      forceAutoDurationForVideoEdit:item.forceAutoDurationForVideoEdit === true,
      outputFormats:Array.isArray(item.outputFormats) ? item.outputFormats : []
    };
  });
}
const HAPPY_WAN_VIDEO_UI = {
  resolutions:['480P','720P','1080P'], defaultResolution:'1080P',
  aspects:['adaptive','21:9','16:9','4:3','1:1','3:4','9:16'], defaultAspect:'adaptive',
  supportsVideo:true, durationWithVideo:true, maxImageCount:50, maxVideoCount:10,
  referenceVideoDurationRange:[2,45], referenceVideoTotalDurationMax:45,
  supportsVideoExtension:true, forceAutoDurationForVideoEdit:true, forceAdaptiveForVideoEdit:true,
  supportsAudioReference:true, audioReferenceParam:'audio_urls', maxAudioCount:10,
  audioMinDuration:2, audioMaxDuration:45, audioTotalDuration:45, supportsGeneratedAudio:true,
  promptOptionalWithMedia:true, promptMaxLength:20000,
  allowedModes:['text_to_video','first_frame','first_last_frame','multi_reference','video_edit']
};
registerApimartVideoUiRules([
  { ...HAPPY_WAN_VIDEO_UI, model:'happywan', label:'HappyWan', durationMin:2, durationMax:45 },
  { ...HAPPY_WAN_VIDEO_UI, model:'happywan-prime', label:'HappyWan Prime', durationMin:2, durationMax:45 },
  { model:'MiniMax-H3-Lite', label:'MiniMax H3 Lite', resolutions:['480P','768P'], defaultResolution:'768P', aspects:['21:9','16:9','4:3','1:1','3:4','9:16'], durationMin:4, durationMax:15, supportsVideo:true, referenceOnlyVideo:true, durationWithVideo:true, maxImageCount:9, maxVideoCount:3, referenceVideoDurationRange:[2,15], referenceVideoTotalDurationMax:15, disallowFrameReferenceMix:true, supportsAudioReference:true, maxAudioCount:3, audioReferenceParam:'audio_urls', audioRequiresReference:true, audioMinDuration:2, audioMaxDuration:15, audioTotalDuration:15, promptMaxLength:7000, allowedModes:['text_to_video','first_frame','first_last_frame','multi_reference'], aspectFollowsFrames:true },
  { model:'magi-2', label:'MAGI-2', resolutions:['1080p'], defaultResolution:'1080p', aspects:['16:9','9:16','1:1','4:3','3:4','21:9'], defaultAspect:'16:9', durationMin:4, durationMax:30, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:10, maxVideoCount:5, referenceVideoDurationRange:[2,30], referenceVideoTotalDurationMax:30, referenceOnlyVideo:true, aspectFollowsFrames:true, supportsAudioReference:true, supportsGeneratedAudio:true, defaultGeneratedAudio:true, maxAudioCount:5, audioReferenceParam:'audio_urls', audioMinDuration:2, audioMaxDuration:30, audioTotalDuration:30, promptMaxLength:15000, allowedModes:['text_to_video','first_frame','first_last_frame','multi_reference'] },
  { model:'seedance-2-5-flash', label:'Seedance 2.5 Flash', resolutions:['480p','720p'], defaultResolution:'720p', aspects:['16:9','4:3','1:1','3:4','9:16','21:9','adaptive'], defaultAspect:'adaptive', durationMin:4, durationMax:30, defaultDuration:5, supportsAutoDuration:true, supportsVideo:true, durationWithVideo:true, maxImageCount:10, maxVideoCount:5, referenceVideoDurationRange:[2,30], referenceVideoDurationRangeByType:{edit:[4,30]}, referenceVideoTotalDurationMax:30, supportsVideoExtension:true, supportsAudioReference:true, supportsGeneratedAudio:true, defaultGeneratedAudio:true, maxAudioCount:5, audioReferenceParam:'audio_urls', audioMinDuration:2, audioMaxDuration:30, audioTotalDuration:30, forceAdaptiveForVideoEdit:true, forceAdaptiveForFrameModes:true, forceAutoDurationForVideoEdit:true, outputFormats:['mp4','mov'] },
  { model:'apimart-zoe', label:'APIMart Zoe', resolutions:['480p','720p','1080p','2k','4k'], defaultResolution:'720p', aspects:['21:9','16:9','4:3','1:1','3:4','9:16','adaptive'], defaultAspect:'adaptive', durationMin:4, durationMax:30, defaultDuration:5, supportsAutoDuration:true, supportsVideo:true, durationWithVideo:true, maxImageCount:30, maxVideoCount:10, referenceVideoDurationRange:[1.8,15.2], referenceVideoDurationRangeByType:{edit:[3.8,30.2]}, supportsAudioReference:true, supportsGeneratedAudio:true, defaultGeneratedAudio:true, audioRequiresReference:true, maxAudioCount:10, audioReferenceParam:'audio_urls', audioMinDuration:1.8, audioMaxDuration:15.2, audioTotalDuration:30.2, forceAdaptiveForVideoEdit:true, forceAutoDurationForVideoEdit:true, outputFormats:['mp4','mov'], allowedModes:['text_to_video','first_frame','first_last_frame','multi_reference','video_edit'], promptOptionalWithMedia:true, promptMaxLength:204800 },
  { model:'gemini-omni-flash-preview', label:'Gemini Omni Flash Preview', resolutions:['720p'], defaultResolution:'720p', aspects:['16:9','9:16'], defaultAspect:'16:9', durationMin:3, durationMax:10, defaultDuration:6, note:'支持文生视频、图生视频和上传视频编辑；输出 720p / 24fps，时长由模型自动决定（3–10 秒）。', supportsDuration:false },
  { model:'doubao-seedance-1-5-pro', label:'Doubao Seedance 1.5 Pro', resolutions:['480p','720p','1080p'], defaultResolution:'720p', aspects:['16:9','9:16','1:1'], durationMin:4, durationMax:12 },
  { model:'doubao-seedance-2.0', label:'Doubao Seedance 2.0', resolutions:['480p','720p','1080p','4k'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15 },
  { model:'doubao-seedance-2.0-fast', label:'Doubao Seedance 2.0 Fast', resolutions:['480p','720p'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15 },
  { model:'doubao-seedance-2.0-face', label:'Doubao Seedance 2.0 Face', resolutions:['480p','720p','1080p'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15 },
  { model:'doubao-seedance-2.0-fast-face', label:'Doubao Seedance 2.0 Fast Face', resolutions:['480p','720p'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15 },
  { model:'doubao-seedance-2.0-mini', label:'Doubao Seedance 2.0 Mini', resolutions:['480p','720p'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15 },
  { model:'sora-2', label:'Sora 2', resolutions:['720p'], aspects:['16:9','9:16'], durations:[4,8,12,16,20], defaultDuration:8 },
  { model:'sora-2-pro', label:'Sora 2 Pro', resolutions:['720p','1024p','1080p'], aspects:['16:9','9:16'], durations:[4,8,12,16,20], defaultDuration:8 },
  { model:'veo3.1-fast', label:'VEO3.1 Fast', resolutions:['720p','1080p','4k'], durations:[8], defaultDuration:8 },
  { model:'veo3.1-quality', label:'VEO3.1 Quality', resolutions:['720p','1080p','4k'], durations:[8], defaultDuration:8 },
  { model:'veo3.1-lite', label:'VEO3.1 Lite', resolutions:['720p','1080p','4k'], durations:[8], defaultDuration:8 },
  { model:'veo3.1-fast-official', label:'VEO3.1 Official Fast', resolutions:['720p','1080p','4k'], durations:[4,6,8], defaultDuration:8 },
  { model:'veo3.1-quality-official', label:'VEO3.1 Official Quality', resolutions:['720p','1080p','4k'], durations:[4,6,8], defaultDuration:8 },
  { model:'flux-3-video', label:'FLUX 3 Video', resolutions:['hd','fhd'], defaultResolution:'hd', aspects:['auto','21:9','2:1','16:9','4:3','1:1','3:4','9:16'], defaultAspect:'auto', durationMin:5, durationMax:20, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:10, maxVideoCount:1, note:'支持文生、1-10 张关键帧图生及单视频续写；默认生成同步音频。' },
  { model:'MiniMax-Hailuo-02', label:'MiniMax Hailuo 02', resolutions:['768p','1080p'], defaultResolution:'768p', durations:[5,10] },
  { model:'MiniMax-Hailuo-2.3', label:'MiniMax Hailuo 2.3', resolutions:['768p','1080p'], defaultResolution:'768p', durations:[6,10], defaultDuration:6 },
  { model:'MiniMax-Hailuo-2.3-Fast', label:'MiniMax Hailuo 2.3 Fast', resolutions:['768p','1080p'], defaultResolution:'768p', durations:[6,10], defaultDuration:6 },
  { model:'skyreels-v4-fast', label:'SkyReels V4 Fast', resolutions:['480p','720p','1080p'], durationMin:3, durationMax:15 },
  { model:'skyreels-v4-std', label:'SkyReels V4 Std', resolutions:['480p','720p','1080p'], durationMin:3, durationMax:15 },
  { model:'happyhorse-1.0', label:'HappyHorse 1.0', resolutions:['720p','1080p'], durationMin:3, durationMax:15 },
  { model:'happyhorse-1.1', label:'HappyHorse 1.1', resolutions:['720p','1080p'], durationMin:3, durationMax:15 },
  { model:'wan2.5-preview', label:'Wan2.5 Preview', resolutions:['480p','720p','1080p'], aspects:['16:9','9:16','1:1','4:3','3:4'], durations:[5,10] },
  { model:'wan2.6', label:'Wan2.6', resolutions:['720p','1080p'], durations:[5,10,15] },
  { model:'wan2.6-i2v', label:'Wan2.6 I2V', resolutions:['720p','1080p'], durationMin:2, durationMax:15 },
  { model:'wan2.6-i2v-flash', label:'Wan2.6 I2V Flash', resolutions:['720p','1080p'], defaultResolution:'1080p', durationMin:2, durationMax:15 },
  { model:'wan2.7', label:'Wan2.7', resolutions:['720p','1080p'], durationMin:2, durationMax:15 },
  { model:'wan2.7-r2v', label:'Wan2.7 R2V', resolutions:['720p','1080p'], defaultResolution:'1080p', durationMin:2, durationMax:15 },
  { model:'wan2.7-videoedit', label:'Wan2.7 VideoEdit', resolutions:['720p','1080p'], defaultResolution:'1080p', durationMin:0, durationMax:10, defaultDuration:0 },
  { model:'kling-v2-6', label:'Kling 2.6', resolutions:['720p','1080p'], durations:[5,10] },
  { model:'kling-v2-6-motion-control', label:'Kling 2.6 Motion Control', resolutions:['720p','1080p'], durationMin:3, durationMax:30 },
  { model:'kling-v3', label:'Kling v3', resolutions:['720p','1080p','4k'], durationMin:3, durationMax:15 },
  { model:'kling-v3-motion-control', label:'Kling v3 Motion Control', resolutions:['720p','1080p'], durationMin:3, durationMax:30 },
  { model:'kling-v3-omni', label:'Kling v3 Omni', resolutions:['720p','1080p','4k'], durationMin:3, durationMax:15 },
  { model:'kling-video-o1', label:'Kling Video O1', resolutions:['720p','1080p'], durationMin:3, durationMax:15 },
  { model:'kling-3.0-turbo', label:'Kling 3.0 Turbo', resolutions:['720p','1080p'], durationMin:3, durationMax:15 },
  { model:'viduq3', label:'Vidu Q3', resolutions:['540p','720p','1080p'], durationMin:3, durationMax:16 },
  { model:'viduq3-mix', label:'Vidu Q3 Mix', resolutions:['720p','1080p'], durationMin:1, durationMax:16 },
  { model:'viduq3-pro', label:'Vidu Q3 Pro', resolutions:['540p','720p','1080p'], durationMin:1, durationMax:16 },
  { model:'viduq3-turbo', label:'Vidu Q3 Turbo', resolutions:['540p','720p','1080p'], durationMin:1, durationMax:16 },
  { model:'grok-imagine-1.5-video-apimart', label:'Grok Imagine 1.5 Video', resolutions:['480p','720p'], defaultResolution:'480p', durationMin:6, durationMax:30, defaultDuration:6 },
  { model:'pixverse-v6', label:'Pixverse v6', resolutions:['360p','540p','720p','1080p'], durationMin:1, durationMax:15 }
]);
// APIMart official video documentation overrides. Keep this list aligned with the
// backend rule table; these values drive the duration slider and client validation.
registerApimartVideoUiRules([
  { model:'gemini-omni-flash-preview', label:'Gemini Omni Flash Preview', resolutions:['720p'], defaultResolution:'720p', aspects:['16:9','9:16'], defaultAspect:'16:9', supportsDuration:false, supportsVideo:true, maxImageCount:16, promptOptionalWithMedia:true, note:'720p / 24fps; duration is selected automatically by the model (3-10 seconds).' },
  { model:'omni-flash-ext', label:'Gemini Omni 1.1 Flash Ext', resolutions:['360p','720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], defaultAspect:'16:9', durations:[4,6,8,10], defaultDuration:6, supportsVideo:true },
  { model:'doubao-seedance-1-0-pro-fast', label:'Seedance 1.0 Pro Fast', resolutions:['480p','720p','1080p'], defaultResolution:'1080p', aspects:['16:9','9:16','1:1','4:3','3:4','21:9'], defaultAspect:'16:9', durationMin:2, durationMax:12, defaultDuration:5, maxImageCount:1 },
  { model:'doubao-seedance-1-0-pro-quality', label:'Seedance 1.0 Pro Quality', resolutions:['480p','720p','1080p'], defaultResolution:'1080p', aspects:['16:9','9:16','1:1','4:3','3:4','21:9'], defaultAspect:'16:9', durationMin:2, durationMax:12, defaultDuration:5, maxImageCount:2 },
  { model:'doubao-seedance-1-5-pro', label:'Seedance 1.5 Pro', resolutions:['480p','720p','1080p'], defaultResolution:'720p', aspects:['16:9','9:16','1:1','4:3','3:4','21:9'], durationMin:4, durationMax:12, defaultDuration:5, maxImageCount:2 },
  { model:'doubao-seedance-2.0', label:'Seedance 2.0', resolutions:['480p','720p','1080p','4k'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:9, maxVideoCount:3, supportsAudioReference:true, maxAudioCount:3, audioReferenceParam:'audio_urls', audioRequiresReference:true, audioMaxDuration:15, audioTotalDuration:15, promptOptionalWithMedia:true },
  { model:'doubao-seedance-2.0-fast', label:'Seedance 2.0 Fast', resolutions:['480p','720p'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:9, maxVideoCount:3, supportsAudioReference:true, maxAudioCount:3, audioReferenceParam:'audio_urls', audioRequiresReference:true, audioMaxDuration:15, audioTotalDuration:15, promptOptionalWithMedia:true },
  { model:'doubao-seedance-2.0-mini', label:'Seedance 2.0 Mini', resolutions:['480p','720p'], aspects:['16:9','9:16','1:1','4:3','3:4','21:9','adaptive'], durationMin:4, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:9, maxVideoCount:3, supportsAudioReference:true, maxAudioCount:3, audioRequiresReference:true, audioMaxDuration:15, audioTotalDuration:15, promptOptionalWithMedia:true },
  { model:'doubao-seedance-2.5', label:'Seedance 2.5', resolutions:['480p','720p','1080p'], defaultResolution:'720p', aspects:['16:9','4:3','1:1','3:4','9:16','21:9','adaptive'], defaultAspect:'adaptive', durationMin:4, durationMax:30, defaultDuration:5, supportsAutoDuration:true, supportsVideo:true, durationWithVideo:true, maxImageCount:30, maxVideoCount:10, supportsAudioReference:true, maxAudioCount:10, audioReferenceParam:'audio_urls', audioMinDuration:2, audioMaxDuration:30, audioTotalDuration:30, forceAdaptiveForVideoEdit:true, forceAdaptiveForFrameModes:true, forceAutoDurationForVideoEdit:true, outputFormats:['mp4','mov'], note:'Supports text, image, video, and audio references. Video editing automatically uses adaptive size and automatic duration.' },
  { model:'sora-2', label:'Sora 2', resolutions:['720p'], aspects:['16:9','9:16'], durations:[4,8,12,16,20], defaultDuration:4, maxImageCount:1 },
  { model:'sora-2-pro', label:'Sora 2 Pro', resolutions:['720p','1024p','1080p'], aspects:['16:9','9:16'], durations:[4,8,12,16,20], defaultDuration:4, maxImageCount:1 },
  { model:'veo3.1-fast', label:'VEO3.1 Fast', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16'], durations:[8], defaultDuration:8, maxImageCount:3 },
  { model:'veo3.1-quality', label:'VEO3.1 Quality', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16'], durations:[8], defaultDuration:8, maxImageCount:2 },
  { model:'veo3.1-lite', label:'VEO3.1 Lite', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16'], durations:[8], defaultDuration:8, supportsImages:false },
  { model:'veo3.1-fast-official', label:'VEO3.1 Official Fast', resolutions:['720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], durations:[4,6,8], defaultDuration:8, maxImageCount:2 },
  { model:'veo3.1-quality-official', label:'VEO3.1 Official Quality', resolutions:['720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], durations:[4,6,8], defaultDuration:8, maxImageCount:2 },
  { model:'flux-3-video', label:'FLUX 3 Video', resolutions:['hd','fhd'], defaultResolution:'hd', aspects:['auto','21:9','2:1','16:9','4:3','3:4','9:16'], defaultAspect:'auto', durationMin:5, durationMax:20, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:10, maxVideoCount:1, note:'Supports text, 1-10 keyframe images, and one video continuation.' },
  { model:'MiniMax-Hailuo-02', label:'MiniMax Hailuo 02', resolutions:['512p','768p','1080p'], defaultResolution:'768p', supportsAspect:false, durations:[5,10], defaultDuration:5, maxImageCount:2, resolutionDurationRules:{'1080p':[5]} },
  { model:'MiniMax-Hailuo-2.3', label:'MiniMax Hailuo 2.3', resolutions:['768p','1080p'], defaultResolution:'768p', supportsAspect:false, durations:[6,10], defaultDuration:6, maxImageCount:1, resolutionDurationRules:{'1080p':[6]} },
  { model:'MiniMax-Hailuo-2.3-Fast', label:'MiniMax Hailuo 2.3 Fast', resolutions:['768p','1080p'], defaultResolution:'768p', supportsAspect:false, durations:[6,10], defaultDuration:6, resolutionDurationRules:{'1080p':[6]}, minImageCount:1, maxImageCount:1 },
  { model:'MiniMax-H3', label:'MiniMax H3', resolutions:['2K','768P'], defaultResolution:'2K', aspects:['21:9','16:9','4:3','1:1','3:4','9:16'], defaultAspect:'16:9', durationMin:4, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:9, maxVideoCount:3, supportsAudioReference:true, maxAudioCount:3, audioReferenceParam:'audio_urls', audioRequiresReference:true, audioMaxDuration:15, audioTotalDuration:15, note:'支持首帧 / 首尾帧，或最多 9 张参考图、3 个参考视频与 3 段参考音频；帧控制和多模态参考不能混用。' },
  { model:'skyreels-v4-fast', label:'SkyReels V4 Fast', resolutions:['480p','720p','1080p'], defaultResolution:'1080p', aspects:['16:9','4:3','1:1','9:16','3:4'], durationMin:3, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:15, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'ref_image_audio_url', audioRequiresImage:true, audioMaxDuration:15, note:'动作参考跟随源视频时长；视频扩展使用当前时长，且不能同时使用参考图。' },
  { model:'skyreels-v4-std', label:'SkyReels V4 Std', resolutions:['480p','720p','1080p'], defaultResolution:'1080p', aspects:['16:9','4:3','1:1','9:16','3:4'], durationMin:3, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:15, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'ref_image_audio_url', audioRequiresImage:true, audioMaxDuration:15, note:'动作参考跟随源视频时长；视频扩展使用当前时长，且不能同时使用参考图。' },
  { model:'happyhorse-1.0', label:'HappyHorse 1.0', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durationMin:3, durationMax:15, defaultDuration:5, supportsVideo:true, maxImageCount:9 },
  { model:'happyhorse-1.1', label:'HappyHorse 1.1', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durationMin:3, durationMax:15, defaultDuration:5, maxImageCount:9 },
  { model:'wan2.5-preview', label:'Wan2.5 Preview', resolutions:['480p','720p','1080p'], defaultResolution:'720p', aspects:['16:9','9:16','1:1','4:3','3:4'], durations:[5,10], defaultDuration:5, maxImageCount:1, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'audio_url', audioMaxDuration:30 },
  { model:'wan2.6', label:'Wan2.6', resolutions:['720p','1080p'], aspects:['16:9','9:16','1:1','4:3','3:4'], durations:[5,10,15], defaultDuration:5, maxImageCount:1, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'audio_url', audioDurationAtMostVideo:true, note:'支持一段自定义音频；音频时长不能超过生成视频时长。' },
  { model:'wan2.7', label:'Wan2.7', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durationMin:2, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'audio_url', audioMinDuration:2, audioMaxDuration:30, audioDisallowsVideo:true, note:'支持一段 2-30 秒自定义音频；不能与参考视频同时使用。' },
  { model:'wan2.7-r2v', label:'Wan2.7 R2V', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durationMin:2, durationMax:15, videoDurationRange:[2,10], defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:5, maxVideoCount:5, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'reference_voice', audioRequiresImage:true },
  { model:'wan2.7-videoedit', label:'Wan2.7 VideoEdit', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durations:[0,2,3,4,5,6,7,8,9,10], defaultDuration:0, supportsVideo:true, durationWithVideo:true, requiredVideo:true, maxImageCount:4 },
  { model:'kling-v2-6', label:'Kling 2.6', resolutions:['720p','1080p'], aspects:['16:9','9:16','1:1'], durations:[5,10], defaultDuration:5, maxImageCount:2 },
  { model:'kling-v2-6-motion-control', label:'Kling 2.6 Motion Control', resolutions:['720p','1080p'], supportsAspect:false, supportsDuration:false, supportsVideo:true, requiredVideo:true, minImageCount:1, maxImageCount:1, characterOrientation:true, note:'Duration follows the source video; image orientation supports 3-10s, video orientation supports 3-30s.' },
  { model:'kling-v3', label:'Kling v3', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16','1:1'], durationMin:3, durationMax:15, defaultDuration:5, maxImageCount:2 },
  { model:'kling-v3-motion-control', label:'Kling v3 Motion Control', resolutions:['720p','1080p'], supportsAspect:false, supportsDuration:false, supportsVideo:true, requiredVideo:true, minImageCount:1, maxImageCount:1, characterOrientation:true, note:'Duration follows the source video; image orientation supports 3-10s, video orientation supports 3-30s.' },
  { model:'kling-v3-omni', label:'Kling v3 Omni', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16','1:1'], durationMin:3, durationMax:15, defaultDuration:5, supportsVideo:true },
  { model:'kling-video-o1', label:'Kling Video O1', resolutions:['720p','1080p'], aspects:['16:9','9:16','1:1'], durations:[5,10], defaultDuration:5, maxImageCount:2 },
  { model:'kling-3.0-turbo', label:'Kling 3.0 Turbo', resolutions:['720p','1080p'], aspects:['16:9','9:16','1:1'], durationMin:3, durationMax:15, defaultDuration:5, maxImageCount:1 },
  { model:'viduq3', label:'Vidu Q3', resolutions:['540p','720p','1080p'], aspects:['16:9','9:16','4:3','3:4','1:1'], durationMin:3, durationMax:16, defaultDuration:5, minImageCount:1, maxImageCount:7 },
  { model:'viduq3-mix', label:'Vidu Q3 Mix', resolutions:['720p','1080p'], aspects:['16:9','9:16','4:3','3:4','1:1'], durationMin:1, durationMax:16, defaultDuration:5, minImageCount:1, maxImageCount:7 },
  { model:'viduq3-pro', label:'Vidu Q3 Pro', resolutions:['540p','720p','1080p'], aspects:['16:9','9:16','4:3','3:4','1:1'], durationMin:1, durationMax:16, defaultDuration:5, maxImageCount:2 },
  { model:'viduq3-turbo', label:'Vidu Q3 Turbo', resolutions:['540p','720p','1080p'], aspects:['16:9','9:16','4:3','3:4','1:1'], durationMin:1, durationMax:16, defaultDuration:5, maxImageCount:2 },
  { model:'grok-imagine-1.5-video-apimart', label:'Grok Imagine 1.5 Video', resolutions:['480p','720p'], defaultResolution:'480p', aspects:['16:9','9:16','1:1','3:2','2:3'], durationMin:6, durationMax:30, defaultDuration:6, maxImageCount:7 },
  { model:'pixverse-v6', label:'Pixverse v6', resolutions:['360p','540p','720p','1080p'], defaultResolution:'540p', aspects:['16:9','4:3','1:1','3:4','9:16','2:3','3:2','21:9'], durationMin:1, durationMax:15, defaultDuration:5, firstLastDurations:[5,8], maxImageCount:7 }
]);
// Documentation deltas added after the initial series rollout. This final layer is
// intentionally explicit: it prevents stale UI defaults from drifting from backend validation.
registerApimartVideoUiRules([
  { model:'gemini-omni-flash-preview', label:'Gemini Omni Flash Preview', resolutions:['720p'], defaultResolution:'720p', aspects:['16:9','9:16'], defaultAspect:'16:9', supportsDuration:false, supportsVideo:true, maxImageCount:16, promptOptionalWithMedia:true, note:'720p / 24fps; duration is model-controlled (3-10 seconds).' },
  { model:'gemini-omni-1.1-flash', label:'Gemini Omni 1.1 Flash', resolutions:['360p','720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], defaultAspect:'16:9', supportsDuration:false, supportsVideo:true, maxImageCount:10, maxVideoCount:1, referenceVideoDurationRange:[1,10], promptOptionalWithMedia:true, note:'支持文生、首尾帧、多图参考、单视频编辑与任务续写；输出 3-10 秒并自动生成音频。' },
  { model:'veo3.1-fast', label:'VEO3.1 Fast', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16'], durations:[8], defaultDuration:8, maxImageCount:3 },
  { model:'veo3.1-quality', label:'VEO3.1 Quality', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16'], durations:[8], defaultDuration:8, maxImageCount:2 },
  { model:'veo3.1-fast-official', label:'VEO3.1 Official Fast', resolutions:['720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], durations:[4,6,8], defaultDuration:8, maxImageCount:2 },
  { model:'veo3.1-quality-official', label:'VEO3.1 Official Quality', resolutions:['720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], durations:[4,6,8], defaultDuration:8, maxImageCount:2 },
  { model:'flux-3-video', label:'FLUX 3 Video', resolutions:['hd','fhd'], defaultResolution:'hd', aspects:['auto','21:9','2:1','16:9','4:3','3:4','9:16'], defaultAspect:'auto', durationMin:5, durationMax:20, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:10, maxVideoCount:1, note:'Supports text, 1-10 ordered keyframes, and one video continuation.' },
  { model:'ltx-2.3-text-video', label:'LTX 2.3 Text to Video', resolutions:['auto'], defaultResolution:'auto', aspects:['auto'], defaultAspect:'auto', supportsAspect:false, supportsDuration:false, supportsImages:false, note:'APIMart 实时目录已开放；输出规格由模型自动决定。' },
  { model:'ltx-2.3-image-video', label:'LTX 2.3 Image to Video', resolutions:['auto'], defaultResolution:'auto', aspects:['auto'], defaultAspect:'auto', supportsAspect:false, supportsDuration:false, minImageCount:1, maxImageCount:1, note:'需要 1 张参考图；输出规格由模型自动决定。' },
  { model:'MiniMax-H3-Max', label:'MiniMax H3 Max', resolutions:['768P','480P','1080P'], defaultResolution:'768P', aspects:['21:9','16:9','4:3','1:1','3:4','9:16'], defaultAspect:'16:9', durationMin:5, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, maxImageCount:9, maxVideoCount:3, referenceVideoDurationRange:[2,15], referenceVideoTotalDurationMax:15, disallowFrameReferenceMix:true, supportsAudioReference:true, maxAudioCount:3, audioReferenceParam:'audio_urls', audioRequiresReference:true, audioMinDuration:2, audioMaxDuration:15, audioTotalDuration:15, promptMaxLength:7000, note:'支持 480P / 768P / 1080P、5-15 秒；首尾帧与多模态参考互斥，音频不能单独使用。' },
  { model:'happyhorse-1.0', label:'HappyHorse 1.0', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durationMin:3, durationMax:15, defaultDuration:5, supportsVideo:true, maxImageCount:9, videoMaxImageCount:5, promptOptionalWithMedia:true },
  { model:'wan3.0-video', label:'Wan3.0 Video', resolutions:['480P','720P','1080P'], defaultResolution:'1080P', aspects:['adaptive','16:9','4:3','1:1','3:4','9:16'], defaultAspect:'adaptive', durationMin:2, durationMax:30, defaultDuration:5, supportsAutoDuration:true, supportsVideo:true, durationWithVideo:true, maxImageCount:10, maxVideoCount:5, referenceVideoDurationRange:[1,15], referenceVideoTotalDurationMax:15, referenceVideoDurationPlusOutputMax:30, supportsAudioReference:true, maxAudioCount:5, audioReferenceParam:'audio_urls', audioMinDuration:1, audioMaxDuration:15, audioTotalDuration:15, promptOptionalWithMedia:true, supportsDocumentReference:true, supportsLinkReference:true, supportsGeneratedAudio:true, defaultGeneratedAudio:true, note:'支持首帧/首尾帧、多图/视频/音频参考，以及单个文档或公开网页参考；文档与网页不能同时使用。' },
  { model:'wan2.5-preview', label:'Wan2.5 Preview', resolutions:['480p','720p','1080p'], defaultResolution:'720p', aspects:['16:9','9:16','1:1','4:3','3:4'], resolutionAspectRatios:{'480p':['16:9','9:16','1:1']}, durations:[5,10], defaultDuration:5, maxImageCount:1, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'audio_url', audioMinDuration:3, audioMaxDuration:30, promptOptionalWithMedia:true },
  { model:'wan2.6', label:'Wan2.6', resolutions:['720p','1080p'], defaultResolution:'720p', aspects:['16:9','9:16','1:1','4:3','3:4'], durations:[5,10,15], defaultDuration:5, maxImageCount:1, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'audio_url', audioDurationAtMostVideo:true, promptOptionalWithMedia:true },
  { model:'wan2.6-i2v', label:'Wan2.6 I2V', resolutions:['720p','1080p'], defaultResolution:'1080p', supportsAspect:false, durationMin:2, durationMax:15, defaultDuration:5, minImageCount:1, maxImageCount:1, promptOptionalWithMedia:true, note:'需要 1 张首帧图，输出比例自动跟随图片；该标准版不支持生成音频。' },
  { model:'wan2.6-i2v-flash', label:'Wan2.6 I2V Flash', resolutions:['720p','1080p'], defaultResolution:'1080p', supportsAspect:false, durationMin:2, durationMax:15, defaultDuration:5, minImageCount:1, maxImageCount:1, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'audio_url', audioMinDuration:3, audioMaxDuration:30, promptOptionalWithMedia:true, note:'First-frame image is required; output ratio follows the uploaded image.' },
  { model:'wan2.7', label:'Wan2.7', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durationMin:2, durationMax:15, defaultDuration:5, supportsVideo:true, durationWithVideo:true, supportsAudioReference:true, maxAudioCount:1, audioReferenceParam:'audio_url', audioMinDuration:2, audioMaxDuration:30, audioDisallowsVideo:true, audioDisallowsImages:true, promptOptionalWithMedia:true },
  { model:'wan2.7-videoedit', label:'Wan2.7 VideoEdit', resolutions:['720P','1080P'], defaultResolution:'1080P', aspects:['16:9','9:16','1:1','4:3','3:4'], durations:[0,2,3,4,5,6,7,8,9,10], defaultDuration:0, supportsVideo:true, durationWithVideo:true, requiredVideo:true, maxImageCount:4, promptOptionalWithMedia:true },
  { model:'kling-v2-6', label:'Kling 2.6', resolutions:['720p','1080p'], aspects:['16:9','9:16','1:1'], durations:[5,10], defaultDuration:5, maxImageCount:2, lastFrameRequiresResolution:'1080p', audioRequiresResolution:'1080p', audioDisallowsLastFrame:true, note:'Two-image first/last-frame and generated audio both require 1080p Pro; they cannot be combined.' },
  { model:'kling-v2-6-motion-control', label:'Kling 2.6 Motion Control', resolutions:['720p','1080p'], supportsAspect:false, supportsDuration:false, supportsVideo:true, requiredVideo:true, minImageCount:1, maxImageCount:1, characterOrientation:true, referenceVideoDurationRangeByOrientation:{image:[3,10],video:[3,30]} },
  { model:'kling-v3-motion-control', label:'Kling v3 Motion Control', resolutions:['720p','1080p'], supportsAspect:false, supportsDuration:false, supportsVideo:true, requiredVideo:true, minImageCount:1, maxImageCount:1, characterOrientation:true, referenceVideoDurationRangeByOrientation:{image:[3,10],video:[3,30]} },
  { model:'kling-v3-omni', label:'Kling v3 Omni', resolutions:['720p','1080p','4k'], aspects:['16:9','9:16','1:1'], durationMin:3, durationMax:15, defaultDuration:5, supportsVideo:true, audioDisallowsVideo:true },
  { model:'kling-video-o1', label:'Kling Video O1', resolutions:['720p','1080p'], aspects:['16:9','9:16','1:1'], durations:[5,10], defaultDuration:5, maxImageCount:2, supportsVideo:true },
  { model:'viduq3-pro', label:'Vidu Q3 Pro', resolutions:['540p','720p','1080p'], aspects:['16:9','9:16','4:3','3:4','1:1'], durationMin:1, durationMax:16, defaultDuration:5, maxImageCount:2, promptOptionalWithMedia:true },
  { model:'viduq3-turbo', label:'Vidu Q3 Turbo', resolutions:['540p','720p','1080p'], aspects:['16:9','9:16','4:3','3:4','1:1'], durationMin:1, durationMax:16, defaultDuration:5, maxImageCount:2, promptOptionalWithMedia:true },
  { model:'grok-imagine-1.5-video-apimart', label:'Grok Imagine 1.5 Video', resolutions:['480p','720p'], defaultResolution:'480p', aspects:['16:9','9:16','1:1','3:2','2:3'], durationMin:6, durationMax:15, defaultDuration:6, maxImageCount:7 },
  { model:'grok-imagine-video', label:'Grok Imagine Video Official', resolutions:['480p','720p'], defaultResolution:'480p', aspects:['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3'], defaultAspect:'auto', durationMin:1, durationMax:15, defaultDuration:8, supportsVideo:true, videoDisallowsImages:true, promptMaxLength:8000, note:'支持文生、参考图生成和单视频编辑；视频编辑自动跟随源视频规格。' },
  { model:'grok-imagine-video-1.5', label:'Grok Imagine Video 1.5 Official', resolutions:['480p','720p','1080p'], defaultResolution:'480p', aspects:['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3'], defaultAspect:'auto', durationMin:1, durationMax:15, defaultDuration:8, promptMaxLength:8000, note:'支持文生和参考图生成，不支持上传视频编辑。' },
  { model:'pixverse-v6', label:'Pixverse v6', resolutions:['360p','540p','720p','1080p'], defaultResolution:'540p', aspects:['16:9','4:3','1:1','3:4','9:16','2:3','3:2','21:9'], durationMin:1, durationMax:15, defaultDuration:5, firstLastDurations:[5,8], maxImageCount:7 }
]);
// Per-model media limits and generated-audio behavior from the current APIMart
// documentation. These patch the normalized UI entries above without reintroducing
// stale model variants into the picker.
function applyApimartVideoUiDocumentDeltas(items=[]){
  items.forEach(item=>{
    const key = String(item?.model || '').toLowerCase();
    const rule = APIMART_VIDEO_MODEL_RULES_UI[key];
    if(rule) Object.assign(rule, item);
  });
}
applyApimartVideoUiDocumentDeltas([
  {model:'gemini-omni-flash-preview', referenceVideoDurationRange:[1,24]},
  {model:'omni-flash-ext', allowedImageCounts:[0,1,3], maxVideoCount:1},
  {model:'doubao-seedance-1-5-pro', supportsGeneratedAudio:true, defaultGeneratedAudio:true},
  {model:'doubao-seedance-2.0', supportsGeneratedAudio:true, defaultGeneratedAudio:true, referenceVideoTotalDurationMin:1.8, referenceVideoTotalDurationMax:15.2, disallowFrameReferenceMix:true},
  {model:'doubao-seedance-2.0-fast', supportsGeneratedAudio:true, defaultGeneratedAudio:true, referenceVideoTotalDurationMin:1.8, referenceVideoTotalDurationMax:15.2, disallowFrameReferenceMix:true},
  {model:'doubao-seedance-2.0-mini', supportsGeneratedAudio:true, defaultGeneratedAudio:true, referenceVideoTotalDurationMin:1.8, referenceVideoTotalDurationMax:15.2, disallowFrameReferenceMix:true},
  {model:'doubao-seedance-2.5', supportsGeneratedAudio:true, defaultGeneratedAudio:true, referenceVideoDurationRange:[2,30], referenceVideoTotalDurationMax:30},
  {model:'veo3.1-fast-official', supportsGeneratedAudio:true, defaultGeneratedAudio:false},
  {model:'veo3.1-quality-official', supportsGeneratedAudio:true, defaultGeneratedAudio:false},
  {model:'flux-3-video', supportsGeneratedAudio:true, defaultGeneratedAudio:true},
  {model:'MiniMax-H3', referenceVideoDurationRange:[2,15], referenceVideoTotalDurationMax:15, audioMinDuration:2},
  {model:'happyhorse-1.0', promptOptionalWithMedia:false, promptOptionalModes:['first_frame'], referenceVideoDurationRange:[3,60], supportsSourceAudioSetting:true},
  {model:'happyhorse-1.1', promptOptionalWithMedia:false},
  {model:'wan2.5-preview', supportsGeneratedAudio:true, defaultGeneratedAudio:true, forceGeneratedAudio:true},
  {model:'wan2.6', supportsGeneratedAudio:true, defaultGeneratedAudio:true},
  {model:'wan2.6-i2v-flash', supportsGeneratedAudio:true, defaultGeneratedAudio:true},
  {model:'wan2.7', allowedImageCounts:[0,1,2], maxImageCount:2, referenceVideoDurationRange:[2,10]},
  {model:'wan2.7-r2v', referenceVideoDurationRange:[1,30]},
  {model:'wan2.7-videoedit', promptOptionalWithMedia:true, referenceVideoDurationRange:[2,10], outputDurationAtMostReferenceVideo:true, supportsSourceAudioSetting:true},
  {model:'kling-v2-6', supportsGeneratedAudio:true, defaultGeneratedAudio:false},
  {model:'kling-v2-6-motion-control', promptOptionalWithMedia:true},
  {model:'kling-v3', supportsGeneratedAudio:true, defaultGeneratedAudio:false},
  {model:'kling-v3-motion-control', promptOptionalWithMedia:true},
  {model:'kling-v3-omni', supportsGeneratedAudio:true, defaultGeneratedAudio:false, referenceVideoDurationRange:[3,10]},
  {model:'kling-video-o1', referenceVideoDurationRange:[3,10]},
  {model:'viduq3-pro', supportsGeneratedAudio:true, defaultGeneratedAudio:true},
  {model:'viduq3-turbo', supportsGeneratedAudio:true, defaultGeneratedAudio:true},
  {model:'pixverse-v6', supportsGeneratedAudio:true, defaultGeneratedAudio:false}
]);
registerApimartVideoUiRules([
  { ...APIMART_VIDEO_MODEL_RULES_UI['wan3.0-video'], model:'wan3.0-video-prime', label:'Wan3.0 Video Prime', durationMin:2, durationMax:30 }
]);
registerApimartVideoUiRules([
  { model:'viduq4-preview', label:'Vidu Q4 Preview', resolutions:['540p','720p','1080p','2K','4K'], defaultResolution:'720p', aspects:['16:9','9:16','4:3','3:4','1:1'], durationMin:3, durationMax:16, defaultDuration:5, minImageCount:1, maxImageCount:15, promptOptionalModes:['first_frame'], promptMaxLength:20000, supportsGeneratedAudio:true, defaultGeneratedAudio:true, supportsAudioReference:true, audioReferenceParam:'audio_urls', maxAudioCount:3, audioRequiresImage:true, audioMinDuration:3, audioMaxDuration:12, note:'仅首帧或多图参考，不支持首尾帧；参考音频仅 MP3，每段 3-12 秒、最大 50MB。' }
]);
registerApimartVideoUiRules([
  { model:'pixverse-v6-max', label:'PixVerse V6 Max', resolutions:['360p','540p','720p','1080p'], defaultResolution:'540p', aspects:['16:9','4:3','1:1','3:4','9:16','2:3','3:2','21:9'], durationMin:1, durationMax:15, defaultDuration:5, maxImageCount:1, promptMaxLength:5000, supportsGeneratedAudio:true, defaultGeneratedAudio:false, note:'支持文生视频或单图首帧生成，不支持首尾帧和多素材生成。' }
]);
registerApimartVideoUiRules([
  { model:'kling-v4', label:'Kling V4', resolutions:['720p','1080p'], aspects:['16:9','9:16','1:1','21:9'], durationMin:3, durationMax:30, defaultDuration:5, maxImageCount:10, supportsVideo:true, referenceVideoDurationRange:[3,30], promptOptionalModes:['first_frame','first_last_frame'], note:'支持首尾帧、多图参考及单视频编辑；默认生成声音，视频编辑时长跟随源视频。' },
  { model:'kling-v4-flash', label:'Kling V4 Flash', resolutions:['720p'], aspects:['16:9','9:16','1:1','21:9'], durationMin:3, durationMax:20, defaultDuration:5, maxImageCount:10, supportsVideo:true, referenceVideoDurationRange:[3,20], promptOptionalModes:['first_frame'], allowedModes:['text_to_video','first_frame','multi_reference','video_edit'], note:'不支持尾帧；两张及以上图片请使用多素材模式。首帧比例跟随图片；编辑输入视频须为 3-20 秒。' },
  { model:'gemini-omni-1.2-flash', label:'Gemini Omni 1.2 Flash', resolutions:['360p','720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], durationMin:3, durationMax:15, defaultDuration:10, firstLastDurations:[3,4,5,6,7,8,9,10], maxImageCount:10, supportsVideo:true, referenceVideoDurationRange:[1,15], note:'首尾帧最长 10 秒；编辑时长跟随输入视频；提示词必填，默认包含声音。' },
  { model:'gemini-omni-1.2-flash-ext', label:'Gemini Omni 1.2 Flash Ext', resolutions:['360p','720p','1080p','4k'], defaultResolution:'720p', aspects:['16:9','9:16'], durationMin:3, durationMax:15, defaultDuration:10, firstLastDurations:[3,4,5,6,7,8,9,10], maxImageCount:10, supportsVideo:true, videoDisallowsImages:true, referenceVideoDurationRange:[1,15], note:'首尾帧最长 10 秒；视频编辑不可混用图片，时长跟随输入视频；提示词必填。' },
  { model:'muse-video-ext', label:'Muse Video Ext', resolutions:['720p'], aspects:['auto','1:1','16:9','9:16','4:3','3:4','3:2','2:3'], defaultAspect:'auto', durations:[10], defaultDuration:10, maxImageCount:9, referenceOnlyImages:true, supportsGeneratedAudio:true, defaultGeneratedAudio:true, forceGeneratedAudio:true, allowedModes:['text_to_video','multi_reference'], note:'固定约 10 秒、720p，包含声音；最多 9 张参考图、合计 11MB，不支持首尾帧控制。' }
]);
// Keep historical rules, but do not offer models removed from the live catalog.
APIMART_VIDEO_MODEL_RULES_UI['sora-2'].catalogRemoved = true;
APIMART_VIDEO_MODEL_RULES_UI['sora-2-pro'].catalogRemoved = true;
const APIMART_VIDEO_MODEL_GROUPS_UI = [
  ['Omni / Google / FLUX / LTX', ['gemini-omni-1.2-flash','gemini-omni-1.2-flash-ext','gemini-omni-1.1-flash','omni-flash-ext','gemini-omni-flash-preview','veo3.1-fast','veo3.1-quality','veo3.1-lite','veo3.1-fast-official','veo3.1-quality-official','flux-3-video','ltx-2.3-text-video','ltx-2.3-image-video']],
  ['Seedance', ['doubao-seedance-1-0-pro-fast','doubao-seedance-1-0-pro-quality','doubao-seedance-1-5-pro','doubao-seedance-2.0','doubao-seedance-2.0-fast','doubao-seedance-2.0-mini','doubao-seedance-2.5','seedance-2-5-flash']],
  ['APIMart', ['apimart-zoe']],
  ['Sand AI', ['magi-2']],
  ['MiniMax / SkyReels', ['MiniMax-H3-Lite','MiniMax-Hailuo-02','MiniMax-Hailuo-2.3','MiniMax-Hailuo-2.3-Fast','MiniMax-H3','MiniMax-H3-Max','skyreels-v4-fast','skyreels-v4-std']],
  ['HappyHorse / Wan', ['happywan','happywan-prime','happyhorse-1.0','happyhorse-1.1','wan3.0-video','wan3.0-video-prime','wan2.5-preview','wan2.6','wan2.6-i2v','wan2.6-i2v-flash','wan2.7','wan2.7-r2v','wan2.7-videoedit']],
  ['Kling', ['kling-v4','kling-v4-flash','kling-v2-6','kling-v2-6-motion-control','kling-v3','kling-v3-motion-control','kling-v3-omni','kling-video-o1','kling-3.0-turbo']],
  ['Vidu / Grok / Pixverse / Muse', ['viduq4-preview','viduq3','viduq3-mix','viduq3-pro','viduq3-turbo','grok-imagine-1.5-video-apimart','grok-imagine-video','grok-imagine-video-1.5','pixverse-v6','pixverse-v6-max','muse-video-ext']]
];
function apimartVideoModelOptionsHtml(){
  return APIMART_VIDEO_MODEL_GROUPS_UI.map(([label, models])=>{
    const opts = models.map(value=>{
      const rule = APIMART_VIDEO_MODEL_RULES_UI[String(value).toLowerCase()];
      return rule ? `<option value="${value}">${escapeHtml(rule.label || value)}</option>` : '';
    }).join('');
    return `<optgroup label="${escapeHtml(label)}">${opts}</optgroup>`;
  }).join('');
}
function currentApimartVideoRule(){
  const key = ($('#videoModel')?.value || 'omni-flash-ext').toLowerCase();
  return APIMART_VIDEO_MODEL_RULES_UI[key] || APIMART_VIDEO_MODEL_RULES_UI['omni-flash-ext'];
}
function isApimartOmniVideoModel(){
  const model = String($('#videoModel')?.value || '').toLowerCase();
  return model.includes('omni') || model === 'omni-flash-ext';
}
function videoModeAutoLabel(){
  const hasVideo = hasReferenceVideo();
  const images = videoRefImages.length;
  if(videoMultiFirstFrameEnabled()) return '多首帧（每张参考图独立生成）';
  if(hasWan3ReferenceDocument()) return '文档 / 网页参考生成';
  if(videoAudioFilesData.length) return '多模态参考';
  if(hasVideo) {
    const rule = currentApimartVideoRule();
    if(currentVideoPlatform() === 'apimart' && rule.supportsVideoExtension && currentVideoReferenceType() === 'extend') return '视频延长';
    return currentVideoPlatform() === 'apimart' && rule.referenceOnlyVideo ? '多素材生成' : '上传视频编辑';
  }
  if(images && currentVideoPlatform() === 'apimart' && currentApimartVideoRule().referenceOnlyImages) return '多素材参考生成';
  if(images > 2) return '多素材生成';
  if(images === 2) return $('#videoModel')?.value === 'viduq4-preview' || (currentVideoPlatform() === 'apimart' && currentApimartVideoRule().allowedModes && !currentApimartVideoRule().allowedModes.includes('first_last_frame')) ? '多素材生成' : '首尾帧生成';
  if(images === 1) return '首帧生成';
  if($('#videoModel')?.value === 'viduq4-preview') return '待上传参考图';
  return '文生视频';
}
function currentVideoModeValue(){
  if(videoMultiFirstFrameEnabled()) return 'first_frame';
  const v = $('#videoModeSelect')?.value || 'auto';
  return v === 'auto' ? 'auto' : v;
}
function isSeedance25VideoModel(model = $('#videoModel')?.value){
  return currentVideoPlatform() === 'apimart' && ['doubao-seedance-2.5','seedance-2-5-flash','apimart-zoe'].includes(String(model || '').toLowerCase());
}
function supportsVideoDraft(){
  const model = $('#videoModel')?.value;
  return isSeedance25VideoModel(model) && model !== 'seedance-2-5-flash' && !(model === 'apimart-zoe' && seedance25VideoEditIsActive());
}
function seedance25DraftEnabled(){
  return supportsVideoDraft() && $('#seedance25Draft')?.checked === true;
}
function seedance25VideoEditIsActive(){
  if(!isSeedance25VideoModel()) return false;
  if(currentApimartVideoRule().supportsVideoExtension && currentVideoReferenceType() === 'extend') return false;
  const mode = currentVideoModeValue();
  return mode === 'video_edit' || (mode === 'auto' && hasReferenceVideo() && !videoAudioFilesData.length);
}
function seedance25RequiresAdaptiveAspect(){
  if(!isSeedance25VideoModel()) return false;
  const mode = currentVideoModeValue();
  const autoFrameMode = mode === 'auto' && !hasReferenceVideo() && !videoAudioFilesData.length && [1,2].includes(videoRefImages.length);
  const rule = currentApimartVideoRule();
  return seedance25VideoEditIsActive() || (rule.supportsVideoExtension && currentVideoReferenceType() === 'extend')
    || (rule.forceAdaptiveForFrameModes && (autoFrameMode || ['first_frame','first_last_frame'].includes(mode)));
}
function seedance25UsesAutomaticDuration(){
  return isSeedance25VideoModel() && (seedance25VideoEditIsActive() || $('#seedance25AutoDuration')?.checked === true);
}
function isWan3VideoModel(model = $('#videoModel')?.value){
  return currentVideoPlatform() === 'apimart' && ['wan3.0-video','wan3.0-video-prime'].includes(String(model || '').toLowerCase());
}
function wan3UsesAutomaticDuration(){
  return isWan3VideoModel() && $('#wan3AutoDuration')?.checked === true;
}
function effectiveVideoAttachmentFile(){
  return videoAttachmentFileData || wan3DocumentFileData || null;
}
function hasWan3ReferenceDocument(){
  return isWan3VideoModel() && Boolean(effectiveVideoAttachmentFile() || ($('#wan3LinkUrl')?.value || '').trim());
}
function updateWan3ReferenceControls(){
  const enabled = isWan3VideoModel();
  const row = $('#wan3ReferenceRow');
  const documentInput = $('#wan3DocumentFile');
  const linkInput = $('#wan3LinkUrl');
  const autoDuration = $('#wan3AutoDuration');
  if(row) row.classList.toggle('hidden', !enabled);
  if(documentInput) documentInput.disabled = !enabled;
  if(linkInput) linkInput.disabled = !enabled;
  if(autoDuration) autoDuration.disabled = !enabled;
  const fileName = $('#wan3DocumentName');
  if(fileName){
    const selectedFile = effectiveVideoAttachmentFile();
    fileName.textContent = selectedFile
      ? `已选择：${selectedFile.name || '附件'}（文档与网页参考不能同时使用）`
      : '支持 DOC/DOCX、XLS/XLSX、PPT/PPTX、PDF、TXT、KEY、PAGES、NUMBERS、MD，最大 100MB。';
  }
}
async function handleWan3DocumentFile(files){
  const file = [...(files || [])][0];
  if(!file) return;
  const ext = String(file.name || '').match(/\.[^.]+$/)?.[0]?.toLowerCase() || '';
  const allowed = new Set(['.doc','.docx','.xls','.xlsx','.ppt','.pptx','.pdf','.txt','.key','.pages','.numbers','.md']);
  if(!allowed.has(ext)) return toast('Wan3.0 文档参考仅支持 DOC/DOCX、XLS/XLSX、PPT/PPTX、PDF、TXT、KEY、PAGES、NUMBERS 或 MD');
  if(file.size > 100 * 1024 * 1024) return toast('Wan3.0 文档参考不能超过 100MB');
  wan3DocumentFileData = await fileToData(file);
  videoAttachmentFileData = null;
  updateWan3ReferenceControls();
  updateVideoModeUI();
  updateVideoTaskEstimate();
}
function updateSeedance25Options(){
  const row = $('#seedance25Options');
  const enabled = isSeedance25VideoModel();
  if(row) row.classList.toggle('hidden', !enabled);
  const draft = $('#seedance25Draft');
  const supportsDraft = supportsVideoDraft();
  draft?.closest('label')?.classList.toggle('hidden', !supportsDraft);
  if(draft?.checked && !supportsDraft){
    draft.checked = false;
    if($('#videoResolution')?.disabled) updateVideoResolutionOptions();
  }
  $('#seedance25Watermark')?.closest('label')?.classList.toggle('hidden', $('#videoModel')?.value === 'apimart-zoe');
  const automaticDuration = $('#seedance25AutoDuration');
  const forceAutomaticDuration = enabled && seedance25VideoEditIsActive();
  let changed = false;
  if(automaticDuration){
    if(forceAutomaticDuration && !automaticDuration.disabled){
      automaticDuration.dataset.previousChoice = String(automaticDuration.checked);
      automaticDuration.checked = true;
      changed = true;
    }else if(!forceAutomaticDuration && automaticDuration.disabled){
      automaticDuration.checked = automaticDuration.dataset.previousChoice === 'true';
      changed = true;
    }
    automaticDuration.disabled = forceAutomaticDuration;
    automaticDuration.title = forceAutomaticDuration ? 'Video editing requires automatic duration.' : '';
  }
  const aspect = $('#videoAspect');
  const forceAdaptiveAspect = enabled && seedance25RequiresAdaptiveAspect();
  if(aspect){
    if(forceAdaptiveAspect && [...aspect.options].some(option=>option.value === 'adaptive') && aspect.value !== 'adaptive'){
      aspect.value = 'adaptive';
      changed = true;
    }
    aspect.disabled = forceAdaptiveAspect;
    aspect.title = forceAdaptiveAspect ? 'This task type requires adaptive aspect ratio.' : '';
  }
  return changed;
}
function updateVideoGeneratedAudioControl(){
  const row = $('#videoGeneratedAudioRow');
  const input = $('#videoGenerateAudio');
  const help = $('#videoGeneratedAudioHelp');
  const note = $('#videoGeneratedAudioRule');
  if(!row || !input) return;
  const rule = currentApimartVideoRule();
  const isDedicatedSeedanceControl = isSeedance25VideoModel();
  const supported = currentVideoPlatform() === 'apimart' && rule.supportsGeneratedAudio === true && !isDedicatedSeedanceControl;
  row.classList.toggle('hidden', !supported);
  if(!supported) return;
  const modelKey = String($('#videoModel')?.value || '').toLowerCase();
  if(input.dataset.audioModel !== modelKey){
    input.checked = rule.defaultGeneratedAudio !== false;
    input.dataset.audioModel = modelKey;
  }
  const hasVideo = hasReferenceVideo();
  const forced = rule.forceGeneratedAudio === true;
  const blockedByVideo = rule.audioDisallowsVideo === true && hasVideo;
  input.checked = forced ? true : input.checked;
  input.disabled = forced || blockedByVideo;
  input.title = forced
    ? '当前模型仅支持生成音频。'
    : (blockedByVideo ? '当前模型使用参考视频时不能同时生成音频。' : '');
  if(help) help.textContent = forced
    ? '当前模型的音频必须开启。'
    : (blockedByVideo ? '上传参考视频时，该模型不能同时生成音频。' : '可关闭以生成静音视频。');
  if(note){
    const limits = [];
    if(rule.audioRequiresResolution) limits.push(`仅 ${rule.audioRequiresResolution}`);
    if(rule.audioDisallowsLastFrame) limits.push('不能与首尾帧并用');
    if(rule.audioDisallowsVideo) limits.push('不能与参考视频并用');
    note.textContent = limits.length ? `生成音频：${limits.join('；')}。` : '生成音频规则已按当前模型配置。';
  }
}
function updateVideoSourceAudioSettingControl(){
  const row = $('#videoSourceAudioSettingRow');
  const input = $('#videoSourceAudioSetting');
  const note = $('#videoSourceAudioSettingNote');
  if(!row || !input) return;
  const rule = currentApimartVideoRule();
  const supported = currentVideoPlatform() === 'apimart' && rule.supportsSourceAudioSetting === true && hasReferenceVideo();
  row.classList.toggle('hidden', !supported);
  input.disabled = !supported;
  if(!['auto','origin'].includes(input.value)) input.value = 'auto';
  if(note) note.textContent = supported
    ? '自动：AI 根据编辑后画面重建匹配音频；保留原音轨：强制保留源视频声音。'
    : '';
}
function videoModeLabel(v){
  return ({auto:`自动识别：${videoModeAutoLabel()}`,text_to_video:'文生视频',first_frame:'首帧生成',first_last_frame:'首尾帧生成',multi_reference:'多素材生成',video_edit:'上传视频编辑'})[v || 'auto'] || videoModeAutoLabel();
}
function videoPlatformApiKey(platform=currentVideoPlatform()){
  const p = platform === 'flow2api' ? 'flow2api' : 'apimart';
  const own = localStorage.getItem(`${CLIENT_CONFIG_KEY}_video_key_${p}`) || '';
  const saved = loadClientConfig(p)?.api_key || '';
  const live = currentImagePlatform() === p ? getHomeApiKey() : '';
  if(p === 'apimart') return live || saved || own;
  return own || live || saved;
}
function rebuildVideoPlatformOptions(){
  const platform = currentVideoPlatform();
  const model = $('#videoModel');
  const aspect = $('#videoAspect');
  if(platform === 'flow2api'){
    if(model) model.innerHTML = '<option value="omni" selected>Omni Flash</option><option value="lite">Veo 3.1 Lite</option><option value="fast">Veo 3.1 Fast</option><option value="quality">Veo 3.1 Quality</option><option value="lite-low">Veo 3.1 Lite [Lower Priority]</option>';
    if(aspect) aspect.innerHTML = '<option value="16:9" selected>16:9 横屏</option><option value="9:16">9:16 竖屏</option>';
  }else{
    if(model) {
      const oldModel = model.value;
      model.innerHTML = apimartVideoModelOptionsHtml();
      if([...model.options].some(option=>option.value === oldModel)) model.value = oldModel;
    }
    const rule = currentApimartVideoRule();
    if(aspect) aspect.innerHTML = rule.aspects.map(v=>`<option value="${v}" ${v===rule.defaultAspect?'selected':''}>${v}</option>`).join('');
  }
  updateVideoResolutionOptions();
  updateVideoDurationOptions();
}

function normalizedVideoDurationValues(values=[]){
  return [...new Set((Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite))].sort((a,b)=>a-b);
}
function currentVideoDurationSpec(){
  if(currentVideoPlatform() === 'apimart'){
    const rule = currentApimartVideoRule();
    const selectedMode = currentVideoModeValue();
    if(isHappyWanVideoModel() && hasReferenceVideo() && currentVideoReferenceType() !== 'extend'
      && (selectedMode === 'video_edit' || (selectedMode === 'auto' && !videoAudioFilesData.length))){
      return {values:[],defaultValue:-1,mode:'auto',note:'视频编辑时长由模型决定'};
    }
    if(seedance25UsesAutomaticDuration()){
      return { values:[], defaultValue:-1, mode:'auto', note:'Automatic duration is selected by Seedance 2.5.' };
    }
    if(wan3UsesAutomaticDuration()){
      return { values:[], defaultValue:-1, mode:'auto', note:'Wan3.0 will select the output duration automatically.' };
    }
    let values = normalizedVideoDurationValues(rule.durations);
    let mode = rule.supportsDuration === false ? 'auto' : (rule.durationMode || 'discrete');
    if(hasReferenceVideo() && Array.isArray(rule.videoDurationRange)){
      values = videoRange(Number(rule.videoDurationRange[0]), Number(rule.videoDurationRange[1]));
      mode = 'range';
    }
    if((currentVideoModeValue() === 'first_last_frame' || (currentVideoModeValue() === 'auto' && videoRefImages.length === 2)) && Array.isArray(rule.firstLastDurations)){
      values = normalizedVideoDurationValues(rule.firstLastDurations);
      mode = 'discrete';
    }
    const resolutionDurations = rule.resolutionDurationRules && rule.resolutionDurationRules[$('#videoResolution')?.value || ''];
    if(Array.isArray(resolutionDurations)){
      values = normalizedVideoDurationValues(resolutionDurations);
      mode = 'discrete';
    }
    return {
      values,
      defaultValue:Number(rule.defaultDuration),
      mode,
      note:rule.note || ''
    };
  }
  const omni = $('#videoModel')?.value === 'omni';
  return { values:omni ? [4,6,8,10] : [4,6,8], defaultValue:omni ? 4 : 8, mode:'discrete', note:'' };
}
function selectedVideoDuration(){
  const duration = $('#videoDuration');
  if(!duration || duration.dataset.durationValue === '') return undefined;
  const value = Number(duration.dataset.durationValue);
  return Number.isFinite(value) ? value : undefined;
}
function updateVideoDurationDisplay(){
  const duration = $('#videoDuration');
  const output = $('#videoDurationValue');
  const minLabel = $('#videoDurationMin');
  const maxLabel = $('#videoDurationMax');
  const supportLabel = $('#videoDurationSupport');
  if(!duration || !output || !minLabel || !maxLabel || !supportLabel) return;
  const spec = currentVideoDurationSpec();
  const values = spec.values;
  if(spec.mode === 'auto' || !values.length){
    duration.disabled = true;
    duration.min = '0'; duration.max = '0'; duration.step = '1'; duration.value = '0';
    duration.dataset.durationValue = '';
    duration.style.setProperty('--video-duration-progress', '0%');
    duration.setAttribute('aria-valuetext', '模型自动决定');
    output.textContent = '自动';
    minLabel.textContent = '模型';
    maxLabel.textContent = '自动';
    supportLabel.textContent = spec.note || '时长由当前模型自动决定';
    return;
  }
  const index = Math.max(0, Math.min(values.length - 1, Math.round(Number(duration.value) || 0)));
  const value = values[index];
  duration.value = String(index);
  duration.dataset.durationValue = String(value);
  duration.disabled = values.length <= 1;
  const progress = values.length <= 1 ? 100 : Math.round(index * 100 / (values.length - 1));
  duration.style.setProperty('--video-duration-progress', `${progress}%`);
  duration.setAttribute('aria-valuetext', `${value} 秒`);
  output.textContent = `${value} 秒`;
  minLabel.textContent = `${values[0]} 秒`;
  maxLabel.textContent = `${values[values.length - 1]} 秒`;
  if(values.length > 6){
    supportLabel.textContent = values[0] === 0 && values[1] === 2
      ? `可选 0 或 2–${values[values.length - 1]} 秒`
      : `支持 ${values[0]}–${values[values.length - 1]} 秒`;
    return;
  }
  supportLabel.textContent = values.length === 1
    ? `固定 ${value} 秒`
    : spec.mode === 'range'
      ? `支持 ${values[0]}–${values[values.length - 1]} 秒`
      : `可选 ${values.join(' / ')} 秒`;
}
function updateVideoDurationOptions(){
  const duration = $('#videoDuration');
  if(!duration) return;
  const spec = currentVideoDurationSpec();
  const values = spec.values;
  const previous = duration.dataset.durationValue === '' ? undefined : Number(duration.dataset.durationValue);
  const fallback = values.includes(Number(spec.defaultValue)) ? Number(spec.defaultValue) : values[0];
  const desired = values.includes(previous) ? previous : fallback;
  const index = Math.max(0, values.indexOf(desired));
  duration.min = '0';
  duration.max = String(Math.max(0, values.length - 1));
  duration.step = '1';
  duration.value = String(index);
  duration.dataset.durationValue = Number.isFinite(desired) ? String(desired) : '';
  updateVideoDurationDisplay();
}
function updateVideoResolutionOptions(){
  syncSelectDisplayTitle($('#videoModel'));
  const resolution = $('#videoResolution');
  if(!resolution) return;
  const old = resolution.value;
  if(currentVideoPlatform() === 'apimart'){
    const rule = currentApimartVideoRule();
    const draft = seedance25DraftEnabled();
    const resolutions = draft ? ['480p'] : rule.resolutions;
    resolution.innerHTML = resolutions.map(v=>`<option value="${v}">${v.toUpperCase()}</option>`).join('');
    resolution.value = draft ? '480p' : ([...resolution.options].some(o=>o.value===old) ? old : rule.defaultResolution);
    resolution.disabled = draft;
    const aspect = $('#videoAspect');
    if(aspect){
      aspect.closest('div')?.classList.toggle('hidden', rule.supportsAspect === false);
      const oldAspect = aspect.value;
      const aspects = rule.resolutionAspectRatios?.[resolution.value] || rule.aspects;
      const fallbackAspect = aspects.includes(rule.defaultAspect) ? rule.defaultAspect : aspects[0];
      aspect.innerHTML = aspects.map(v=>`<option value="${v}">${v}</option>`).join('');
      aspect.value = [...aspect.options].some(o=>o.value===oldAspect) ? oldAspect : fallbackAspect;
    }
    return;
  }
  const flowQuality = currentVideoPlatform() === 'flow2api' && $('#videoModel')?.value === 'quality';
  resolution.disabled = false;
  $('#videoAspect')?.closest('div')?.classList.remove('hidden');
  resolution.innerHTML = currentVideoPlatform() === 'apimart' || flowQuality
    ? '<option value="720p">720p</option><option value="1080p">1080p</option><option value="4k">4K</option>'
    : '<option value="720p">720p</option>';
  resolution.value = [...resolution.options].some(o=>o.value===old) ? old : (currentVideoPlatform() === 'apimart' ? '1080p' : '720p');
}
function flow2VideoModelSupportsUploadedVideo(){
  return ($('#videoModel')?.value || '') === 'omni';
}
function syncFlow2VideoEditModel(){
  const model = $('#videoModel');
  if(!model || currentVideoPlatform() !== 'flow2api') return;
  const hasVideo = hasReferenceVideo();
  let changed = false;
  if(hasVideo){
    if(model.value !== 'omni') model.dataset.flow2PreviousModel = model.value;
    if(model.value !== 'omni') { model.value = 'omni'; changed = true; }
    model.disabled = true;
    model.title = '本地 Flow2API 只有 Omni Flash 支持上传视频编辑';
  }else{
    const previous = model.dataset.flow2PreviousModel;
    model.disabled = false;
    model.title = '';
    if(previous && [...model.options].some(option=>option.value === previous) && model.value !== previous) { model.value = previous; changed = true; }
    delete model.dataset.flow2PreviousModel;
  }
  if(changed) updateVideoDurationOptions();
}
function updateVideoModeUI(){
  const platform = currentVideoPlatform();
  const allowedModes = platform === 'apimart' ? currentApimartVideoRule().allowedModes : null;
  const viduQ4 = platform === 'apimart' && $('#videoModel')?.value === 'viduq4-preview';
  const pixverseMax = platform === 'apimart' && $('#videoModel')?.value === 'pixverse-v6-max';
  for(const option of $('#videoModeSelect')?.options || []){
    if(['text_to_video','first_frame','first_last_frame','multi_reference','video_edit','veo_remix'].includes(option.value)){
      const unavailable = (viduQ4 && !['first_frame','multi_reference'].includes(option.value)) || (pixverseMax && !['text_to_video','first_frame'].includes(option.value)) || (allowedModes && !allowedModes.includes(option.value));
      option.disabled = unavailable;
      option.hidden = unavailable || (option.value === 'veo_remix' && platform !== 'apimart');
    }
  }
  if(viduQ4 && !['auto','first_frame','multi_reference'].includes($('#videoModeSelect')?.value)) $('#videoModeSelect').value = 'auto';
  if(pixverseMax && !['auto','text_to_video','first_frame'].includes($('#videoModeSelect')?.value)) $('#videoModeSelect').value = 'auto';
  if(allowedModes && $('#videoModeSelect')?.value !== 'auto' && !allowedModes.includes($('#videoModeSelect')?.value)) $('#videoModeSelect').value = 'auto';
  const hasVideo = hasReferenceVideo();
  syncFlow2VideoEditModel();
  if(updateSeedance25Options()) updateVideoDurationOptions();
  updateWan3ReferenceControls();
  updateVideoGeneratedAudioControl();
  updateVideoSourceAudioSettingControl();
  updateVideoMultiFirstFrameControl();
  const images = videoRefImages.length;
  const selectedMode = currentVideoModeValue();
  let mode = selectedMode === 'auto' ? videoModeAutoLabel() : videoModeLabel(selectedMode);
  if(selectedMode === 'veo_remix') mode = '任务续写';
  if($('#videoModeHint')) $('#videoModeHint').textContent = selectedMode === 'auto' ? `当前：${mode}` : `已手动选择：${mode}`;
  const apimartRule = currentApimartVideoRule();
  if(platform === 'apimart' && apimartRule.aspectFollowsFrames && $('#videoAspect')){
    const frames = ['first_frame','first_last_frame'].includes(selectedMode)
      || (selectedMode === 'auto' && !hasVideo && !videoAudioFilesData.length && [1,2].includes(images));
    $('#videoAspect').disabled = frames;
    $('#videoAspect').title = frames ? '比例跟随首帧' : '';
  }
  updateVideoMultiReferenceControl();
  const modelRuleNote = $('#videoAdvancedRuleRow .setting-note-box');
  if(modelRuleNote && platform === 'apimart'){
    const durationSpec = currentVideoDurationSpec();
    const durationText = durationSpec.mode === 'auto' ? '时长由模型/源视频决定' : (durationSpec.mode === 'range' ? `时长 ${durationSpec.values[0]}-${durationSpec.values[durationSpec.values.length - 1]} 秒` : `时长 ${durationSpec.values.join('/')} 秒`);
    const aspectText = apimartRule.supportsAspect === false ? '比例跟随输入素材' : `比例 ${apimartRule.aspects.join('/')}`;
    const audioText = apimartRule.supportsAudioReference
      ? `支持 ${apimartRule.maxAudioCount || 1} 段参考音频${apimartRule.audioMinDuration || apimartRule.audioMaxDuration ? `（${apimartRule.audioMinDuration || 0}-${apimartRule.audioMaxDuration || '不限'} 秒）` : ''}`
      : '不支持上传参考音频';
    modelRuleNote.textContent = `${apimartRule.label}：${durationText}；分辨率 ${apimartRule.resolutions.join('/')}；${aspectText}；${audioText}。${apimartRule.note ? ` ${apimartRule.note}` : ''}`;
  }
  if($('#videoPlatformState')) $('#videoPlatformState').textContent = platform === 'flow2api'
    ? `本地 Flow2API · ${mode} · 流式进度反馈`
    : `APIMart · ${apimartRule.label} · ${mode}`;
  if($('#videoPlatformWarning')) $('#videoPlatformWarning').textContent = platform === 'flow2api'
    ? (hasVideo
      ? '本地 Flow2API：上传视频编辑仅支持 Omni Flash。中文提示词会原样直接提交给 Google Flow，不会调用翻译服务。'
      : '本地 Flow2API：Omni Flash 支持文生、首帧、多素材及上传视频编辑；Veo 3.1 仅支持文生 / 图生视频。')
    : isApimartOmniVideoModel()
      ? `${apimartRule.label} 支持直接上传视频编辑；公网视频 URL 必须是 APIMart 云端可访问的 HTTP/HTTPS 直链。${apimartRule.note ? ' ' + apimartRule.note : ''}`
      : isWan3VideoModel()
        ? 'Wan3.0 支持文生、首尾帧、多图/视频/音频参考，以及单个文档或公开网页参考；文档与网页不能同时使用。'
      : 'APIMart 视频系列已按官方文档匹配模型、时长、比例和分辨率；上传视频编辑仅对支持 video_url / video_urls 的模型开放。'
  if(platform === 'flow2api' && images > 7){
    toast('本地 Flow2API Omni Flash 最多支持 7 张图片素材');
  }else if(platform === 'flow2api' && images > 2 && $('#videoModel')?.value !== 'fast' && $('#videoModel')?.value !== 'omni'){
    $('#videoModel').value = 'fast';
    updateVideoResolutionOptions();
  }
}
function setVideoApiPlatform(platform='apimart', silent=false){
  const p = platform === 'flow2api' ? 'flow2api' : 'apimart';
  const remixOption = $('#videoModeSelect option[value="veo_remix"]');
  if(remixOption) remixOption.hidden = p !== 'apimart';
  if(p !== 'apimart' && $('#videoModeSelect')?.value === 'veo_remix') $('#videoModeSelect').value = 'auto';
  $$('#videoApiPlatformSwitch .platform-btn').forEach(btn=>btn.classList.toggle('active', btn.dataset.platform === p));
  localStorage.setItem(VIDEO_PLATFORM_KEY, p);
  rebuildVideoPlatformOptions();
  syncVideoApiKeyFromHome();
  if($('#videoParameterTitle')) $('#videoParameterTitle').textContent = p === 'flow2api' ? '本地 Flow2API 视频参数' : 'APIMart 视频参数';
  if($('#videoApiKeyLabel')) $('#videoApiKeyLabel').textContent = p === 'flow2api' ? 'Flow2API API Key' : 'APIMart API Key';
  if($('#videoPlatformWarning')) $('#videoPlatformWarning').textContent = p === 'flow2api'
    ? '本地 Flow2API 已支持 Omni Flash：文生、首帧、多素材及直接上传视频编辑；编辑结果时长跟随源视频。'
    : 'Omni / Google 视频模型支持文生视频、图生视频和上传视频编辑；公网视频 URL 必须是 APIMart 云端可访问的 HTTP/HTTPS 直链。';
  $('#videoUrlWrap')?.classList.remove('hidden');
  updateVideoDurationVisibility();
  updateVideoModeUI();
  updateVideoTaskEstimate();
}
function syncVideoApiKeyFromHome(){
  const platform = currentVideoPlatform();
  const key = videoPlatformApiKey(platform);
  const input = $('#videoApiKey');
  if(input){
    input.value = key;
    input.placeholder = platform === 'flow2api' ? '请输入本地 Flow2API API Key' : '与首页 APIMart API Key 同步，可在这里填写';
    input.readOnly = false;
    input.disabled = false;
  }
  const btn = $('#startVideoBtn');
  if(btn){
    btn.disabled = !key;
    btn.title = key ? `使用${platform === 'flow2api' ? '本地 Flow2API' : 'APIMart'}提交视频任务` : `请先填写${platform === 'flow2api' ? ' Flow2API' : ' APIMart'} API Key`;
  }
}
function syncVideoApiKeyToHome(value=''){
  const key = String(value || '');
  if(currentVideoPlatform() !== 'apimart') return;
  if($('#apiKey')) $('#apiKey').value = key;
  localStorage.removeItem(`${CLIENT_CONFIG_KEY}_video_key_apimart`);
  const cfg = { ...loadClientConfig('apimart'), image_api_platform:'apimart', api_endpoint:platformDefaultApiEndpoint('apimart'), api_key:key };
  saveClientConfig(cfg);
  updateApiKeyWarning();
}
function videoMultiFirstFrameEnabled(){ return currentVideoPlatform() === 'apimart' && $('#videoMultiFirstFrame')?.checked === true; }
function hasReferenceVideo(){ return !videoMultiFirstFrameEnabled() && !!(videoFilesData.length || ($('#videoUrlInput')?.value || '').trim()); }
function videoMultiReferenceEnabled(){ return !videoMultiFirstFrameEnabled() && currentVideoPlatform() === 'apimart' && $('#videoMultiReference')?.checked === true; }
function selectCompatibleMultiVideoReferenceModel(videoCount = videoFilesData.length){
  const requiredCount = Math.max(2, Number(videoCount || 0));
  const preferredModels = ['doubao-seedance-2.5','wan3.0-video','MiniMax-H3','doubao-seedance-2.0','doubao-seedance-2.0-fast','doubao-seedance-2.0-mini','wan2.7-r2v'];
  return preferredModels.find(model=>{
    const rule = APIMART_VIDEO_MODEL_RULES_UI[String(model).toLowerCase()];
    return rule?.supportsVideo && Number(rule.maxVideoCount || 1) >= requiredCount;
  }) || '';
}
function updateVideoMultiReferenceControl(){
  const input = $('#videoMultiReference');
  const label = $('#videoMultiReferenceLabel');
  if(!input || !label) return;
  const rule = currentApimartVideoRule();
  const supported = !videoMultiFirstFrameEnabled() && currentVideoPlatform() === 'apimart' && rule.supportsVideo && Number(rule.maxVideoCount || 1) > 1;
  const compatibleModel = !videoMultiFirstFrameEnabled() && !supported ? selectCompatibleMultiVideoReferenceModel() : '';
  input.disabled = !supported;
  if(!supported) input.checked = false;
  label.classList.toggle('is-disabled', !supported);
  label.classList.toggle('can-switch-model', !!compatibleModel);
  label.title = videoMultiFirstFrameEnabled()
    ? '多首帧与多模态参考不能同时启用'
    : supported
    ? `${rule.label} 最多支持 ${rule.maxVideoCount} 个参考视频`
    : (compatibleModel ? `当前 ${rule.label} 仅支持 1 个参考视频；点击可切换到 ${APIMART_VIDEO_MODEL_RULES_UI[compatibleModel.toLowerCase()].label} 并启用多模态参考` : `当前 ${rule.label} 不支持多模态参考`);
}
function videoMultiFirstFrameSupported(rule = currentApimartVideoRule()){
  return currentVideoPlatform() === 'apimart'
    && rule.referenceOnlyImages !== true
    && rule.supportsImages !== false
    && rule.requiredVideo !== true
    && Number(rule.minImageCount || 0) <= 1
    && (Number(rule.maxImageCount || 0) === 0 || Number(rule.maxImageCount) >= 1)
    && (!Array.isArray(rule.allowedImageCounts) || rule.allowedImageCounts.includes(1));
}
function updateVideoMultiFirstFrameControl(){
  const input = $('#videoMultiFirstFrame');
  const label = $('#videoMultiFirstFrameLabel');
  const mode = $('#videoModeSelect');
  if(!input || !label) return;
  const rule = currentApimartVideoRule();
  const supported = videoMultiFirstFrameSupported(rule);
  if(!supported && input.checked){
    input.checked = false;
    toast(`${rule.label} 不支持单张图片首帧生成，已关闭“多首帧”`);
  }
  input.disabled = !supported;
  const active = supported && input.checked;
  label.classList.toggle('is-disabled', !supported);
  label.classList.toggle('active', active);
  label.title = supported
    ? '仅使用下方参考图；每张图片分别创建一个首帧视频任务'
    : `${rule.label} 不支持单张图片首帧生成`;
  if(mode){
    if(active){
      if(!mode.dataset.beforeMultiFirstFrame) mode.dataset.beforeMultiFirstFrame = mode.value || 'auto';
      mode.value = 'first_frame';
      mode.disabled = true;
      mode.title = '多首帧模式固定为首帧生成';
    }else{
      if(mode.dataset.beforeMultiFirstFrame && [...mode.options].some(option=>option.value === mode.dataset.beforeMultiFirstFrame)) mode.value = mode.dataset.beforeMultiFirstFrame;
      delete mode.dataset.beforeMultiFirstFrame;
      mode.disabled = false;
      mode.title = '';
    }
  }
  if(active && $('#videoMultiReference')) $('#videoMultiReference').checked = false;
  $('#videoDrop')?.classList.toggle('multi-first-frame-ignored', active);
  if($('#videoFile')) $('#videoFile').disabled = active;
  if($('#videoUrlInput')) $('#videoUrlInput').disabled = active;
  if($('#wan3DocumentFile')) $('#wan3DocumentFile').disabled = active || !isWan3VideoModel();
  if($('#wan3LinkUrl')) $('#wan3LinkUrl').disabled = active || !isWan3VideoModel();
}
function enableMultiVideoReferenceWithCompatibleModel(){
  const input = $('#videoMultiReference');
  if(!input || currentVideoPlatform() !== 'apimart' || videoMultiFirstFrameEnabled()) return false;
  if(input.disabled){
    const replacementModel = selectCompatibleMultiVideoReferenceModel();
    const model = $('#videoModel');
    if(!replacementModel || !model || ![...model.options].some(option=>option.value === replacementModel)){
      toast('当前已上传的视频数量没有可用的多模态参考模型。');
      return false;
    }
    model.value = replacementModel;
    if($('#videoDuration')) $('#videoDuration').dataset.durationValue = '';
    updateVideoResolutionOptions();
    updateVideoDurationOptions();
    updateVideoDurationVisibility();
    updateVideoModeUI();
    toast(`已切换到 ${currentApimartVideoRule().label}，可合并 ${videoFilesData.length} 个参考视频。`);
  }
  input.checked = true;
  updateVideoTaskEstimate();
  return true;
}
function isSkyReelsVideoModel(model = $('#videoModel')?.value){ return /^skyreels-v4-(fast|std)$/i.test(String(model || '')); }
function currentVideoReferenceType(){
  const supportsExtension = isSkyReelsVideoModel() || currentApimartVideoRule().supportsVideoExtension;
  return supportsExtension && hasReferenceVideo() && $('#videoReferenceType')?.value === 'extend' ? 'extend' : 'reference';
}
function apimartVideoUsesRequestedDurationWithReference(rule = currentApimartVideoRule()){
  return rule?.durationWithVideo === true && !(isSkyReelsVideoModel() && currentVideoReferenceType() === 'reference');
}
function isVeoTaskExtensionModel(model = $('#videoModel')?.value){
  return ['veo3.1-fast','veo3.1-quality'].includes(String(model || '').toLowerCase());
}
function isApimartTaskExtensionModel(model = $('#videoModel')?.value){
  return ['veo3.1-fast','veo3.1-quality','pixverse-v6','gemini-omni-flash-preview','gemini-omni-1.1-flash'].includes(String(model || '').toLowerCase());
}
function updateVideoDurationVisibility(){
  const platform = currentVideoPlatform();
  const rule = platform === 'apimart' ? currentApimartVideoRule() : {};
  const referenceVideoMode = hasReferenceVideo() || currentVideoModeValue() === 'video_edit';
  const veoTaskExtension = currentVideoModeValue() === 'veo_remix' && isVeoTaskExtensionModel();
  const hideDuration = rule.supportsDuration === false || veoTaskExtension || (referenceVideoMode && (platform === 'flow2api' || !apimartVideoUsesRequestedDurationWithReference(rule)));
  $('#videoDurationWrap')?.classList.toggle('hidden', hideDuration);
  const referenceType = $('#videoReferenceTypeWrap');
  if(referenceType){
    referenceType.querySelector('label').textContent = isHappyWanVideoModel() ? '参考视频用途' : 'SkyReels 视频参考方式';
    referenceType.querySelector('.field-help').textContent = isHappyWanVideoModel()
      ? '扩展使用所选时长和自适应比例，不支持同时添加参考音频。'
      : '动作参考跟随源视频时长；视频扩展使用当前时长，且不能同时使用参考图。';
  }
  referenceType?.classList.toggle('hidden', platform !== 'apimart' || !(isSkyReelsVideoModel() || rule.supportsVideoExtension) || !hasReferenceVideo());
  if(referenceType){
    referenceType.querySelector('label').textContent = isSkyReelsVideoModel() ? 'SkyReels 视频参考方式' : '视频参考方式';
    referenceType.querySelector('option[value="reference"]').textContent = isSkyReelsVideoModel() ? '动作 / 主体参考' : '参考 / 编辑';
    referenceType.querySelector('.field-help').textContent = isSkyReelsVideoModel() ? '动作参考跟随源视频时长；视频扩展使用当前时长，且不能同时使用参考图。' : '';
  }
  $('#videoCharacterOrientationWrap')?.classList.toggle('hidden', platform !== 'apimart' || !rule.characterOrientation);
  $('#videoSourceTaskIdWrap')?.classList.toggle('hidden', platform !== 'apimart' || currentVideoModeValue() !== 'veo_remix');
  updateVideoDurationDisplay();
  updateVideoModeUI();
}
function splitVideoPromptInput(){
  const raw = ($('#videoPrompt')?.value || '').trim();
  if(!raw) return [];
  const multi = $('#videoPromptMultilineTasks') ? $('#videoPromptMultilineTasks').checked : false;
  if(!multi) return [raw];
  const blank = raw.split(/\n\s*\n+/).map(x=>x.trim()).filter(Boolean);
  if(blank.length > 1) return blank;
  return raw.split(/\n+/).map(x=>x.trim()).filter(Boolean);
}
function updateVideoTaskEstimate(){
  const prompts = splitVideoPromptInput();
  const multiFirstFrame = videoMultiFirstFrameEnabled();
  const videoCount = videoFilesData.length || (($('#videoUrlInput')?.value || '').trim() ? 1 : 1);
  const multiVideoReference = videoMultiReferenceEnabled() && videoFilesData.length > 1;
  const sourceTaskCount = multiFirstFrame ? videoRefImages.length : (multiVideoReference ? 1 : videoCount);
  const repeats = Math.max(1, Number($('#videoRepeatCount')?.value || 1));
  const retries = Math.max(0, Number($('#videoRetryTimes')?.value || 0));
  const total = multiFirstFrame && !sourceTaskCount ? 0 : Math.max(1, prompts.length || 1) * Math.max(1, sourceTaskCount) * repeats;
  const audioSuffix = videoAudioFilesData.length ? ` + 参考音频 ${videoAudioFilesData.length}` : '';
  const videoFactor = multiFirstFrame
    ? `参考图 ${videoRefImages.length} 张（每张独立首帧任务）`
    : multiVideoReference ? `多模态参考 ${videoFilesData.length} 个视频合并为 1${audioSuffix}` : `主任务视频 ${Math.max(1,videoCount)}${audioSuffix}`;
  const el = $('#videoTaskEstimate'); if(el) el.textContent = `预计任务：提示词 ${Math.max(1,prompts.length||1)} × ${videoFactor} × 重复 ${repeats} × 失败重试 ${retries} = ${total}`;
  const rule = $('#videoTaskRule');
  if(rule) rule.textContent = multiFirstFrame
    ? `已启用多首帧：仅执行参考图区图片，${videoRefImages.length} 张图片 = ${videoRefImages.length} 个独立首帧任务`
    : multiVideoReference ? `已启用多模态参考：${videoFilesData.length} 个主任务视频 = 1 个独立任务` : '一个主任务视频 = 一个独立任务';
  renderVideoModelUsageEstimate();
}
function clearVideoAttachmentFile(){
  videoAttachmentFileData = null;
  wan3DocumentFileData = null;
  if($('#wan3DocumentFile')) $('#wan3DocumentFile').value = '';
  renderVideoInputs();
}
function renderVideoInputs(){
  const vf = $('#videoFilePreview');
  if(vf){
    const videoCards = videoFilesData.map((f,i)=>`<div class="video-file-thumb upload-video-thumb" data-upload-index="${i}" title="主任务视频：${escapeHtml(f.name||'')}，时长 ${escapeHtml(videoDurationText(f.duration_seconds)||'-')}"><div class="video-click-zone upload-video-click-zone" data-upload-index="${i}" title="左键点击画中画预览；左右键同时点击显示视频信息"><div class="video-first-frame" data-upload-index="${i}" data-src="${escapeHtml(f.data||'')}"><div class="video-lazy-icon">▶</div><small>懒加载第一帧</small></div></div><small title="${escapeHtml(f.name||'')}">${escapeHtml(f.name||'')}</small><em>${escapeHtml(videoDurationText(f.duration_seconds)||'')}</em><button type="button" onclick="videoFilesData.splice(${i},1);renderVideoInputs()">×</button></div>`).join('');
    const audioCards = videoAudioFilesData.map((f,i)=>`<div class="video-file-thumb upload-audio-thumb" title="参考音频：${escapeHtml(f.name||'')}，时长 ${escapeHtml(videoDurationText(f.duration_seconds)||'-')}"><div class="upload-audio-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6l-5 4H4zm12.2-2.4a1 1 0 0 1 1.4.1 6.3 6.3 0 0 1 0 8.6 1 1 0 1 1-1.5-1.3 4.3 4.3 0 0 0 0-6 1 1 0 0 1 .1-1.4zm2.7-2.5a1 1 0 0 1 1.4.1 10 10 0 0 1 0 13.4 1 1 0 1 1-1.5-1.3 8 8 0 0 0 0-10.8 1 1 0 0 1 .1-1.4z"/></svg></div><small title="${escapeHtml(f.name||'')}">${escapeHtml(f.name||'')}</small><em>参考音频 ${escapeHtml(videoDurationText(f.duration_seconds)||'')}</em><button type="button" onclick="videoAudioFilesData.splice(${i},1);renderVideoInputs()">×</button></div>`).join('');
    const attachment = effectiveVideoAttachmentFile();
    const attachmentCard = attachment ? `<div class="video-file-thumb upload-attachment-thumb" title="通用附件：${escapeHtml(attachment.name||'')}"><div class="upload-attachment-mark" aria-hidden="true">FILE</div><small title="${escapeHtml(attachment.name||'')}">${escapeHtml(attachment.name||'')}</small><em>模型附件</em><button type="button" onclick="clearVideoAttachmentFile()">×</button></div>` : '';
    vf.innerHTML = videoCards + audioCards + attachmentCard;
    initLazyVideoFirstFrames(vf);
  }
  const box = $('#videoRefThumbs');
  if(box){
    box.innerHTML = videoRefImages.map((f,i)=>`<div class="video-ref-thumb"><img src="${f.data}" data-preview="${f.data}" title="点击预览参考图" /><button type="button" onclick="videoRefImages.splice(${i},1);renderVideoInputs()">×</button></div>`).join('');
    $$('#videoRefThumbs img[data-preview]').forEach(img=>img.addEventListener('click',()=>showPreview(img.dataset.preview)));
  }
  updateVideoDurationOptions();
  updateVideoDurationVisibility();
  updateVideoTaskEstimate();
}
async function handleVideoFile(files, options={}){
  const list = [...(files || [])];
  if(!list.length) return;
  const recentVideos = [];
  const recentAudios = [];
  const imagePattern = /\.(png|jpe?g|webp|gif|bmp|avif|tiff?|heic|heif)$/i;
  const videoPattern = /\.(mp4|mov|webm|mkv|avi|m4v|mpeg|mpg|mts|m2ts|ts)$/i;
  const audioPattern = /\.(mp3|wav|m4a|aac|flac|ogg|opus|wma|aiff?)$/i;
  const documentPattern = /\.(docx?|xlsx?|pptx?|pdf|txt|key|pages|numbers|md)$/i;
  const hasUploadedVideo = list.some(file=>videoPattern.test(file.name || '') || /^video\//i.test(file.type || ''));
  if(hasUploadedVideo && currentVideoPlatform() === 'flow2api' && !flow2VideoModelSupportsUploadedVideo()){
    if($('#videoModel')) $('#videoModel').value = 'omni';
    toast('本地 Flow2API 上传视频编辑仅支持 Omni Flash，已切换模型');
  }
  let skippedImages = 0;
  let attachmentCount = 0;
  for(const f of list){
    const name = (f.name || '').toLowerCase();
    const type = String(f.type || '').toLowerCase();
    if(type.startsWith('image/') || imagePattern.test(name)){
      skippedImages += 1;
      continue;
    }
    if(type.startsWith('audio/') || audioPattern.test(name)) {
      if(f.size > 15 * 1024 * 1024) { toast('已跳过超过 15MB 的参考音频：' + (f.name||'')); continue; }
      const duration = await getAudioDurationSeconds(f);
      if(!Number.isFinite(duration) || duration <= 0) toast(`提示：${f.name||''} 本地未能准确读取音频时长，仍会交由当前模型校验。`);
      const item = await fileToData(f);
      item.duration_seconds = (Number.isFinite(duration) && duration > 0) ? Number(duration.toFixed(3)) : '';
      videoAudioFilesData.push(item);
      recentAudios.push(f);
      continue;
    }
    if(type.startsWith('video/') || videoPattern.test(name)){
      if(f.size > 256 * 1024 * 1024) { toast('已跳过超过 256MB 的视频：' + (f.name||'')); continue; }
      const duration = await getVideoDurationSeconds(f);
      // 不再因为本地元数据读取失败/读成 0 秒而跳过。真实可用性交给 APIMart 远端校验。
      if(!Number.isFinite(duration) || duration <= 0) toast(`提示：${f.name||''} 本地未能准确读取视频时长，仍会继续提交。`);
      else if(duration < 2.5 || duration > 10.5) toast(`提示：${f.name||''} 读取到的视频时长为 ${duration.toFixed(1)} 秒，仍会继续提交，若超出 APIMart 限制会显示远端真实错误。`);
      const item = await fileToData(f);
      item.duration_seconds = (Number.isFinite(duration) && duration > 0) ? Number(duration.toFixed(3)) : '';
      videoFilesData.push(item);
      recentVideos.push(f);
      continue;
    }
    if(f.size > 100 * 1024 * 1024){
      toast('已跳过超过 100MB 的通用附件：' + (f.name || ''));
      continue;
    }
    videoAttachmentFileData = await fileToData(f);
    wan3DocumentFileData = null;
    if($('#wan3DocumentFile')) $('#wan3DocumentFile').value = '';
    attachmentCount += 1;
    if(documentPattern.test(name) && currentVideoPlatform() === 'apimart' && !currentApimartVideoRule().supportsDocumentReference){
      const model = $('#videoModel');
      if(model && [...model.options].some(option=>option.value === 'wan3.0-video')){
        model.value = 'wan3.0-video';
        updateVideoResolutionOptions();
        updateVideoDurationOptions();
        toast('已识别为文档附件，并切换到支持文档参考的 Wan3.0 Video');
      }
    }
  }
  if(skippedImages) toast(`已跳过 ${skippedImages} 张图片；图片请上传到下方“上传参考图”区域`);
  if(attachmentCount > 1) toast(`已选择 ${attachmentCount} 个通用附件；当前模型接口一次使用 1 个，已保留最后一个`);
  renderVideoInputs();
  if(options.cache !== false){
    if(recentVideos.length) cacheRecentVideoUploadedFiles(recentVideos, 'video');
    if(recentAudios.length) cacheRecentVideoUploadedFiles(recentAudios, 'audio');
  }
}
function getAudioDurationSeconds(file){
  return new Promise(resolve=>{
    const audio = document.createElement('audio');
    const url = URL.createObjectURL(file);
    const done = value=>{ try{ URL.revokeObjectURL(url); }catch{}; resolve(value); };
    const timer = setTimeout(()=>done(NaN), 7000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = ()=>{ clearTimeout(timer); done(Number(audio.duration)); };
    audio.onerror = ()=>{ clearTimeout(timer); done(NaN); };
    audio.src = url;
  });
}
async function handleVideoRefs(files, options={}){
  const refs = [...(files || [])].filter(file=>String(file?.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(String(file?.name || '')));
  if(!refs.length) return;
  const arr = await Promise.all(refs.map(fileToData));
  videoRefImages.push(...arr);
  if(options.silent !== true) toast(`已加入 ${arr.length} 张视频参考图，当前共 ${videoRefImages.length} 张`);
  renderVideoInputs();
  if(options.cache !== false) cacheRecentVideoUploadedFiles(refs, 'reference_image');
}
function clearVideoInputs(){
  videoFilesData=[];
  videoAudioFilesData=[];
  videoRefImages=[];
  wan3DocumentFileData=null;
  videoAttachmentFileData=null;
  if($('#videoMultiFirstFrame')) $('#videoMultiFirstFrame').checked=false;
  $('#videoPrompt').value='';
  $('#videoUrlInput').value='';
  if($('#wan3DocumentFile')) $('#wan3DocumentFile').value='';
  if($('#wan3LinkUrl')) $('#wan3LinkUrl').value='';
  if($('#wan3AutoDuration')) $('#wan3AutoDuration').checked=false;
  if($('#videoSourceTaskId')) $('#videoSourceTaskId').value='';
  updateWan3ReferenceControls();
  renderVideoInputs();
}
async function submitVideoTask(opts = {}){
  const reject = message=>{
    if(opts.fromAgent) throw new Error(message);
    toast(message);
    return null;
  };
  syncVideoApiKeyFromHome();
  const platform = currentVideoPlatform();
  const apiKey = ($('#videoApiKey')?.value || '').trim();
  if(!apiKey) return reject(`请先填写${platform === 'flow2api' ? ' Flow2API' : '首页 APIMart'} API Key，填写后才能开始生成视频`);
  const multiFirstFrame = videoMultiFirstFrameEnabled();
  if(multiFirstFrame && platform !== 'apimart') return reject('多首帧模式仅支持 APIMart 视频模型');
  if(multiFirstFrame && !videoRefImages.length) return reject('请先在“上传参考图”区域添加图片；多首帧会让每张图片分别创建一个首帧视频任务');
  const refVideoMode = hasReferenceVideo();
  const apimartRule = platform === 'apimart' ? currentApimartVideoRule() : null;
  const seedance25 = isSeedance25VideoModel();
  const wan3 = isWan3VideoModel();
  const activeAudioFiles = multiFirstFrame ? [] : videoAudioFilesData;
  const wan3DocumentFile = multiFirstFrame ? null : effectiveVideoAttachmentFile();
  const wan3LinkUrl = multiFirstFrame ? '' : (wan3 ? String($('#wan3LinkUrl')?.value || '').trim() : '');
  const selectedVideoMode = currentVideoModeValue();
  const referenceImageCount = multiFirstFrame ? 1 : videoRefImages.length;
  const hasReferenceMedia = refVideoMode || videoRefImages.length > 0 || activeAudioFiles.length > 0 || Boolean(wan3DocumentFile || wan3LinkUrl);
  const autoFrameMode = selectedVideoMode === 'auto' && !refVideoMode && !activeAudioFiles.length
    ? (referenceImageCount === 1 ? 'first_frame' : referenceImageCount === 2 ? 'first_last_frame' : selectedVideoMode) : selectedVideoMode;
  const promptOptionalForCurrentMode = referenceImageCount > 0 && apimartRule?.promptOptionalModes?.includes(autoFrameMode);
  const prompts = splitVideoPromptInput();
  if(!prompts.length && !(platform === 'apimart' && (apimartRule?.promptOptionalWithMedia && hasReferenceMedia || promptOptionalForCurrentMode))) return reject('请输入视频提示词');
  const promptLimit = $('#videoModel')?.value === 'pixverse-v6-max' && referenceImageCount ? 2048 : Number(apimartRule?.promptMaxLength || 0);
  if(promptLimit > 0 && prompts.some(prompt=>Array.from(prompt).length > promptLimit)) return reject(`${apimartRule.label} 的提示词最多支持 ${promptLimit} 个字符`);
  if(wan3DocumentFile && wan3LinkUrl) return reject('Wan3.0 文档参考和网页参考不能同时使用');
  // V14.5.5：取消前端提交前硬拦截，避免元数据误读导致 5 秒视频被拒。
  // 视频真实可用性由 APIMart 远端返回结果决定，本地只负责提交与显示真实错误。
  localStorage.setItem(`${CLIENT_CONFIG_KEY}_video_key_${platform}`, apiKey);
  if(apimartRule){
    if($('#videoModel')?.value === 'viduq4-preview'){
      if(!['auto','first_frame','multi_reference'].includes(selectedVideoMode)) return reject('Vidu Q4 Preview 仅支持首帧或多素材生成');
      if(selectedVideoMode === 'first_frame' && (referenceImageCount !== 1 || activeAudioFiles.length)) return reject('Vidu Q4 Preview 首帧模式需要恰好 1 张图片且不能混合参考音频');
      if(activeAudioFiles.some(item=>!/^.*\.mp3$/i.test(item.name || '') || Number(item.size || 0) > 50*1024*1024)) return reject('Vidu Q4 Preview 参考音频仅支持 MP3，每段不能超过 50MB');
    }
    if(wan3DocumentFile && !apimartRule.supportsDocumentReference) return reject(`${apimartRule.label} 不支持文档参考`);
    if(wan3LinkUrl && !apimartRule.supportsLinkReference) return reject(`${apimartRule.label} 不支持网页参考`);
    if(videoRefImages.length && !apimartRule.supportsImages) return reject(`${apimartRule.label} 不支持参考图输入`);
    if(Array.isArray(apimartRule.allowedImageCounts) && !apimartRule.allowedImageCounts.includes(referenceImageCount)) return reject(`${apimartRule.label} 的单个任务参考图数量仅支持 ${apimartRule.allowedImageCounts.join(' / ')} 张，当前为 ${referenceImageCount} 张`);
    if(apimartRule.minImageCount > referenceImageCount) return reject(`${apimartRule.label} 至少需要 ${apimartRule.minImageCount} 张参考图`);
    if(apimartRule.maxImageCount > 0 && referenceImageCount > apimartRule.maxImageCount) return reject(`${apimartRule.label} 最多支持 ${apimartRule.maxImageCount} 张参考图`);
    if(apimartRule.frameOnlyImages && referenceImageCount > 0 && selectedVideoMode === 'multi_reference') return reject(`${apimartRule.label} 只支持首帧或首尾帧图片，不支持多模态参考图模式`);
    if(refVideoMode && !apimartRule.supportsVideo) return reject(`${apimartRule.label} 不支持上传视频，请切换支持视频输入的模型`);
    if(refVideoMode && videoRefImages.length && apimartRule.videoDisallowsImages) return reject(`${apimartRule.label} 的视频编辑模式不能同时上传参考图片`);
    if(apimartRule.requiredVideo && !refVideoMode) return reject(`${apimartRule.label} 必须上传视频或填写公开视频 URL`);
    if(refVideoMode && apimartRule.disallowFrameReferenceMix && ['first_frame','first_last_frame'].includes(selectedVideoMode)) return reject(`${apimartRule.label} 的首帧 / 首尾帧模式不能与参考视频同时使用，请切换为自动识别或多素材生成`);
    if(refVideoMode && apimartRule.videoMaxImageCount > 0 && videoRefImages.length > apimartRule.videoMaxImageCount) return reject(`${apimartRule.label} 的视频编辑最多支持 ${apimartRule.videoMaxImageCount} 张参考图`);
    const sourceVideoDurations = videoFilesData.map(item=>Number(item.duration_seconds)).filter(value=>Number.isFinite(value) && value > 0);
    if(sourceVideoDurations.length){
      const range = (seedance25VideoEditIsActive() && apimartRule.referenceVideoDurationRangeByType?.edit) || apimartRule.referenceVideoDurationRange;
      if(Array.isArray(range) && sourceVideoDurations.some(value=>value < Number(range[0]) || value > Number(range[1]))) return reject(`${apimartRule.label} 的参考视频时长需为 ${range[0]}-${range[1]} 秒`);
      const sourceVideoTotal = sourceVideoDurations.reduce((sum,value)=>sum + value, 0);
      const isCombinedReference = videoMultiReferenceEnabled() || sourceVideoDurations.length === 1;
      if(isCombinedReference && apimartRule.referenceVideoTotalDurationMin > 0 && sourceVideoTotal < apimartRule.referenceVideoTotalDurationMin) return reject(`${apimartRule.label} 的参考视频总时长需大于 ${apimartRule.referenceVideoTotalDurationMin} 秒`);
      if(isCombinedReference && apimartRule.referenceVideoTotalDurationMax > 0 && sourceVideoTotal > apimartRule.referenceVideoTotalDurationMax) return reject(`${apimartRule.label} 的参考视频总时长不能超过 ${apimartRule.referenceVideoTotalDurationMax} 秒`);
      const selectedDuration = selectedVideoDuration();
      if(apimartRule.outputDurationAtMostReferenceVideo && Number.isFinite(selectedDuration) && selectedDuration > 0 && selectedDuration > Math.min(...sourceVideoDurations)) return reject(`${apimartRule.label} 的输出时长不能超过源视频时长`);
      if(apimartRule.referenceVideoDurationPlusOutputMax > 0 && Number.isFinite(selectedDuration) && selectedDuration > 0 && sourceVideoTotal + selectedDuration > apimartRule.referenceVideoDurationPlusOutputMax) return reject(`${apimartRule.label} 的参考视频总时长与输出时长之和不能超过 ${apimartRule.referenceVideoDurationPlusOutputMax} 秒`);
    }
    if(activeAudioFiles.length){
      if(!apimartRule.supportsAudioReference) return reject(`${apimartRule.label} 不支持上传参考音频。请使用支持多模态参考的模型，例如 MiniMax H3、Seedance 2.0、SkyReels V4、Wan2.5、Wan2.6、Wan2.7 或 Wan2.7 R2V。`);
      if(apimartRule.maxAudioCount > 0 && activeAudioFiles.length > apimartRule.maxAudioCount) return reject(`${apimartRule.label} 最多支持 ${apimartRule.maxAudioCount} 段参考音频`);
      const audioDurations = activeAudioFiles.map(item=>Number(item.duration_seconds)).filter(Number.isFinite);
      if(apimartRule.audioMinDuration > 0 && audioDurations.some(value=>value < apimartRule.audioMinDuration)) return reject(`${apimartRule.label} 的单段参考音频不能短于 ${apimartRule.audioMinDuration} 秒`);
      if(apimartRule.audioMaxDuration > 0 && audioDurations.some(value=>value > apimartRule.audioMaxDuration)) return reject(`${apimartRule.label} 的单段参考音频不能超过 ${apimartRule.audioMaxDuration} 秒`);
      if(apimartRule.audioTotalDuration > 0 && audioDurations.reduce((sum,value)=>sum + value, 0) > apimartRule.audioTotalDuration) return reject(`${apimartRule.label} 的参考音频总时长不能超过 ${apimartRule.audioTotalDuration} 秒`);
      if(apimartRule.audioDurationAtMostVideo && audioDurations.some(value=>value > selectedVideoDuration())) return reject(`${apimartRule.label} 的参考音频不能长于生成视频时长（${selectedVideoDuration()} 秒）`);
      if(apimartRule.audioDisallowsVideo && refVideoMode) return reject(`${apimartRule.label} 的自定义音频不能与参考视频同时使用`);
      if(apimartRule.audioDisallowsImages && videoRefImages.length) return reject(`${apimartRule.label} 的自定义音频不能与参考图同时使用`);
      if(apimartRule.audioRequiresReference && !(refVideoMode || videoRefImages.length)) return reject(`${apimartRule.label} 的参考音频不能单独使用，请同时上传参考图或主任务视频`);
      if(apimartRule.audioRequiresImage && !videoRefImages.length) return reject(`${apimartRule.label} 的参考音频需要同时上传至少一张参考图`);
      if(['first_frame','first_last_frame'].includes(currentVideoModeValue()) && (apimartRule.audioRequiresReference || apimartRule.audioRequiresImage)) return reject(`${apimartRule.label} 的首帧 / 首尾帧模式不能与参考音频混用，请改为“自动识别”或“多素材生成”`);
    }
    const isFirstLastFrameMode = selectedVideoMode === 'first_last_frame' || (selectedVideoMode === 'auto' && videoRefImages.length === 2);
    const generatedAudio = apimartRule.supportsGeneratedAudio === true && (seedance25
      ? $('#seedance25GenerateAudio')?.checked !== false
      : (apimartRule.forceGeneratedAudio === true || $('#videoGenerateAudio')?.checked === true));
    if(generatedAudio){
      const resolution = String($('#videoResolution')?.value || '').toLowerCase();
      if(apimartRule.audioRequiresResolution && resolution !== String(apimartRule.audioRequiresResolution).toLowerCase()) return reject(`${apimartRule.label} 生成音频仅支持 ${apimartRule.audioRequiresResolution}`);
      if(apimartRule.audioDisallowsLastFrame && isFirstLastFrameMode) return reject(`${apimartRule.label} 的生成音频不能与首尾帧同时使用`);
      if(apimartRule.audioDisallowsVideo && refVideoMode) return reject(`${apimartRule.label} 的生成音频不能与参考视频同时使用`);
    }
    if(currentVideoModeValue() === 'veo_remix'){
      if(!isApimartTaskExtensionModel()) return reject('任务续写仅支持 VEO3.1 Fast / Quality、Pixverse v6 或 Gemini Omni Flash');
      if(!String($('#videoSourceTaskId')?.value || '').trim()) return reject('请填写已完成的原任务 ID');
      if(refVideoMode || videoRefImages.length || activeAudioFiles.length) return reject('任务续写使用原任务 ID，不能同时上传参考图片、视频或音频');
    }
  }
  if(currentVideoModeValue() === 'video_edit' && !refVideoMode) return reject('已选择“上传视频编辑”，请先上传主任务视频或填写公开视频 URL');
  if(platform === 'flow2api' && refVideoMode && !flow2VideoModelSupportsUploadedVideo()) {
    return reject('本地 Flow2API 上传视频编辑仅支持 Omni Flash，请切换模型后重试');
  }
  if(platform === 'flow2api' && activeAudioFiles.length) return reject('本地 Flow2API 当前不支持参考音频上传，请切换到 APIMart 的多模态视频模型');
  const multiVideoReference = videoMultiReferenceEnabled() && videoFilesData.length > 1;
  if(multiVideoReference && videoFilesData.length > Number(apimartRule?.maxVideoCount || 1)) return reject(`${apimartRule?.label || '当前模型'} 最多支持 ${apimartRule?.maxVideoCount || 1} 个参考视频，当前为 ${videoFilesData.length} 个。`);
  const platformCfg = loadClientConfig(platform) || {};
  const effectiveVideoMode = multiFirstFrame ? 'first_frame' : (activeAudioFiles.length && selectedVideoMode === 'auto' && (apimartRule?.audioRequiresReference || apimartRule?.audioRequiresImage) ? 'multi_reference' : selectedVideoMode);
  const seedance25AutomaticDuration = seedance25UsesAutomaticDuration();
  const body = { video_platform:platform, api_endpoint:platform === 'flow2api' ? (platformCfg.api_endpoint || 'http://127.0.0.1:38000') : 'https://api.apimart.ai', api_key:apiKey, video_model:$('#videoModel')?.value || '', video_mode:effectiveVideoMode, video_reference_type:currentVideoReferenceType(), multi_video_reference:multiVideoReference, multi_first_frame:multiFirstFrame, seed:$('#videoSeed')?.value?.trim() || '', copies:Number($('#videoRepeatCount')?.value || 1), retry_times:Number($('#videoRetryTimes')?.value || 0), prompts:$('#videoPrompt').value, prompt_multiline_tasks: $('#videoPromptMultilineTasks') ? $('#videoPromptMultilineTasks').checked : false, resolution:$('#videoResolution').value, aspect_ratio:seedance25RequiresAdaptiveAspect() ? 'adaptive' : $('#videoAspect').value, video_url:multiFirstFrame ? '' : $('#videoUrlInput').value.trim(), video_files:multiFirstFrame ? [] : videoFilesData, audio_files:activeAudioFiles, ref_images:videoRefImages, document_file:wan3DocumentFile, link_url:wan3LinkUrl, auto_duration:multiFirstFrame ? false : wan3UsesAutomaticDuration(), character_orientation:$('#videoCharacterOrientation')?.value || 'image', source_task_id:$('#videoSourceTaskId')?.value?.trim() || '', audio_setting:$('#videoSourceAudioSetting')?.value || 'auto' };
  if(platform === 'apimart' && apimartRule?.supportsGeneratedAudio === true && !seedance25){
    body.generate_audio = apimartRule.forceGeneratedAudio === true || $('#videoGenerateAudio')?.checked === true;
  }
  if(seedance25){
    if(seedance25DraftEnabled()) { body.draft = true; body.resolution = '480p'; }
    body.generate_audio = $('#seedance25GenerateAudio')?.checked !== false;
    if(body.video_model !== 'apimart-zoe') body.watermark = $('#seedance25Watermark')?.checked === true;
    body.return_last_frame = $('#seedance25ReturnLastFrame')?.checked === true;
    body.output_format = $('#seedance25OutputFormat')?.value || 'mp4';
  }
  if(platform === 'apimart' && isSkyReelsVideoModel() && refVideoMode && currentVideoReferenceType() === 'extend' && videoRefImages.length) return reject('SkyReels 视频扩展不能与参考图同时使用。');
  if(platform === 'apimart' && isSkyReelsVideoModel() && refVideoMode && ['first_frame','first_last_frame'].includes(currentVideoModeValue())) return reject('SkyReels 首帧 / 首尾帧生成不能与参考视频同时使用。');
  const apimartDurationWithVideo = apimartVideoUsesRequestedDurationWithReference(apimartRule);
  const durationValue = selectedVideoDuration();
  const veoTaskExtension = currentVideoModeValue() === 'veo_remix' && isVeoTaskExtensionModel();
  const shouldSendDuration = platform === 'apimart'
    ? !veoTaskExtension && apimartRule?.supportsDuration !== false && (!refVideoMode || apimartDurationWithVideo)
    : !refVideoMode;
  if(shouldSendDuration && seedance25AutomaticDuration) body.duration = -1;
  else if(shouldSendDuration && Number.isFinite(durationValue)) body.duration = durationValue;
  const button = $('#startVideoBtn');
  if(!opts.fromAgent && button){ button.disabled = true; button.textContent = '批量提交中...'; }
  try{
    const r = await api('/api/video_batch_submit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!opts.fromAgent) toast(`${platform === 'flow2api' ? 'Flow2API' : 'APIMart'} 视频任务已提交：成功 ${r.success || 0} / ${r.count || 0}`);
    await loadVideoTasks();
    setTimeout(loadVideoTasks, 800);
    setTimeout(loadVideoTasks, 2500);
    return r;
  }catch(e){
    if(opts.fromAgent) throw e;
    alert(e.message || '视频任务提交失败');
    return null;
  }finally{
    if(!opts.fromAgent && button){ button.disabled=false; button.textContent='开始生成视频'; }
    syncVideoApiKeyFromHome();
  }
}
async function resumePendingVideoTasks(rows = []){
  const hasResumable = rows.some(v => String(v.platform || '').toLowerCase() === 'apimart'
    && VIDEO_RESUME_ACTIVE_STATUSES.has(String(v.status || ''))
    && String(v.task_id || v.remote_task_id || '').trim());
  const apiKey = getHomeApiKey();
  const now = Date.now();
  if(!hasResumable || !apiKey || videoResumePendingInFlight || now - videoResumePendingLastAt < 15000) return;
  videoResumePendingInFlight = true;
  videoResumePendingLastAt = now;
  try{
    const ret = await api('/api/video_resume_pending', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({api_key:apiKey})
    });
    if(Number(ret.resumed || 0) > 0) setTimeout(loadVideoTasks, 1400);
  }catch(e){
    console.warn('恢复视频任务查询失败：', e);
  }finally{
    videoResumePendingInFlight = false;
  }
}
async function loadVideoTasks(){
  try{
    const manageActive = $('#page-video-manage')?.classList.contains('active');
    const params = new URLSearchParams({limit:manageActive ? '5000' : '240'});
    if(isVideoAllOwnersScope()) params.set('all_owners', '1');
    const r = await api('/api/video_tasks?' + params.toString());
    const rows = r.rows || [];
    if(isVideoRealtimeMode()) updateRightPanelStats(r.video_stats || {total:rows.length, done:rows.filter(v=>v.status==='已完成').length, fail:rows.filter(v=>v.status==='失败').length, running:rows.filter(v=>['等待中','提交中','提交生成中','生成中','查询中','下载中'].includes(v.status)).length}, true);
    const sig = stableSig([r.scope || '', rows.map(v=>[v.id,v.status,v.progress,v.progress_text,v.url,v.stream_url,v.download_url,v.remote_url,v.error_message,v.video_cache_ready,v.updated_at])]);
    const dataChanged = sig !== lastVideoTasksSignature;
    if(dataChanged && $('#page-video-manage')?.classList.contains('active')){
      videoManageVisibleCount = Math.min(Math.max(160, videoManageVisibleCount || 160), rows.length || 160);
      const root = videoManageScrollRoot || $('#page-video-manage');
      if(root && root !== window && root.scrollTop > 0 && videoManageVisibleCount <= 160) root.scrollTop = 0;
      lastVideoManageSignature = '';
    }
    videoTasksCache = rows;
    void resumePendingVideoTasks(rows);
    if(dataChanged){
      lastVideoTasksSignature = sig;
      renderVideoLibrary();
    }
  }catch(e){ console.warn(e); }
}
function videoTaskById(id){ return videoTasksCache.find(v=>v.id===id) || null; }
function absoluteAppUrl(u){
  if(!u) return '';
  const s=String(u);
  if(/^https?:\/\//i.test(s) || /^data:/i.test(s) || /^blob:/i.test(s)) return s;
  const path=s.startsWith('/')?s:'/'+s;
  return location.origin + path;
}
function publicCopyUrl(u){ return absoluteAppUrl(withPublicAccess(u || '')); }
function videoPlayableUrl(meta = {}){
  return meta.stream_url || meta.url || meta.download_url || meta.remote_url || '';
}
function videoPreviewStreamUrl(raw){
  if(!raw) return '';
  let u = withPublicAccess(raw);
  try{
    const parsed = new URL(u, location.origin);
    if(parsed.pathname === '/video-file' && !parsed.searchParams.has('preview')){
      parsed.searchParams.set('preview', '1');
      u = parsed.pathname + parsed.search + parsed.hash;
    }
  }catch{}
  return u;
}
async function openVideoPictureInPicture(meta = {}){
  const url = videoPlayableUrl(meta);
  if(!url){ toast('该视频还没有可预览的视频链接'); showVideoPreview(meta); return; }
  let player = document.getElementById('videoPipPlayer');
  if(!player){
    player = document.createElement('video');
    player.id = 'videoPipPlayer';
    player.controls = true;
    player.playsInline = true;
    player.preload = 'metadata';
    player.style.position = 'fixed';
    player.style.left = '-99999px';
    player.style.width = '320px';
    player.style.height = '180px';
    document.body.appendChild(player);
  }
  try{
    if(document.pictureInPictureElement) await document.exitPictureInPicture().catch(()=>{});
    player.pause?.();
    player.src = videoPreviewStreamUrl(url);
    await player.play().catch(()=>{});
    if(player.requestPictureInPicture){ await player.requestPictureInPicture(); toast('已打开画中画预览'); }
    else { window.open(videoPreviewStreamUrl(url), '_blank'); toast('当前环境不支持画中画，已打开视频链接'); }
  }catch(e){
    console.warn(e);
    window.open(videoPreviewStreamUrl(url), '_blank');
    toast('画中画打开失败，已尝试打开视频链接');
  }
}

function showVideoPreview(meta = {}){
  currentVideoPreviewMeta = meta || {};
  const assetMode = !!meta.assetPreview;
  $('#videoPreviewModal')?.classList.toggle('asset-file-preview', assetMode);
  const url = videoPlayableUrl(meta);
  const player = $('#videoPreviewPlayer');
  const err = $('#videoPlayerError');
  if(err) err.classList.add('hidden');
  if(player){
    player.pause?.();
    player.removeAttribute('src');
    player.load?.();
    if(url){
      player.src = videoPreviewStreamUrl(url);
      player.onerror = ()=>{ $('#videoPlayerError')?.classList.remove('hidden'); };
      player.onloadedmetadata = ()=>{
        $('#videoPlayerError')?.classList.add('hidden');
        if(assetMode && $('#videoPreviewDuration')){
          const dimensions = player.videoWidth && player.videoHeight ? `${player.videoWidth} × ${player.videoHeight} px` : '';
          const duration = Number.isFinite(player.duration) && player.duration > 0 ? `${player.duration.toFixed(player.duration >= 10 ? 1 : 2)} 秒` : '';
          $('#videoPreviewDuration').textContent = [dimensions, duration].filter(Boolean).join(' · ') || '-';
        }
      };
      setTimeout(()=>player.play?.().catch(()=>{}), 60);
    }
  }
  $('#videoPreviewInfo')?.classList.toggle('asset-file-mode', assetMode);
  if(assetMode){
    setPreviewLabel('videoPreviewInfoTitle', '文件信息');
    setPreviewLabel('videoPreviewStatusLabel', '文件名');
    setPreviewLabel('videoPreviewModelLabel', '文件类型');
    setPreviewLabel('videoPreviewSizeLabel', '文件大小');
    setPreviewLabel('videoPreviewDurationLabel', '视频信息');
    setPreviewLabel('videoPreviewProgressLabel', '所在分类');
    setPreviewLabel('videoPreviewTaskIdLabel', '所有者 / 权限');
    setPreviewLabel('videoPreviewTimeLabel', '上传时间');
    setPreviewLabel('videoPreviewPromptLabel', '文件位置');
    if($('#videoPreviewStatus')) $('#videoPreviewStatus').textContent = meta.filename || meta.name || meta.original_name || '未命名素材';
    if($('#videoPreviewModel')) $('#videoPreviewModel').textContent = meta.fileTypeLabel || [meta.fileType || meta.type || '视频', meta.mimeType || meta.mime_type].filter(Boolean).join(' · ');
    if($('#videoPreviewSize')) $('#videoPreviewSize').textContent = meta.fileSizeLabel || assetFormatSize(meta.size_bytes || meta.sizeBytes || meta.fileSize || 0);
    if($('#videoPreviewDuration')) $('#videoPreviewDuration').textContent = meta.videoDetails || '读取中…';
    if($('#videoPreviewProgress')) $('#videoPreviewProgress').textContent = meta.groupPath || meta.groupName || '-';
    if($('#videoPreviewTaskId')) $('#videoPreviewTaskId').textContent = meta.accessLabel || meta.ownerName || '-';
    if($('#videoPreviewTime')) $('#videoPreviewTime').textContent = formatBeijingTime(meta.created_at || meta.updated_at || '') || '-';
    if($('#videoPreviewPrompt')) $('#videoPreviewPrompt').textContent = previewAssetLocation(meta);
    if($('#copyVideoPromptBtn')) $('#copyVideoPromptBtn').textContent = '复制文件路径';
    if($('#copyVideoUrlBtn')) $('#copyVideoUrlBtn').textContent = '复制资产链接';
    if($('#openVideoUrlBtn')) $('#openVideoUrlBtn').textContent = '复制资产';
  }else{
    setPreviewLabel('videoPreviewInfoTitle', '视频生成信息');
    setPreviewLabel('videoPreviewStatusLabel', '状态');
    setPreviewLabel('videoPreviewModelLabel', '模型');
    setPreviewLabel('videoPreviewSizeLabel', '分辨率 / 比例');
    setPreviewLabel('videoPreviewDurationLabel', '时长');
    setPreviewLabel('videoPreviewProgressLabel', '进度');
    setPreviewLabel('videoPreviewTaskIdLabel', '任务ID');
    setPreviewLabel('videoPreviewTimeLabel', '创建时间');
    setPreviewLabel('videoPreviewPromptLabel', '提示词');
    if($('#videoPreviewStatus')) $('#videoPreviewStatus').textContent = [meta.status || '-', meta.progress_text || ''].filter(Boolean).join(' · ');
    if($('#videoPreviewModel')) $('#videoPreviewModel').textContent = `${meta.platform === 'flow2api' ? '本地 Flow2API' : 'APIMart'} · ${meta.model || 'Omni-Flash-Ext'}`;
    if($('#videoPreviewSize')) $('#videoPreviewSize').textContent = [meta.resolution, meta.aspect_ratio].filter(Boolean).join(' / ') || '-';
    if($('#videoPreviewDuration')) $('#videoPreviewDuration').textContent = meta.duration ? `${meta.duration} 秒` : (meta.video_url ? '参考视频模式：不传时长' : '-');
    if($('#videoPreviewProgress')) $('#videoPreviewProgress').textContent = typeof meta.progress !== 'undefined' ? `${meta.progress}%` : '-';
    if($('#videoPreviewTaskId')) $('#videoPreviewTaskId').textContent = meta.task_id || meta.remote_task_id || meta.remoteTaskId || meta.id || '-';
    if($('#videoPreviewTime')) $('#videoPreviewTime').textContent = formatBeijingTime(meta.created_at || meta.updated_at || '');
    if($('#videoPreviewPrompt')) $('#videoPreviewPrompt').textContent = meta.prompt || '该视频没有记录提示词';
    if($('#copyVideoPromptBtn')) $('#copyVideoPromptBtn').textContent = '复制提示词';
    if($('#copyVideoUrlBtn')) $('#copyVideoUrlBtn').textContent = '复制视频链接';
    if($('#openVideoUrlBtn')) $('#openVideoUrlBtn').textContent = '打开视频';
  }
  $('#videoPreviewModal')?.classList.add('active');
}
function closeVideoPreview(){ const p=$('#videoPreviewPlayer'); if(p){p.pause?.(); p.removeAttribute('src'); p.load?.();} $('#videoPreviewModal')?.classList.remove('active', 'asset-file-preview'); }
const seedanceFinalSubmissions = new Set();
function canFinalizeSeedanceDraft(row = {}){
  return row.status === '已完成' && Boolean(row.task_id)
    && ['seedance-2.5','doubao-seedance-2.5','apimart-zoe'].includes(String(row.model || '').toLowerCase())
    && (row.draft === true || row.submission_payload?.draft === true);
}
async function finalizeSeedanceDraft(row, button){
  if(!canFinalizeSeedanceDraft(row) || seedanceFinalSubmissions.has(row.id)) return;
  const apiKey = videoPlatformApiKey('apimart');
  if(!apiKey) return toast('请先填写 APIMart API Key');
  const zoe = String(row.model || '').toLowerCase() === 'apimart-zoe';
  const validity = zoe ? '24 小时' : '7 天';
  if(!confirm('将此样片生成 1080p 正式片，会单独计费。样片须在创建后 ' + validity + '内，且属于当前 API Key 的账户。是否继续？')) return;
  seedanceFinalSubmissions.add(row.id);
  if(button) button.disabled = true;
  try{
    const body = {
      video_model:zoe ? 'apimart-zoe' : 'doubao-seedance-2.5', api_key:apiKey,
      draft_task_id:row.task_id, resolution:'1080p', copies:1, retry_times:0,
      ...(zoe ? {} : {output_format:row.submission_payload?.output_format || 'mp4'})
    };
    const result = await api('/api/video_batch_submit', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
    if(!result.success) throw new Error(result.errors?.[0] || '正式片提交失败，请查看任务日志');
    const failure = result.rows?.find(item=>String(item.status || '').includes('失败'));
    if(failure) throw new Error(failure.error_message || '正式片提交失败');
    toast('1080p 正式片已提交');
    await loadVideoTasks();
  }catch(error){ toast(error.message || '正式片提交失败'); }
  finally{ seedanceFinalSubmissions.delete(row.id); if(button) button.disabled = false; }
}
function renderVideoCard(v, opts = {}){
  const selectable = !!opts.selectable;
  const compact = !!opts.compact;
  const selected = selectable && videoSelectedIds.has(v.id);
  const playable = videoPlayableUrl(v);
  const previewTitle = selectable ? '左键点击视频预览；Shift + 鼠标右键选择视频；左右键同时点击显示生成信息' : '左键点击视频预览；左右键同时点击显示生成信息';
  const progress = Math.max(0, Math.min(100, Number(v.progress || 0)));
  const progressText = v.progress_text || (v.status === '已完成' ? '已完成' : '');
  const failed = String(v.status || '').includes('失败');
  const mascotState = failed ? 'warning' : (String(v.status || '') === '已完成' ? 'success' : 'upload');
  const mascotClass = playable ? '' : 'video-mascot-card';
  return `<div class="video-card ${selected?'selected':''} ${compact?'compact':''} ${mascotClass}" data-video-id="${escapeHtml(v.id)}" data-mascot-state="${mascotState}" title="${previewTitle}">
    ${selectable ? `<div class="video-select-badge">${selected?'✓ 已选择':'Shift + 右键选择'}</div>` : ''}
    <div class="video-click-zone" data-video-act="preview" data-video-id="${escapeHtml(v.id)}" title="${previewTitle}">
      ${playable ? `<div class="video-first-frame" data-video-id="${escapeHtml(v.id)}" data-cache-ready="${v.video_cache_ready ? '1' : '0'}" data-src="${escapeHtml(playable)}"><div class="video-lazy-icon">▶</div><small>懒加载第一帧</small></div>` : `<div class="video-pending ${failed?'failed':''}"><strong>${escapeHtml(v.status || '生成中')}</strong><span>${failed ? '!' : `${progress}%`}</span><small>${escapeHtml(failed ? '任务失败，点击查看生成信息' : (progressText || '左右键同时点击查看生成信息'))}</small></div>`}
    </div>
    <div class="video-meta"><b>${escapeHtml(v.status || '')}</b><span>${escapeHtml(v.platform === 'flow2api' ? '本地 Flow2API' : 'APIMart')} · ${escapeHtml(v.mode||'')} · ${escapeHtml(v.resolution||'')} · ${escapeHtml(v.aspect_ratio||'')}</span></div>
    <div class="video-progress-wrap"><div class="video-progress-head"><span>${escapeHtml(progressText || '等待进度')}</span><b>${progress}%</b></div><div class="video-progress-bar"><i style="width:${progress}%"></i></div></div>
    <div class="video-prompt" title="${escapeHtml(v.prompt||'')}">${escapeHtml(v.prompt||'')}</div>
    <div class="actions no-margin">
      ${canFinalizeSeedanceDraft(v)?`<button type="button" class="secondary" data-video-act="finalize-draft" data-video-id="${escapeHtml(v.id)}" ${seedanceFinalSubmissions.has(v.id)?'disabled':''}>生成 1080p 正式片</button>`:''}
      ${(v.remote_url||v.url||v.stream_url)?`<button type="button" class="secondary" data-video-act="copyvideo" data-video-id="${escapeHtml(v.id)}">复制视频</button>`:''}
      ${v.download_url?`<button type="button" class="secondary" data-video-act="download" data-video-id="${escapeHtml(v.id)}">下载</button>`:''}
      ${(v.remote_url||v.url)?`<button type="button" class="secondary" data-video-act="copy" data-video-id="${escapeHtml(v.id)}" title="复制可直接打开的完整视频链接">复制链接</button>`:''}
    </div>
    ${v.error_message?`<div class="warning">${escapeHtml(v.error_message)}</div>`:''}
  </div>`;
}

function videoBatchKey(v = {}){
  if(v.video_batch_id) return String(v.video_batch_id);
  const day = formatBeijingTime(v.created_at || '').slice(0, 10) || 'unknown';
  const minute = formatBeijingTime(v.created_at || '').slice(11, 16).replace(':', '') || '0000';
  return `legacy_${day}_${minute}`;
}
function videoBatchTitle(rows = [], key = ''){
  const first = rows[0] || {};
  return first.video_batch_name || first.batch_name || (key.startsWith('legacy_') ? `视频批次 ${formatBeijingTime(first.created_at || '').slice(0, 16)}` : key);
}
function groupVideosByBatch(rows = []){
  const map = new Map();
  rows.forEach(v=>{
    const key = videoBatchKey(v);
    if(!map.has(key)) map.set(key, []);
    map.get(key).push(v);
  });
  return [...map.entries()].map(([key, rows])=>{
    rows.sort((a,b)=>String(b.created_at || '').localeCompare(String(a.created_at || '')));
    const done = rows.filter(v=>String(v.status || '') === '已完成').length;
    const fail = rows.filter(v=>String(v.status || '').includes('失败')).length;
    const progress = rows.length ? Math.round(rows.reduce((s,v)=>s+Number(v.progress || 0),0)/rows.length) : 0;
    return { key, title:videoBatchTitle(rows,key), rows, done, fail, progress, created_at:rows[0]?.created_at || '' };
  }).sort((a,b)=>String(b.created_at || '').localeCompare(String(a.created_at || '')));
}
function videoBatchSelectionState(rows = []){
  const ids = rows.map(v=>v.id).filter(Boolean);
  const selected = ids.filter(id=>videoSelectedIds.has(id)).length;
  return { total:ids.length, selected, all:ids.length > 0 && selected === ids.length };
}
function toggleVideoBatchSelection(key){
  const rows = groupVideosByBatch(videoTasksCache).find(g=>g.key === key)?.rows || [];
  const state = videoBatchSelectionState(rows);
  rows.forEach(v=>{ if(!v.id) return; state.all ? videoSelectedIds.delete(v.id) : videoSelectedIds.add(v.id); });
  lastVideoManageSignature = '';
  renderVideoLibrary();
}
function videoBatchHeadHtml(g){
  const state = videoBatchSelectionState(g.rows);
  return `<div class="video-day-head"><div><strong>${escapeHtml(g.title)}</strong><small>${escapeHtml(formatBeijingTime(g.created_at || ''))}</small></div><div class="video-batch-head-actions"><span>${g.rows.length} 个视频 · 已完成 ${g.done}${g.fail ? ` · 失败 ${g.fail}` : ''}</span><button type="button" class="video-batch-select ${state.all?'active':''}" data-video-batch-select="${escapeHtml(g.key)}">${state.all?'已全选':'选择本批'}${state.selected ? ` · ${state.selected}/${state.total}` : ''}</button></div></div>`;
}
function renderVideoRecentBatches(batches = []){
  const box = $('#videoRecentBatchPanel');
  if(!box) return;
  const top = batches.slice(0,6);
  box.innerHTML = top.map(b=>`<div class="mini-batch video-mini-batch" data-video-batch="${escapeHtml(b.key)}"><strong>${escapeHtml(b.title)}</strong><div class="progress"><div class="bar" style="width:${b.progress}%"></div></div><small>${b.done}/${b.rows.length} 已完成${b.fail ? ` · ${b.fail} 失败` : ''}</small></div>`).join('') || '<span class="hint">暂无视频批次</span>';
}

let videoFirstFrameObserver = null;
let videoHotCacheObserver = null;
let videoHotCacheObserverRoot = null;
const videoHotCacheQueuedIds = new Set();
const videoHotCacheRequestedIds = new Set();
let videoHotCacheFlushTimer = 0;
let videoHotCacheRefreshTimer = 0;
const videoFirstFrameQueue = [];
const videoFirstFrameQueued = new Set();
const videoFirstFrameCache = new Map();
const videoFirstFrameActiveJobs = new Map();
let videoFirstFrameActive = 0;
let videoFirstFramePumpTimer = 0;
let videoFirstFrameRefreshRaf = 0;
let videoFirstFrameScrollBound = false;
let videoFirstFrameScrollTimer = 0;
let videoFirstFramePendingRoot = null;
const VIDEO_FIRST_FRAME_MAX_ACTIVE = 1;
const VIDEO_FIRST_FRAME_DELAY_MS = 80;
const VIDEO_FIRST_FRAME_TIMEOUT_MS = 8000;
const VIDEO_FIRST_FRAME_CACHE_LIMIT = 64;
const VIDEO_FIRST_FRAME_VISIBLE_MARGIN = 18;
function videoFirstFrameUrl(raw){
  if(!raw) return '';
  let u = withPublicAccess(raw);
  if(/^data:|^blob:/i.test(u)) return u;
  try{
    const parsed = new URL(u, location.origin);
    if(parsed.pathname === '/video-file' && !parsed.searchParams.has('preview')){
      parsed.searchParams.set('preview', '1');
      u = parsed.pathname + parsed.search + parsed.hash;
    }
  }catch{}
  if(/#t=/.test(u)) return u;
  return u + (u.includes('#') ? '' : '#t=0.1');
}
function isVideoFirstFrameNearViewport(el, margin = VIDEO_FIRST_FRAME_VISIBLE_MARGIN){
  if(!el || !el.isConnected) return false;
  const rect = el.getBoundingClientRect();
  if(rect.width < 1 || rect.height < 1) return false;
  let clipTop = -margin;
  let clipLeft = -margin;
  let clipRight = window.innerWidth + margin;
  let clipBottom = window.innerHeight + margin;
  for(let parent = el.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement){
    const style = window.getComputedStyle(parent);
    const overflow = `${style.overflow || ''} ${style.overflowX || ''} ${style.overflowY || ''}`;
    if(!/(auto|scroll|hidden|clip)/.test(overflow)) continue;
    const pr = parent.getBoundingClientRect();
    clipTop = Math.max(clipTop, pr.top - margin);
    clipLeft = Math.max(clipLeft, pr.left - margin);
    clipRight = Math.min(clipRight, pr.right + margin);
    clipBottom = Math.min(clipBottom, pr.bottom + margin);
  }
  return rect.bottom >= clipTop && rect.top <= clipBottom && rect.right >= clipLeft && rect.left <= clipRight;
}
function videoFirstFrameDistance(el){
  const rect = el.getBoundingClientRect();
  const y = Math.max(0, Math.min(window.innerHeight, rect.top + rect.height / 2));
  return Math.abs(y - window.innerHeight / 2);
}
function dropQueuedVideoFirstFrame(el, clearState = true){
  if(!el) return;
  videoFirstFrameQueued.delete(el);
  for(let i = videoFirstFrameQueue.length - 1; i >= 0; i--){
    if(videoFirstFrameQueue[i] === el) videoFirstFrameQueue.splice(i, 1);
  }
  if(clearState) el.classList?.remove('queued');
}
function pruneVideoFirstFrameQueue(){
  for(let i = videoFirstFrameQueue.length - 1; i >= 0; i--){
    const el = videoFirstFrameQueue[i];
    if(!el || !el.isConnected || el.classList.contains('loaded') || el.classList.contains('load-error') || !isVideoFirstFrameNearViewport(el)){
      if(el) el.classList.remove('queued','loading');
      videoFirstFrameQueued.delete(el);
      videoFirstFrameQueue.splice(i, 1);
    }
  }
  videoFirstFrameQueue.sort((a, b)=>videoFirstFrameDistance(a) - videoFirstFrameDistance(b));
}
function abortOffscreenVideoFirstFrameJobs(){
  videoFirstFrameActiveJobs.forEach((job, el)=>{
    if(!el || !el.isConnected || el.classList.contains('loaded') || !isVideoFirstFrameNearViewport(el)){
      try { job.abort(); } catch {}
      el?.classList?.remove('loading','queued');
    }
  });
}
function rememberVideoFirstFrame(src, dataUrl){
  if(!src || !dataUrl) return;
  if(videoFirstFrameCache.has(src)) videoFirstFrameCache.delete(src);
  videoFirstFrameCache.set(src, dataUrl);
  while(videoFirstFrameCache.size > VIDEO_FIRST_FRAME_CACHE_LIMIT){
    videoFirstFrameCache.delete(videoFirstFrameCache.keys().next().value);
  }
}
function renderVideoFirstFrameImage(el, dataUrl){
  if(!el || !el.isConnected || !dataUrl) return;
  const img = document.createElement('img');
  img.className = 'video-first-frame-media video-first-frame-img';
  img.decoding = 'async';
  img.loading = 'lazy';
  img.alt = '';
  img.src = dataUrl;
  el.innerHTML = '';
  el.appendChild(img);
  el.classList.remove('loading','queued','load-error');
  el.classList.add('loaded');
  try { videoFirstFrameObserver?.unobserve(el); } catch {}
}
function renderVideoFirstFrameFallback(el){
  if(!el || !el.isConnected || el.classList.contains('loaded')) return;
  el.classList.remove('loading','queued');
  el.classList.add('load-error');
  el.innerHTML = '<div class="video-lazy-icon">▶</div><small>点击预览视频</small>';
  try { videoFirstFrameObserver?.unobserve(el); } catch {}
}
function captureVideoFirstFrame(src, signal){
  return new Promise(resolve=>{
    const v = document.createElement('video');
    let done = false;
    const finish = (dataUrl='')=>{
      if(done) return;
      done = true;
      clearTimeout(timer);
      try { v.pause(); } catch {}
      try { v.removeAttribute('src'); v.load(); } catch {}
      resolve(dataUrl || '');
    };
    if(signal?.aborted){ finish(''); return; }
    signal?.addEventListener('abort', ()=>finish(''), { once:true });
    const capture = ()=>{
      if(done) return;
      if(signal?.aborted) return finish('');
      const w = Number(v.videoWidth || 0);
      const h = Number(v.videoHeight || 0);
      if(!w || !h) return;
      try{
        const scale = Math.min(1, 420 / w);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d', { alpha:false });
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL('image/jpeg', 0.72));
      }catch{
        finish('');
      }
    };
    const timer = setTimeout(()=>finish(''), VIDEO_FIRST_FRAME_TIMEOUT_MS);
    v.muted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.controls = false;
    v.disablePictureInPicture = true;
    v.addEventListener('loadedmetadata', ()=>{
      try{
        const duration = Number(v.duration || 0);
        const t = Number.isFinite(duration) && duration > 0.2 ? 0.1 : 0;
        if(Math.abs(Number(v.currentTime || 0) - t) > 0.02) v.currentTime = t;
        else setTimeout(capture, 40);
      }catch{
        setTimeout(capture, 40);
      }
    }, { once:true });
    v.addEventListener('loadeddata', ()=>setTimeout(capture, 50), { once:true });
    v.addEventListener('seeked', ()=>setTimeout(capture, 20), { once:true });
    v.addEventListener('canplay', ()=>setTimeout(capture, 80), { once:true });
    v.addEventListener('error', ()=>finish(''), { once:true });
    v.src = src;
    try { v.load(); } catch {}
  });
}
function pumpVideoFirstFrameQueue(){
  videoFirstFramePumpTimer = 0;
  if(document.hidden){
    scheduleVideoFirstFramePump(500);
    return;
  }
  pruneVideoFirstFrameQueue();
  abortOffscreenVideoFirstFrameJobs();
  while(videoFirstFrameActive < VIDEO_FIRST_FRAME_MAX_ACTIVE && videoFirstFrameQueue.length){
    const el = videoFirstFrameQueue.shift();
    videoFirstFrameQueued.delete(el);
    if(!el || !el.isConnected || el.classList.contains('loaded')) continue;
    if(!isVideoFirstFrameNearViewport(el)){
      el.classList.remove('queued','loading');
      continue;
    }
    const src = videoFirstFrameUrl(el.dataset.src || '');
    if(videoFirstFrameCache.has(src)){
      renderVideoFirstFrameImage(el, videoFirstFrameCache.get(src));
      continue;
    }
    videoFirstFrameActive++;
    el.classList.add('loading');
    const controller = new AbortController();
    videoFirstFrameActiveJobs.set(el, controller);
    const run = async()=>{
      try{
        if(!el.isConnected || !isVideoFirstFrameNearViewport(el)) return;
        const dataUrl = await captureVideoFirstFrame(src, controller.signal);
        if(controller.signal.aborted || !el.isConnected || !isVideoFirstFrameNearViewport(el)){
          el.classList.remove('loading','queued');
          return;
        }
        if(dataUrl){
          rememberVideoFirstFrame(src, dataUrl);
          renderVideoFirstFrameImage(el, dataUrl);
        } else {
          renderVideoFirstFrameFallback(el);
        }
      }finally{
        videoFirstFrameActiveJobs.delete(el);
        videoFirstFrameActive = Math.max(0, videoFirstFrameActive - 1);
        scheduleVideoFirstFramePump(VIDEO_FIRST_FRAME_DELAY_MS);
      }
    };
    if(window.requestIdleCallback) window.requestIdleCallback(run, { timeout:350 });
    else setTimeout(run, 20);
    break;
  }
}
function scheduleVideoFirstFramePump(delay = VIDEO_FIRST_FRAME_DELAY_MS){
  if(videoFirstFramePumpTimer) return;
  videoFirstFramePumpTimer = setTimeout(pumpVideoFirstFrameQueue, delay);
}
function enqueueVideoFirstFrame(el){
  if(!el || !el.isConnected || el.classList.contains('loaded') || el.classList.contains('load-error') || videoFirstFrameQueued.has(el)) return;
  const src = videoFirstFrameUrl(el.dataset.src || '');
  if(!src) return;
  if(videoFirstFrameCache.has(src)){
    renderVideoFirstFrameImage(el, videoFirstFrameCache.get(src));
    return;
  }
  if(!isVideoFirstFrameNearViewport(el)) return;
  el.classList.add('queued');
  videoFirstFrameQueued.add(el);
  videoFirstFrameQueue.push(el);
  pruneVideoFirstFrameQueue();
  scheduleVideoFirstFramePump(VIDEO_FIRST_FRAME_DELAY_MS);
}
function cleanupVideoFirstFrameRoot(root){
  root?.querySelectorAll?.('.video-first-frame.video-first-observed').forEach(el=>{
    try { videoFirstFrameObserver?.unobserve(el); } catch {}
    videoFirstFrameQueued.delete(el);
  });
  root?.querySelectorAll?.('.video-first-frame.video-cache-observed').forEach(el=>{
    try { videoHotCacheObserver?.unobserve(el); } catch {}
  });
  for(let i = videoFirstFrameQueue.length - 1; i >= 0; i--){
    const el = videoFirstFrameQueue[i];
    if(!el || !el.isConnected || root?.contains?.(el)) {
      videoFirstFrameQueued.delete(el);
      videoFirstFrameQueue.splice(i, 1);
    }
  }
  videoFirstFrameActiveJobs.forEach((job, el)=>{
    if(!el || !el.isConnected || root?.contains?.(el)){
      try { job.abort(); } catch {}
      el?.classList?.remove('loading','queued');
    }
  });
}
function videoFirstFrameCandidates(root=document){
  if(root?.matches?.('.video-first-frame[data-src]')) return [root];
  return Array.from(root?.querySelectorAll?.('.video-first-frame[data-src]:not(.loaded):not(.load-error)') || []);
}
function refreshVisibleVideoFirstFrames(root=document){
  if(document.hidden) return;
  abortOffscreenVideoFirstFrameJobs();
  pruneVideoFirstFrameQueue();
  const visible = videoFirstFrameCandidates(root)
    .filter(el=>el.isConnected && !el.classList.contains('loading') && isVideoFirstFrameNearViewport(el))
    .sort((a, b)=>videoFirstFrameDistance(a) - videoFirstFrameDistance(b));
  visible.forEach(el=>enqueueVideoFirstFrame(el));
  pruneVideoFirstFrameQueue();
  scheduleVideoFirstFramePump(0);
}
function scheduleVisibleVideoFirstFrameRefresh(root=document){
  if(!videoFirstFramePendingRoot || root === document){
    videoFirstFramePendingRoot = root || document;
  }else if(root?.contains?.(videoFirstFramePendingRoot)){
    videoFirstFramePendingRoot = root;
  }
  if(videoFirstFrameRefreshRaf) return;
  videoFirstFrameRefreshRaf = requestAnimationFrame(()=>{
    videoFirstFrameRefreshRaf = 0;
    const pendingRoot = videoFirstFramePendingRoot || document;
    videoFirstFramePendingRoot = null;
    refreshVisibleVideoFirstFrames(pendingRoot);
  });
}
function bindVideoFirstFrameScrollRefresh(){
  if(videoFirstFrameScrollBound) return;
  videoFirstFrameScrollBound = true;
  const onMove = ()=>{
    if(videoFirstFrameScrollTimer) return;
    videoFirstFrameScrollTimer = window.setTimeout(()=>{
      videoFirstFrameScrollTimer = 0;
      scheduleVisibleVideoFirstFrameRefresh(document);
    }, 140);
  };
  window.addEventListener('scroll', onMove, { passive:true, capture:true });
  document.addEventListener('scroll', onMove, { passive:true, capture:true });
  window.addEventListener('resize', onMove, { passive:true });
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) scheduleVisibleVideoFirstFrameRefresh(document); });
}
function ensureVideoFirstFrameObserver(){
  if(videoFirstFrameObserver) return videoFirstFrameObserver;
  videoFirstFrameObserver = new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      const el = entry.target;
      if(entry.isIntersecting) scheduleVisibleVideoFirstFrameRefresh(el);
      else dropQueuedVideoFirstFrame(el);
    });
  }, { root:null, rootMargin:'0px', threshold:0.01 });
  return videoFirstFrameObserver;
}
function initLazyVideoFirstFrames(root=document){
  bindVideoFirstFrameScrollRefresh();
  const obs = ensureVideoFirstFrameObserver();
  root.querySelectorAll?.('.video-first-frame[data-src]:not(.video-first-observed):not(.loaded)').forEach(el=>{
    el.classList.add('video-first-observed');
    obs.observe(el);
  });
  scheduleVisibleVideoFirstFrameRefresh(root);
}
function loadVideoFirstFrame(el){
  scheduleVisibleVideoFirstFrameRefresh(el);
}
function flushVisibleVideoHotCache(){
  videoHotCacheFlushTimer = 0;
  const ids = Array.from(videoHotCacheQueuedIds).filter(Boolean).slice(0, 24);
  if(!ids.length) return;
  ids.forEach(id=>videoHotCacheQueuedIds.delete(id));
  const refreshVideoCacheState = ()=>{
    lastVideoTasksSignature = '';
    loadVideoTasks();
  };
  api('/api/video_cache_touch', {
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({ ids, all_owners:isVideoAllOwnersScope() })
  }).then(()=>{
    if(!videoHotCacheRefreshTimer){
      videoHotCacheRefreshTimer = window.setTimeout(()=>{
        videoHotCacheRefreshTimer = 0;
        refreshVideoCacheState();
        window.setTimeout(refreshVideoCacheState, 12000);
      }, 4200);
    }
    window.setTimeout(()=>ids.forEach(id=>videoHotCacheRequestedIds.delete(id)), 30000);
  }).catch(()=>{
    ids.forEach(id=>videoHotCacheRequestedIds.delete(id));
  });
  if(videoHotCacheQueuedIds.size && !videoHotCacheFlushTimer){
    videoHotCacheFlushTimer = window.setTimeout(flushVisibleVideoHotCache, 900);
  }
}
function enqueueVideoHotCache(id){
  if(!id || videoHotCacheQueuedIds.has(id) || videoHotCacheRequestedIds.has(id)) return;
  videoHotCacheRequestedIds.add(id);
  videoHotCacheQueuedIds.add(id);
  if(videoHotCacheFlushTimer) return;
  videoHotCacheFlushTimer = window.setTimeout(flushVisibleVideoHotCache, 420);
}
function initVisibleVideoHotCache(root=document, opts = {}){
  const observerRoot = opts.observerRoot || null;
  if(videoHotCacheObserver && videoHotCacheObserverRoot !== observerRoot){
    try { videoHotCacheObserver.disconnect(); } catch {}
    videoHotCacheObserver = null;
  }
  videoHotCacheObserverRoot = observerRoot;
  if(!videoHotCacheObserver){
    videoHotCacheObserver = new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(!entry.isIntersecting) return;
        const id = entry.target?.dataset?.videoId || '';
        enqueueVideoHotCache(id);
      });
    }, { root:observerRoot, rootMargin:'700px 0px', threshold:0.01 });
  }
  root.querySelectorAll?.('.video-first-frame[data-video-id][data-cache-ready="0"]:not(.video-cache-observed)').forEach(el=>{
    el.classList.add('video-cache-observed');
    videoHotCacheObserver.observe(el);
  });
}
function showVideoInfoById(id){
  const v = videoTaskById(id);
  if(!v) return false;
  showVideoPreview(v);
  return true;
}
function uploadVideoMetaByIndex(index){
  const f = videoFilesData[Number(index)];
  if(!f) return null;
  return { id:`upload_${index}`, status:'已上传待提交', model:'Omni-Flash-Ext', mode:'主任务参考视频', url:f.data, stream_url:f.data, filename:f.name||'uploaded-video.mp4', source_video_name:f.name||'', source_video_duration:f.duration_seconds||'', duration:f.duration_seconds||'', progress:0, prompt:$('#videoPrompt')?.value || '', created_at:'' };
}
function showUploadedVideoInfo(index){
  const meta = uploadVideoMetaByIndex(index);
  if(!meta) return false;
  showVideoPreview(meta);
  return true;
}
function openUploadedVideoPip(index){
  const meta = uploadVideoMetaByIndex(index);
  if(!meta) return false;
  openVideoPictureInPicture(meta);
  return true;
}

function bindVideoManageIncrementalScroll(){
  const root = $('#page-video-manage') || document.querySelector('.main') || window;
  if(videoManageScrollBound && videoManageScrollRoot === root) return;
  if(videoManageScrollBound && videoManageScrollRoot && videoManageScrollRoot.__laigVideoManageScrollHandler){
    videoManageScrollRoot.removeEventListener('scroll', videoManageScrollRoot.__laigVideoManageScrollHandler);
  }
  videoManageScrollBound = true;
  videoManageScrollRoot = root;
  const onScroll = ()=>{
    if(videoManageScrollTimer) return;
    videoManageScrollTimer = window.setTimeout(()=>{
      videoManageScrollTimer = 0;
    if(!$('#page-video-manage')?.classList.contains('active')) return;
    const el = root === window ? document.documentElement : root;
    const remain = el.scrollHeight - el.scrollTop - el.clientHeight;
    if(remain > 1000 || videoManageVisibleCount >= videoTasksCache.length) return;
    videoManageVisibleCount = Math.min(videoTasksCache.length, videoManageVisibleCount + 120);
    lastVideoManageSignature = '';
    renderVideoLibrary();
    }, 120);
  };
  root.__laigVideoManageScrollHandler = onScroll;
  root.addEventListener('scroll', onScroll, {passive:true});
}

function renderVideoLibrary(){
  const rightBox = $('#videoLibraryPanel');
  const manageBox = $('#videoManageGrid');
  const batches = groupVideosByBatch(videoTasksCache);
  if(!videoTasksCache.length){
    if(rightBox) rightBox.innerHTML = '<div class="hint">暂无最近视频</div>';
    if(manageBox) manageBox.innerHTML = '<div class="card">暂无视频</div>';
    renderVideoRecentBatches([]);
    return;
  }
  // 右侧视频生成库只显示最近 6 条，并且不显示选择入口。
  if(rightBox){
    const rightRows = videoTasksCache.slice(0,6);
    const rightSig = stableSig(rightRows.map(v=>[v.id,v.status,v.progress,v.progress_text,v.url,v.stream_url,v.download_url,v.remote_url,v.error_message,v.updated_at]));
    if(rightSig !== lastVideoRightSignature){ lastVideoRightSignature = rightSig; cleanupVideoFirstFrameRoot(rightBox); rightBox.innerHTML = rightRows.map(v=>renderVideoCard(v,{compact:true,selectable:false})).join(''); initLazyVideoFirstFrames(rightBox); }
  }
  const batchSig = stableSig(batches.map(b=>[b.key,b.rows.length,b.done,b.fail,b.progress,b.title]));
  if(batchSig !== lastVideoBatchSignature){ lastVideoBatchSignature = batchSig; renderVideoRecentBatches(batches); }
  // 视频管理页按视频批次分组；选择方式和图片管理保持一致：Shift + 鼠标右键选择。
  if(manageBox){
    bindVideoManageIncrementalScroll();
    const manageRows = videoTasksCache.slice(0, videoManageVisibleCount);
    const manageSig = stableSig(manageRows.map(v=>[v.id,v.video_batch_id,v.video_batch_name,v.status,v.progress,v.progress_text,v.url,v.stream_url,v.download_url,v.remote_url,v.error_message,v.created_at,v.updated_at,videoSelectedIds.has(v.id)]));
    if(manageSig !== lastVideoManageSignature){
      lastVideoManageSignature = manageSig;
      const groups = groupVideosByBatch(manageRows);
      cleanupVideoFirstFrameRoot(manageBox);
      const more = videoManageVisibleCount < videoTasksCache.length ? `<div class="image-load-more-hint">已显示 ${videoManageVisibleCount} / ${videoTasksCache.length} 个视频，继续向下滚动加载更多...</div>` : '';
      manageBox.innerHTML = groups.map(g=>`<section class="video-day-group video-batch-group" data-video-batch="${escapeHtml(g.key)}">${videoBatchHeadHtml(g)}<div class="video-batch-progress"><i style="width:${g.progress}%"></i></div><div class="video-day-grid">${g.rows.map(v=>renderVideoCard(v,{selectable:true})).join('')}</div></section>`).join('') + more;
      initLazyVideoFirstFrames(manageBox);
      manageBox.querySelectorAll('[data-video-batch-select]').forEach(btn=>btn.addEventListener('click', e=>{ e.stopPropagation(); toggleVideoBatchSelection(btn.dataset.videoBatchSelect || ''); }));
    }
  }
}
function toggleVideoSelection(id){
  if(!id) return;
  if(videoSelectedIds.has(id)) videoSelectedIds.delete(id); else videoSelectedIds.add(id);
  renderVideoLibrary();
}
function setRealtimePanelMode(mode){
  const video = mode === 'video';
  $('#imageRealtimePanel')?.classList.toggle('hidden', video);
  $('#videoRealtimePanel')?.classList.toggle('hidden', !video);
  const title = document.querySelector('.right-panel .panel-head strong');
  if(title) title.textContent = video ? '视频生成库' : '实时任务面板';
  setRightPanelStatLabels(video);
  if(video) loadVideoTasks();
  else loadStatus();
}

function downloadVideoTask(meta){
  const u = meta?.download_url || meta?.url || meta?.remote_url || '';
  if(!u){ toast('没有可下载的视频链接'); return; }
  const a=document.createElement('a');
  a.href=publicCopyUrl(u);
  a.download=meta?.filename || 'generated-video.mp4';
  a.target='_blank';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function videoCopyLink(meta = {}){
  return meta.remote_url || publicCopyUrl(meta.share_url || meta.stream_url || meta.url || meta.download_url || '');
}
function selectedVideoLinks(){
  return videoTasksCache
    .filter(v=>videoSelectedIds.has(v.id))
    .map(videoCopyLink)
    .filter(Boolean);
}

async function copyVideoFileOrLink(meta = {}){
  if(!meta) return;
  try{
    if(meta.id && !String(meta.id).startsWith('upload_')){
      await api('/api/video_copy_file',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:meta.id, all_owners:isVideoAllOwnersScope()})});
      toast('视频文件已复制到剪贴板，可以直接粘贴');
      return;
    }
  }catch(err){
    const link = meta.remote_url || publicCopyUrl(meta.share_url || meta.stream_url || meta.url || meta.download_url || '');
    if(link){ await copyTextSmart(link, '视频链接'); toast('复制视频文件失败，已复制视频链接'); return; }
    toast(err.message || '复制视频文件失败');
    return;
  }
  const link = meta.remote_url || publicCopyUrl(meta.share_url || meta.stream_url || meta.url || meta.download_url || '');
  if(link){ await copyTextSmart(link, '视频链接'); toast('视频链接已复制'); }
}

function ensureVideoContextMenu(){
  let menu = $('#videoContextMenu');
  if(menu) return menu;
  menu = document.createElement('div');
  menu.id = 'videoContextMenu';
  menu.className = 'video-context-menu hidden';
  menu.innerHTML = `<button data-video-menu-act="copyvideo">复制视频</button><button data-video-menu-act="download">下载</button><button data-video-menu-act="copylink">复制链接</button>`;
  document.body.appendChild(menu);
  menu.addEventListener('click', async e=>{
    const act = e.target.closest('button')?.dataset.videoMenuAct;
    const id = menu.dataset.videoId;
    const v = videoTaskById(id);
    hideVideoContextMenu();
    if(!v || !act) return;
    if(act === 'copyvideo') return copyVideoFileOrLink(v);
    if(act === 'download') return downloadVideoTask(v);
    const link = v.remote_url || publicCopyUrl(v.share_url || v.stream_url || v.url || v.download_url || '');
    if(link) await copyTextSmart(link, '视频链接').then(()=>toast('视频链接已复制'));
  });
  document.addEventListener('click', hideVideoContextMenu);
  return menu;
}
function hideVideoContextMenu(){ $('#videoContextMenu')?.classList.add('hidden'); }
function showVideoContextMenu(e, id){
  const menu = ensureVideoContextMenu();
  menu.dataset.videoId = id || '';
  menu.style.left = `${Math.min(e.clientX, window.innerWidth - 160)}px`;
  menu.style.top = `${Math.min(e.clientY, window.innerHeight - 132)}px`;
  menu.classList.remove('hidden');
}

function setupVideoPage(){
  const modeSelect = $('#videoModeSelect');
  if(modeSelect && ![...modeSelect.options].some(option=>option.value === 'veo_remix')) modeSelect.insertAdjacentHTML('beforeend', '<option value="veo_remix">任务续写（VEO3 / Pixverse / Gemini）</option>');
  if($('#videoAdvancedRuleRow') && !$('#videoCharacterOrientationWrap')){
    $('#videoAdvancedRuleRow').insertAdjacentHTML('afterend', '<div class="row"><div id="videoCharacterOrientationWrap" class="hidden"><label>运动控制朝向</label><select id="videoCharacterOrientation"><option value="image">跟随参考图</option><option value="video">跟随参考视频</option></select></div><div id="videoSourceTaskIdWrap" class="hidden"><label>原任务 ID</label><input id="videoSourceTaskId" placeholder="task_...（原任务必须已完成）" /></div></div>');
  }
  if($('#videoAdvancedRuleRow') && !$('#seedance25Options')){
    $('#videoAdvancedRuleRow').insertAdjacentHTML('afterend', '<div class="row hidden" id="seedance25Options"><div><label>输出格式</label><select id="seedance25OutputFormat"><option value="mp4">MP4</option><option value="mov">MOV（适合编辑 / 延长）</option></select><div class="field-help">Seedance 2.5 仅支持 MP4 或 MOV。</div></div><div class="seedance25-switches"><label class="switch-line"><input id="seedance25AutoDuration" type="checkbox" /> 自动时长</label><label class="switch-line"><input id="seedance25GenerateAudio" type="checkbox" checked /> 生成音频</label><label class="switch-line"><input id="seedance25Watermark" type="checkbox" /> 添加 AI 水印</label><label class="switch-line"><input id="seedance25ReturnLastFrame" type="checkbox" /> 返回尾帧</label></div></div>');
  }
  if($('#seedance25Options .seedance25-switches') && !$('#seedance25Draft')){
    $('#seedance25Options .seedance25-switches').insertAdjacentHTML('afterbegin', '<label class="switch-line"><input id="seedance25Draft" type="checkbox" /> 480p 样片</label>');
  }
  setVideoApiPlatform(localStorage.getItem(VIDEO_PLATFORM_KEY) || 'apimart', true);
  setupVideoModelUsageEstimate();
  $('#apiKey')?.addEventListener('input', syncVideoApiKeyFromHome);
  $$('#videoApiPlatformSwitch .platform-btn').forEach(btn=>btn.addEventListener('click',()=>setVideoApiPlatform(btn.dataset.platform || 'apimart')));
  $('#videoApiKey')?.addEventListener('input', e=>{
    if(currentVideoPlatform() === 'flow2api'){
      localStorage.setItem(`${CLIENT_CONFIG_KEY}_video_key_flow2api`, e.target.value || '');
      syncVideoApiKeyFromHome();
    }else{
      syncVideoApiKeyToHome(e.target.value || '');
      syncVideoApiKeyFromHome();
    }
  });
  $('#videoModel')?.addEventListener('change', ()=>{ if($('#videoDuration')) $('#videoDuration').dataset.durationValue=''; updateVideoResolutionOptions(); updateVideoDurationOptions(); updateVideoDurationVisibility(); updateVideoModeUI(); updateVideoTaskEstimate(); });
  $('#videoDuration')?.addEventListener('input', ()=>{ updateVideoDurationDisplay(); updateVideoTaskEstimate(); });
  $('#videoModeSelect')?.addEventListener('change', ()=>{ updateVideoDurationOptions(); updateVideoModeUI(); updateVideoDurationVisibility(); updateVideoTaskEstimate(); });
  $('#videoResolution')?.addEventListener('change', ()=>{ updateVideoResolutionOptions(); updateVideoDurationOptions(); updateVideoModeUI(); updateVideoTaskEstimate(); });
  $('#videoSeed')?.addEventListener('input', updateVideoTaskEstimate);
  $('#videoGenerateAudio')?.addEventListener('change', updateVideoTaskEstimate);
  $('#seedance25AutoDuration')?.addEventListener('change', ()=>{ updateVideoDurationOptions(); updateVideoTaskEstimate(); });
  $('#seedance25Draft')?.addEventListener('change', ()=>{ updateVideoResolutionOptions(); updateVideoDurationOptions(); updateVideoModeUI(); updateVideoTaskEstimate(); });
  ['#seedance25GenerateAudio','#seedance25Watermark','#seedance25ReturnLastFrame','#seedance25OutputFormat'].forEach(selector=>$(selector)?.addEventListener('change', updateVideoTaskEstimate));
  $('#wan3AutoDuration')?.addEventListener('change', ()=>{ updateVideoDurationOptions(); updateVideoDurationVisibility(); updateVideoModeUI(); updateVideoTaskEstimate(); });
  $('#wan3DocumentFile')?.addEventListener('change', e=>handleWan3DocumentFile(e.target.files));
  $('#wan3LinkUrl')?.addEventListener('input', ()=>{ updateVideoModeUI(); updateVideoTaskEstimate(); });
  $('#videoRepeatCount')?.addEventListener('input', updateVideoTaskEstimate);
  if($('#openVideoUrlBtn')) $('#openVideoUrlBtn').textContent = '复制视频';
  const videoPanel = $('#videoRealtimePanel');
  if(videoPanel && !$('#videoRecentBatchPanel')){
    videoPanel.insertAdjacentHTML('beforeend', '<h3 class="video-recent-batch-title">最近批次</h3><div id="videoRecentBatchPanel" class="video-recent-batches"></div>');
  }
  $('#videoRecentBatchPanel')?.addEventListener('click', e=>{
    const row = e.target.closest('[data-video-batch]');
    if(!row) return;
    const key = row.dataset.videoBatch;
    setPage('video-manage');
    setTimeout(()=>document.querySelector(`#videoManageGrid [data-video-batch="${CSS.escape(key)}"]`)?.scrollIntoView({behavior:'smooth', block:'start'}), 80);
  });
  $('#videoFile')?.addEventListener('change', e=>handleVideoFile(e.target.files));
  $('#videoPrompt')?.addEventListener('input', updateVideoTaskEstimate);
  $('#videoPromptMultilineTasks')?.addEventListener('change', updateVideoTaskEstimate);
  $('#videoMultiReference')?.addEventListener('change', ()=>{
    updateVideoMultiReferenceControl();
    updateVideoTaskEstimate();
  });
  $('#videoMultiFirstFrame')?.addEventListener('change', ()=>{
    if($('#videoMultiFirstFrame')?.checked && $('#videoMultiReference')) $('#videoMultiReference').checked = false;
    updateVideoModeUI();
    updateVideoDurationOptions();
    updateVideoDurationVisibility();
    updateVideoTaskEstimate();
  });
  $('#videoMultiReferenceLabel')?.addEventListener('click', event=>{
    const input = $('#videoMultiReference');
    if(input?.disabled && videoFilesData.length > 1){
      event.preventDefault();
      event.stopPropagation();
      enableMultiVideoReferenceWithCompatibleModel();
    }
  });
  $('#videoUrlInput')?.addEventListener('input', ()=>{
    updateVideoDurationVisibility();
    updateVideoTaskEstimate();
  });
  $('#videoReferenceType')?.addEventListener('change', ()=>{
    updateVideoDurationVisibility();
    updateVideoTaskEstimate();
  });
  $('#videoRefFiles')?.addEventListener('change', e=>handleVideoRefs(e.target.files));
  $('#startVideoBtn')?.addEventListener('click', submitVideoTask);
  $('#clearVideoInputsBtn')?.addEventListener('click', clearVideoInputs);
  const handleVideoCardClick = async e=>{
    const btn=e.target.closest('[data-video-act]');
    const card=e.target.closest('.video-card');
    const id=(btn||card)?.dataset?.videoId;
    const v=videoTaskById(id);
    if(!v) return;
    e.preventDefault();
    if(btn) e.stopPropagation();
    const act=btn?.dataset?.videoAct || 'preview';
    if(act==='finalize-draft') return finalizeSeedanceDraft(v, btn);
    if((e.shiftKey || e.ctrlKey || e.metaKey) && card && card.closest('#videoManageGrid')){ toggleVideoSelection(v.id); return; }
    if(act==='copyvideo'){
      return copyVideoFileOrLink(v);
    }
    if(act==='copy'){ const link = v.remote_url || publicCopyUrl(v.share_url || v.stream_url || v.url || v.download_url || ''); copyTextSmart(link, '视频链接').then(()=>toast('视频链接已复制')); return; }
    if(act==='download'){ downloadVideoTask(v); return; }
    if(videoPlayableUrl(v)) openVideoPictureInPicture(v); else showVideoPreview(v);
  };
  $('#videoLibraryPanel')?.addEventListener('click', handleVideoCardClick);
  $('#videoManageGrid')?.addEventListener('click', handleVideoCardClick);
  const dualState = { left:false, id:'', timer:null };
  const handleVideoDualMouse = e=>{
    const zone = e.target.closest?.('.video-click-zone');
    if(!zone) return;
    const id = zone.dataset.videoId;
    if(!id) return;
    if(e.type === 'mousedown'){
      if(e.button === 0){
        dualState.left = true; dualState.id = id;
        clearTimeout(dualState.timer);
        dualState.timer = setTimeout(()=>{ dualState.left=false; dualState.id=''; }, 900);
      }
      if(e.buttons === 3 || (e.button === 2 && dualState.left && dualState.id === id)){
        e.preventDefault(); e.stopPropagation();
        clearTimeout(dualState.timer); dualState.left=false; dualState.id='';
        showVideoInfoById(id);
      }
    }
    if(e.type === 'contextmenu'){
      if(dualState.left && dualState.id === id){
        e.preventDefault(); e.stopPropagation();
        clearTimeout(dualState.timer); dualState.left=false; dualState.id='';
        showVideoInfoById(id);
      }
    }
  };
  $('#videoLibraryPanel')?.addEventListener('mousedown', handleVideoDualMouse, true);
  $('#videoManageGrid')?.addEventListener('mousedown', handleVideoDualMouse, true);
  $('#videoLibraryPanel')?.addEventListener('contextmenu', handleVideoDualMouse, true);
  $('#videoManageGrid')?.addEventListener('contextmenu', handleVideoDualMouse, true);
  const uploadDualState = { left:false, index:'', timer:null };
  const handleUploadVideoMouse = e=>{
    const zone = e.target.closest?.('.upload-video-click-zone');
    if(!zone) return;
    const idx = zone.dataset.uploadIndex;
    if(e.type === 'click'){
      if(e.button === 0 && !(e.buttons === 3)) openUploadedVideoPip(idx);
    }
    if(e.type === 'mousedown'){
      if(e.button === 0){
        uploadDualState.left = true; uploadDualState.index = idx;
        clearTimeout(uploadDualState.timer);
        uploadDualState.timer = setTimeout(()=>{ uploadDualState.left=false; uploadDualState.index=''; }, 900);
      }
      if(e.buttons === 3 || (e.button === 2 && uploadDualState.left && uploadDualState.index === idx)){
        e.preventDefault(); e.stopPropagation();
        clearTimeout(uploadDualState.timer); uploadDualState.left=false; uploadDualState.index='';
        showUploadedVideoInfo(idx);
      }
    }
    if(e.type === 'contextmenu'){
      if(uploadDualState.left && uploadDualState.index === idx){
        e.preventDefault(); e.stopPropagation();
        clearTimeout(uploadDualState.timer); uploadDualState.left=false; uploadDualState.index='';
        showUploadedVideoInfo(idx);
      }
    }
  };
  $('#videoFilePreview')?.addEventListener('click', handleUploadVideoMouse, true);
  $('#videoFilePreview')?.addEventListener('mousedown', handleUploadVideoMouse, true);
  $('#videoFilePreview')?.addEventListener('contextmenu', handleUploadVideoMouse, true);
  $('#videoManageGrid')?.addEventListener('contextmenu', e=>{
    const card = e.target.closest('.video-card');
    if(!card) return;
    if(e.shiftKey){ e.preventDefault(); e.stopPropagation(); toggleVideoSelection(card.dataset.videoId); }
    else { e.preventDefault(); e.stopPropagation(); showVideoContextMenu(e, card.dataset.videoId); }
  });
  $('#videoLibraryPanel')?.addEventListener('contextmenu', e=>{
    const card = e.target.closest('.video-card');
    if(!card) return;
    e.preventDefault(); e.stopPropagation(); showVideoContextMenu(e, card.dataset.videoId);
  });
  $('#refreshVideoManageBtn')?.addEventListener('click', loadVideoTasks);
  $('#videoOwnerScopeToggle')?.addEventListener('click', async ()=>{
    if(!isLocalClient) return;
    videoAllOwnersMode = !videoAllOwnersMode;
    localStorage.setItem(VIDEO_OWNER_SCOPE_KEY, videoAllOwnersMode ? '1' : '0');
    videoSelectedIds.clear();
    lastVideoTasksSignature = '';
    lastVideoRightSignature = '';
    lastVideoManageSignature = '';
    lastVideoBatchSignature = '';
    updateVideoOwnerScopeUi();
    await loadVideoTasks();
    toast(videoAllOwnersMode ? '已切换为全部设备视频' : '已切换为我的视频');
  });
  $('#selectAllVideosBtn')?.addEventListener('click', ()=>{ videoTasksCache.forEach(v=>videoSelectedIds.add(v.id)); renderVideoLibrary(); });
  $('#invertVideoSelectBtn')?.addEventListener('click', ()=>{ videoTasksCache.forEach(v=> videoSelectedIds.has(v.id) ? videoSelectedIds.delete(v.id) : videoSelectedIds.add(v.id)); renderVideoLibrary(); });
  $('#clearVideoSelectBtn')?.addEventListener('click', ()=>{ videoSelectedIds.clear(); renderVideoLibrary(); });
  $('#exportSelectedVideosBtn')?.addEventListener('click', async()=>{ const ids=[...videoSelectedIds]; if(!ids.length) return toast('请先选择要导出的视频'); return downloadToFolder({video_ids:ids, all_owners:isVideoAllOwnersScope()}); });
  $('#deleteSelectedVideosBtn')?.addEventListener('click', async()=>{ const ids=[...videoSelectedIds]; if(!ids.length) return toast('请先选择要删除的视频'); if(!confirm(`确定删除选中的 ${ids.length} 个视频吗？本地视频文件也会删除。`)) return; try{ await api('/api/video_delete_selected',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids, all_owners:isVideoAllOwnersScope()})}); videoSelectedIds.clear(); await loadVideoTasks(); toast('已删除选中视频'); }catch(e){ toast(e.message||'删除视频失败'); } });
  $('#copySelectedVideoLinksBtn')?.addEventListener('click', async()=>{
    if(!videoSelectedIds.size) return toast('请先勾选要复制链接的视频');
    const links = selectedVideoLinks();
    if(!links.length) return toast('选中的视频暂无可复制链接');
    const copied = await copyTextSmart(links.join('\n'), '选中视频链接');
    if(copied) toast(`已复制 ${links.length} 个视频链接，每个链接单独一行`);
  });
  $('#openVideoOutputDirBtn')?.addEventListener('click', ()=>toast('视频文件保存在设置中心的输出目录，与图片输出目录一致'));
  $('#closeVideoPreview')?.addEventListener('click', closeVideoPreview);
  $('#videoPreviewModal')?.addEventListener('click', e=>{ if(e.target.id==='videoPreviewModal') closeVideoPreview(); });
  $('#copyVideoPromptBtn')?.addEventListener('click', async()=>{ if(currentVideoPreviewMeta?.assetPreview){ const location=previewAssetLocation(currentVideoPreviewMeta); await copyTextSmart(location==='-'?'':location, '文件路径'); toast(location && location!=='-' ? '文件路径已复制' : '该资产没有可复制的本地路径'); return; } await copyTextSmart(currentVideoPreviewMeta?.prompt||'', '视频提示词'); });
  $('#copyVideoUrlBtn')?.addEventListener('click', async()=>{ await copyTextSmart(currentVideoPreviewMeta?.remote_url || publicCopyUrl(currentVideoPreviewMeta?.share_url||currentVideoPreviewMeta?.stream_url||currentVideoPreviewMeta?.url||currentVideoPreviewMeta?.download_url||''), currentVideoPreviewMeta?.assetPreview?'资产链接':'视频链接'); });
  $('#openVideoUrlBtn')?.addEventListener('click', ()=>copyVideoFileOrLink(currentVideoPreviewMeta || {}));
  ['videoDrop','videoRefDrop'].forEach(id=>{
    const el=$('#'+id); if(!el) return;
    el.addEventListener('dragover', e=>{e.preventDefault(); el.classList.add('drag');});
    el.addEventListener('dragleave', ()=>el.classList.remove('drag'));
    el.addEventListener('drop', async e=>{
      e.preventDefault();
      el.classList.remove('drag');
      const target = id === 'videoDrop' ? 'video' : 'video_ref';
      if(target === 'video' && videoMultiFirstFrameEnabled()){
        toast('多首帧模式仅使用下方参考图，请将图片拖到“上传参考图”区域');
        return;
      }
      if(await handleRecentUploadDrop(e, target)) return;
      if(target === 'video_ref' && await handleGeneratedImageDrop(e, target)) return;
      id === 'videoDrop' ? handleVideoFile(e.dataTransfer.files) : handleVideoRefs(e.dataTransfer.files);
    });
  });
}

document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ closePreview(); closeVideoPreview?.(); closeVideoModelUsageModal?.(); } });

function setPanelCollapsed(collapsed){
  $('.right-panel')?.classList.toggle('collapsed', collapsed);
  $('.app-shell')?.classList.toggle('panel-collapsed', collapsed);
  $('#restorePanel')?.classList.toggle('show', collapsed);
}
$('#collapsePanel').addEventListener('click',()=>setPanelCollapsed(true));
$('#restorePanel').addEventListener('click',()=>setPanelCollapsed(false));



// V7.1: 强制左侧导航使用内联 SVG，避免 CSS mask 在部分 Windows/Electron 环境不显示。
function normalizeNavIcons(){
  const svg = {
    home:'<svg viewBox="0 0 24 24"><path d="M3.5 11.2 12 4l8.5 7.2V20a1.5 1.5 0 0 1-1.5 1.5h-4.2v-6.2H9.2v6.2H5A1.5 1.5 0 0 1 3.5 20z"/></svg>',
    history:'<svg viewBox="0 0 24 24"><path d="M12 4a8 8 0 1 1-7.45 5.1H2.6V5.2h5.2v5.2H5.9A6.2 6.2 0 1 0 12 5.8zm-.9 3.4h1.9v5.2l4.1 2.5-.95 1.55-5.05-3.05z"/></svg>',
    images:'<svg viewBox="0 0 24 24"><path d="M5.5 5h13A2.5 2.5 0 0 1 21 7.5v9A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-9A2.5 2.5 0 0 1 5.5 5m.9 10.7h11.2l-3.7-4.5-3 3.8-1.9-2.4z"/></svg>',
    chat:'<svg viewBox="0 0 24 24"><path d="M5.5 4h13A2.5 2.5 0 0 1 21 6.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-5.2 4v-4.1A2.5 2.5 0 0 1 3 14.5v-8A2.5 2.5 0 0 1 5.5 4z"/></svg>',
    api:'<svg viewBox="0 0 24 24"><path d="M13.2 2.8 4.8 13.5h6.1L9.8 21.2l9.4-12.1h-6.1z"/></svg>',
    video:'<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h8A2.5 2.5 0 0 1 17 5.5v1.4l3.8-2.2v14.6L17 17.1v1.4a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 4 18.5z"/></svg>',
    tools:'<svg viewBox="0 0 24 24"><path d="M4 6h16v3H4zm2.5 5h11v3h-11zM9 16h6v3H9z"/></svg>',
    lan:'<svg viewBox="0 0 24 24"><path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19m6.8 8.6h-3a15 15 0 0 0-1-4.5 7.7 7.7 0 0 1 4 4.5M12 4.4c.8 1.1 1.5 3 1.8 6.7h-3.6c.3-3.7 1-5.6 1.8-6.7m-2.8 2.2a15 15 0 0 0-1 4.5h-3a7.7 7.7 0 0 1 4-4.5m-4 6.3h3c.2 1.8.5 3.5 1 4.5a7.7 7.7 0 0 1-4-4.5M12 19.6c-.8-1.1-1.5-3-1.8-6.7h3.6c-.3 3.7-1 5.6-1.8 6.7m2.8-2.2c.5-1 .8-2.7 1-4.5h3a7.7 7.7 0 0 1-4 4.5"/></svg>',
    public:'<svg viewBox="0 0 24 24"><path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19m6.8 8.6h-3a15 15 0 0 0-1-4.5 7.7 7.7 0 0 1 4 4.5M12 4.4c.8 1.1 1.5 3 1.8 6.7h-3.6c.3-3.7 1-5.6 1.8-6.7m-2.8 2.2a15 15 0 0 0-1 4.5h-3a7.7 7.7 0 0 1 4-4.5m-4 6.3h3c.2 1.8.5 3.5 1 4.5a7.7 7.7 0 0 1-4-4.5M12 19.6c-.8-1.1-1.5-3-1.8-6.7h3.6c-.3 3.7-1 5.6-1.8 6.7m2.8-2.2c.5-1 .8-2.7 1-4.5h3a7.7 7.7 0 0 1-4 4.5"/></svg>',
    logs:'<svg viewBox="0 0 24 24"><path d="M6 3.5h12A1.5 1.5 0 0 1 19.5 5v14A1.5 1.5 0 0 1 18 20.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5m2.2 4v2h7.6v-2zm0 4v2h7.6v-2zm0 4v2h5.6v-2z"/></svg>',
    settings:'<svg viewBox="0 0 24 24"><path d="m19.2 13.7 1.5 1.1-1.9 3.3-1.8-.8c-.45.35-.95.65-1.5.85L15.2 20h-4.4l-.3-1.85c-.55-.2-1.05-.5-1.5-.85l-1.8.8-1.9-3.3 1.5-1.1a6.2 6.2 0 0 1 0-1.4l-1.5-1.1 1.9-3.3 1.8.8c.45-.35.95-.65 1.5-.85L10.8 5h4.4l.3 1.85c.55.2 1.05.5 1.5.85l1.8-.8 1.9 3.3-1.5 1.1a6.2 6.2 0 0 1 0 1.4M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6"/></svg>',
    theme:'<svg viewBox="0 0 24 24"><path d="M21 14.4A8.7 8.7 0 1 1 9.6 3 7.1 7.1 0 0 0 21 14.4z"/></svg>',
    device:'<svg viewBox="0 0 24 24"><path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 3v11h10V6H7Zm4 12v1h2v-1h-2Z"/></svg>'
  };
  const clsToKey = [['icon-home','home'],['icon-history','history'],['icon-images','images'],['icon-video','video'],['icon-chat','chat'],['icon-api','api'],['icon-tools','tools'],['icon-lan','lan'],['icon-public','public'],['icon-logs','logs'],['icon-settings','settings'],['icon-theme','theme'],['icon-device','device']];
  document.querySelectorAll('.nav-icon').forEach(el=>{
    const item = clsToKey.find(([cls])=>el.classList.contains(cls));
    if(item) el.innerHTML = svg[item[1]];
  });
}
normalizeNavIcons();

// V7.2: use fixed-position smart tooltip so help text is never clipped by cards/scroll areas.
function setupSmartTooltips(){
  let tip = document.querySelector('.smart-tooltip');
  if(!tip){
    tip = document.createElement('div');
    tip.className = 'smart-tooltip';
    document.body.appendChild(tip);
  }
  function show(el){
    const text = el.getAttribute('data-tip') || el.getAttribute('title') || '';
    if(!text.trim()) return;
    tip.textContent = text;
    tip.classList.add('show');
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth || 360;
    const th = tip.offsetHeight || 60;
    let left = r.left + r.width / 2 - tw / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - tw - 12));
    let top = r.top - th - 12;
    if(top < 12) top = r.bottom + 12;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
  function hide(){ tip.classList.remove('show'); }
  document.addEventListener('mouseover', e=>{
    const el = e.target.closest && e.target.closest('.info-dot[data-tip]');
    if(el) show(el);
  });
  document.addEventListener('mouseout', e=>{
    const el = e.target.closest && e.target.closest('.info-dot[data-tip]');
    if(el) hide();
  });
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);
}
setupSmartTooltips();

const SHORTCUT_DEFAULTS = Object.freeze({
  open_app:'Ctrl+Alt+A',
  toggle_asset_library:'Ctrl+Shift+A',
  toggle_prompt_library:'Ctrl+Shift+P',
  toggle_agent:'Ctrl+Shift+G'
});
const SHORTCUT_LABELS = Object.freeze({
  open_app:'打开 / 关闭程序',
  toggle_asset_library:'打开 / 关闭资产库',
  toggle_prompt_library:'打开 / 关闭提示词库',
  toggle_agent:'打开 / 关闭 Agent'
});
const SHORTCUT_BLOCKED = new Set(['Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+Z','Ctrl+S','Alt+F4','Ctrl+Alt+Delete']);
const shortcutState = {
  loaded:false,
  recording:'',
  globalRegistered:false,
  libraryGlobalRegistered:false,
  autoStart:false,
  autoStartSupported:false,
  persisted:{ enabled:true, settings:{...SHORTCUT_DEFAULTS} },
  draft:{ enabled:true, settings:{...SHORTCUT_DEFAULTS} }
};

function cloneShortcutConfig(config=shortcutState.persisted){
  return { enabled:config.enabled !== false, settings:{...SHORTCUT_DEFAULTS,...(config.settings || {})} };
}
function shortcutDisplay(value=''){ return String(value || '').split('+').join(' + '); }
function normalizeShortcutText(value=''){
  const parts = String(value || '').replace(/\s+/g,'').split('+').filter(Boolean);
  const modifiers = new Set();
  let key = '';
  for(const part of parts){
    const lower = part.toLowerCase();
    if(['ctrl','control','controlorcommand','commandorcontrol'].includes(lower)) modifiers.add('Ctrl');
    else if(['alt','option'].includes(lower)) modifiers.add('Alt');
    else if(lower === 'shift') modifiers.add('Shift');
    else if(['cmd','command','meta','super'].includes(lower)) modifiers.add('Cmd');
    else if(!key && /^[a-z]$/i.test(part)) key = part.toUpperCase();
    else if(!key && /^[0-9]$/.test(part)) key = part;
    else if(!key && /^f(?:[1-9]|1[0-2])$/i.test(part)) key = part.toUpperCase();
    else if(!key && ['delete','del'].includes(lower)) key = 'Delete';
    else return '';
  }
  if(!key || !modifiers.size) return '';
  return ['Ctrl','Alt','Shift','Cmd'].filter(item=>modifiers.has(item)).concat(key).join('+');
}
function shortcutFromKeyboardEvent(event){
  const modifiers = [];
  if(event.ctrlKey) modifiers.push('Ctrl');
  if(event.altKey) modifiers.push('Alt');
  if(event.shiftKey) modifiers.push('Shift');
  if(event.metaKey) modifiers.push('Cmd');
  let key = '';
  if(/^Key[A-Z]$/i.test(event.code || '')) key = event.code.slice(3).toUpperCase();
  else if(/^Digit[0-9]$/.test(event.code || '')) key = event.code.slice(5);
  else if(/^F(?:[1-9]|1[0-2])$/i.test(event.key || '')) key = event.key.toUpperCase();
  else if((event.key || '').toLowerCase() === 'delete') key = 'Delete';
  return key && modifiers.length ? normalizeShortcutText(modifiers.concat(key).join('+')) : '';
}
function shortcutValidationError(settings={}){
  const values = [];
  for(const action of Object.keys(SHORTCUT_DEFAULTS)){
    const value = normalizeShortcutText(settings[action]);
    if(!value) return `${SHORTCUT_LABELS[action]}：必须至少包含一个修饰键，并使用字母、数字或 F1-F12。`;
    if(value === 'Ctrl+Shift+V') return 'Ctrl+Shift+V 已用于粘贴附加参考图，请选择其他快捷键。';
    if(SHORTCUT_BLOCKED.has(value)) return `${shortcutDisplay(value)} 是系统常用或高风险快捷键，请更换。`;
    values.push(value);
  }
  if(new Set(values).size !== values.length) return '该快捷键已被使用，请重新设置。';
  return '';
}
function setShortcutMessage(message='', type=''){
  const el = $('#shortcutSettingsMessage');
  if(!el) return;
  el.textContent = message;
  el.classList.toggle('error', type === 'error');
  el.classList.toggle('success', type === 'success');
}
function renderShortcutSettings(){
  const list = $('#shortcutSettingsList');
  if(!list) return;
  list.innerHTML = Object.keys(SHORTCUT_DEFAULTS).map(action=>{
    const recording = shortcutState.recording === action;
    const value = shortcutState.draft.settings[action] || '';
    return `<div class="shortcut-setting-row${recording?' recording':''}" data-shortcut-action="${action}">
      <div class="shortcut-setting-name"><b>${SHORTCUT_LABELS[action]}</b><small>${!isLanDesktopClient() && action !== 'toggle_agent' ? '系统全局' : '仅程序窗口内'}</small></div>
      <kbd>${recording?'请按下新的快捷键组合...':escapeHtml(shortcutDisplay(value))}</kbd>
      <button class="secondary shortcut-edit-btn" type="button" data-shortcut-edit="${action}">${recording?'录制中':'修改'}</button>
      <button class="shortcut-reset-btn" type="button" data-shortcut-reset="${action}">恢复默认</button>
    </div>`;
  }).join('');
  if($('#shortcutsEnabled')) $('#shortcutsEnabled').checked = shortcutState.draft.enabled !== false;
  if($('#libraryAutoStartRow')) $('#libraryAutoStartRow').classList.toggle('hidden', !shortcutState.autoStartSupported || !window.libraryPanel || isLanDesktopClient());
}
async function loadShortcutSettings(){
  const ret = isLanDesktopClient() ? await window.lanClient.getShortcuts() : await api('/api/shortcuts');
  shortcutState.persisted = {
    enabled:ret.shortcuts_enabled !== false,
    settings:{...SHORTCUT_DEFAULTS,...(ret.shortcut_settings || {})}
  };
  shortcutState.draft = cloneShortcutConfig(shortcutState.persisted);
  shortcutState.globalRegistered = ret.global_registered === true;
  shortcutState.libraryGlobalRegistered = ret.library_global_registered === true;
  shortcutState.autoStart = ret.library_auto_start === true;
  shortcutState.autoStartSupported = ret.library_auto_start_supported === true;
  if($('#libraryAutoStart')) $('#libraryAutoStart').checked = shortcutState.autoStart;
  shortcutState.loaded = true;
  renderShortcutSettings();
  if(canEditShortcutSettings() && shortcutState.persisted.enabled && !shortcutState.globalRegistered) setShortcutMessage('打开 / 关闭程序快捷键未注册：当前组合可能被系统或其他软件占用。','error');
  else if(window.libraryPanel && shortcutState.persisted.enabled && !shortcutState.libraryGlobalRegistered) setShortcutMessage('库快捷键未注册，可能被系统或其他软件占用，请更换组合。','error');
}
async function openShortcutSettings(){
  if(!canEditShortcutSettings()) return;
  shortcutState.recording = '';
  setShortcutMessage('');
  try{ await loadShortcutSettings(); }
  catch(error){ setShortcutMessage(error.message || '快捷键配置加载失败','error'); }
  $('#shortcutSettingsLayer')?.classList.add('active');
  $('#shortcutSettingsLayer')?.setAttribute('aria-hidden','false');
  renderShortcutSettings();
}
function closeShortcutSettings(){
  window.libraryPanel?.suspendShortcuts(false).catch(()=>{});
  shortcutState.recording = '';
  shortcutState.draft = cloneShortcutConfig(shortcutState.persisted);
  $('#shortcutSettingsLayer')?.classList.remove('active');
  $('#shortcutSettingsLayer')?.setAttribute('aria-hidden','true');
  renderShortcutSettings();
}
function floatingLayerIsFrontmost(selector){
  const layer = $(selector);
  if(!layer?.classList.contains('active')) return false;
  const targetZ = Number(layer.style.zIndex || getComputedStyle(layer).zIndex || 0);
  return ['#assetLibraryLayer','#promptLibraryLayer','#agentPopoutModal'].every(other=>{
    const el = $(other);
    return other === selector || !el?.classList.contains('active') || Number(el.style.zIndex || getComputedStyle(el).zIndex || 0) <= targetZ;
  });
}
function toggleAssetLibraryShortcut(){
  if($('#assetLibraryLayer')?.classList.contains('active')){
    if(!floatingLayerIsFrontmost('#assetLibraryLayer')) bringFloatingLayer('#assetLibraryLayer','#assetLibraryWindow');
    else closeAssetLibrary();
  }else openAssetLibrary();
}
function togglePromptLibraryShortcut(){
  if($('#promptLibraryLayer')?.classList.contains('active')){
    if(!floatingLayerIsFrontmost('#promptLibraryLayer')) bringFloatingLayer('#promptLibraryLayer','#promptLibraryWindow');
    else closePromptLibrary();
  }else openPromptLibrary();
}
function toggleAgentShortcut(){
  if($('#agentPopoutModal')?.classList.contains('active')){
    if(!floatingLayerIsFrontmost('#agentPopoutModal')) bringFloatingLayer('#agentPopoutModal','#agentFloatingWindow');
    else closeAgentWindow();
  }else openAgentWindow();
}
async function saveShortcutSettings(){
  const error = shortcutValidationError(shortcutState.draft.settings);
  if(error) return setShortcutMessage(error,'error');
  const normalized = Object.fromEntries(Object.entries(shortcutState.draft.settings).map(([key,value])=>[key,normalizeShortcutText(value)]));
  const saveBtn = $('#shortcutSettingsSaveBtn');
  if(saveBtn) saveBtn.disabled = true;
  setShortcutMessage('正在保存并应用快捷键...');
  try{
    if(window.libraryPanel && !isLanDesktopClient()) await window.libraryPanel.suspendShortcuts(false);
    const payload = {shortcuts_enabled:shortcutState.draft.enabled,shortcut_settings:normalized, ...(!isLanDesktopClient() && window.libraryPanel && shortcutState.autoStartSupported ? {library_auto_start:$('#libraryAutoStart')?.checked === true} : {})};
    const ret = isLanDesktopClient()
      ? await window.lanClient.saveShortcuts(payload)
      : await api('/api/shortcuts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    shortcutState.persisted = {enabled:ret.shortcuts_enabled !== false,settings:{...SHORTCUT_DEFAULTS,...ret.shortcut_settings}};
    shortcutState.draft = cloneShortcutConfig(shortcutState.persisted);
    shortcutState.globalRegistered = ret.global_registered === true;
    shortcutState.recording = '';
    renderShortcutSettings();
    setShortcutMessage(shortcutState.persisted.enabled ? '快捷键已保存并生效。' : '快捷键已关闭并保存。','success');
  }catch(error){ setShortcutMessage(error.message || '快捷键保存失败','error'); }
  finally{ if(saveBtn) saveBtn.disabled = false; }
}
function setupShortcutSettings(){
  if(canEditShortcutSettings()){
    $('#shortcutSettingsBtn')?.addEventListener('click',openShortcutSettings);
    $('#shortcutSettingsCloseBtn')?.addEventListener('click',closeShortcutSettings);
    $('#shortcutSettingsSaveBtn')?.addEventListener('click',saveShortcutSettings);
    $('#shortcutRestoreAllBtn')?.addEventListener('click',()=>{ shortcutState.recording=''; shortcutState.draft.settings={...SHORTCUT_DEFAULTS}; setShortcutMessage('已恢复默认组合，点击“保存设置”后生效。'); renderShortcutSettings(); });
    $('#shortcutsEnabled')?.addEventListener('change',event=>{ shortcutState.draft.enabled=event.target.checked; setShortcutMessage(event.target.checked?'点击“保存设置”后启用快捷键。':'点击“保存设置”后关闭全部快捷键。'); });
    $('#shortcutSettingsList')?.addEventListener('click',event=>{
      const edit = event.target.closest('[data-shortcut-edit]')?.dataset.shortcutEdit;
      const reset = event.target.closest('[data-shortcut-reset]')?.dataset.shortcutReset;
      if(edit){ window.libraryPanel?.suspendShortcuts(true).catch(()=>{}); shortcutState.recording=edit; setShortcutMessage('请按下新的快捷键组合，按 Esc 取消录制。'); renderShortcutSettings(); }
      if(reset){ shortcutState.recording=''; shortcutState.draft.settings[reset]=SHORTCUT_DEFAULTS[reset]; setShortcutMessage(`${SHORTCUT_LABELS[reset]}已恢复默认，保存后生效。`); renderShortcutSettings(); }
    });
    $('#shortcutSettingsLayer')?.addEventListener('click',event=>{ if(event.target.id==='shortcutSettingsLayer') closeShortcutSettings(); });
  }else $('#shortcutSettingsBtn')?.classList.add('hidden');
  document.addEventListener('keydown',event=>{
    if(shortcutState.recording){
      event.preventDefault(); event.stopPropagation();
      if(event.key === 'Escape'){
        window.libraryPanel?.suspendShortcuts(false).catch(()=>{});
        shortcutState.recording='';
        setShortcutMessage('已取消快捷键录制。');
        renderShortcutSettings();
        return;
      }
      if(['Control','Shift','Alt','Meta'].includes(event.key)) return;
      const value = shortcutFromKeyboardEvent(event);
      if(!value) return setShortcutMessage('请同时按下 Ctrl / Alt / Shift / Cmd 与字母、数字或 F1-F12。','error');
      if(value === 'Ctrl+Shift+V') return setShortcutMessage('Ctrl+Shift+V 已用于粘贴附加参考图，请选择其他快捷键。','error');
      if(SHORTCUT_BLOCKED.has(value)) return setShortcutMessage(`${shortcutDisplay(value)} 是系统常用或高风险快捷键，请更换。`,'error');
      const duplicate = Object.entries(shortcutState.draft.settings).find(([action,current])=>action!==shortcutState.recording && normalizeShortcutText(current)===value);
      if(duplicate) return setShortcutMessage('该快捷键已被使用，请重新设置。','error');
      shortcutState.draft.settings[shortcutState.recording]=value;
      shortcutState.recording='';
      window.libraryPanel?.suspendShortcuts(false).catch(()=>{});
      setShortcutMessage('已记录新组合，点击“保存设置”后生效。');
      renderShortcutSettings();
      return;
    }
    if(!shortcutState.loaded || !shortcutState.persisted.enabled) return;
    const value = shortcutFromKeyboardEvent(event);
    if(!value) return;
    if(window.libraryPanel && !isLanDesktopClient() && [shortcutState.persisted.settings.toggle_asset_library, shortcutState.persisted.settings.toggle_prompt_library].some(key => normalizeShortcutText(key) === value)) return;
    if(value === normalizeShortcutText(shortcutState.persisted.settings.toggle_asset_library)){
      event.preventDefault(); event.stopPropagation(); toggleAssetLibraryShortcut();
    }else if(value === normalizeShortcutText(shortcutState.persisted.settings.toggle_prompt_library)){
      event.preventDefault(); event.stopPropagation(); togglePromptLibraryShortcut();
    }else if(value === normalizeShortcutText(shortcutState.persisted.settings.toggle_agent)){
      event.preventDefault(); event.stopPropagation(); toggleAgentShortcut();
    }
  },true);
  loadShortcutSettings().catch(()=>{});
}






// V10.6: robust in-app input dialog for prompt library groups. Native prompt can be blocked/hidden in Electron, causing "click no response".
function promptLibraryInputDialog(title, defaultValue = ''){
  return new Promise(resolve=>{
    let modal = document.getElementById('promptLibraryInputDialog');
    if(!modal){
      modal = document.createElement('div');
      modal.id = 'promptLibraryInputDialog';
      modal.className = 'pl-input-dialog';
      modal.innerHTML = `<div class="pl-input-box glass"><h3 id="plInputTitle"></h3><input id="plInputValue" /><div class="actions"><button class="primary" id="plInputOk">确定</button><button class="secondary" id="plInputCancel">取消</button></div></div>`;
      document.body.appendChild(modal);
    }
    const titleEl = modal.querySelector('#plInputTitle');
    const input = modal.querySelector('#plInputValue');
    const ok = modal.querySelector('#plInputOk');
    const cancel = modal.querySelector('#plInputCancel');
    titleEl.textContent = title;
    input.value = defaultValue || '';
    modal.classList.add('active');
    input.focus();
    input.select();
    const done = (value)=>{
      modal.classList.remove('active');
      ok.onclick = cancel.onclick = null;
      input.onkeydown = null;
      resolve(value);
    };
    ok.onclick = ()=>done(input.value.trim());
    cancel.onclick = ()=>done('');
    input.onkeydown = e=>{ if(e.key === 'Enter') done(input.value.trim()); if(e.key === 'Escape') done(''); };
  });
}
async function promptLibraryCreateGroup(){
  if(!plCanWrite()) return alert('当前没有新建分组权限，请在设置中心开启“提示词库权限共享”，或在本机管理端操作。');
  const name = await promptLibraryInputDialog('新建分组', '');
  if(!name) return;
  try{
    await api('/api/prompt_library/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name, action:'create'})});
    await loadPromptLibrary();
    toast('分组已创建');
  }catch(err){ alert(err.message || '新建分组失败'); }
}
async function promptLibraryRenameGroup(id, oldName=''){
  if(!plCanWrite()) return alert('当前没有分组编辑权限，请在设置中心开启“提示词库权限共享”，或在本机管理端操作。');
  if(!id || id === 'all') return alert('“全部”是筛选入口，不能重命名。');
  const name = await promptLibraryInputDialog('重命名分组', oldName || '');
  if(!name) return;
  try{
    await api('/api/prompt_library/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id, name, action:'update'})});
    await loadPromptLibrary();
    toast('分组已重命名');
  }catch(err){ alert(err.message || '分组重命名失败'); }
}
async function promptLibraryDeleteGroup(id, oldName=''){
  if(!plCanWrite()) return alert('当前没有分组删除权限，请在设置中心开启“提示词库权限共享”，或在本机管理端操作。');
  if(!id || id === 'all') return alert('“全部”是筛选入口，不能删除。');
  if(!confirm(`确定删除「${oldName || '该分组'}」？\n分组里的提示词模板会自动移动到其他分组，不会删除模板。`)) return;
  try{
    await api('/api/prompt_library/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id, action:'delete'})});
    promptLibraryCurrentGroup='all';
    await loadPromptLibrary();
    toast('分组已删除');
  }catch(err){ alert(err.message || '分组删除失败'); }
}
function setupPromptLibraryHardBindings(){
  if(document.body.dataset.promptLibraryHardBindings === '1') return;
  document.body.dataset.promptLibraryHardBindings = '1';
  document.addEventListener('click', async e=>{
    const newBtn = e.target.closest('#newPromptLibraryGroupBtn');
    if(newBtn){ e.preventDefault(); e.stopPropagation(); await promptLibraryCreateGroup(); return; }
    const icon = e.target.closest('#promptLibraryGroups .pl-icon-btn[data-act]');
    if(icon){
      e.preventDefault(); e.stopPropagation();
      const group = icon.closest('.pl-group');
      const id = icon.dataset.id || group?.dataset.id || '';
      const oldName = group?.querySelector('.pl-group-name')?.textContent?.trim() || '';
      if(icon.dataset.act === 'rename') await promptLibraryRenameGroup(id, oldName);
      if(icon.dataset.act === 'delete') await promptLibraryDeleteGroup(id, oldName);
      return;
    }
  }, true);
}

// V10.3: Prompt Library floating window.
const PROMPT_LIBRARY_SIDEBAR_PIN_KEY = 'LAIG_PROMPT_LIBRARY_SIDEBAR_PINNED';
let promptLibraryData = { groups:[], templates:[], can_write:false, can_manage:false };
let promptLibraryCurrentGroup = 'all';
let promptLibraryEditingId = '';
let promptLibrarySidebarPinned = localStorage.getItem(PROMPT_LIBRARY_SIDEBAR_PIN_KEY) === '1';
function plCanWrite(){ return !!promptLibraryData.can_write; }
function plGroups(){ return (promptLibraryData.groups || []).filter(g=>g.id !== 'all' || true); }
async function loadPromptLibrary(){
  try{ promptLibraryData = await api('/api/prompt_library'); renderPromptLibrary(); }
  catch(e){ toast(e.message || '提示词库加载失败'); }
}
function openPromptLibrary(){
  if(window.libraryPanel && !standaloneLibrary && !isLanDesktopClient()){ window.libraryPanel.open('prompt'); return; }
  $('#promptLibraryLayer')?.classList.add('active');
  $('#promptLibraryOrb')?.classList.remove('show');
  const win = $('#promptLibraryWindow');
  win?.classList.toggle('prompt-sidebar-pinned', promptLibrarySidebarPinned);
  win?.classList.toggle('prompt-sidebar-collapsed', !promptLibrarySidebarPinned);
  bringFloatingLayer('#promptLibraryLayer', '#promptLibraryWindow');
  loadPromptLibrary();
}
function closePromptLibrary(){ if(standaloneLibrary === 'prompt'){window.libraryPanel.hide(); return;} $('#promptLibraryLayer')?.classList.remove('active'); $('#promptLibraryOrb')?.classList.remove('show'); }
function minimizePromptLibrary(){ if(standaloneLibrary === 'prompt'){window.libraryPanel.hide(); return;} $('#promptLibraryLayer')?.classList.remove('active'); $('#promptLibraryOrb')?.classList.add('show'); }
function renderPromptLibrary(){
  const groups = promptLibraryData.groups || [];
  const canWrite = plCanWrite();
  const gbox = $('#promptLibraryGroups');
  if(gbox){
    gbox.innerHTML = groups.map(g=>{
      const actions = (canWrite && !g.virtual) ? `<span class="pl-group-actions"><button class="pl-icon-btn" data-act="rename" data-id="${g.id}" title="重命名分组" aria-label="重命名分组">✎</button><button class="pl-icon-btn danger" data-act="delete" data-id="${g.id}" title="删除分组" aria-label="删除分组">×</button></span>` : '';
      return `<div class="pl-group ${promptLibraryCurrentGroup===g.id?'active':''}" data-id="${g.id}"><span class="pl-group-name" data-act="select" data-id="${g.id}">${escapeHtml(g.name)}</span>${actions}</div>`;
    }).join('');
    if(!gbox.dataset.delegateBound){
      gbox.dataset.delegateBound = '1';
      gbox.addEventListener('click', async e=>{
        const btn = e.target.closest('[data-act]');
        if(!btn) return;
        const act = btn.dataset.act;
        const id = btn.dataset.id || btn.closest('.pl-group')?.dataset.id;
        if(!id) return;
        e.stopPropagation();
        if(act==='select'){
          promptLibraryCurrentGroup = id;
          renderPromptLibrary();
          return;
        }
        if(act==='rename'){
          if(!plCanWrite()) return alert('当前没有分组编辑权限，请在设置中心开启“提示词库权限共享”，或在本机管理端操作。');
          const oldName = btn.closest('.pl-group')?.querySelector('.pl-group-name')?.textContent || '';
          const name = prompt('请输入新的分组名称', oldName);
          if(!name || !name.trim()) return;
          try{
            await api('/api/prompt_library/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id, name:name.trim(), action:'update'})});
            await loadPromptLibrary();
            toast('分组已重命名');
          }catch(err){ alert(err.message || '分组重命名失败'); }
          return;
        }
        if(act==='delete'){
          if(!plCanWrite()) return alert('当前没有分组删除权限，请在设置中心开启“提示词库权限共享”，或在本机管理端操作。');
          const oldName = btn.closest('.pl-group')?.querySelector('.pl-group-name')?.textContent || '该分组';
          if(!confirm(`确定删除「${oldName}」？\n分组里的提示词模板会自动移动到其他分组，不会删除模板。`)) return;
          try{
            await api('/api/prompt_library/group',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id, action:'delete'})});
            promptLibraryCurrentGroup='all';
            await loadPromptLibrary();
            toast('分组已删除');
          }catch(err){ alert(err.message || '分组删除失败'); }
          return;
        }
      });
    }
  }
  const select = $('#plGroup'); if(select) select.innerHTML = groups.filter(g=>!g.virtual).map(g=>`<option value="${g.id}">${escapeHtml(g.name)}</option>`).join('');
  const q=($('#promptLibrarySearch')?.value||'').toLowerCase(); const type=$('#promptLibraryTypeFilter')?.value||'';
  let list=(promptLibraryData.templates||[]).filter(t=> promptLibraryCurrentGroup==='all' || t.group_id===promptLibraryCurrentGroup);
  if(type) list=list.filter(t=>t.type===type);
  if(q) list=list.filter(t=>JSON.stringify([t.title,t.content,t.tags,t.type]).toLowerCase().includes(q));
  const lbox=$('#promptLibraryList');
  if(lbox) lbox.innerHTML = list.map(t=>`<article class="pl-card"><div class="pl-card-head"><b>${escapeHtml(t.title)}</b><span>${escapeHtml(t.type||'通用')}</span></div><div class="pl-tags">${(t.tags||[]).map(x=>`<em>${escapeHtml(x)}</em>`).join('')}</div><pre>${escapeHtml(t.content||'')}</pre><div class="actions"><button class="primary" data-act="apply" data-id="${t.id}">应用</button><button class="secondary" data-act="copy" data-id="${t.id}">复制</button>${canWrite?`<button class="secondary" data-act="edit" data-id="${t.id}">编辑</button><button class="danger" data-act="delete" data-id="${t.id}">删除</button>`:''}</div></article>`).join('') || '<div class="announcement-empty">暂无提示词模板</div>';
  lbox?.querySelectorAll('button[data-act]').forEach(btn=>btn.addEventListener('click',async()=>{
    const t=(promptLibraryData.templates||[]).find(x=>x.id===btn.dataset.id); if(!t) return;
    const act=btn.dataset.act;
    if(act==='copy'){ await copyTextSmart(t.content||'', '提示词'); toast('提示词已复制'); }
    if(act==='apply'){
      if(standaloneLibrary === 'prompt'){ await window.libraryPanel.applyPrompt(t.content || ''); return; }
      const el=$('#prompts'); if(!el) return;
      if(el.value.trim()) { const mode=confirm('当前提示词不为空，确定替换吗？\n点击“取消”则追加到末尾。')?'replace':'append'; el.value = mode==='replace' ? t.content : (el.value.trim()+"\n\n"+t.content); }
      else el.value=t.content;
      calcEstimate(); setPage('home'); toast('已应用到首页提示词');
    }
    if(act==='edit'){ showPromptLibraryEditor(t); }
    if(act==='delete'){ if(confirm('确定删除这个提示词模板？')){ await api('/api/prompt_library/template',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:t.id, action:'delete'})}); await loadPromptLibrary(); } }
  }));
  $('#newPromptLibraryTemplateBtn')?.classList.toggle('hidden', !canWrite); $('#newPromptLibraryGroupBtn')?.classList.toggle('hidden', !canWrite);
  $('#promptLibraryWindow')?.classList.toggle('prompt-sidebar-pinned', promptLibrarySidebarPinned);
  $('#promptLibraryWindow')?.classList.toggle('prompt-sidebar-collapsed', !promptLibrarySidebarPinned);
  $('#promptSidebarPinBtn')?.classList.toggle('active', promptLibrarySidebarPinned);
}
function showPromptLibraryEditor(t={}){
  promptLibraryEditingId=t.id||''; $('#promptLibraryEditor')?.classList.add('show'); $('#promptLibraryEditorTitle').textContent=t.id?'编辑模板':'新建模板';
  $('#plTitle').value=t.title||''; $('#plGroup').value=t.group_id||'uncategorized'; $('#plType').value=t.type||'通用'; $('#plTags').value=(t.tags||[]).join(', '); $('#plContent').value=t.content||''; $('#plNote').value=t.note||'';
}
function hidePromptLibraryEditor(){ promptLibraryEditingId=''; $('#promptLibraryEditor')?.classList.remove('show'); }
function setupPromptLibrary(){
  $('#promptLibraryBtn')?.addEventListener('click', openPromptLibrary);
  $('#closePromptLibraryWindow')?.addEventListener('click', closePromptLibrary);
  $('#minimizePromptLibraryWindow')?.addEventListener('click', minimizePromptLibrary);
  $('#promptLibraryOrb')?.addEventListener('click', openPromptLibrary);
  $('#promptLibrarySearch')?.addEventListener('input', renderPromptLibrary);
  $('#promptLibraryTypeFilter')?.addEventListener('change', renderPromptLibrary);
  $('#newPromptLibraryTemplateBtn')?.addEventListener('click',()=>showPromptLibraryEditor({group_id:promptLibraryCurrentGroup==='all'?'uncategorized':promptLibraryCurrentGroup}));
  $('#cancelPromptLibraryEditBtn')?.addEventListener('click', hidePromptLibraryEditor);
  $('#newPromptLibraryGroupBtn')?.addEventListener('click', promptLibraryCreateGroup);
  $('#promptSidebarToggleBtn')?.addEventListener('click', e=>{
    e.preventDefault();
    e.stopPropagation();
    if(!promptLibrarySidebarPinned) $('#promptLibraryWindow')?.classList.toggle('prompt-sidebar-peek');
  });
  $('#promptSidebarPinBtn')?.addEventListener('click', e=>{
    e.preventDefault();
    e.stopPropagation();
    promptLibrarySidebarPinned = !promptLibrarySidebarPinned;
    localStorage.setItem(PROMPT_LIBRARY_SIDEBAR_PIN_KEY, promptLibrarySidebarPinned ? '1' : '0');
    const win = $('#promptLibraryWindow');
    win?.classList.remove('prompt-sidebar-peek');
    renderPromptLibrary();
  });
  const promptSidebar = $('#promptLibraryGroupsSidebar');
  promptSidebar?.addEventListener('mouseenter', ()=>{
    if(!promptLibrarySidebarPinned) $('#promptLibraryWindow')?.classList.add('prompt-sidebar-peek');
  });
  promptSidebar?.addEventListener('mouseleave', ()=>{
    if(!promptLibrarySidebarPinned) $('#promptLibraryWindow')?.classList.remove('prompt-sidebar-peek');
  });
  $('#savePromptLibraryTemplateBtn')?.addEventListener('click',async()=>{ const body={ id:promptLibraryEditingId, title:$('#plTitle').value, group_id:$('#plGroup').value, type:$('#plType').value, tags:$('#plTags').value, content:$('#plContent').value, note:$('#plNote').value }; await api('/api/prompt_library/template',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); hidePromptLibraryEditor(); await loadPromptLibrary(); toast('提示词模板已保存'); });
  makeFloatingBox('promptLibraryWindow','promptLibraryHead','promptLibraryResize');
  makeFloatingBox('promptLibraryOrb','promptLibraryOrb',null);
  setupPromptLibraryHardBindings();
}
let floatingZIndex = 420;
function bringFloatingLayer(layerSelector, windowSelector){
  floatingZIndex += 2;
  const layer = $(layerSelector);
  const win = $(windowSelector);
  if(layer) layer.style.zIndex = String(floatingZIndex);
  if(win) win.style.zIndex = String(floatingZIndex + 1);
}
function makeFloatingBox(boxId, headId, resizeId){
  const box=$('#'+boxId), head=$('#'+headId), resize=resizeId?$('#'+resizeId):null; if(!box||!head||box.dataset.floatReady) return; box.dataset.floatReady='1';
  if(standaloneLibrary && (boxId === 'assetLibraryWindow' || boxId === 'promptLibraryWindow')){
    if(resize){
      let origin = null;
      let pendingSize=null, resizeFrame=0;
      const flushResize=()=>{resizeFrame=0;if(pendingSize){window.libraryPanel.resize(pendingSize);pendingSize=null;}};
      resize.addEventListener('pointerdown', event=>{
        if(event.button !== 0) return;
        origin = {x:event.clientX, y:event.clientY, width:window.outerWidth, height:window.outerHeight};
        try{ resize.setPointerCapture(event.pointerId); }catch{}
        event.preventDefault(); event.stopPropagation();
      });
      resize.addEventListener('pointermove', event=>{
        if(!origin) return;
        pendingSize={width:origin.width + event.clientX - origin.x, height:origin.height + event.clientY - origin.y};
        if(!resizeFrame) resizeFrame=requestAnimationFrame(flushResize);
      });
      const finish = ()=>{origin=null;cancelAnimationFrame(resizeFrame);flushResize();};
      resize.addEventListener('pointerup', finish); resize.addEventListener('pointercancel', finish); resize.addEventListener('lostpointercapture', finish);
    }
    return;
  }
  const bring = ()=>{ const layer = box.closest('.prompt-library-layer,.asset-library-layer,.chat-popout-modal'); if(layer){ floatingZIndex += 2; layer.style.zIndex = String(floatingZIndex); box.style.zIndex = String(floatingZIndex + 1); } };
  box.addEventListener('mousedown', bring, true);
  let dragging=false, sx=0, sy=0, sl=0, st=0; head.addEventListener('mousedown',e=>{ bring(); if(e.target.closest('button,input,select,textarea')) return; dragging=true; sx=e.clientX; sy=e.clientY; const r=box.getBoundingClientRect(); sl=r.left; st=r.top; e.preventDefault(); });
  document.addEventListener('mousemove',e=>{ if(!dragging) return; box.style.left=Math.max(0,sl+e.clientX-sx)+'px'; box.style.top=Math.max(0,st+e.clientY-sy)+'px'; }); document.addEventListener('mouseup',()=>dragging=false);
  if(resize){
    const isAgentBox = boxId === 'agentFloatingWindow';
    let rs=false,rw=0,rh=0,pendingW=0,pendingH=0;
    const startResize = e=>{
      rs=true; sx=e.clientX; sy=e.clientY;
      const r=box.getBoundingClientRect(); rw=r.width; rh=r.height;
      pendingW=rw; pendingH=rh;
      box.classList.toggle('agent-resizing', isAgentBox);
      e.preventDefault(); e.stopPropagation();
    };
    const moveResize = e=>{
      if(!rs) return;
      const maxW = Math.max(isAgentBox ? 540 : 520, window.innerWidth - Math.max(20, box.getBoundingClientRect().left));
      const maxH = Math.max(isAgentBox ? 480 : 420, window.innerHeight - Math.max(20, box.getBoundingClientRect().top));
      pendingW=Math.min(maxW,Math.max(isAgentBox ? 540 : 520,rw+e.clientX-sx));
      pendingH=Math.min(maxH,Math.max(isAgentBox ? 480 : 420,rh+e.clientY-sy));
      if(isAgentBox) applyAgentWindowSize(pendingW,pendingH,false);
      else { box.style.width=pendingW+'px'; box.style.height=pendingH+'px'; }
    };
    const finishResize = ()=>{
      if(!rs) return;
      rs=false;
      box.classList.remove('agent-resizing');
      if(isAgentBox) applyAgentWindowSize(pendingW,pendingH,true);
    };
    resize.addEventListener('pointerdown', e=>{
      if(e.button !== undefined && e.button !== 0) return;
      try{ resize.setPointerCapture(e.pointerId); }catch{}
      startResize(e);
    });
    document.addEventListener('pointermove', moveResize);
    document.addEventListener('pointerup', finishResize);
    document.addEventListener('pointercancel', finishResize);
  }
}

// V14.10.33 Asset Library
const ASSET_SIDEBAR_PIN_KEY = 'LAIG_ASSET_SIDEBAR_PINNED';
const assetState = { ready:false, groups:[], assets:[], allAssets:[], currentGroup:'', selected:new Set(), batch:false, isHost:false, settings:{}, clientId:'', sidebarPinned:localStorage.getItem(ASSET_SIDEBAR_PIN_KEY)==='1', searchAll:false, editingGroupId:'', collapsedGroups:new Set(), draggingAssetId:'', draggingGroupId:'', groupDropIntent:null, groupDragPreview:null, groupDropSaving:false, groupDragJustEnded:0, assetDragJustEnded:0, reorderTarget:null };
const assetNativeDragPrepare = new Map();
let assetNativeDragHoverTimer = 0;
let assetNativeDragHoverId = '';
let assetGroupPointerDrag = null;
let assetCardPointerDrag = null;
let assetNativeDragHandoffId = '';
const assetOverlayScrollbars = new WeakMap();
function assetNativeDragPayload(asset){
  return {id:asset.id,name:asset.original_name || asset.name || '',size:asset.size,version:asset.updated_at || '',clientId:getClientId(),publicAccess:getPublicAccess()};
}
function cancelAssetNativeDragHover(){
  if(assetNativeDragHoverTimer) clearTimeout(assetNativeDragHoverTimer);
  assetNativeDragHoverTimer=0;
  assetNativeDragHoverId='';
}
function assetPrepareNativeDrag(asset){
  if(!asset?.id || typeof window.electronAPI?.prepareAssetDrag !== 'function') return null;
  const key=[asset.id,asset.updated_at || '',asset.size || '',asset.original_name || asset.name || ''].join('|');
  if(assetNativeDragPrepare.has(key)) return assetNativeDragPrepare.get(key);
  const promise=Promise.resolve(window.electronAPI.prepareAssetDrag(assetNativeDragPayload(asset))).then(result=>{
    if(!result?.ok) throw new Error(result?.error || '无法准备资产副本');
    return result;
  }).catch(error=>{
    assetNativeDragPrepare.delete(key);
    throw error;
  });
  assetNativeDragPrepare.set(key,promise);
  return promise;
}
function assetStartNativeDrag(asset, card){
  if(!asset?.id || typeof window.electronAPI?.startAssetDrag !== 'function') return false;
  card?.classList.add('dragging');
  Promise.resolve(window.electronAPI.startAssetDrag(assetNativeDragPayload(asset))).then(result=>{
    if(!result?.ok) throw new Error(result?.error || '外拖失败');
  }).catch(error=>toast(`资产外拖失败：${error.message || error}`)).finally(()=>{
    assetState.draggingAssetId='';
    clearAssetReorderTargets();
    hideDragOriginalBadge();
    card?.classList.remove('dragging');
    $$('.asset-group-row.asset-drop-target').forEach(x=>x.classList.remove('asset-drop-target'));
    if(assetNativeDragHandoffId===asset.id) assetNativeDragHandoffId='';
  });
  return true;
}
function assetGroupById(id){ return (assetState.groups||[]).find(g=>g.id===id) || {}; }
function clearAssetGroupDropTargets(){
  assetState.groupDropIntent=null;
  $$('.asset-group-row.group-drop-before,.asset-group-row.group-drop-after,.asset-group-row.group-drop-inside').forEach(row=>row.classList.remove('group-drop-before','group-drop-after','group-drop-inside'));
  $('#assetGroupTree')?.classList.remove('group-drop-root');
}
function assetGroupRowLevel(row){
  const level=Number.parseInt(row?.dataset?.groupLevel||'0',10);
  return Number.isFinite(level) && level>=0 ? level : 0;
}
function assetVisibleGroupSubtreeRows(row){
  if(!row) return [];
  const rows=[row];
  const baseLevel=assetGroupRowLevel(row);
  let next=row.nextElementSibling;
  while(next){
    if(next.classList.contains('asset-tree-section')) break;
    if(!next.classList.contains('asset-group-row')) break;
    if(assetGroupRowLevel(next)<=baseLevel) break;
    rows.push(next);
    next=next.nextElementSibling;
  }
  return rows;
}
function assetGroupPreviewContainsPoint(event){
  const placeholder=assetState.groupDragPreview?.placeholder;
  if(!placeholder?.isConnected) return false;
  const rect=placeholder.getBoundingClientRect();
  return event.clientX>=rect.left && event.clientX<=rect.right && event.clientY>=rect.top && event.clientY<=rect.bottom;
}
function assetGroupDropRowForEvent(event){
  const direct=event.target?.closest?.('.asset-group-row');
  if(direct && !direct.classList.contains('asset-group-preview-row') && !direct.classList.contains('group-drag-origin') && !direct.classList.contains('group-drag-origin-child')) return direct;
  const tree=$('#assetGroupTree');
  if(!tree) return null;
  const rows=Array.from(tree.children).filter(row=>row.classList.contains('asset-group-row') && !row.classList.contains('group-drag-origin') && !row.classList.contains('group-drag-origin-child'));
  let previous=null;
  for(const row of rows){
    const rect=row.getBoundingClientRect();
    if(event.clientY>=rect.top && event.clientY<=rect.bottom) return row;
    if(event.clientY<rect.top){
      if(!previous) return row;
      const previousRect=previous.getBoundingClientRect();
      return event.clientY-previousRect.bottom <= rect.top-event.clientY ? previous : row;
    }
    previous=row;
  }
  if(previous && event.clientY<=previous.getBoundingClientRect().bottom+12) return previous;
  return null;
}
function clearAssetGroupLivePreview(){
  const preview=assetState.groupDragPreview;
  if(!preview) return;
  preview.placeholder?.remove();
  (preview.sourceRows||[]).forEach(row=>row.classList.remove('group-drag-origin','group-drag-origin-child','group-dragging'));
  assetState.groupDragPreview=null;
}
function assetBeginGroupLivePreview(row){
  clearAssetGroupLivePreview();
  const tree=$('#assetGroupTree');
  const sourceRows=assetVisibleGroupSubtreeRows(row);
  if(!tree || !sourceRows.length) return;
  const placeholder=document.createElement('div');
  placeholder.className='asset-group-live-preview';
  placeholder.setAttribute('aria-hidden','true');
  const originalLevels=sourceRows.map(sourceRow=>assetGroupRowLevel(sourceRow));
  sourceRows.forEach((sourceRow,index)=>{
    const clone=sourceRow.cloneNode(true);
    clone.removeAttribute('draggable');
    clone.removeAttribute('data-id');
    clone.classList.remove('active','group-draggable','group-dragging','group-drop-before','group-drop-after','group-drop-inside','asset-drop-target');
    clone.classList.add('asset-group-preview-row');
    clone.querySelectorAll('button,input').forEach(control=>control.setAttribute('tabindex','-1'));
    clone.dataset.previewIndex=String(index);
    placeholder.appendChild(clone);
  });
  let sectionHeader=row.previousElementSibling;
  while(sectionHeader && !sectionHeader.classList.contains('asset-tree-section')) sectionHeader=sectionHeader.previousElementSibling;
  let sectionEnd=sectionHeader?.nextElementSibling||null;
  while(sectionEnd && !sectionEnd.classList.contains('asset-tree-section')) sectionEnd=sectionEnd.nextElementSibling;
  tree.insertBefore(placeholder,row);
  const preview={placeholder,sourceRows,originalLevels,sourceBaseLevel:originalLevels[0]||0,sectionEnd,intentKey:'origin'};
  assetState.groupDragPreview=preview;
  requestAnimationFrame(()=>{
    if(assetState.groupDragPreview!==preview) return;
    sourceRows.forEach((sourceRow,index)=>sourceRow.classList.add(index===0?'group-drag-origin':'group-drag-origin-child'));
  });
}
function assetResetGroupLivePreview(){
  const tree=$('#assetGroupTree');
  const preview=assetState.groupDragPreview;
  const sourceRow=preview?.sourceRows?.[0];
  if(!tree || !preview?.placeholder || !sourceRow?.isConnected || preview.intentKey==='origin') return;
  const beforeRects=new Map(Array.from(tree.children).filter(node=>node.classList.contains('asset-group-row')).map(node=>[node,node.getBoundingClientRect()]));
  preview.placeholder.querySelectorAll('.asset-group-preview-row').forEach((clone,index)=>{
    const level=preview.originalLevels[index]||0;
    clone.dataset.groupLevel=String(level);
    clone.style.paddingLeft=`${10+level*16}px`;
    const prefix=clone.querySelector('.asset-folder-icon');
    if(prefix) prefix.textContent=level>0?'-'.repeat(level*2):'';
  });
  tree.insertBefore(preview.placeholder,sourceRow);
  preview.placeholder.removeAttribute('data-drop-mode');
  preview.intentKey='origin';
  assetAnimateGroupPreviewShift(tree,beforeRects);
}
function assetGroupPreviewInsertionRef(row,intent,preview){
  if(intent.mode==='root') return preview.sectionEnd?.isConnected ? preview.sectionEnd : null;
  if(intent.mode==='before') return row;
  const sourceRows=new Set(preview.sourceRows||[]);
  const targetLevel=assetGroupRowLevel(row);
  let next=row?.nextElementSibling||null;
  while(next){
    const following=next.nextElementSibling;
    if(next===preview.placeholder || sourceRows.has(next)){ next=following; continue; }
    if(next.classList.contains('asset-tree-section')) break;
    if(!next.classList.contains('asset-group-row') || assetGroupRowLevel(next)<=targetLevel) break;
    next=following;
  }
  return next;
}
function assetAnimateGroupPreviewShift(tree,beforeRects){
  if(!tree || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
  Array.from(tree.children).forEach(row=>{
    const before=beforeRects.get(row);
    if(!before || !row.classList.contains('asset-group-row') || row.classList.contains('group-drag-origin') || row.classList.contains('group-drag-origin-child')) return;
    const delta=before.top-row.getBoundingClientRect().top;
    if(Math.abs(delta)<1 || typeof row.animate!=='function') return;
    row.getAnimations?.().forEach(animation=>animation.cancel());
    row.animate([{transform:`translateY(${delta}px)`},{transform:'translateY(0)'}],{duration:150,easing:'cubic-bezier(.2,.8,.2,1)'});
  });
}
function assetPlaceGroupLivePreview(row,intent){
  const tree=$('#assetGroupTree');
  const preview=assetState.groupDragPreview;
  if(!tree || !preview?.placeholder || !intent) return;
  const intentKey=[intent.mode,intent.targetId,intent.parentId,intent.beforeId].join('|');
  if(preview.intentKey===intentKey) return;
  const beforeRects=new Map(Array.from(tree.children).filter(node=>node.classList.contains('asset-group-row')).map(node=>[node,node.getBoundingClientRect()]));
  const projectedBaseLevel=intent.mode==='root' ? 0 : assetGroupRowLevel(row)+(intent.mode==='inside'?1:0);
  const levelDelta=projectedBaseLevel-preview.sourceBaseLevel;
  preview.placeholder.querySelectorAll('.asset-group-preview-row').forEach((clone,index)=>{
    const level=Math.max(0,(preview.originalLevels[index]||0)+levelDelta);
    clone.dataset.groupLevel=String(level);
    clone.style.paddingLeft=`${10+level*16}px`;
    const prefix=clone.querySelector('.asset-folder-icon');
    if(prefix) prefix.textContent=level>0?'-'.repeat(level*2):'';
  });
  const reference=assetGroupPreviewInsertionRef(row,intent,preview);
  tree.insertBefore(preview.placeholder,reference);
  preview.placeholder.dataset.dropMode=intent.mode;
  preview.intentKey=intentKey;
  assetAnimateGroupPreviewShift(tree,beforeRects);
}
function assetPointInsideRect(event,rect,padding=0){
  return !!rect && event.clientX>=rect.left-padding && event.clientX<=rect.right+padding && event.clientY>=rect.top-padding && event.clientY<=rect.bottom+padding;
}
function assetStartGroupPointerDrag(event,row){
  if(event.button!==0 || event.target.closest('[data-group-toggle],[data-group-edit],button,input')) return;
  const group=assetGroupById(row?.dataset.id);
  if(!group.id || !assetCanEdit(group)) return;
  assetGroupPointerDrag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,row,groupId:group.id,active:false};
}
function assetMoveGroupPointerDrag(event){
  const drag=assetGroupPointerDrag;
  if(!drag || (drag.pointerId!==undefined && event.pointerId!==undefined && drag.pointerId!==event.pointerId)) return;
  if(!drag.active){
    if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<6) return;
    if(!drag.row?.isConnected){ assetGroupPointerDrag=null; return; }
    drag.active=true;
    assetState.draggingGroupId=drag.groupId;
    assetState.groupDropIntent=null;
    drag.row.classList.add('group-dragging');
    assetBeginGroupLivePreview(drag.row);
    document.body.classList.add('asset-group-pointer-dragging');
  }
  if(event.cancelable) event.preventDefault();
  const tree=$('#assetGroupTree');
  const treeRect=tree?.getBoundingClientRect();
  if(!tree || !assetPointInsideRect(event,treeRect,4)){
    clearAssetGroupDropTargets();
    assetResetGroupLivePreview();
    return;
  }
  if(assetGroupPreviewContainsPoint(event) && assetState.groupDropIntent) return;
  const hoverTarget=document.elementFromPoint(event.clientX,event.clientY);
  const hoverEvent={target:hoverTarget,clientX:event.clientX,clientY:event.clientY};
  const row=assetGroupDropRowForEvent(hoverEvent);
  const intent=assetGroupDropIntentForEvent(hoverEvent,row,drag.groupId);
  if(!intent){ clearAssetGroupDropTargets(); assetResetGroupLivePreview(); return; }
  markAssetGroupDropTarget(row,intent);
  if(event.clientY<treeRect.top+32) tree.scrollTop-=12;
  else if(event.clientY>treeRect.bottom-32) tree.scrollTop+=12;
  assetUpdateOverlayScrollbar(tree,true);
}
function assetFinishGroupPointerDrag(event,cancel=false){
  const drag=assetGroupPointerDrag;
  if(!drag || (drag.pointerId!==undefined && event?.pointerId!==undefined && drag.pointerId!==event.pointerId)) return;
  assetGroupPointerDrag=null;
  document.body.classList.remove('asset-group-pointer-dragging');
  if(!drag.active) return;
  if(event?.cancelable) event.preventDefault();
  const intent=cancel?null:assetState.groupDropIntent;
  clearAssetGroupDropTargets();
  assetState.draggingGroupId='';
  assetState.groupDragJustEnded=Date.now();
  if(!intent){ clearAssetGroupLivePreview(); return; }
  assetState.groupDropSaving=true;
  assetMoveGroupTree(drag.groupId,intent.parentId,intent.beforeId).catch(error=>toast(error.message||'分类目录调整失败'));
}
function assetGroupDropAllowed(sourceId, parentId=''){
  const source=assetGroupById(sourceId);
  if(!source.id || !assetCanEdit(source)) return false;
  if(!parentId) return true;
  if(assetDescendantGroupIds(sourceId).has(parentId)) return false;
  const parent=assetGroupById(parentId);
  return !!parent.id && assetCanEdit(parent);
}
function assetGroupDropIntentForEvent(event,row,sourceId){
  if(!sourceId) return null;
  if(!row) return assetGroupDropAllowed(sourceId,'') ? {sourceId,targetId:'',parentId:'',beforeId:'',mode:'root'} : null;
  const targetId=String(row.dataset.id||'');
  if(!targetId || targetId===sourceId) return null;
  const target=assetGroupById(targetId);
  if(!target.id) return null;
  const rect=row.getBoundingClientRect();
  const ratio=rect.height ? (event.clientY-rect.top)/rect.height : .5;
  let mode='inside';
  let parentId=targetId;
  let beforeId='';
  if(ratio<.3){
    mode='before';
    parentId=String(target.parent_id||'');
    beforeId=targetId;
  }else if(ratio>.7){
    mode='after';
    parentId=String(target.parent_id||'');
    const siblings=(assetState.groups||[]).filter(group=>group.id!==sourceId && String(group.parent_id||'')===parentId).sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0));
    const targetIndex=siblings.findIndex(group=>group.id===targetId);
    beforeId=targetIndex>=0 ? (siblings[targetIndex+1]?.id||'') : '';
  }
  if((mode==='before' || mode==='after') && !assetCanEdit(target)) return null;
  if(!assetGroupDropAllowed(sourceId,parentId)) return null;
  return {sourceId,targetId,parentId,beforeId,mode};
}
function markAssetGroupDropTarget(row,intent){
  clearAssetGroupDropTargets();
  if(!intent) return;
  assetState.groupDropIntent=intent;
  if(intent.mode==='root') $('#assetGroupTree')?.classList.add('group-drop-root');
  else row?.classList.add(`group-drop-${intent.mode}`);
  assetPlaceGroupLivePreview(row,intent);
}
async function assetMoveGroupTree(groupId,parentId='',beforeId=''){
  try{
    await api('/api/assets/groups/move',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({group_id:groupId,parent_id:parentId||null,before_id:beforeId||null})});
    assetState.currentGroup=groupId;
    if(parentId) assetState.collapsedGroups.delete(parentId);
    await loadAssetLibrary();
    toast('分类目录位置已调整');
  }finally{
    assetState.groupDropSaving=false;
    clearAssetGroupLivePreview();
  }
}
function assetGroupHasChildren(id){ return (assetState.groups||[]).some(group=>String(group.parent_id||'')===String(id||'')); }
function assetToggleGroupChildren(id){
  if(!id || !assetGroupHasChildren(id)) return false;
  assetState.collapsedGroups.has(id) ? assetState.collapsedGroups.delete(id) : assetState.collapsedGroups.add(id);
  renderAssetLibrary();
  return true;
}
function assetCanEdit(row={}){ return assetState.isHost || row.permission === 'host' || row.permission === 'owner' || row.owner_client_id === assetState.clientId; }
function assetCanUploadToCurrentGroup(){ const g = assetGroupById(assetState.currentGroup); return !!assetState.currentGroup && assetCanEdit(g); }
function assetDescendantGroupIds(groupId){
  const start = String(groupId || '');
  const out = new Set();
  const walk = (id)=>{
    if(!id || out.has(id)) return;
    out.add(id);
    (assetState.groups || []).filter(g=>String(g.parent_id || '') === id).forEach(g=>walk(g.id));
  };
  walk(start);
  return out;
}
function assetRecursiveCountMap(){
  const direct = new Map();
  (assetState.allAssets || []).forEach(a=>direct.set(a.group_id,(direct.get(a.group_id)||0)+1));
  const children = new Map();
  (assetState.groups || []).forEach(g=>{
    const parentId=String(g.parent_id||'');
    if(!children.has(parentId)) children.set(parentId,[]);
    children.get(parentId).push(g);
  });
  const memo = new Map();
  const count = (id)=>{
    if(memo.has(id)) return memo.get(id);
    let n = direct.get(id) || 0;
    (children.get(String(id||'')) || []).forEach(g=>{ n += count(g.id); });
    memo.set(id, n);
    return n;
  };
  (assetState.groups || []).forEach(g=>count(g.id));
  return memo;
}
function assetFormatSize(n=0){ n=Number(n||0); if(n>1024*1024) return (n/1024/1024).toFixed(1)+' MB'; if(n>1024) return (n/1024).toFixed(1)+' KB'; return n+' B'; }
function assetGroupPath(groupId){
  const names=[];
  const visited=new Set();
  let id=String(groupId||'');
  while(id && !visited.has(id)){
    visited.add(id);
    const group=assetGroupById(id);
    if(!group.id) break;
    names.unshift(group.name||'未命名分组');
    id=String(group.parent_id||'');
  }
  return names.join(' / ');
}
function assetTypeLabel(asset={}){
  const isPsd=/\.ps[db]$/i.test(String(asset.name||asset.original_name||asset.local_path||''));
  const typeName=isPsd?'Photoshop 源文件':asset.type==='image'?'图片':asset.type==='video'?'视频':asset.type==='audio'?'音频':'附件';
  return [typeName, asset.mime_type||asset.mimeType||''].filter(Boolean).join(' · ');
}
function assetAccessLabel(asset={}){
  const owner=asset.owner_name||asset.owner_client_id||'未知所有者';
  const access=!assetCanEdit(asset)?'共享只读':(asset.shared?'已共享 · 可管理':'可管理');
  return `${owner} · ${access}`;
}
function assetPreviewMeta(asset={}){
  const displayName=asset.name||asset.original_name||'未命名素材';
  const originalName=asset.original_name||'';
  const filename=originalName && originalName!==displayName ? `${displayName}\n原文件：${originalName}` : displayName;
  return {
    ...asset,
    assetPreview:true,
    filename,
    fileType:asset.type||'file',
    fileTypeLabel:assetTypeLabel(asset),
    mimeType:asset.mime_type||'',
    size_bytes:Number(asset.size||0),
    fileSizeLabel:assetFormatSize(asset.size),
    groupName:assetGroupById(asset.group_id).name||'',
    groupPath:assetGroupPath(asset.group_id)||'-',
    ownerName:asset.owner_name||asset.owner_client_id||'',
    accessLabel:assetAccessLabel(asset),
    localPath:asset.local_path||'',
    source_url:asset.source_url||asset.url||'',
    fullUrl:asset.url||asset.source_url||'',
    remoteUrl:asset.url||asset.source_url||'',
    thumbUrl:asset.thumb_url||'',
    hasVisualPreview:!!asset.thumb_url,
    url:asset.url||asset.source_url||'',
    stream_url:asset.url||asset.source_url||'',
    download_url:asset.download_url||asset.url||asset.source_url||''
  };
}
let assetTextFitRaf=0;
let assetTextResizeObserver=null;
let assetTextMeasureContext=null;
const assetTextFitCache=new Map();
function assetBestTextSize(text,width,minSize,maxSize,lines,fontFamily,fontWeight){
  if(!assetTextMeasureContext){
    const canvas=document.createElement('canvas');
    assetTextMeasureContext=canvas.getContext('2d');
  }
  if(!assetTextMeasureContext) return minSize;
  const cacheKey=[text,Math.round(width),minSize,maxSize,lines,fontWeight,fontFamily].join('|');
  if(assetTextFitCache.has(cacheKey)) return assetTextFitCache.get(cacheKey);
  let low=minSize, high=maxSize, best=minSize;
  for(let i=0;i<6;i++){
    const size=(low+high)/2;
    assetTextMeasureContext.font=`${fontWeight} ${size}px ${fontFamily}`;
    const usableWidth=Math.max(1,width-size);
    const textWidth=assetTextMeasureContext.measureText(String(text||'')).width;
    if(textWidth<=usableWidth*lines){
      best=size;
      low=size;
    }else{
      high=size;
    }
  }
  best=Math.floor(best*10)/10;
  if(assetTextFitCache.size>2400) assetTextFitCache.clear();
  assetTextFitCache.set(cacheKey,best);
  return best;
}
function fitAssetTextElement(target,fontFamily){
  const {el,minSize,maxSize,lines,width,text}=target;
  if(!el || el.querySelector('input') || !width) return;
  const fontWeight=el.classList.contains('asset-name')?900:800;
  const size=assetBestTextSize(text,width,minSize,maxSize,lines,fontFamily,fontWeight);
  el.style.fontSize=`${size}px`;
  el.style.lineHeight='1.2';
  el.style.height=`${Math.ceil(size*1.2*lines)}px`;
}
function scheduleAssetTextFit(includeGroups=true){
  if(assetTextFitRaf) cancelAnimationFrame(assetTextFitRaf);
  assetTextFitRaf=requestAnimationFrame(()=>{
    assetTextFitRaf=0;
    const targets=$$('#assetGrid .asset-name').map(el=>({el,minSize:9.5,maxSize:13,lines:2,width:el.clientWidth,text:el.textContent||''}));
    if(includeGroups) targets.push(...$$('#assetGroupTree .asset-group-name').map(el=>({el,minSize:9.5,maxSize:13,lines:3,width:el.clientWidth,text:el.textContent||''})));
    const fontFamily=getComputedStyle(document.body).fontFamily||'sans-serif';
    targets.forEach(target=>fitAssetTextElement(target,fontFamily));
  });
}
function observeAssetTextFit(){
  const win=$('#assetLibraryWindow');
  if(!win || !window.ResizeObserver || assetTextResizeObserver) return;
  assetTextResizeObserver=new ResizeObserver(scheduleAssetTextFit);
  assetTextResizeObserver.observe(win);
}
function assetIcon(type){ return type==='video'?'🎬':type==='image'?'🖼':'📄'; }
function assetActionSvg(type){
  if(type === 'copy') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h10v12H8zM6 16H4V4h12v2" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  if(type === 'download') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10m0 0l-4-4m4 4l4-4M5 20h14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 11v6m4-6v6M9 7l1-3h4l1 3m-8 0l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function assetSortRowsForView(rows=[]){
  return [...rows].sort((a,b)=>{
    const aOrder=Number(a?.sort_order);
    const bOrder=Number(b?.sort_order);
    if(Number.isFinite(aOrder) && Number.isFinite(bOrder) && aOrder!==bOrder) return aOrder-bOrder;
    if(Number.isFinite(aOrder) && !Number.isFinite(bOrder)) return -1;
    if(!Number.isFinite(aOrder) && Number.isFinite(bOrder)) return 1;
    return String(a?.created_at||'').localeCompare(String(b?.created_at||''));
  });
}
function assetApplyLoadedFilter(){
  if(!assetState.currentGroup){
    assetState.assets=[];
    assetState.selected.clear();
    return;
  }
  const scopeIds=assetDescendantGroupIds(assetState.currentGroup);
  const query=($('#assetLibrarySearch')?.value||'').trim().toLowerCase();
  const searchEveryGroup=assetState.searchAll && !!query;
  assetState.assets=assetSortRowsForView((assetState.allAssets||[]).filter(asset=>{
    if(!searchEveryGroup && !scopeIds.has(String(asset.group_id||''))) return false;
    return !query || String(asset.name||'').toLowerCase().includes(query);
  }));
  const visibleIds=new Set(assetState.assets.map(asset=>asset.id));
  assetState.selected.forEach(id=>{ if(!visibleIds.has(id)) assetState.selected.delete(id); });
}
let assetLibraryLoadSequence = 0;
function renderAssetLoadStatus(){
  const status = $('#assetLoadStatus');
  if(!status) return;
  const emptyState = !assetState.ready;
  const unavailable = emptyState || assetState.loading || !!assetState.loadError;
  const canManageCurrentGroup = !!assetState.currentGroup && assetCanEdit(assetGroupById(assetState.currentGroup));
  const canUploadCurrentGroup = assetCanUploadToCurrentGroup();
  status.hidden = !assetState.loading && !assetState.loadError;
  $('#assetLoadMessage').textContent = assetState.loadError || (assetState.loading ? '正在读取资产库...' : '');
  status.classList.toggle('error', !!assetState.loadError);
  status.classList.toggle('empty-state', emptyState);
  $('.asset-library-main')?.classList.toggle('load-empty', emptyState);
  $('#assetLibraryWindow')?.classList.toggle('asset-data-unavailable', unavailable);
  $('#assetLoadRetryBtn').hidden = !assetState.loadError;
  $('#assetLibrarySearch').disabled = emptyState;
  $('#assetSearchAllBtn').disabled = emptyState;
  $('#assetBatchToggleBtn').disabled = unavailable;
  $('#assetNewProjectBtn').disabled = unavailable;
  $('#assetNewChildGroupBtn').disabled = unavailable;
  $('#assetRenameGroupBtn').disabled = unavailable || !canManageCurrentGroup;
  $('#assetDeleteGroupBtn').disabled = unavailable || !canManageCurrentGroup;
  $('#assetShareCurrentGroupBtn').disabled = unavailable || !canManageCurrentGroup;
  $('#assetUploadTopBtn').disabled = unavailable || !canUploadCurrentGroup;
  $('#assetFileInput').disabled = unavailable || !canUploadCurrentGroup;
  ['#assetSelectAllBtn','#assetInvertBtn','#assetClearSelectionBtn','#assetDownloadSelectedBtn','#assetShareSelectedBtn','#assetDeleteSelectedBtn'].forEach(selector=>{
    const button=$(selector);
    if(button) button.disabled=unavailable;
  });
  $('#assetGrid')?.querySelectorAll('.asset-card-actions button').forEach(button=>{button.disabled=unavailable;});
  if($('#assetDropStatus')) $('#assetDropStatus').textContent = unavailable
    ? (assetState.loading ? '正在读取资产库...' : '资产库不可用，恢复目录后再操作')
    : (assetState.currentGroup ? (canUploadCurrentGroup ? '拖入文件到右侧任意位置即可上传' : '共享资产为只读，只能查看、下载、复制资产和使用') : '请先新建或选择一个资产库');
  if(!assetState.ready){
    if($('#assetCurrentGroupTitle')) $('#assetCurrentGroupTitle').textContent = assetState.loadError ? '资产库暂时无法读取' : '正在读取资产库';
    if($('#assetCurrentGroupMeta')) $('#assetCurrentGroupMeta').textContent = assetState.loadError ? '读取失败时，本程序没有创建空索引或删除文件。请检查资产库目录后重试。' : '';
    if($('#assetGroupTree')) $('#assetGroupTree').innerHTML = '';
    if($('#assetGrid')) $('#assetGrid').innerHTML = '';
  }
}
async function loadAssetLibrary(){
  const sequence = ++assetLibraryLoadSequence;
  assetState.loading = true;
  assetState.loadError = '';
  renderAssetLoadStatus();
  try{
    const ret = await api('/api/assets/init');
    if(sequence !== assetLibraryLoadSequence) return;
    if(!ret || !Array.isArray(ret.groups) || !Array.isArray(ret.assets)) throw new Error('资产库返回数据异常，原有内容未清空，请重试。');
    assetState.ready = true; assetState.groups = ret.groups || []; assetState.allAssets = ret.assets || []; assetState.assets = ret.assets || []; assetState.isHost = !!ret.is_host; assetState.clientId = ret.client_id || ''; assetState.settings = ret.settings || {};
    if(!assetState.currentGroup || !assetState.groups.some(g=>g.id===assetState.currentGroup)) assetState.currentGroup = assetState.groups[0]?.id || '';
    if($('#assetLibraryDir')) $('#assetLibraryDir').value = assetState.settings.dir || '';
    assetApplyLoadedFilter();
    renderAssetLibrary();
  }catch(e){
    if(sequence !== assetLibraryLoadSequence) return;
    assetState.loadError = e.message || '资产库加载失败，请检查网络目录后重试。';
  }finally{
    if(sequence === assetLibraryLoadSequence){ assetState.loading = false; renderAssetLoadStatus(); }
  }
}
async function loadAssetAssets({skipTree=true}={}){
  assetApplyLoadedFilter();
  renderAssetLibrary({skipTree});
}
function assetUpdateOverlayScrollbar(scroller,show=false){
  const state=assetOverlayScrollbars.get(scroller);
  if(!state || !scroller?.isConnected) return;
  const maxScroll=Math.max(0,scroller.scrollHeight-scroller.clientHeight);
  const scrollerRect=scroller.getBoundingClientRect();
  const parentRect=state.parent.getBoundingClientRect();
  if(maxScroll<2 || scrollerRect.height<20 || scrollerRect.width<20){
    state.thumb.hidden=true;
    state.thumb.classList.remove('active');
    return;
  }
  const viewportHeight=Math.max(1,scroller.clientHeight);
  const thumbHeight=Math.max(28,Math.min(viewportHeight,viewportHeight*viewportHeight/scroller.scrollHeight));
  const travel=Math.max(0,viewportHeight-thumbHeight);
  const thumbTop=scrollerRect.top-parentRect.top+(maxScroll ? (scroller.scrollTop/maxScroll)*travel : 0);
  state.thumb.hidden=false;
  state.thumb.style.height=`${thumbHeight}px`;
  state.thumb.style.top=`${thumbTop}px`;
  state.thumb.style.left=`${Math.max(0,scrollerRect.right-parentRect.left-7)}px`;
  state.metrics={maxScroll,travel};
  if(!show) return;
  state.thumb.classList.add('active');
  if(state.hideTimer) clearTimeout(state.hideTimer);
  if(!state.dragging){
    state.hideTimer=setTimeout(()=>{
      state.hideTimer=0;
      if(!state.dragging) state.thumb.classList.remove('active');
    },850);
  }
}
function assetBindOverlayScrollbar(scroller){
  if(!scroller || assetOverlayScrollbars.has(scroller)) return;
  const parent=scroller.parentElement;
  if(!parent) return;
  const thumb=document.createElement('span');
  thumb.className='asset-overlay-scroll-thumb';
  thumb.setAttribute('aria-hidden','true');
  parent.appendChild(thumb);
  const state={parent,thumb,hideTimer:0,dragging:null,metrics:null,resizeObserver:null};
  assetOverlayScrollbars.set(scroller,state);
  scroller.addEventListener('scroll',()=>assetUpdateOverlayScrollbar(scroller,true),{passive:true});
  thumb.addEventListener('pointerdown',event=>{
    if(event.button!==0 || thumb.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    state.dragging={pointerId:event.pointerId,startY:event.clientY,startScrollTop:scroller.scrollTop};
    thumb.classList.add('active','dragging');
    try{ thumb.setPointerCapture(event.pointerId); }catch{}
  });
  thumb.addEventListener('pointermove',event=>{
    const drag=state.dragging;
    if(!drag || drag.pointerId!==event.pointerId) return;
    event.preventDefault();
    const metrics=state.metrics;
    if(metrics?.travel>0) scroller.scrollTop=drag.startScrollTop+(event.clientY-drag.startY)*(metrics.maxScroll/metrics.travel);
  });
  const finish=event=>{
    const drag=state.dragging;
    if(!drag || drag.pointerId!==event.pointerId) return;
    state.dragging=null;
    thumb.classList.remove('dragging');
    try{ thumb.releasePointerCapture(event.pointerId); }catch{}
    assetUpdateOverlayScrollbar(scroller,true);
  };
  thumb.addEventListener('pointerup',finish);
  thumb.addEventListener('pointercancel',finish);
  if(typeof ResizeObserver==='function'){
    state.resizeObserver=new ResizeObserver(()=>assetUpdateOverlayScrollbar(scroller,false));
    state.resizeObserver.observe(scroller);
    state.resizeObserver.observe(parent);
  }
  assetUpdateOverlayScrollbar(scroller,false);
}
function assetRefreshOverlayScrollbars(show=false){
  [$('#assetGroupTree'),$('#assetGrid')].forEach(scroller=>{
    assetBindOverlayScrollbar(scroller);
    assetUpdateOverlayScrollbar(scroller,show);
  });
}
function assetRevealTreeScrollbar(tree){ assetUpdateOverlayScrollbar(tree,true); }
function openAssetLibrary(){ if(window.libraryPanel && !standaloneLibrary && !isLanDesktopClient()){window.libraryPanel.open('asset'); return;} $('#assetLibraryLayer')?.classList.add('active'); $('#assetLibraryOrb')?.classList.remove('show'); bringFloatingLayer('#assetLibraryLayer', '#assetLibraryWindow'); loadAssetLibrary(); }
function closeAssetLibrary(){ if(standaloneLibrary === 'asset'){window.libraryPanel.hide(); return;} $('#assetLibraryLayer')?.classList.remove('active'); $('#assetLibraryOrb')?.classList.remove('show'); }
function minimizeAssetLibrary(){ if(standaloneLibrary === 'asset'){window.libraryPanel.hide(); return;} $('#assetLibraryLayer')?.classList.remove('active'); $('#assetLibraryOrb')?.classList.add('show'); }
function renderAssetLibrary({skipTree=false}={}){
  const tree = $('#assetGroupTree');
  if(tree && !skipTree){
    clearAssetGroupLivePreview();
    const groupCounts = assetRecursiveCountMap();
    const groups = assetState.groups || [];
    const rows = [];
    const renderSection = (title, subtitle, predicate, showHeader=true) => {
      const sectionGroups = groups.filter(predicate);
      if(!sectionGroups.length) return;
      const ids = new Set(sectionGroups.map(g=>g.id));
      const byParent = new Map();
      sectionGroups.forEach(group=>{
        const rawParent=String(group.parent_id||'');
        const parentId=rawParent && ids.has(rawParent) ? rawParent : '';
        if(!byParent.has(parentId)) byParent.set(parentId,[]);
        byParent.get(parentId).push(group);
      });
      byParent.forEach(list=>list.sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0)));
      if(showHeader) rows.push(`<div class="asset-tree-section"><b>${escapeHtml(title)}</b>${subtitle?`<span>${escapeHtml(subtitle)}</span>`:''}</div>`);
      const walk = (parent='', level=0) => {
        (byParent.get(String(parent||''))||[]).forEach(g=>{
          const readonly = g.readonly || g.permission === 'shared_viewer';
          const owner = g.owner_name || g.owner_client_id || '';
          const prefix = level > 0 ? '-'.repeat(level * 2) : '';
          const hasChildren = (byParent.get(String(g.id||''))||[]).length>0;
          const collapsed = hasChildren && assetState.collapsedGroups.has(g.id);
          const draggable = !readonly && assetCanEdit(g);
          const namePart = assetState.editingGroupId === g.id && !readonly
            ? `<input class="asset-group-name-edit" data-group-edit value="${escapeHtml(g.name||'未命名')}" />`
            : `<span class="asset-group-name" title="${escapeHtml(g.name||'未命名')}">${escapeHtml(g.name||'未命名')}</span>`;
          const toggle = hasChildren ? `<button class="asset-group-toggle ${collapsed?'collapsed':''}" data-group-toggle="${escapeHtml(g.id)}" title="${collapsed?'展开子级':'折叠子级'}" aria-label="${collapsed?'展开子级':'折叠子级'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>` : '';
          rows.push(`<div class="asset-group-row ${assetState.currentGroup===g.id?'active':''} ${readonly?'readonly':''} ${draggable?'group-draggable':''} ${hasChildren?'has-children':''}" data-id="${escapeHtml(g.id)}" data-group-level="${level}" data-group-draggable="${draggable?'true':'false'}" draggable="false" style="padding-left:${10+level*16}px"><span class="asset-folder-icon">${prefix}</span>${namePart}${g.shared?'<em class="asset-share-mark">共享</em>':''}${readonly?`<em class="asset-readonly-mark">只读</em>`:''}<span class="count">${groupCounts.get(g.id)||0}</span>${toggle}${owner && readonly ? `<span class="asset-owner-tip" title="来自 ${escapeHtml(owner)}">${escapeHtml(owner)}</span>` : ''}</div>`);
          if(!collapsed) walk(g.id, level+1);
        });
      };
      walk('');
    };
    if(assetState.isHost){
      renderSection('', '', ()=>true, false);
    }else{
      renderSection('我的资产', '只能自己管理', g=>assetCanEdit(g));
      renderSection('共享给我的资产', '只读查看 / 下载 / 使用', g=>!assetCanEdit(g) && (g.shared || g.permission === 'shared_viewer'));
    }
    if(!rows.length){
      rows.push('<div class="asset-empty">暂无分组，点击 + 新建分组。</div>');
    }
    tree.innerHTML = rows.join('');
    const editInput = tree.querySelector('[data-group-edit]');
    if(editInput){ setTimeout(()=>{ editInput.focus(); editInput.select(); }, 0); }
  }
  if(tree) tree.querySelectorAll('.asset-group-row').forEach(row=>row.classList.toggle('active',row.dataset.id===assetState.currentGroup));
  const g = assetGroupById(assetState.currentGroup);
  const searchQuery=($('#assetLibrarySearch')?.value||'').trim();
  const searchingAll=assetState.searchAll && !!searchQuery;
  if($('#assetCurrentGroupTitle')) $('#assetCurrentGroupTitle').textContent = searchingAll ? '全资产库搜索' : (g.name || '暂无资产库');
  if($('#assetCurrentGroupMeta')) $('#assetCurrentGroupMeta').textContent = searchingAll ? `找到 ${assetState.assets.length} 个素材` : (assetState.currentGroup ? `${assetState.assets.length} 个素材` : '暂无资产库，点击新建分组');
  const searchAllBtn=$('#assetSearchAllBtn');
  if(searchAllBtn){
    searchAllBtn.classList.toggle('active',assetState.searchAll);
    searchAllBtn.setAttribute('aria-pressed',assetState.searchAll?'true':'false');
    searchAllBtn.title=assetState.searchAll?'已搜索全部资产，点击恢复当前分类':'搜索全部资产';
  }
  if($('#assetLibrarySearch')) $('#assetLibrarySearch').placeholder=assetState.searchAll?'搜索全部资产':'搜索当前分类';
  if($('#assetClientBadge')) $('#assetClientBadge').textContent = assetState.isHost ? '主机' : '访问端';
  const canManageCurrentGroup = assetCanEdit(g);
  $('#assetShareCurrentGroupBtn')?.classList.toggle('active', !!g.shared);
  if($('#assetShareCurrentGroupBtn')) $('#assetShareCurrentGroupBtn').disabled = !assetState.currentGroup || !canManageCurrentGroup;
  if($('#assetNewChildGroupBtn')) $('#assetNewChildGroupBtn').disabled = !assetState.currentGroup || !canManageCurrentGroup;
  if($('#assetRenameGroupBtn')) $('#assetRenameGroupBtn').disabled = !assetState.currentGroup || !canManageCurrentGroup;
  if($('#assetDeleteGroupBtn')) $('#assetDeleteGroupBtn').disabled = !assetState.currentGroup || !canManageCurrentGroup;
  if($('#assetNewChildGroupBtn')) $('#assetNewChildGroupBtn').disabled = false;
  if($('#assetUploadTopBtn')) $('#assetUploadTopBtn').disabled = !assetCanUploadToCurrentGroup();
  $('#assetLibraryWindow')?.classList.toggle('asset-sidebar-pinned', !!assetState.sidebarPinned);
  $('#assetLibraryWindow')?.classList.toggle('asset-sidebar-collapsed', !assetState.sidebarPinned);
  $('#assetSidebarPinBtn')?.classList.toggle('active', !!assetState.sidebarPinned);
  $('#assetLibraryWindow')?.classList.toggle('asset-readonly-current', !assetCanUploadToCurrentGroup());
  if($('#assetDropStatus')) $('#assetDropStatus').textContent = assetState.currentGroup ? (assetCanUploadToCurrentGroup() ? '拖入文件到右侧任意位置即可上传' : '共享资产为只读，只能查看、下载、复制资产和使用') : '请先新建或选择一个资产库';
  $('#assetLibraryWindow')?.classList.toggle('batch-mode', assetState.batch);
  $('#assetBulkBar')?.classList.toggle('hidden', !assetState.batch);
  if($('#assetBulkCount')) $('#assetBulkCount').textContent = `已选择 ${assetState.selected.size} 个素材`;
  const grid = $('#assetGrid');
  if(grid){
    const pointerCardDrag=assetUsesPointerCardDrag();
    grid.innerHTML = (assetState.assets||[]).map(a=>{
      const thumb = a.thumb_url || (a.type === 'image' ? a.url : '');
      const readonly = !assetCanEdit(a);
      const ownerText = a.owner_name || a.owner_client_id || '';
      const selected = assetState.selected.has(a.id);
      const badge = readonly ? `<span class="asset-shared-badge readonly">共享 · 来自 ${escapeHtml(ownerText)} · 只读</span>` : (a.shared ? '<span class="asset-shared-badge">已共享</span>' : '');
      const mediaUrl=escapeHtml(withPublicAccess(thumb || a.url || ''));
      const media = thumb ? `<img class="asset-image-thumb" data-asset-media-src="${mediaUrl}" loading="lazy" decoding="async" draggable="false" alt="" />` : (a.type==='video' ? `<video class="asset-video-thumb" data-asset-video-thumb data-asset-media-src="${mediaUrl}" muted playsinline preload="none" draggable="false"></video><span class="asset-file-icon asset-video-fallback">${assetIcon(a.type)}</span>` : `<span class="asset-file-icon">${assetIcon(a.type)}</span>`);
      const groupName = assetGroupById(a.group_id).name || '';
      const assetName=a.name||'未命名素材';
      const nameHint=readonly?`${assetName}\n共享素材只读`:`${assetName}\n双击名称可重命名`;
      return `<article class="asset-card ${a.type==='video'?'video':''} ${selected?'selected':''} ${readonly?'readonly':''}" data-id="${escapeHtml(a.id)}" data-group-id="${escapeHtml(a.group_id || '')}" data-asset-draggable="true" draggable="${pointerCardDrag?'false':'true'}">${selected?'<div class="asset-card-check">✓</div>':''}${badge}<div class="asset-thumb">${media}</div><div class="asset-info"><div class="asset-name" data-asset-name title="${escapeHtml(nameHint)}">${escapeHtml(assetName)}</div><div class="asset-meta" title="${escapeHtml([a.type||'file',groupName,assetFormatSize(a.size),formatBeijingTime(a.created_at)||''].filter(Boolean).join(' · '))}">${escapeHtml(a.type||'file')} · ${groupName?escapeHtml(groupName)+' · ':''}${assetFormatSize(a.size)} · ${escapeHtml(formatBeijingTime(a.created_at)||'')}</div></div><div class="asset-card-actions"><button class="asset-card-icon-btn" data-act="copy" title="复制资产源文件" aria-label="复制资产源文件">${assetActionSvg('copy')}</button><button class="asset-card-icon-btn" data-act="download" title="下载" aria-label="下载">${assetActionSvg('download')}</button>${assetCanEdit(a)?`<button class="asset-card-icon-btn danger" data-act="delete" title="删除" aria-label="删除">${assetActionSvg('delete')}</button>`:''}</div></article>`;
    }).join('') || '<div class="asset-empty">暂无素材，点击右上角“上传素材”或拖拽文件到这里。</div>';
    assetHydrateCardMedia();
  }
  scheduleAssetTextFit(!skipTree);
  renderAssetLoadStatus();
  requestAnimationFrame(()=>assetRefreshOverlayScrollbars(false));
}
async function assetCreateGroup(parentId=''){
  if(!assetState.ready || assetState.loading || assetState.loadError) return;
  const isProject = !parentId;
  const ret = await api('/api/assets/groups/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:isProject?'新建项目库':'新建分组',parent_id:parentId || null})});
  if(ret.group?.id) assetState.currentGroup = ret.group.id;
  assetState.editingGroupId = ret.group?.id || '';
  await loadAssetLibrary(); toast('分组已创建，请输入名称');
}
function assetStartGroupRename(id){ const g=assetGroupById(id); if(!g.id) return toast('请先选择资产库类目'); if(!assetCanEdit(g)) return toast('没有权限重命名该分组'); assetState.editingGroupId = id; renderAssetLibrary(); }
async function assetSaveGroupName(id, name){
  const clean = String(name || '').trim();
  const g = assetGroupById(id);
  assetState.editingGroupId = '';
  if(!clean || clean === g.name){ renderAssetLibrary(); return; }
  await api('/api/assets/groups/rename',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({group_id:id,name:clean})});
  await loadAssetLibrary(); toast('分组已重命名');
}
async function assetDeleteGroup(id){ if(!confirm('删除后该分组及其子分组、素材将被移除，此操作不可恢复。')) return; await api('/api/assets/groups/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({group_id:id})}); const idx = assetState.groups.findIndex(g=>g.id===id); const next = assetState.groups[idx-1] || assetState.groups[idx+1] || null; assetState.currentGroup = next ? next.id : ''; assetState.editingGroupId=''; await loadAssetLibrary(); toast('库/分组已删除'); }
async function assetUploadFiles(files){
  if(!assetState.ready || assetState.loading || assetState.loadError) return;
  const list=[...files]; if(!list.length) return;
  if(!assetCanUploadToCurrentGroup()) return toast('共享资产为只读，不能上传到该分组');
  const items=[];
  for(const f of list.slice(0,50)) {
    const item = await fileToData(f);
    if(/^video\//i.test(f.type || '') || /\.(mp4|mov|webm|m4v)$/i.test(f.name || '')){
      try{ item.thumb_data = await assetMakeVideoThumbData(f); }catch(e){}
    }
    items.push(item);
  }
  await api('/api/assets/upload',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({group_id:assetState.currentGroup, files:items})});
  await loadAssetLibrary(); toast(`已上传 ${items.length} 个素材`);
}
function assetSelectedIds(){ return [...assetState.selected]; }
async function assetDeleteIds(ids){ if(!ids.length) return toast('请先选择素材'); if(!confirm(`确定删除 ${ids.length} 个素材吗？`)) return; await api('/api/assets/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})}); ids.forEach(id=>assetState.selected.delete(id)); await loadAssetLibrary(); toast('素材已删除'); }
async function assetShareIds(ids, shared=true){ if(!ids.length) return toast('请先选择素材'); await api(shared?'/api/assets/share':'/api/assets/unshare',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})}); await loadAssetLibrary(); toast(shared?'素材已共享':'已取消共享'); }
async function assetDownloadIds(ids){ if(!ids.length) return toast('请先选择素材'); return downloadToFolder({asset_ids:ids}); }
async function assetSaveDir(migrate=false){ const dir=($('#assetLibraryDir')?.value||'').trim(); const ret=await api('/api/assets/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dir,migrate})}); if(ret.dir && $('#assetLibraryDir')) $('#assetLibraryDir').value=ret.dir; toast(migrate?'资产库目录已迁移':'资产库目录已保存'); }
async function assetToggleCurrentGroupShared(){
  const g = assetGroupById(assetState.currentGroup);
  if(!g.id) return toast('请先选择资产库类目');
  const nextShared = !g.shared;
  await api(nextShared?'/api/assets/share':'/api/assets/unshare',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({group_ids:[g.id]})});
  await loadAssetLibrary();
  toast(nextShared ? '当前类目已共享' : '当前类目已取消共享');
}
async function assetRenameAsset(id, name){
  const clean = String(name || '').trim();
  if(!id || !clean) return;
  const ret=await api('/api/assets/rename',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,name:clean})});
  if(ret.asset){
    const index=assetState.allAssets.findIndex(asset=>asset.id===id);
    if(index>=0) assetState.allAssets[index]=ret.asset;
  }
  await loadAssetAssets();
  toast('素材已重命名');
}
async function assetCopyAsset(a){
  if(!a) return;
  const source = a.source_url || a.url || a.download_url || '';
  if(isLocalClient){
    try{
      await api('/api/assets/copy_source',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:a.id})});
      toast('资产源文件已复制到剪贴板');
      return;
    }catch(e){}
  }
  if(a.type === 'image'){
    try{
      const mode = await copyImageFromUrl(source);
      toast(mode === 'image' ? '原图素材已复制' : '浏览器未开放图片剪贴板，已复制源文件链接');
      return;
    }catch(e){
      toast('原图读取失败：' + (e.message || e));
      return;
    }
  }
  window.open(withPublicAccess(a.download_url || source), '_blank');
  toast('浏览器不允许把文件直接写入系统剪贴板，已下载资产源文件');
}
async function assetCopyLink(a){
  if(!a) return;
  await copyTextSmart(publicCopyUrl(a.url || a.download_url || ''), '资产链接');
  toast('资产链接已复制');
}
async function assetMoveIds(ids, groupId){
  const cleanIds = [...new Set((ids || []).filter(Boolean))];
  if(!cleanIds.length || !groupId) return;
  await api('/api/assets/move',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:cleanIds,group_id:groupId})});
  assetState.selected.clear();
  await loadAssetLibrary();
  toast(`已移动 ${cleanIds.length} 个资产源文件`);
}
function assetInternalDragPayload(dataTransfer){
  try{
    const raw = dataTransfer?.getData('application/x-laig-asset-reorder') || '';
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && parsed.id ? parsed : null;
  }catch{ return null; }
}
function assetHasInternalDrag(dataTransfer){
  return !!assetState.draggingAssetId || Array.from(dataTransfer?.types || []).includes('application/x-laig-asset-reorder');
}
function clearAssetReorderTargets(){
  assetState.reorderTarget = null;
  $$('.asset-card.asset-reorder-before,.asset-card.asset-reorder-after').forEach(card=>card.classList.remove('asset-reorder-before','asset-reorder-after'));
}
function markAssetReorderTarget(card, before){
  clearAssetReorderTargets();
  if(!card) return;
  assetState.reorderTarget = { id:card.dataset.id, before:!!before };
  card.classList.add(before ? 'asset-reorder-before' : 'asset-reorder-after');
}
async function assetReorderAsset(id, beforeId=''){
  const source = assetState.assets.find(asset=>asset.id===id);
  const before = beforeId ? assetState.assets.find(asset=>asset.id===beforeId) : null;
  if(!source || !assetCanEdit(source)) return toast('没有权限调整该资产顺序');
  if(before && before.group_id !== source.group_id) return toast('仅可调整同一分组内的素材顺序');
  await api('/api/assets/reorder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:source.id,before_id:before?.id || ''})});
  const siblings=assetSortRowsForView(assetState.allAssets.filter(asset=>asset.group_id===source.group_id && asset.id!==source.id));
  const insertAt=before ? Math.max(0,siblings.findIndex(asset=>asset.id===before.id)) : siblings.length;
  siblings.splice(insertAt<0?siblings.length:insertAt,0,source);
  siblings.forEach((asset,index)=>{ asset.sort_order=(index+1)*1000; });
  await loadAssetAssets();
  toast('素材顺序已调整');
}
function assetUsesPointerCardDrag(){ return typeof window.electronAPI?.startAssetDrag === 'function'; }
function assetCardDragItems(grid,drag){
  return Array.from(grid?.children||[]).filter(node=>node.classList?.contains('asset-card') && node!==drag.card && node!==drag.preview && node.dataset.id);
}
function assetClearCardGroupTarget(){
  $$('.asset-group-row.asset-drop-target').forEach(row=>row.classList.remove('asset-drop-target'));
}
function assetResetCardPointerPreview(drag,mode=''){
  if(!drag?.preview?.isConnected || !drag.card?.isConnected) return;
  drag.card.parentElement?.insertBefore(drag.preview,drag.card);
  drag.beforeId=drag.originalBeforeId;
  drag.targetGroupId='';
  drag.mode=mode;
}
function assetBeginCardPointerPreview(drag){
  if(!drag?.card?.isConnected || !drag.editable) return false;
  const preview=drag.card.cloneNode(true);
  preview.removeAttribute('data-id');
  preview.removeAttribute('draggable');
  preview.classList.remove('dragging','asset-card-pointer-origin','asset-reorder-before','asset-reorder-after');
  preview.classList.add('asset-card-sort-preview');
  preview.querySelectorAll('button,input').forEach(control=>control.setAttribute('tabindex','-1'));
  drag.card.parentElement.insertBefore(preview,drag.card);
  drag.card.classList.add('asset-card-pointer-origin');
  drag.preview=preview;
  drag.mode='';
  document.body.classList.add('asset-card-pointer-dragging');
  return true;
}
function assetPlaceCardPointerPreview(event,drag){
  const grid=$('#assetGrid');
  if(!grid || !drag?.preview) return;
  const candidates=assetCardDragItems(grid,drag).filter(card=>card.dataset.groupId===drag.groupId);
  let target=document.elementFromPoint(event.clientX,event.clientY)?.closest?.('.asset-card[data-id]') || null;
  if(target && (!candidates.includes(target) || target.dataset.groupId!==drag.groupId)) target=null;
  if(!target && candidates.length){
    const last=candidates[candidates.length-1];
    if(event.clientY<=last.getBoundingClientRect().bottom+10){
      let nearestDistance=Infinity;
      candidates.forEach(card=>{
        const rect=card.getBoundingClientRect();
        const distance=Math.hypot(event.clientX-(rect.left+rect.width/2),event.clientY-(rect.top+rect.height/2));
        if(distance<nearestDistance){ nearestDistance=distance; target=card; }
      });
    }
  }
  const ordered=assetCardDragItems(grid,drag).filter(card=>card.dataset.groupId===drag.groupId);
  let insertIndex=ordered.length;
  if(target){
    const rect=target.getBoundingClientRect();
    const before=event.clientX<rect.left+rect.width/2;
    const targetIndex=ordered.indexOf(target);
    insertIndex=Math.max(0,targetIndex+(before?0:1));
  }
  const reference=ordered[insertIndex]||null;
  grid.insertBefore(drag.preview,reference);
  drag.beforeId=reference?.dataset.id||'';
  drag.targetGroupId='';
  drag.mode='grid';
}
function assetAutoScrollAtPointer(scroller,event){
  if(!scroller) return;
  const rect=scroller.getBoundingClientRect();
  let delta=0;
  if(event.clientY<rect.top+42) delta=-18;
  else if(event.clientY>rect.bottom-42) delta=18;
  if(delta){
    scroller.scrollTop+=delta;
    assetUpdateOverlayScrollbar(scroller,true);
  }
}
function assetStartCardPointerDrag(event,card,asset){
  if(!assetUsesPointerCardDrag() || event.button!==0 || event.target.closest('button,input')) return;
  const editable=assetCanEdit(asset);
  const selectedIds=assetState.selected.has(asset.id) ? assetSelectedIds() : [asset.id];
  const ids=selectedIds.filter(id=>assetCanEdit(assetState.assets.find(item=>item.id===id)||{}));
  const sourceIndex=assetState.assets.findIndex(item=>item.id===asset.id);
  const originalBeforeId=assetState.assets.slice(sourceIndex+1).find(item=>item.group_id===asset.group_id)?.id||'';
  assetCardPointerDrag={
    pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,card,assetId:asset.id,
    groupId:String(asset.group_id||''),ids:ids.length?ids:[asset.id],editable,originalBeforeId,beforeId:originalBeforeId,
    targetGroupId:'',mode:'',active:false,preview:null
  };
}
function assetMoveCardPointerDrag(event){
  const drag=assetCardPointerDrag;
  if(!drag || (drag.pointerId!==undefined && event.pointerId!==undefined && drag.pointerId!==event.pointerId)) return;
  if(!drag.active){
    if(Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<6) return;
    if(!drag.card?.isConnected){ assetCardPointerDrag=null; return; }
    drag.active=true;
    assetState.draggingAssetId=drag.assetId;
    assetBeginCardPointerPreview(drag);
  }
  if(event.cancelable) event.preventDefault();
  const library=$('#assetLibraryWindow');
  const libraryRect=library?.getBoundingClientRect();
  if(library && !assetPointInsideRect(event,libraryRect,8)){
    const asset=assetState.assets.find(item=>item.id===drag.assetId);
    assetCardPointerDrag=null;
    drag.preview?.remove();
    drag.card?.classList.remove('asset-card-pointer-origin');
    document.body.classList.remove('asset-card-pointer-dragging');
    assetClearCardGroupTarget();
    assetState.assetDragJustEnded=Date.now();
    assetNativeDragHandoffId=drag.assetId;
    if(!assetStartNativeDrag(asset,drag.card)){
      assetState.draggingAssetId='';
      assetNativeDragHandoffId='';
      clearAssetReorderTargets();
      hideDragOriginalBadge();
      drag.card?.classList.remove('dragging');
    }
    return;
  }
  if(!drag.preview) return;
  const grid=$('#assetGrid');
  const tree=$('#assetGroupTree');
  if(assetPointInsideRect(event,tree?.getBoundingClientRect(),2)){
    assetResetCardPointerPreview(drag,'');
    const row=document.elementFromPoint(event.clientX,event.clientY)?.closest?.('.asset-group-row[data-id]');
    const target=assetGroupById(row?.dataset.id);
    assetClearCardGroupTarget();
    if(row && target.id && target.id!==drag.groupId && assetCanEdit(target)){
      row.classList.add('asset-drop-target');
      drag.targetGroupId=target.id;
      drag.mode='group';
    }
    assetAutoScrollAtPointer(tree,event);
    return;
  }
  assetClearCardGroupTarget();
  if(assetPointInsideRect(event,grid?.getBoundingClientRect(),2)){
    assetPlaceCardPointerPreview(event,drag);
    assetAutoScrollAtPointer(grid,event);
    return;
  }
  assetResetCardPointerPreview(drag,'');
}
function assetFinishCardPointerDrag(event,cancel=false){
  const drag=assetCardPointerDrag;
  if(!drag || (drag.pointerId!==undefined && event?.pointerId!==undefined && drag.pointerId!==event.pointerId)) return;
  assetCardPointerDrag=null;
  if(!drag.active) return;
  if(event?.cancelable) event.preventDefault();
  const mode=cancel?'':drag.mode;
  const targetGroupId=drag.targetGroupId;
  const beforeId=drag.beforeId;
  drag.preview?.remove();
  drag.card?.classList.remove('asset-card-pointer-origin','dragging');
  document.body.classList.remove('asset-card-pointer-dragging');
  assetClearCardGroupTarget();
  assetState.draggingAssetId='';
  assetState.assetDragJustEnded=Date.now();
  if(mode==='group' && targetGroupId){
    assetMoveIds(drag.ids,targetGroupId).catch(error=>toast(error.message||'移动资产失败'));
  }else if(mode==='grid' && drag.editable){
    assetReorderAsset(drag.assetId,beforeId).catch(error=>toast(error.message||'调整素材顺序失败'));
  }
}
function ensureAssetContextMenu(){
  let menu = $('#assetContextMenu');
  if(menu) return menu;
  menu = document.createElement('div');
  menu.id = 'assetContextMenu';
  menu.className = 'asset-context-menu hidden';
  menu.innerHTML = '<button data-asset-menu="copy">复制资产</button><button data-asset-menu="copylink">复制资产链接</button><button data-asset-menu="download">下载资产</button>';
  document.body.appendChild(menu);
  menu.addEventListener('click', async e=>{
    const act = e.target.closest('button')?.dataset.assetMenu;
    const a = assetState.assets.find(x=>x.id === menu.dataset.assetId);
    hideAssetContextMenu();
    if(!a || !act) return;
    if(act === 'copy') return assetCopyAsset(a);
    if(act === 'copylink') return assetCopyLink(a);
    if(act === 'download') window.open(withPublicAccess(a.download_url || a.url), '_blank');
  });
  document.addEventListener('click', hideAssetContextMenu);
  return menu;
}
function hideAssetContextMenu(){ $('#assetContextMenu')?.classList.add('hidden'); }
function showAssetContextMenu(e, id){
  const menu = ensureAssetContextMenu();
  menu.dataset.assetId = id || '';
  menu.style.left = `${Math.min(e.clientX, window.innerWidth - 176)}px`;
  menu.style.top = `${Math.min(e.clientY, window.innerHeight - 138)}px`;
  menu.classList.remove('hidden');
}
function assetMakeVideoThumbData(file){
  return new Promise((resolve, reject)=>{
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    let done = false;
    const cleanup = ()=>{ URL.revokeObjectURL(url); video.remove(); };
    const fail = (err)=>{ if(done) return; done = true; cleanup(); reject(err || new Error('视频缩略图生成失败')); };
    const ok = ()=>{
      if(done) return;
      try{
        const w = video.videoWidth || 640;
        const h = video.videoHeight || 360;
        const max = 420;
        const scale = Math.min(max / Math.max(w, h), 1);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        done = true;
        const data = canvas.toDataURL('image/webp', .82);
        cleanup();
        resolve(data);
      }catch(e){ fail(e); }
    };
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.addEventListener('loadedmetadata', ()=>{
      try{ video.currentTime = Math.min(0.1, Math.max(0, (video.duration || 0.1) / 20)); }
      catch(e){ ok(); }
    }, {once:true});
    video.addEventListener('loadeddata', ()=>{ if(!video.seeking) setTimeout(ok, 50); }, {once:true});
    video.addEventListener('seeked', ok, {once:true});
    video.addEventListener('error', ()=>fail(new Error('视频无法读取')), {once:true});
    setTimeout(()=>fail(new Error('视频缩略图生成超时')), 3500);
    video.src = url;
  });
}
let assetMediaObserver=null;
function assetLoadCardMedia(node){
  if(!node || node.dataset.mediaReady) return;
  const source=node.dataset.assetMediaSrc||'';
  if(!source) return;
  node.dataset.mediaReady='1';
  node.removeAttribute('data-asset-media-src');
  if(node.matches('img')){
    node.src=source;
    return;
  }
  const v=node;
  v.src=source;
  v.preload='metadata';
  v.addEventListener('loadeddata', ()=>{
    try{ v.currentTime = Math.min(0.2, v.duration || 0.2); }catch(e){}
  }, {once:true});
  v.addEventListener('seeked', ()=>{
    try{
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth || 320;
      canvas.height = v.videoHeight || 180;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      v.poster = canvas.toDataURL('image/jpeg', .82);
      v.pause();
      v.removeAttribute('data-asset-video-thumb');
    }catch(e){}
  }, {once:true});
  try{ v.load(); }catch(e){}
}
function assetHydrateCardMedia(){
  requestAnimationFrame(()=>{
    assetMediaObserver?.disconnect();
    assetMediaObserver=null;
    const grid=$('#assetGrid');
    const media=$$('#assetGrid [data-asset-media-src]');
    if(!media.length) return;
    const immediate=media.slice(0,12);
    immediate.forEach(assetLoadCardMedia);
    const deferred=media.slice(immediate.length);
    if(!deferred.length) return;
    if(!window.IntersectionObserver){
      deferred.forEach(assetLoadCardMedia);
      return;
    }
    assetMediaObserver=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(!entry.isIntersecting) return;
        assetMediaObserver?.unobserve(entry.target);
        assetLoadCardMedia(entry.target);
      });
    },{root:grid,rootMargin:'240px 0px',threshold:0.01});
    deferred.forEach(node=>assetMediaObserver.observe(node));
  });
}
function assetBeginRename(card){
  const id = card?.dataset?.id;
  const a = assetState.assets.find(x=>x.id===id);
  if(!a || !assetCanEdit(a)) return toast('没有权限重命名该素材');
  const nameEl = card.querySelector('[data-asset-name]');
  if(!nameEl || nameEl.querySelector('input')) return;
  const old = a.name || '';
  nameEl.innerHTML = `<input class="asset-name-edit" value="${escapeHtml(old)}" />`;
  const input = nameEl.querySelector('input');
  input.focus(); input.select();
  let done = false;
  const finish = async(save=true)=>{
    if(done) return; done = true;
    const next = input.value.trim();
    if(save && next && next !== old) {
      try{ await assetRenameAsset(id, next); }
      catch(e){ toast(e.message || '重命名失败'); nameEl.textContent = old || '未命名素材'; }
    } else {
      nameEl.textContent = old || '未命名素材';
    }
  };
  input.addEventListener('keydown', e=>{
    if(e.key === 'Enter'){ e.preventDefault(); finish(true); }
    if(e.key === 'Escape'){ e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', ()=>finish(true));
}
function setupAssetLibrary(){
  $('#assetLibraryBtn')?.addEventListener('click', openAssetLibrary);
  $('#assetLoadRetryBtn')?.addEventListener('click', loadAssetLibrary);
  $('#assetLibraryWindow')?.addEventListener('pointerdown', ()=>bringFloatingLayer('#assetLibraryLayer', '#assetLibraryWindow'), true);
  $('#promptLibraryWindow')?.addEventListener('pointerdown', ()=>bringFloatingLayer('#promptLibraryLayer', '#promptLibraryWindow'), true);
  $('#closeAssetLibraryWindow')?.addEventListener('click', closeAssetLibrary);
  $('#minimizeAssetLibraryWindow')?.addEventListener('click', minimizeAssetLibrary);
  $('#assetLibraryOrb')?.addEventListener('click', openAssetLibrary);
  let assetSearchTimer=0;
  $('#assetLibrarySearch')?.addEventListener('input', ()=>{
    if(assetSearchTimer) clearTimeout(assetSearchTimer);
    assetSearchTimer=setTimeout(()=>{
      assetSearchTimer=0;
      loadAssetAssets().catch(e=>toast(e.message||'搜索失败'));
    },100);
  });
  $('#assetSearchAllBtn')?.addEventListener('click',()=>{
    assetState.searchAll=!assetState.searchAll;
    loadAssetAssets().catch(e=>toast(e.message||'搜索失败'));
    $('#assetLibrarySearch')?.focus();
  });
  const assetGroupTree=$('#assetGroupTree');
  assetGroupTree?.addEventListener('pointerdown',event=>{
    const row=event.target.closest('.asset-group-row[data-group-draggable="true"]');
    if(row) assetStartGroupPointerDrag(event,row);
  });
  document.addEventListener('pointermove',assetMoveGroupPointerDrag,{passive:false});
  document.addEventListener('pointerup',event=>assetFinishGroupPointerDrag(event,false));
  document.addEventListener('pointercancel',event=>assetFinishGroupPointerDrag(event,true));
  assetGroupTree?.addEventListener('dragstart',event=>{
    if(event.target.closest('.asset-group-row')) event.preventDefault();
  });
  $('#assetBatchToggleBtn')?.addEventListener('click',()=>{assetState.batch=!assetState.batch; assetState.selected.clear(); renderAssetLibrary({skipTree:true});});
  $('#assetSidebarToggleBtn')?.addEventListener('click',e=>{ e.stopPropagation(); $('#assetLibraryWindow')?.classList.toggle('asset-sidebar-peek'); });
  $('#assetSidebarPinBtn')?.addEventListener('click',e=>{ e.stopPropagation(); assetState.sidebarPinned = !assetState.sidebarPinned; localStorage.setItem(ASSET_SIDEBAR_PIN_KEY, assetState.sidebarPinned?'1':'0'); renderAssetLibrary(); });
  $('#assetNewChildGroupBtn')?.addEventListener('click',()=>{ const g=assetGroupById(assetState.currentGroup); assetCreateGroup(g.id && assetCanEdit(g) ? g.id : ''); });
  $('#assetNewProjectBtn')?.addEventListener('click',()=>assetCreateGroup(''));
  $('#assetRenameGroupBtn')?.addEventListener('click',()=>assetState.currentGroup && assetStartGroupRename(assetState.currentGroup));
  $('#assetDeleteGroupBtn')?.addEventListener('click',()=>assetState.currentGroup && assetDeleteGroup(assetState.currentGroup));
  $('#assetShareCurrentGroupBtn')?.addEventListener('click',()=>assetToggleCurrentGroupShared().catch(e=>toast(e.message||'共享失败')));
  $('#assetFileInput')?.addEventListener('change',async e=>{ await assetUploadFiles(e.target.files||[]); e.target.value=''; });
  $('#assetUploadTopBtn')?.addEventListener('click',()=>$('#assetFileInput')?.click());
  $('#assetGrid')?.addEventListener('pointerover',e=>{
    const card=e.target.closest('.asset-card[data-asset-draggable="true"]');
    if(!card || card.contains(e.relatedTarget)) return;
    const asset=assetState.assets.find(item=>item.id===card.dataset.id);
    if(!asset || assetNativeDragHoverId===asset.id) return;
    if(isLanDesktopClient() && Number(asset.size)>32*1024*1024) return;
    cancelAssetNativeDragHover();
    assetNativeDragHoverId=asset.id;
    assetNativeDragHoverTimer=setTimeout(()=>{
      assetNativeDragHoverTimer=0;
      assetPrepareNativeDrag(asset)?.catch(()=>{});
    },180);
  });
  $('#assetGrid')?.addEventListener('pointerout',e=>{
    const card=e.target.closest('.asset-card[data-asset-draggable="true"]');
    if(card && !card.contains(e.relatedTarget)) cancelAssetNativeDragHover();
  });
  $('#assetGrid')?.addEventListener('pointerdown',e=>{
    if(e.button !== 0) return;
    const card=e.target.closest('.asset-card[data-asset-draggable="true"]');
    if(!card || e.target.closest('button,input')) return;
    const asset=assetState.assets.find(item=>item.id===card.dataset.id);
    cancelAssetNativeDragHover();
    if(asset){
      assetPrepareNativeDrag(asset)?.catch(()=>{});
      assetStartCardPointerDrag(e,card,asset);
    }
  });
  document.addEventListener('pointermove',assetMoveCardPointerDrag,{passive:false});
  document.addEventListener('pointerup',event=>assetFinishCardPointerDrag(event,false));
  document.addEventListener('pointercancel',event=>assetFinishCardPointerDrag(event,true));
  const drop=$('#assetDropZone');
  drop?.addEventListener('click',()=>$('#assetFileInput')?.click());
  const sidebar=$('.asset-library-sidebar');
  sidebar?.addEventListener('mouseenter',()=>{ if(!assetState.sidebarPinned) $('#assetLibraryWindow')?.classList.add('asset-sidebar-peek'); });
  sidebar?.addEventListener('mouseleave',()=>{ if(!assetState.sidebarPinned) $('#assetLibraryWindow')?.classList.remove('asset-sidebar-peek'); });
  const dropArea=$('.asset-library-main');
  if(dropArea){
    dropArea.addEventListener('dragover',e=>{
      if(!assetState.ready || assetState.loading || assetState.loadError) return;
      if(assetHasInternalDrag(e.dataTransfer)) return;
      e.preventDefault();
      dropArea.classList.add('drag');
    });
    dropArea.addEventListener('dragleave',e=>{ if(!dropArea.contains(e.relatedTarget)) dropArea.classList.remove('drag'); });
    dropArea.addEventListener('drop',e=>{
      if(!assetState.ready || assetState.loading || assetState.loadError){
        e.preventDefault();
        dropArea.classList.remove('drag');
        return;
      }
      if(assetHasInternalDrag(e.dataTransfer)){
        e.preventDefault();
        e.stopPropagation();
        dropArea.classList.remove('drag');
        return;
      }
      e.preventDefault();
      dropArea.classList.remove('drag');
      assetUploadFiles(e.dataTransfer.files||[]);
    });
  }
  $('#assetGroupTree')?.addEventListener('click',async e=>{
    if(assetState.draggingGroupId || Date.now()-assetState.groupDragJustEnded<220) return;
    const toggle = e.target.closest('[data-group-toggle]');
    if(toggle){
      e.preventDefault();
      e.stopPropagation();
      if(e.detail > 1) return;
      assetToggleGroupChildren(toggle.dataset.groupToggle);
      return;
    }
    if(e.target.closest('[data-group-edit]')) return;
    const row=e.target.closest('.asset-group-row');
    if(!row) return;
    const id=row.dataset.id;
    assetState.currentGroup=id;
    assetState.selected.clear();
    if($('#assetGrid')) $('#assetGrid').scrollTop=0;
    await loadAssetAssets();
  });
  $('#assetGroupTree')?.addEventListener('dblclick',e=>{
    if(e.target.closest('[data-group-edit],[data-group-toggle]')) return;
    const row=e.target.closest('.asset-group-row');
    if(!row) return;
    e.preventDefault();
    e.stopPropagation();
    if(assetToggleGroupChildren(row.dataset.id)) return;
    assetStartGroupRename(row.dataset.id);
  });
  $('#assetGroupTree')?.addEventListener('wheel',e=>{
    const tree=e.currentTarget;
    const maxScroll=Math.max(0,tree.scrollHeight-tree.clientHeight);
    if(!maxScroll || !e.deltaY) return;
    const scale=e.deltaMode===1 ? 32 : (e.deltaMode===2 ? tree.clientHeight : 1);
    const next=Math.max(0,Math.min(maxScroll,tree.scrollTop+e.deltaY*scale));
    if(next===tree.scrollTop) return;
    assetRevealTreeScrollbar(tree);
    tree.scrollTop=next;
    e.preventDefault();
    e.stopPropagation();
  },{passive:false});
  $('#assetGroupTree')?.addEventListener('scroll',e=>assetRevealTreeScrollbar(e.currentTarget),{passive:true});
  $('#assetGroupTree')?.addEventListener('keydown',e=>{ const input=e.target.closest('[data-group-edit]'); if(!input) return; const row=input.closest('.asset-group-row'); if(e.key==='Enter'){ e.preventDefault(); assetSaveGroupName(row.dataset.id, input.value).catch(err=>toast(err.message||'重命名失败')); } if(e.key==='Escape'){ e.preventDefault(); assetState.editingGroupId=''; renderAssetLibrary(); } });
  $('#assetGroupTree')?.addEventListener('focusout',e=>{ const input=e.target.closest('[data-group-edit]'); if(!input) return; const row=input.closest('.asset-group-row'); setTimeout(()=>{ if(assetState.editingGroupId === row.dataset.id) assetSaveGroupName(row.dataset.id, input.value).catch(err=>toast(err.message||'重命名失败')); }, 0); });
  $('#assetGrid')?.addEventListener('click',async e=>{ if(Date.now()-assetState.assetDragJustEnded<240) return; const card=e.target.closest('.asset-card'); if(!card) return; if(e.target.closest('[data-asset-name],.asset-name-edit')) return; const id=card.dataset.id; const a=assetState.assets.find(x=>x.id===id); const act=e.target.closest('button[data-act]')?.dataset.act; if(act==='copy'){ await assetCopyAsset(a); return; } if(act==='download'){ window.open(withPublicAccess(a.download_url||a.url),'_blank'); return; } if(act==='delete'){ return assetDeleteIds([id]); } if(assetState.batch){ assetState.selected.has(id)?assetState.selected.delete(id):assetState.selected.add(id); renderAssetLibrary({skipTree:true}); return; } const previewMeta=assetPreviewMeta(a||{}); if(a?.type==='image') showPreview(a.url,previewMeta); else if(a?.type==='video') showVideoPreview(previewMeta); else if(a?.thumb_url) showPreview(a.thumb_url,{...previewMeta,skipFullAutoLoad:true}); else showPreview('',previewMeta); });
  $('#assetGrid')?.addEventListener('contextmenu',e=>{ const card=e.target.closest('.asset-card'); if(!card) return; e.preventDefault(); e.stopPropagation(); showAssetContextMenu(e,card.dataset.id); });
  $('#assetGrid')?.addEventListener('dragover',e=>{
    const payload = assetInternalDragPayload(e.dataTransfer);
    const id = payload?.id || assetState.draggingAssetId;
    if(!id) return;
    const source = assetState.assets.find(asset=>asset.id===id);
    const target = e.target.closest('.asset-card');
    if(!source || !assetCanEdit(source)) return;
    if(target && target.dataset.id === source.id) return;
    const targetAsset = target ? assetState.assets.find(asset=>asset.id===target.dataset.id) : null;
    if(targetAsset && targetAsset.group_id !== source.group_id) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if(target){
      const rect = target.getBoundingClientRect();
      markAssetReorderTarget(target, e.clientY < rect.top + rect.height / 2);
    }else clearAssetReorderTargets();
  });
  $('#assetGrid')?.addEventListener('dragleave',e=>{
    if(!e.currentTarget.contains(e.relatedTarget)) clearAssetReorderTargets();
  });
  $('#assetGrid')?.addEventListener('drop',e=>{
    const payload = assetInternalDragPayload(e.dataTransfer);
    const id = payload?.id || assetState.draggingAssetId;
    if(!id) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.target.closest('.asset-card');
    const reorderTarget = assetState.reorderTarget;
    clearAssetReorderTargets();
    let beforeId = '';
    if(target && reorderTarget?.id === target.dataset.id){
      if(reorderTarget.before) beforeId = target.dataset.id;
      else {
        const source = assetState.assets.find(asset=>asset.id===id);
        const siblings = assetState.assets.filter(asset=>asset.group_id === source?.group_id && asset.id !== id);
        const targetIndex = siblings.findIndex(asset=>asset.id===target.dataset.id);
        beforeId = siblings[targetIndex + 1]?.id || '';
      }
    }
    assetReorderAsset(id, beforeId).catch(err=>toast(err.message || '调整素材顺序失败'));
  });
  $('#assetGrid')?.addEventListener('dragstart',e=>{
    const card=e.target.closest('.asset-card[draggable="true"]');
    if(!card) return;
    const asset=assetState.assets.find(x=>x.id===card.dataset.id);
    if(!asset) return;
    assetState.draggingAssetId = asset.id;
    if(typeof window.electronAPI?.startAssetDrag === 'function'){
      e.preventDefault();
      e.stopPropagation();
      assetStartNativeDrag(asset, card);
      return;
    }
    const sourceUrl = withPublicAccess(asset.source_url || asset.url || asset.download_url || '');
    // Browser/LAN clients expose the original source URL; the Electron branch above uses a local copy.
    if(asset.type === 'image') {
      setImageDragData(e,{fullUrl:sourceUrl, filename:asset.name || 'asset.png', skipNativeDrag:true});
      try{ e.dataTransfer.setData('DownloadURL', `${asset.mime_type || 'image/*'}:${asset.name || 'asset.png'}:${new URL(sourceUrl, location.href).href}`); }catch{}
    }
    else {
      try{ e.dataTransfer.setData('text/uri-list', new URL(sourceUrl, location.href).href); }catch{}
      try{ e.dataTransfer.setData('text/plain', new URL(sourceUrl, location.href).href); }catch{}
      try{ e.dataTransfer.setData('DownloadURL', `${asset.mime_type || 'application/octet-stream'}:${asset.name || 'asset'}:${new URL(sourceUrl, location.href).href}`); }catch{}
    }
    if(assetCanEdit(asset)){
      const ids=assetState.selected.has(card.dataset.id)?assetSelectedIds():[card.dataset.id];
      e.dataTransfer.setData('application/x-laig-assets',JSON.stringify(ids));
      e.dataTransfer.setData('application/x-laig-asset-reorder',JSON.stringify({id:asset.id,group_id:asset.group_id || ''}));
      e.dataTransfer.effectAllowed='copyMove';
    }else e.dataTransfer.effectAllowed='copy';
    card.classList.add('dragging');
  });
  $('#assetGrid')?.addEventListener('dragend',e=>{ assetState.draggingAssetId=''; clearAssetReorderTargets(); e.target.closest('.asset-card')?.classList.remove('dragging'); $$('.asset-group-row.asset-drop-target').forEach(x=>x.classList.remove('asset-drop-target')); });
  $('#assetGroupTree')?.addEventListener('dragover',e=>{ const row=e.target.closest('.asset-group-row'); if(!row || !assetHasInternalDrag(e.dataTransfer)) return; e.preventDefault(); e.dataTransfer.dropEffect='move'; $$('.asset-group-row.asset-drop-target').forEach(x=>x.classList.remove('asset-drop-target')); row.classList.add('asset-drop-target'); });
  $('#assetGroupTree')?.addEventListener('dragleave',e=>{ const row=e.target.closest('.asset-group-row'); if(row && !row.contains(e.relatedTarget)) row.classList.remove('asset-drop-target'); });
  $('#assetGroupTree')?.addEventListener('drop',e=>{ const row=e.target.closest('.asset-group-row'); if(!row) return; e.preventDefault(); row.classList.remove('asset-drop-target'); let ids=[]; try{ ids=JSON.parse(e.dataTransfer.getData('application/x-laig-assets')||'[]'); }catch{} if(!ids.length && assetState.draggingAssetId) ids=assetState.selected.has(assetState.draggingAssetId)?assetSelectedIds():[assetState.draggingAssetId]; assetMoveIds(ids,row.dataset.id).catch(err=>toast(err.message||'移动资产失败')); });
  $('#assetGrid')?.addEventListener('dblclick',e=>{ const card=e.target.closest('.asset-card'); if(!card || !e.target.closest('[data-asset-name]')) return; e.preventDefault(); e.stopPropagation(); assetBeginRename(card); });
  $('#assetSelectAllBtn')?.addEventListener('click',()=>{assetState.assets.forEach(a=>assetState.selected.add(a.id)); renderAssetLibrary({skipTree:true});});
  $('#assetInvertBtn')?.addEventListener('click',()=>{assetState.assets.forEach(a=>assetState.selected.has(a.id)?assetState.selected.delete(a.id):assetState.selected.add(a.id)); renderAssetLibrary({skipTree:true});});
  $('#assetClearSelectionBtn')?.addEventListener('click',()=>{assetState.selected.clear(); renderAssetLibrary({skipTree:true});});
  $('#assetDeleteSelectedBtn')?.addEventListener('click',()=>assetDeleteIds(assetSelectedIds()));
  $('#assetDownloadSelectedBtn')?.addEventListener('click',()=>assetDownloadIds(assetSelectedIds()));
  $('#assetShareSelectedBtn')?.addEventListener('click',()=>assetShareIds(assetSelectedIds(),true));
  $('#assetDirDefaultBtn')?.addEventListener('click',()=>{$('#assetLibraryDir').value='';});
  $('#assetDirSaveBtn')?.addEventListener('click',()=>assetSaveDir(false).catch(e=>toast(e.message||'保存失败')));
  $('#assetDirMigrateBtn')?.addEventListener('click',()=>assetSaveDir(true).catch(e=>toast(e.message||'迁移失败')));
  makeFloatingBox('assetLibraryWindow','assetLibraryHead','assetLibraryResize');
  makeFloatingBox('assetLibraryOrb','assetLibraryOrb',null);
  assetRefreshOverlayScrollbars(false);
  $('#assetLibraryWindow')?.addEventListener('transitionend',()=>assetRefreshOverlayScrollbars(false));
  observeAssetTextFit();
  $('#assetLibraryWindow')?.addEventListener('click',e=>{ if(!assetState.sidebarPinned && !e.target.closest('.asset-library-sidebar')) $('#assetLibraryWindow')?.classList.remove('asset-sidebar-peek'); }, true);
}

// V14.5.9: APIMart announcement center, source URL and custom announcement are configurable in settings.
const ANNOUNCEMENT_SEEN_KEY = 'local_api_image_generator_seen_announcement_v1498';
let announcementPollTimer = null;
function announcementKey(item){ return item ? String(item.id || `${item.date || ''}_${item.title || ''}`) : ''; }
function renderAnnouncements(data){
  const list = $('#announcementList');
  if(!list) return;
  const items = data && Array.isArray(data.items) ? data.items : [];
  if($('#announcementFetchTime')) $('#announcementFetchTime').textContent = data && data.fetched_at ? `实时获取：${data.fetched_at} · 来源：${data.source_url || '自定义公告'}` : '实时获取平台公告，不跳转外部网页。';
  if($('#announcementModalTitle')) $('#announcementModalTitle').textContent = (data && data.source_url && /apimart/i.test(data.source_url)) ? 'APIMart 平台公告' : '平台公告';
  if(!items.length){
    list.innerHTML = `<div class="announcement-empty">${escapeHtml(data?.error || '暂无公告，或当前网络无法获取公告。')}</div>`;
    return;
  }
  list.innerHTML = items.map(item => `
    <article class="announcement-card">
      <h3>${escapeHtml(item.title || '未命名公告')}${item.tag ? `<span class="announcement-tag">${escapeHtml(item.tag)}</span>` : ''}</h3>
      <div class="announcement-date">${escapeHtml(item.date || '')}</div>
      <div class="announcement-content">${escapeHtml(item.content || '')}</div>
      ${item.link ? `<a class="announcement-link" href="${escapeHtml(item.link)}" target="_blank">打开详情</a>` : ''}
    </article>
  `).join('');
}
let announcementCacheClient = null;
function showAnnouncementModal(){ $('#announcementModal')?.classList.add('show'); }
function hideAnnouncementModal(){ $('#announcementModal')?.classList.remove('show'); }
function renderAnnouncementLoading(){
  renderAnnouncements({ok:true, fetched_at:'', source_url:$('#announcementUrl')?.value || 'https://apimart.ai/zh/log-updates', items:[
    { id:'loading', title:'公告', tag:'加载中', content:'正在后台刷新公告内容。无需等待，也可以直接点击“打开链接”查看完整更新日志。', date:'' }
  ]});
}
async function loadAnnouncements(force=false, openAfter=false){
  if(openAfter){
    if(announcementCacheClient) renderAnnouncements(announcementCacheClient);
    else renderAnnouncementLoading();
    showAnnouncementModal();
  }
  try{
    const data = await api('/api/announcements' + (force ? '?force=1' : ''));
    announcementCacheClient = data;
    renderAnnouncements(data);
    const latest = announcementKey(data.latest);
    const seen = localStorage.getItem(ANNOUNCEMENT_SEEN_KEY) || '';
    const badge = $('#announcementBadge');
    if(badge){
      if(latest && latest !== seen){ badge.textContent = '新'; badge.classList.remove('zero'); }
      else { badge.textContent = ''; badge.classList.add('zero'); }
    }
    if(latest && seen && latest !== seen && !openAfter){
      toast('发现新的平台公告');
    }
    if(openAfter){
      if(latest) localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, latest);
      if(badge){ badge.textContent=''; badge.classList.add('zero'); }
    } else if(latest && !seen){
      localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, latest);
    }
    return data;
  }catch(e){
    if(openAfter && !announcementCacheClient){
      renderAnnouncements({ok:false, error:e.message || String(e), items:[
        { id:'fallback', title:'公告读取较慢', tag:'链接', content:'已优化为先打开弹窗，再后台刷新。点击“打开链接”查看完整公告页面。', date:'' }
      ]});
    }
    return announcementCacheClient;
  }
}
function setupAnnouncements(){
  $('#announcementBtn')?.addEventListener('click', ()=>loadAnnouncements(false, true));
  $('#refreshAnnouncementsBtn')?.addEventListener('click', ()=>loadAnnouncements(true, true));
  $('#openAnnouncementSourceBtn')?.addEventListener('click', ()=>{ const url = announcementCacheClient?.source_url || $('#announcementUrl')?.value || 'https://apimart.ai/zh/log-updates'; if(url) window.open(url, '_blank'); });
  $('#closeAnnouncementModal')?.addEventListener('click', hideAnnouncementModal);
  $('#announcementModal')?.addEventListener('click', e=>{ if(e.target.id === 'announcementModal') hideAnnouncementModal(); });
  setTimeout(()=>loadAnnouncements(false, false), 800);
  if(announcementPollTimer) clearInterval(announcementPollTimer);
  announcementPollTimer = setInterval(()=>loadAnnouncements(false, false), 10 * 60 * 1000);
}



// V8.8: mobile bottom navigation repair - only keep 首页/历史/图片/任务/AI and keep it full-width.
function repairMobileBottomNav(){
  const isMobile = document.body.classList.contains('mobile-ui');
  const allowed = new Set(['home','history','images','video','api','chat']);
  const labels = {home:'首页', history:'历史', images:'图片', video:'视频', api:'任务', chat:'AI'};
  $$('.sidebar .nav[data-page]').forEach(btn=>{
    const page = btn.dataset.page;
    if(isMobile){
      btn.style.display = allowed.has(page) ? 'flex' : 'none';
      const label = btn.querySelector('.nav-label');
      if(label && labels[page]) label.textContent = labels[page];
    }else{
      btn.style.display = '';
      const label = btn.querySelector('.nav-label');
      if(label && page === 'api') label.textContent = 'API监控';
      if(label && page === 'home') label.textContent = '首页生成';
      if(label && page === 'history') label.textContent = '历史记录';
      if(label && page === 'images') label.textContent = '图片管理';
      if(label && page === 'chat') label.textContent = 'AI聊天';
      if(label && page === 'video') label.textContent = '视频编辑';
    }
  });
}

// V8.6: automatic PC / tablet / mobile UI allocation only. No manual desktop/mobile switch.
function detectPreferredDeviceUI(){
  const isTouch = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer:coarse)').matches;
  const ua = navigator.userAgent || '';
  const isMobileUA = /Android|iPhone|iPod|Mobile|Windows Phone/i.test(ua);
  const lanDesktop = document.body.classList.contains('lan-desktop-shell');
  const width = window.innerWidth || document.documentElement.clientWidth || 1440;
  let mode = 'desktop';
  if(!lanDesktop && (width < 768 || (isTouch && width < 900) || isMobileUA)) mode = 'mobile';
  else if(!lanDesktop && width < 1024 && isTouch) mode = 'mobile';
  document.body.classList.toggle('mobile-ui', mode === 'mobile');
  document.body.classList.toggle('desktop-ui', mode !== 'mobile');
  document.body.classList.toggle('tablet-ui', mode === 'mobile' && width >= 768);
  const apiNavLabel = document.querySelector('.nav[data-page="api"] .nav-label');
  if(apiNavLabel) apiNavLabel.textContent = mode === 'mobile' ? '任务' : 'API监控';
  repairMobileBottomNav();
  applyPermissionUI();
  return mode;
}
function setupDeviceUI(){
  detectPreferredDeviceUI();
  let t=null;
  window.addEventListener('resize', ()=>{ clearTimeout(t); t=setTimeout(detectPreferredDeviceUI,120); });
  window.addEventListener('orientationchange', ()=>setTimeout(detectPreferredDeviceUI,250));
}
setupDeviceUI();



// V12.2: 提示词库最小化“提”字图标可拖动
function setupPromptTemplateOrbDrag(){
  const orb = document.getElementById('promptTemplateOrb');
  if(!orb || orb.dataset.dragReady) return;
  orb.dataset.dragReady = '1';
  let dragging=false, moved=false, sx=0, sy=0, ox=0, oy=0;
  function getPos(){
    const r=orb.getBoundingClientRect();
    return {left:r.left, top:r.top};
  }
  function down(e){
    const p=e.touches?e.touches[0]:e;
    dragging=true; moved=false; sx=p.clientX; sy=p.clientY;
    const pos=getPos(); ox=pos.left; oy=pos.top;
    orb.style.left=ox+'px'; orb.style.top=oy+'px'; orb.style.right='auto'; orb.style.bottom='auto';
    e.preventDefault?.();
  }
  function move(e){
    if(!dragging) return;
    const p=e.touches?e.touches[0]:e;
    const dx=p.clientX-sx, dy=p.clientY-sy;
    if(Math.abs(dx)+Math.abs(dy)>4) moved=true;
    const left=Math.max(8, Math.min(window.innerWidth-orb.offsetWidth-8, ox+dx));
    const top=Math.max(8, Math.min(window.innerHeight-orb.offsetHeight-8, oy+dy));
    orb.style.left=left+'px'; orb.style.top=top+'px';
    try{ localStorage.setItem('prompt_template_orb_pos', JSON.stringify({left,top})); }catch{}
    e.preventDefault?.();
  }
  function up(){ dragging=false; setTimeout(()=>{moved=false;},0); }
  try{
    const saved=JSON.parse(localStorage.getItem('prompt_template_orb_pos')||'null');
    if(saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)){
      orb.style.left=Math.max(8, Math.min(window.innerWidth-orb.offsetWidth-8, saved.left))+'px';
      orb.style.top=Math.max(8, Math.min(window.innerHeight-orb.offsetHeight-8, saved.top))+'px';
      orb.style.right='auto'; orb.style.bottom='auto';
    }
  }catch{}
  orb.addEventListener('mousedown', down);
  orb.addEventListener('touchstart', down, {passive:false});
  window.addEventListener('mousemove', move, {passive:false});
  window.addEventListener('touchmove', move, {passive:false});
  window.addEventListener('mouseup', up);
  window.addEventListener('touchend', up);
  orb.addEventListener('click', e=>{ if(moved){ e.preventDefault(); e.stopPropagation(); } }, true);
}


const MJ_TABS = [
  { key:'imagine', label:'文生图', endpoint:'POST /v1/midjourney/generations' },
  { key:'blend', label:'多图融合', endpoint:'POST /v1/midjourney/generations/blend' },
  { key:'describe', label:'图生文', endpoint:'POST /v1/midjourney/generations/describe' },
  { key:'edits', label:'图片编辑', endpoint:'POST /v1/midjourney/generations/edits' },
  { key:'upscale', label:'放大', endpoint:'POST /v1/midjourney/generations/upscale' },
  { key:'variation', label:'变体', endpoint:'POST /v1/midjourney/generations/variation' },
  { key:'high_variation', label:'强变体', endpoint:'POST /v1/midjourney/generations/high-variation' },
  { key:'low_variation', label:'弱变体', endpoint:'POST /v1/midjourney/generations/low-variation' },
  { key:'reroll', label:'重新生成', endpoint:'POST /v1/midjourney/generations/reroll' },
  { key:'inpaint', label:'局部重绘', endpoint:'POST /v1/midjourney/generations/inpaint / modal' },
  { key:'zoom', label:'缩放', endpoint:'POST /v1/midjourney/generations/zoom' },
  { key:'pan', label:'平移', endpoint:'POST /v1/midjourney/generations/pan' },
  { key:'remix', label:'重塑', endpoint:'POST /v1/midjourney/generations/remix-strong|subtle' },
  { key:'video', label:'图生视频', endpoint:'POST /v1/midjourney/generations/video' }
];
const mjState = { init:false, tab:'imagine', lastTaskId:'', lastLocalTaskId:'', lastBatchId:'', pollingTimer:null, lastJson:null };
function mjOptionHtml(options=[], selected='', fieldName=''){
  const mapLabel = (val)=>{
    const v=String(val||'');
    if(v==='relax') return 'Relax（慢速）';
    if(v==='fast') return 'Fast（快速）';
    if(v==='turbo') return 'Turbo（极速）';
    if(['index','image_no','image_index'].includes(fieldName)){
      if(v==='1') return '1（左上）';
      if(v==='2') return '2（右上）';
      if(v==='3') return '3（左下）';
      if(v==='4') return '4（右下）';
    }
    if(v==='custom') return '自定义';
    return v;
  };
  return options.map(opt=>{
    if(typeof opt === 'string') return `<option value="${opt}" ${String(selected)===String(opt)?'selected':''}>${mapLabel(opt)}</option>`;
    return `<option value="${opt.value}" ${String(selected)===String(opt.value)?'selected':''}>${opt.label || mapLabel(opt.value)}</option>`;
  }).join('');
}
function mjFieldLabel(field){
  const tip = field.tip || field.help || '';
  return `<label class="mj-field-label">${field.label || ''}${tip ? `<span class="mj-info-tip" title="${String(tip).replace(/"/g,'&quot;')}">!</span>` : ''}</label>`;
}
function mjReqAttr(field){
  return field.requires ? ` data-mj-requires="${field.requires}"` : '';
}
function mjRenderField(field){
  if(!field) return '';
  if(field.type === 'row') return `<div class="mj-row ${field.columns===3?'mj-row-3':''}">${(field.fields||[]).map(mjRenderField).join('')}</div>`;
  if(field.type === 'note') return `<div class="mj-inline-note">${field.text||''}</div>`;
  if(field.type === 'textarea') return `<div class="mj-field-group"${mjReqAttr(field)}>${mjFieldLabel(field)}<textarea data-mj-field="${field.name}" placeholder="${field.placeholder||''}">${field.value||''}</textarea>${field.help?`<div class="mj-field-help">${field.help}</div>`:''}</div>`;
  if(field.type === 'text' || field.type === 'number') return `<div class="mj-field-group ${field.customAspect?'mj-custom-aspect hidden':''}"${mjReqAttr(field)}>${mjFieldLabel(field)}<input data-mj-field="${field.name}" type="${field.type}" value="${field.value ?? ''}" placeholder="${field.placeholder||''}" ${field.min!==undefined?`min="${field.min}"`:''} ${field.max!==undefined?`max="${field.max}"`:''} ${field.step!==undefined?`step="${field.step}"`:''} />${field.help?`<div class="mj-field-help">${field.help}</div>`:''}</div>`;
  if(field.type === 'select') return `<div class="mj-field-group"${mjReqAttr(field)}>${mjFieldLabel(field)}<select data-mj-field="${field.name}">${mjOptionHtml(field.options||[], field.value, field.name)}</select>${field.help?`<div class="mj-field-help">${field.help}</div>`:''}</div>`;
  if(field.type === 'checkbox') return `<label class="mj-check-item"${mjReqAttr(field)}><input data-mj-field="${field.name}" type="checkbox" ${field.checked?'checked':''} ${field.requires?`data-mj-requires="${field.requires}"`:''} /> <span>${field.label}</span>${(field.tip||field.help)?`<i class="mj-info-tip" title="${String(field.tip||field.help).replace(/"/g,'&quot;')}">!</i>`:''}</label>`;
  if(field.type === 'checkgrid') return `<div class="mj-field-group">${mjFieldLabel(field)}<div class="mj-check-grid">${(field.items||[]).map(item=>mjRenderField({type:'checkbox', ...(item||{})})).join('')}</div>${field.help?`<div class="mj-field-help">${field.help}</div>`:''}</div>`;
  if(field.type === 'file') return `<div class="mj-field-group"${mjReqAttr(field)}>${mjFieldLabel(field)}<div class="mj-drop"><strong>${field.dropLabel||'点击或拖拽上传文件'}</strong><span>${field.help || '支持多文件上传；文件会自动上传到 APIMart 图床后再提交。'}</span><input data-mj-field="${field.name}" type="file" ${field.multiple===false?'':'multiple'} ${field.accept?`accept="${field.accept}"`:''} /></div><div class="mj-file-list" data-mj-file-list="${field.name}"><span class="mj-inline-note">未选择文件</span></div></div>`;
  if(field.type === 'hybrid_image'){
    const mode = field.defaultMode || 'upload';
    const urlField = field.urlName || `${field.name}_url`;
    const uploadField = field.uploadName || field.name;
    const urlInput = field.urlMultiline ? `<textarea data-mj-field="${urlField}" placeholder="${field.placeholder || '一行一个图片 URL'}">${field.value || ''}</textarea>` : `<input data-mj-field="${urlField}" type="text" value="${field.value || ''}" placeholder="${field.placeholder || 'https://example.com/image.png'}" />`;
    return `<div class="mj-field-group"${mjReqAttr(field)}>${mjFieldLabel(field)}<div class="mj-field-hybrid" data-mj-hybrid="${uploadField}" data-url-field="${urlField}" data-default-mode="${mode}"><div class="mj-input-switch"><button type="button" class="${mode==='upload'?'active':''}" data-mj-hybrid-mode="upload">上传图片</button><button type="button" class="${mode==='url'?'active':''}" data-mj-hybrid-mode="url">图片 URL</button></div><div class="mj-upload-area ${mode==='url'?'hidden':''}" data-mj-hybrid-upload><div class="mj-drop"><strong>${field.dropLabel||'点击或拖拽上传图片'}</strong><span>${field.uploadHelp || '上传后程序会自动转成可提交的图片地址。'}</span><input data-mj-field="${uploadField}" type="file" ${field.multiple===false?'':'multiple'} ${field.accept?`accept="${field.accept}"`:''} /></div><div class="mj-file-list" data-mj-file-list="${uploadField}"><span class="mj-inline-note">未选择文件</span></div></div><div class="mj-url-area ${mode==='upload'?'hidden':''}" data-mj-hybrid-url>${urlInput}<div class="mj-field-help">${field.urlHelp || '如已填写 URL，会自动隐藏上传框；上传后也会自动隐藏 URL 输入框。'}</div></div></div>${field.help?`<div class="mj-field-help">${field.help}</div>`:''}</div>`;
  }
  return '';
}
const MJ_STANDARD_VERSION_OPTIONS = ['8.2','8.1','7','6.1','5.2','5.1'];
const MJ_NIJI_VERSION_OPTIONS = [
  { value:'7', label:'niji 7' },
  { value:'6', label:'niji 6' }
];

function mjPromptCommonFields(){
  return [
    { type:'textarea', name:'prompt', label:'提示词', placeholder:'A futuristic cyberpunk city at night, neon lights, rain reflections...' },
    { type:'textarea', name:'negative_prompt', label:'负向提示词', placeholder:'模糊，低质量，水印', help:'按 APIMart 结构化字段 negative_prompt 提交，由服务端转换为 --no。' },
    { type:'checkgrid', label:'快捷参数', items:[
      { name:'niji', label:'Niji（动漫）', tip:'开启后选择 niji 7 / niji 6，并按 niji=true + version 提交。' },
      { name:'tile', label:'平铺 Tile', tip:'生成无缝平铺图案。' },
      { name:'raw', label:'Raw 原始', tip:'Raw 风格参数，减少 MJ 后期加工；注意：与 style-raw 不是同一个 flag。' },
      { name:'draft', label:'Draft 草图', requires:'v7plus', tip:'草图模式 --draft，V7+ 可用；快速低消耗预览，后续可继续操作。' },
      { name:'hd', label:'HD 高清', requires:'v8', tip:'HD 高清 --hd，仅 V8 / V8.1 / V8.2 可用，生成时间更长。' }
    ] },
    { type:'row', fields:[
      { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}], tip:'Relax 慢速；Fast 快速；Turbo 极速。' },
      { type:'select', name:'version', label:'版本', value:'8.2', options:MJ_STANDARD_VERSION_OPTIONS, tip:'勾选 Niji（动漫）后，版本只显示 niji 7 / niji 6。' }
    ]},
    { type:'row', fields:[
      { type:'select', name:'aspect_ratio', label:'宽高比', value:'1:1', options:[
        {value:'1:1',label:'1:1'},
        {value:'16:9',label:'16:9'},
        {value:'9:16',label:'9:16'},
        {value:'4:3',label:'4:3'},
        {value:'3:2',label:'3:2'},
        {value:'2:3',label:'2:3'},
        {value:'custom',label:'自定义'}
      ], tip:'默认使用固定比例；选择“自定义”后会显示自定义宽高比输入框。' },
      { type:'text', name:'custom_aspect_ratio', label:'自定义宽高比', placeholder:'例如 4:5 / 21:9 / 3:4', customAspect:true, tip:'仅选择“自定义”时可用。' },
      { type:'select', name:'image_quality', label:'画质', value:'1', options:['0.25','0.5','1','2'], tip:'画质参数 --q，数值越高消耗越高。' }
    ]},
    { type:'row', columns:3, fields:[
      { type:'number', name:'stylize', label:'风格化强度', value:100, min:0, max:1000, tip:'--s，控制 MJ 风格化强度。' },
      { type:'number', name:'chaos', label:'混乱度', value:0, min:0, max:100, tip:'--chaos，值越高变化越大。' },
      { type:'number', name:'weirdness', label:'怪异度', value:0, min:0, max:3000, tip:'--weird，增加怪异和实验效果。' }
    ]},
    { type:'row', fields:[
      { type:'text', name:'seed', label:'随机种子（可选）', placeholder:'例如 123456', tip:'--seed，用于复现相似结果。' },
      { type:'number', name:'stop', label:'Stop (10-100)', placeholder:'例如 60', min:10, max:100, requires:'stop_v5_6', tip:'在百分比进度前停止 --stop，仅 v5-6.1 / niji5-6 可用。' }
    ]},
    { type:'hybrid_image', name:'cref_images', uploadName:'cref_images', urlName:'cref', label:'角色参考（--cref）', accept:'image/*', multiple:false, defaultMode:'url', placeholder:'https://...', dropLabel:'上传角色参考图', help:'角色参考与角色权重仅支持 Midjourney 6 / 6.1 或 Niji 6；其他版本请移除这两项。', tip:'角色参考图，用于保持人物/角色一致。上传或 URL 二选一。' },
    { type:'hybrid_image', name:'sref_images', uploadName:'sref_images', urlName:'sref', label:'风格参考（--sref）', accept:'image/*', multiple:false, defaultMode:'url', placeholder:'https://...', dropLabel:'上传风格参考图', tip:'风格参考图，用于保持整体画风。上传或 URL 二选一。' },
    { type:'hybrid_image', name:'dref_images', uploadName:'dref_images', urlName:'dref', label:'深度参考（--dref）', accept:'image/*', multiple:false, defaultMode:'url', placeholder:'https://...', dropLabel:'上传深度参考图', tip:'深度参考图，用于保持构图/空间深度。上传或 URL 二选一。' },
    { type:'row', columns:3, fields:[
      { type:'number', name:'iw', label:'图片权重 iw', placeholder:'0-3', min:0, max:3, step:0.1, tip:'参考图对结果的影响强度，范围 0-3。' },
      { type:'number', name:'cw', label:'角色权重 cw', placeholder:'0-100', min:0, max:100, tip:'角色参考权重，范围 0-100；仅支持 Midjourney 6 / 6.1 或 Niji 6。' },
      { type:'number', name:'sw', label:'风格权重 sw', placeholder:'0-1000', min:0, max:1000, tip:'风格参考权重，范围 0-1000。' }
    ]},
    { type:'row', columns:3, fields:[
      { type:'number', name:'dw', label:'深度权重 dw', placeholder:'0-100', min:0, max:100, step:0.1, tip:'深度参考图权重，范围 0-100。' },
      { type:'number', name:'repeat', label:'重复生成 (2-40)', placeholder:'可选', min:2, max:40, tip:'--repeat，重复生成次数。' },
      { type:'text', name:'extra_flag', label:'额外 flag', placeholder:'--my-flag value', tip:'手动补充其它 MJ 参数。' }
    ]}
  ];
}

const MJ_FORM_CONFIG = {
  imagine: {
    title:'Midjourney 文生图',
    endpoint:'POST /v1/midjourney/generations',
    fields:[{ type:'hybrid_image', name:'imagine_images', uploadName:'imagine_images', urlName:'image_urls_text', label:'参考图（可选）', accept:'image/*', multiple:true, defaultMode:'upload', dropLabel:'Click to upload images', uploadHelp:'JPEG / PNG / WebP / GIF（max 12MB each, up to 4 images）', placeholder:'可填写 1 个或多个图片 URL，换行分隔', urlHelp:'可直接填写参考图 URL；填写后自动隐藏上传框。', tip:'图像：最多 4 张参考图。MJ 控制参考图对结果的影响强度。' }, ...mjPromptCommonFields()],
    actions:[{label:'run ✈ 提交任务', action:'imagine', style:'primary'}]
  },
  blend: {
    title:'Midjourney 多图融合',
    endpoint:'POST /v1/midjourney/generations/blend',
    fields:[
      { type:'file', name:'blend_images', label:'图片（2-4 张）', accept:'image/*', multiple:true, help:'上传 2 到 4 张图片进行 Midjourney 融合。' },
      { type:'row', fields:[
        { type:'select', name:'dimensions', label:'比例', value:'SQUARE', options:['SQUARE','PORTRAIT','LANDSCAPE'] },
        { type:'select', name:'size', label:'自定义比例（文档 size）', value:'', options:[
          {value:'', label:'跟随比例'},
          {value:'1:1', label:'1:1'},
          {value:'16:9', label:'16:9'},
          {value:'9:16', label:'9:16'},
          {value:'4:3', label:'4:3'},
          {value:'3:4', label:'3:4'}
        ], help:'APIMart 文档新增 size，可直接覆盖 SQUARE / PORTRAIT / LANDSCAPE。' },
        { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
      ]}
    ],
    actions:[{label:'run ✈ 提交融合', action:'blend', style:'primary'}]
  },
  describe: {
    title:'Midjourney 图生文',
    endpoint:'POST /v1/midjourney/generations/describe',
    fields:[
      { type:'note', text:'<div class="mj-describe-mode"><button type="button" class="active" data-mj-describe-mode="single">单图生成</button><button type="button" data-mj-describe-mode="multi">多图生成</button><input type="hidden" data-mj-field="describe_mode" value="single" /></div>' },
      { type:'hybrid_image', name:'describe_images', uploadName:'describe_images', urlName:'image_urls_text', label:'图片', accept:'image/*', multiple:true, defaultMode:'upload', dropLabel:'上传图片', urlMultiline:true, placeholder:'一行一个图片 URL，可填写多个', urlHelp:'多图生成模式下支持多行 URL；上传图片和 URL 可以混合提交。', help:'单图生成默认使用第一张图片；切换多图生成后，每张图会作为同一批次下的独立 Describe 子任务。' },
      { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
    ],
    actions:[{label:'run ✈ 提交识图', action:'describe', style:'primary'}]
  },
  edits: {
    title:'Midjourney 图片编辑',
    endpoint:'POST /v1/midjourney/generations/edits',
    fields:[
      { type:'hybrid_image', name:'edit_images', uploadName:'edit_images', urlName:'image_urls_text', label:'源图片', accept:'image/*', multiple:true, defaultMode:'upload', dropLabel:'上传源图片', placeholder:'可填写 1 个或多个图片 URL，换行分隔', urlHelp:'如果填写了图片 URL，就只用 URL 提交；上传图片后会自动隐藏 URL 输入框。', help:'上传或填写可编辑的源图片，产品替换/背景替换等。' },
      ...mjPromptCommonFields()
    ],
    actions:[{label:'run ✈ 提交编辑', action:'edits', style:'primary'}]
  },
  upscale: {
    title:'Midjourney 放大',
    endpoint:'POST /v1/midjourney/generations/upscale',
    fields:[
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'row', fields:[
        { type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4'] },
        { type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::JOB::upscale::1::abc...' }
      ]},
      { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
    ],
    actions:[{label:'run ✈ 提交放大', action:'upscale', style:'primary'}]
  },
  variation: {
    title:'Midjourney 变体',
    endpoint:'POST /v1/midjourney/generations/variation',
    fields:[
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'row', fields:[
        { type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4'] },
        { type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::JOB::variation::1::abc...' }
      ]},
      { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
    ],
    actions:[{label:'run ✈ 提交变体', action:'variation', style:'primary'}]
  },
  high_variation: {
    title:'Midjourney 强变体',
    endpoint:'POST /v1/midjourney/generations/high-variation',
    fields:[
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'row', fields:[
        { type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4'] },
        { type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::JOB::high-variation::1::abc...' }
      ]},
      { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
    ],
    actions:[{label:'run ✈ 提交强变体', action:'high_variation', style:'primary'}]
  },
  low_variation: {
    title:'Midjourney 弱变体',
    endpoint:'POST /v1/midjourney/generations/low-variation',
    fields:[
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'row', fields:[
        { type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4'] },
        { type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::JOB::low-variation::1::abc...' }
      ]},
      { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
    ],
    actions:[{label:'run ✈ 提交弱变体', action:'low_variation', style:'primary'}]
  },
  reroll: {
    title:'Midjourney 重新生成',
    endpoint:'POST /v1/midjourney/generations/reroll',
    fields:[
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'row', fields:[
        { type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::JOB::reroll::0::abc...' },
        { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
      ]}
    ],
    actions:[{label:'run ✈ 重新生成', action:'reroll', style:'primary'}]
  },
  zoom: {
    title:'Midjourney 缩放扩展',
    endpoint:'POST /v1/midjourney/generations/zoom',
    fields:[
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'row', fields:[
        { type:'select', name:'zoom_ratio', label:'缩放倍数', value:'2', options:['1.5','2'] },
        { type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4'] }
      ]},
      { type:'row', fields:[
        { type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::JOB::CustomZoom::...' },
        { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
      ]}
    ],
    actions:[{label:'run ✈ 提交缩放', action:'zoom', style:'primary'}]
  },
  pan: {
    title:'Midjourney 平移扩展',
    endpoint:'POST /v1/midjourney/generations/pan',
    fields:[
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'row', fields:[
        { type:'select', name:'direction', label:'方向', value:'left', options:[{value:'left',label:'left'},{value:'right',label:'right'},{value:'up',label:'up'},{value:'down',label:'down'}] },
        { type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4','auto'] }
      ]},
      { type:'row', fields:[
        { type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::JOB::pan_left::1::abc...' },
        { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
      ]}
    ],
    actions:[{label:'run ✈ 提交平移', action:'pan', style:'primary'}]
  },
  remix: {
    title:'Midjourney 重塑',
    endpoint:'POST /v1/midjourney/generations/remix-strong | remix-subtle',
    fields:[
      { type:'note', text:'仅支持父任务为 Midjourney v8.1 / v8.2；v7 / v6 请使用“变体”或“强变体”。' },
      { type:'select', name:'remix_strength', label:'重塑力度', value:'strong', options:[{value:'strong',label:'strong'},{value:'subtle',label:'subtle'}] },
      { type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX' },
      { type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4'] },
      { type:'textarea', name:'prompt', label:'提示词（可选）', placeholder:'例如：改成水彩风格' },
      { type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}] }
    ],
    actions:[{label:'run ✈ 提交重塑', action:'remix', style:'primary'}]
  },
  video: {
    title:'Midjourney 图生视频',
    endpoint:'POST /v1/midjourney/generations/video',
    fields:[
      { type:'note', text:'可上传起始帧图片生成视频，也可以填写已有 MJ 任务 ID 继续生成视频；task_id 与起始帧图片二选一。结束帧仅在直接上传起始帧时可用。' },
      { type:'textarea', name:'prompt', label:'视频提示词（可选）', placeholder:'让画面缓慢推进，人物轻微转头，电影感光影...' },
      { type:'hybrid_image', name:'video_start_images', uploadName:'video_start_images', urlName:'image_urls_text', label:'起始帧图片', accept:'image/*', multiple:false, defaultMode:'upload', dropLabel:'上传起始帧图片', placeholder:'https://example.com/start.png', urlHelp:'填写起始帧 URL 时会直接提交 image_urls。' },
      { type:'hybrid_image', name:'video_end_images', uploadName:'video_end_images', urlName:'end_url', label:'结束帧图片（可选）', accept:'image/*', multiple:false, defaultMode:'url', dropLabel:'上传结束帧图片', placeholder:'https://example.com/end.png', urlHelp:'结束帧只适用于 image_urls 模式，不要和 task_id 同时使用。' },
      { type:'row', fields:[
        { type:'text', name:'task_id', label:'已有 MJ 任务 ID（可选）', placeholder:'task_01JWXXXXXXXXXXXX' },
        { type:'select', name:'video_index', label:'任务图片序号（task_id 模式）', value:'0', options:[
          {value:'0', label:'0（第 1 张 / 左上）'},
          {value:'1', label:'1（第 2 张 / 右上）'},
          {value:'2', label:'2（第 3 张 / 左下）'},
          {value:'3', label:'3（第 4 张 / 右下）'}
        ] }
      ]},
      { type:'row', fields:[
        { type:'select', name:'motion', label:'动态强度', value:'high', options:[{value:'low', label:'low（低运动）'},{value:'high', label:'high（高运动）'}] },
        { type:'select', name:'video_type', label:'视频规格', value:'vid_1.1_i2v_480', options:[
          {value:'vid_1.1_i2v_480', label:'480p'},
          {value:'vid_1.1_i2v_720', label:'720p'},
          {value:'vid_1.1_i2v_start_end_480', label:'480p 起止帧'},
          {value:'vid_1.1_i2v_start_end_720', label:'720p 起止帧'}
        ] }
      ]},
      { type:'select', name:'animate_mode', label:'动画模式', value:'manual', options:[{value:'manual',label:'Manual（手动）'},{value:'auto',label:'Auto（自动，需任务 ID + 图片序号）'}], help:'APIMart 文档规定 Auto 仅用于已有 SUCCESS Imagine 任务。' },
      { type:'select', name:'batch_size', label:'生成数量', value:'1', options:['1','2','4'], help:'按文档 batch_size 生成多个视频候选。' }
    ],
    actions:[{label:'run ✈ 提交视频', action:'video', style:'primary'}]
  }
};
const MJ_SUBMIT_LABELS = {
  imagine:'提交生成',
  blend:'提交融合',
  describe:'提交识图',
  edits:'提交编辑',
  upscale:'提交放大',
  variation:'提交变体',
  high_variation:'提交强变体',
  low_variation:'提交弱变体',
  reroll:'提交重绘',
  inpaint:'提交局部重绘',
  zoom:'提交缩放',
  pan:'提交平移',
  remix:'提交重塑',
  video:'提交视频',
  modal:'提交 Modal'
};
function getMjFloatingAction(){
  if(mjState.tab === 'inpaint') return String($('#mjFormContainer [data-mj-field="modal_task_id"]')?.value || '').trim() ? 'modal' : 'inpaint';
  return (MJ_FORM_CONFIG[mjState.tab]?.actions || [])[0]?.action || mjState.tab || 'imagine';
}
function updateMjFloatingSubmit(){
  const btn = $('#mjFloatingSubmitBtn');
  if(!btn) return;
  const action = getMjFloatingAction();
  btn.dataset.mjSubmitAction = action;
  btn.textContent = MJ_SUBMIT_LABELS[action] || MJ_SUBMIT_LABELS[mjState.tab] || '提交任务';
}
function applyMjSavedFormSettings(){
  const saved = readClientSettings().mj_settings || {};
  const fields = (saved.by_tab || {})[mjState.tab] || {};
  const legacyNiji = String(fields.version || '').trim().match(/^niji\s*([67])$/i);
  const nijiEl = document.querySelector('#mjFormContainer [data-mj-field="niji"]');
  Object.entries(fields).forEach(([name, value])=>{
    if(mjState.tab === 'imagine' && MJ_NON_PERSISTED_IMAGINE_FIELDS.has(name)) return;
    const el = document.querySelector(`#mjFormContainer [data-mj-field="${CSS.escape(name)}"]`);
    if(!el || el.type === 'file') return;
    if(el.type === 'checkbox') el.checked = !!value;
    else {
      const aliases = name === 'video_type' ? {'480':'vid_1.1_i2v_480','720':'vid_1.1_i2v_720','480_st':'vid_1.1_i2v_start_end_480','720_st':'vid_1.1_i2v_start_end_720'} : (name === 'version' ? {niji7:'7',niji6:'6'} : {});
      const nextValue = aliases[String(value)] || value;
      if(el.tagName === 'SELECT' && !Array.from(el.options || []).some(option=>String(option.value) === String(nextValue))) return;
      el.value = nextValue;
    }
    syncMjHybridByValue(el);
  });
  if(legacyNiji && nijiEl){
    nijiEl.checked = true;
    syncMjVersionOptions();
    const versionEl = document.querySelector('#mjFormContainer [data-mj-field="version"]');
    if(versionEl) versionEl.value = legacyNiji[1];
  }
}
function renderMjInpaintForm(){
  return `
    <div class="mj-fields">
      <div class="mj-subsection" style="margin-top:0;padding-top:0;border-top:none">
        <div class="mj-card-head"><h3>第一步：进入局部重绘（Vary Region）</h3></div>
        ${mjRenderField({type:'text', name:'task_id', label:'任务 ID', placeholder:'task_01JWXXXXXXXXXXXX'})}
        <div class="mj-row">
          ${mjRenderField({type:'select', name:'index', label:'图片序号', value:'1', options:['1','2','3','4']})}
          ${mjRenderField({type:'select', name:'speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}]})}
        </div>
        ${mjRenderField({type:'text', name:'custom_id', label:'Custom ID（高级）', placeholder:'MJ::Inpaint::1::abc...'})}
        <div class="mj-inline-note">两步流程：1）先提交局部重绘入口进入 MODAL 状态；2）再为该任务上传遮罩图 + prompt 完成重绘。</div>
      </div>
      <div class="mj-subsection">
        <div class="mj-card-head"><h3>第二步：提交 Modal 补充参数</h3></div>
        ${mjRenderField({type:'text', name:'modal_task_id', label:'Modal 任务 ID', placeholder:'task_MODAL_TASK_ID'})}
        ${mjRenderField({type:'textarea', name:'modal_prompt', label:'提示词（可选）', placeholder:'在此处放一只金毛犬'})}
        ${mjRenderField({type:'hybrid_image', name:'modal_mask', uploadName:'modal_mask', urlName:'modal_mask_url', label:'遮罩图（必填）', accept:'image/png', multiple:false, defaultMode:'upload', dropLabel:'点击或拖拽上传 PNG 遮罩图', urlHelp:'透明区域为重绘区域，白色区域保留原图；也可填写公网可达的 PNG URL。'})}
        ${mjRenderField({type:'select', name:'modal_speed', label:'速度模式', value:'relax', options:[{value:'relax',label:'Relax（慢速）'},{value:'fast',label:'Fast（快速）'},{value:'turbo',label:'Turbo（极速）'}]})}
      </div>
    </div>`;
}
function renderMjFormByTab(tab){
  const conf = MJ_FORM_CONFIG[tab];
  if(tab === 'inpaint') return renderMjInpaintForm();
  if(!conf) return '<div class="mj-api-note">未找到表单配置。</div>';
  const fieldsHtml = (conf.fields||[]).map(mjRenderField).join('');
  return `<div class="mj-fields">${fieldsHtml}</div>`;
}
function updateMjFileList(input){
  const name = input?.dataset?.mjField;
  const box = document.querySelector(`[data-mj-file-list="${name}"]`);
  const files = getMjInputFiles(input);
  if(box){
    box.innerHTML = '';
    if(!files.length) box.innerHTML = '<span class="mj-inline-note">未选择文件</span>';
    else files.forEach((file, idx)=>{
      const chip = document.createElement('span');
      chip.className = 'mj-file-chip';
      chip.innerHTML = `<span>${escapeHtml(file.name)} · ${escapeHtml(prettyBytes(file.size||0))}</span><button type="button" title="删除此图" data-mj-remove-file="${idx}" data-mj-remove-field="${escapeHtml(name || '')}">×</button>`;
      box.appendChild(chip);
    });
  }
  const hybrid = input?.closest('[data-mj-hybrid]');
  if(hybrid && files.length) setMjHybridMode(hybrid, 'upload');
}
function setMjHybridMode(root, mode='upload'){
  if(!root) return;
  root.dataset.mode = mode;
  root.querySelectorAll('[data-mj-hybrid-mode]').forEach(btn=>btn.classList.toggle('active', btn.dataset.mjHybridMode === mode));
  root.querySelector('[data-mj-hybrid-upload]')?.classList.toggle('hidden', mode !== 'upload');
  root.querySelector('[data-mj-hybrid-url]')?.classList.toggle('hidden', mode !== 'url');
}
function syncMjHybridByValue(el){
  const hybrid = el?.closest('[data-mj-hybrid]');
  if(!hybrid) return;
  const urlField = hybrid.dataset.urlField || '';
  const uploadField = hybrid.dataset.mjHybrid || '';
  if(el.dataset.mjField === urlField && String(el.value || '').trim()) setMjHybridMode(hybrid, 'url');
  const fileInput = hybrid.querySelector(`[data-mj-field="${uploadField}"]`);
  if(el.dataset.mjField === uploadField && fileInput && Array.from(fileInput.files || []).length) setMjHybridMode(hybrid, 'upload');
}
function syncMjVersionOptions(){
  const versionEl = $('#mjFormContainer [data-mj-field="version"]');
  const nijiEl = $('#mjFormContainer [data-mj-field="niji"]');
  if(!versionEl) return;
  const isNiji = !!(nijiEl && nijiEl.checked);
  const options = isNiji ? MJ_NIJI_VERSION_OPTIONS : MJ_STANDARD_VERSION_OPTIONS;
  const current = String(versionEl.value || '').trim();
  versionEl.innerHTML = mjOptionHtml(options, current, 'version');
  const validValues = options.map(opt => typeof opt === 'string' ? opt : String(opt.value || ''));
  if(!validValues.includes(current)) versionEl.value = isNiji ? '7' : '8.2';
}
function mjVersionOK(req, version){
  const v = String(version || '').toLowerCase();
  if(!req) return true;
  if(req === 'v8') return v === '8.2' || v === '8.1';
  if(req === 'v7plus') return v === '8.2' || v === '8.1' || v === '7' || v === 'niji7';
  if(req === 'stop_v5_6') return v === '6.1' || v === '6' || v === '5.2' || v === '5.1' || v === 'niji6';
  return true;
}
function applyMjVersionRules(){
  syncMjVersionOptions();
  const version = $('#mjFormContainer [data-mj-field="version"]')?.value || '';
  document.querySelectorAll('#mjFormContainer [data-mj-requires]').forEach(el=>{
    const req = el.dataset.mjRequires || '';
    const ok = mjVersionOK(req, version);
    el.classList.toggle('mj-disabled-by-version', !ok);
    el.querySelectorAll('input,select,textarea,button').forEach(ctrl=>{
      if(ctrl.dataset.mjField === 'version') return;
      ctrl.disabled = !ok;
      if(!ok && ctrl.type === 'checkbox') ctrl.checked = false;
    });
    if(el.matches('input,select,textarea,button')){
      el.disabled = !ok;
      if(!ok && el.type === 'checkbox') el.checked = false;
    }
  });
}
function updateMjCustomAspect(){
  const v = $('#mjFormContainer [data-mj-field="aspect_ratio"]')?.value || '';
  const wrap = $('#mjFormContainer .mj-custom-aspect');
  const input = $('#mjFormContainer [data-mj-field="custom_aspect_ratio"]');
  const show = v === 'custom';
  if(wrap) wrap.classList.toggle('hidden', !show);
  if(input) input.disabled = !show;
}

function initMidjourneyPage(){
  const page = $('#page-midjourney');
  if(!page) return;
  if(!page.dataset.mjReady){
    page.dataset.mjReady = '1';
    const tabs = $('#mjTabs');
    tabs.innerHTML = MJ_TABS.map(tab=>`<button type="button" class="mj-tab ${tab.key===mjState.tab?'active':''}" data-mj-tab="${tab.key}">${tab.label}</button>`).join('');
    page.addEventListener('click', async (e)=>{
      const tabBtn = e.target.closest('[data-mj-tab]');
      if(tabBtn){ mjState.tab = tabBtn.dataset.mjTab; renderMidjourneyTab(); return; }
      const hybridBtn = e.target.closest('[data-mj-hybrid-mode]');
      if(hybridBtn){ setMjHybridMode(hybridBtn.closest('[data-mj-hybrid]'), hybridBtn.dataset.mjHybridMode); return; }
      const describeModeBtn = e.target.closest('[data-mj-describe-mode]');
      if(describeModeBtn){
        const mode = describeModeBtn.dataset.mjDescribeMode || 'single';
        page.querySelectorAll('[data-mj-describe-mode]').forEach(btn=>btn.classList.toggle('active', btn === describeModeBtn));
        const input = page.querySelector('[data-mj-field="describe_mode"]');
        if(input) input.value = mode;
        return;
      }
      const removeFileBtn = e.target.closest('[data-mj-remove-file][data-mj-remove-field]');
      if(removeFileBtn){ const input = page.querySelector(`input[type="file"][data-mj-field="${removeFileBtn.dataset.mjRemoveField}"]`); removeMjInputFile(input, removeFileBtn.dataset.mjRemoveFile); updateMjFileList(input); return; }
      const descThumb = e.target.closest('.mj-describe-thumb[data-full-url]');
      if(descThumb){ const u = descThumb.dataset.fullUrl || ''; if(u) showPreview(u, {model:'Midjourney Describe', fullUrl:u}); return; }
      const submitBtn = e.target.closest('[data-mj-submit-action]');
      if(submitBtn){ await submitMjAction(submitBtn.dataset.mjSubmitAction); return; }
    });
    page.addEventListener('change', (e)=>{
      const el = e.target;
      if(el && el.matches('input[type="file"][data-mj-field]')){ mergeMjInputFiles(el, el.files || []); updateMjFileList(el); }
      if(el && el.matches('[data-mj-field]')){ syncMjHybridByValue(el); if(el.dataset.mjField === 'version' || el.dataset.mjField === 'niji') applyMjVersionRules(); if(el.dataset.mjField === 'aspect_ratio') updateMjCustomAspect(); if(mjState.tab === 'inpaint') updateMjFloatingSubmit(); }
    });
    page.addEventListener('input', (e)=>{
      const el = e.target;
      if(el && el.matches('[data-mj-field]')){ syncMjHybridByValue(el); if(el.dataset.mjField === 'version' || el.dataset.mjField === 'niji') applyMjVersionRules(); if(el.dataset.mjField === 'aspect_ratio') updateMjCustomAspect(); if(mjState.tab === 'inpaint') updateMjFloatingSubmit(); }
    });
  }
  renderMidjourneyTab();
}
function renderMidjourneyTab(){
  const conf = MJ_FORM_CONFIG[mjState.tab] || { title:'Midjourney', endpoint:'' };
  const endpoint = MJ_TABS.find(t=>t.key===mjState.tab)?.endpoint || conf.endpoint || '';
  document.querySelectorAll('#mjTabs .mj-tab').forEach(btn=>btn.classList.toggle('active', btn.dataset.mjTab === mjState.tab));
  if($('#mjFormTitle')) $('#mjFormTitle').textContent = mjState.tab === 'inpaint' ? 'Midjourney 局部重绘' : (conf.title || 'Midjourney');
  if($('#mjCurrentEndpoint')) $('#mjCurrentEndpoint').textContent = endpoint;
  if($('#mjFormContainer')) $('#mjFormContainer').innerHTML = renderMjFormByTab(mjState.tab);
  document.querySelectorAll('#mjFormContainer [data-mj-hybrid]').forEach(root=>setMjHybridMode(root, root.dataset.defaultMode || 'upload'));
  document.querySelectorAll('#mjFormContainer input[type="file"][data-mj-field]').forEach(input=>updateMjFileList(input));
  applyMjSavedFormSettings();
  applyMjVersionRules();
  updateMjCustomAspect();
  updateMjFloatingSubmit();
  document.body.classList.toggle('mj-describe-tab-active', mjState.tab === 'describe');
  const desc = $('#mjDescribeOutput');
  if(desc){ desc.classList.toggle('hidden', mjState.tab !== 'describe'); if(mjState.tab === 'describe') loadMjDescribeOutput(); }
}

async function loadMjDescribeOutput(){
  const box = $('#mjDescribeList');
  if(!box) return;
  try{
    const ret = await api('/api/mj_describe_recent?limit=30');
    const rows = Array.isArray(ret.rows) ? ret.rows : [];
    if(!rows.length){ box.innerHTML = '<div class="mj-inline-note">暂无图生文任务结果。</div>'; return; }
    box.innerHTML = rows.map(row=>{
      const text = mjDescribeResultText(row);
      const fullUrl = withPublicAccess(row.full_url || row.source_image_url || '');
      const img = withPublicAccess(row.thumb_url || row.full_url || row.source_image_url || '');
      return `<div class="mj-describe-item collapsed" data-desc-id="${escapeHtml(row.local_task_id || row.task_id || '')}">
        <div class="mj-describe-thumb" ${fullUrl ? `data-full-url="${escapeHtml(fullUrl)}"` : ''}>${img ? `<img src="${escapeHtml(img)}" data-describe-fallback="${escapeHtml(fullUrl && fullUrl !== img ? fullUrl : '')}" loading="lazy" />` : '<span>无缩略图</span>'}</div>
        <div class="mj-describe-text" title="双击展开 / 再次双击折叠"><b>${escapeHtml(row.status || 'processing')}</b><p>${escapeHtml(text)}</p><small>${escapeHtml(row.task_id || row.local_task_id || '')}</small></div>
      </div>`;
    }).join('');
    bindDescribeImageFallback(box);
    box.querySelectorAll('.mj-describe-text').forEach(el=>{
      el.addEventListener('dblclick', ()=>{
        const item = el.closest('.mj-describe-item');
        const willOpen = !item.classList.contains('expanded');
        box.querySelectorAll('.mj-describe-item.expanded').forEach(x=>{ if(x!==item){ x.classList.remove('expanded'); x.classList.add('collapsed'); } });
        item.classList.toggle('expanded', willOpen);
        item.classList.toggle('collapsed', !willOpen);
      });
    });
  }catch(e){ box.innerHTML = `<div class="mj-inline-note">加载图生文记录失败：${escapeHtml(e.message || e)}</div>`; }
}

function mjFailureText(row={}){
  const candidates = [row.error_message, row.fail_reason, row.error, row.progress_text, row.raw?.fail_reason, row.raw?.error_message, row.raw?.error, row.raw?.reason];
  for(const value of candidates){
    if(value == null) continue;
    const text = typeof value === 'string' ? value.trim() : (typeof value === 'object' ? JSON.stringify(value) : String(value).trim());
    if(text) return text;
  }
  return '';
}
function mjDescribeResultText(row={}){
  const outputs = Array.isArray(row.text_outputs) ? row.text_outputs.map(v=>String(v || '').trim()).filter(Boolean) : [];
  if(outputs.length) return outputs.join('\n\n');
  const status = String(row.status || '').trim();
  const statusLower = status.toLowerCase();
  const terminalError = /失败|fail|error|cancel|取消|超时|timeout/.test(statusLower);
  if(terminalError){
    const reason = mjFailureText(row);
    if(reason) return reason;
    return /cancel|取消/.test(statusLower) ? '任务已取消，未返回文本结果。' : '任务失败，未返回文本结果。';
  }
  if(/已完成|success|succeed|completed|done|finish/.test(statusLower)) return '任务已完成，但接口未返回文本结果。';
  return '等待返回文本结果...';
}

async function collectMjFormData(){
  const box = $('#mjFormContainer');
  const data = {};
  if(!box) return data;
  const els = box.querySelectorAll('[data-mj-field]');
  for(const el of els){
    const name = el.dataset.mjField;
    if(!name) continue;
    const hybrid = el.closest('[data-mj-hybrid]');
    if(hybrid){
      const activeMode = hybrid.dataset.mode || hybrid.dataset.defaultMode || 'upload';
      const urlField = hybrid.dataset.urlField || '';
      const uploadField = hybrid.dataset.mjHybrid || '';
      if(activeMode === 'upload' && name === urlField) continue;
      if(activeMode === 'url' && name === uploadField) continue;
    }
    if(el.type === 'checkbox'){ data[name] = !!el.checked; continue; }
    if(el.type === 'file'){
      const files = getMjInputFiles(el);
      if(!files.length){ data[name] = name === 'modal_mask' ? null : []; continue; }
      const arr = [];
      for(const file of files) arr.push(await fileToData(file));
      data[name] = name === 'modal_mask' ? (arr[0] || null) : arr;
      continue;
    }
    data[name] = el.value;
  }
  if(data.aspect_ratio === 'custom') data.aspect_ratio = String(data.custom_aspect_ratio || '').trim() || '1:1';
  delete data.custom_aspect_ratio;
  return data;
}
async function submitMjAction(action, extra={}){
  try{
    updateMjStatus('submitting', 0, '提交中...', '', '-');
    const body = await collectMjFormData();
    Object.assign(body, extra || {});
    body.action = action;
    body.api_key = $('#apiKey')?.value?.trim() || $('#videoApiKey')?.value?.trim() || '';
    if(!body.api_key) return toast('请先在首页填写并保存 APIMart API Key');
    const ret = await api('/api/mj_submit', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
    mjState.lastJson = ret;
    if(ret.multi && Array.isArray(ret.tasks)){
      mjState.lastBatchId = ret.batch_id || mjState.lastBatchId || '';
      updateMjStatus('submitted', 0, `已提交 ${ret.task_count || ret.tasks.length} 个 Describe 子任务`, ret.batch_id || '', ret.batch_id || '');
      toast(`已提交 ${ret.task_count || ret.tasks.length} 个图生文任务`);
      startMjPollingMulti(ret.tasks);
      if(mjState.tab === 'describe') loadMjDescribeOutput();
      refreshAll();
      return;
    }
    const taskId = ret.task_id || ret?.raw?.task_id || '';
    mjState.lastTaskId = taskId || mjState.lastTaskId || '';
    mjState.lastLocalTaskId = ret.local_task_id || '';
    mjState.lastBatchId = ret.batch_id || mjState.lastBatchId || '';
      updateMjStatus('submitted', 0, taskId ? '已提交' : '已提交，等待任务 ID', ret.batch_name || ret.batch_id || '', taskId || '');
    toast(taskId ? 'Midjourney 任务已提交' : '任务已提交，请稍后查询');
    if(taskId) startMjPolling(taskId, ret.local_task_id || '');
    if(mjState.tab === 'describe') loadMjDescribeOutput();
    refreshAll();
  }catch(e){
    updateMjStatus('failed', 0, '提交失败', '', '-', e.message || '提交失败');
    toast(e.message || 'Midjourney 提交失败');
  }
}
function mjStatusLabel(status='', progress=0){
  const raw = String(status || '').trim();
  const st = raw.toLowerCase();
  if(/modal|等待补充参数/.test(st)) return '等待遮罩参数';
  if(/completed|succeeded|success|done|finish|已完成/.test(st)) return '已完成';
  if(/failed|fail|error|cancel|失败|取消/.test(st)) return '失败';
  if(/queued|queue|pending/.test(st)) return '排队中';
  if(/submitted|created/.test(st)) return '已提交';
  if(/processing|running|in_progress|generating|生成中/.test(st)) return '生成中';
  if(Number(progress || 0) > 0 && Number(progress || 0) < 100) return '生成中';
  return raw || '未提交';
}
function mjStatusProgress(status='', progress=0){
  const st = String(status || '').toLowerCase();
  if(/modal|等待补充参数/.test(st)) return Math.max(50, Math.min(90, Number(progress || 50)));
  if(/completed|succeeded|success|done|finish|failed|fail|error|cancel|已完成|失败|取消/.test(st)) return 100;
  return Math.max(0, Math.min(100, Number(progress || 0)));
}
function updateMjStatus(status='pending', progress=0, label='', batchLabel='', taskId='', error=''){
  const safeProgress = mjStatusProgress(status, progress);
  const safeLabel = label || mjStatusLabel(status, safeProgress);
  if($('#mjTaskStatus')) $('#mjTaskStatus').textContent = `状态：${safeLabel}`;
  if($('#mjTaskProgress')) $('#mjTaskProgress').textContent = `进度：${safeProgress.toFixed(0)}%`;
  if($('#mjTaskBatch')) $('#mjTaskBatch').textContent = `任务ID：${taskId || mjState.lastTaskId || '-'}`;
  const errorBox = $('#mjTaskError');
  if(errorBox){ errorBox.textContent = String(error || ''); errorBox.hidden = !error; }
}
function mjStatusFinished(status=''){
  return /completed|succeeded|success|done|finish|failed|fail|error|cancel|modal|等待补充参数|已完成|失败|取消/i.test(String(status||''));
}
async function queryMjTask(taskId, localTaskId='', opts={}){
  try{
    const ret = await api('/api/mj_task', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ task_id:taskId, local_task_id: localTaskId || mjState.lastLocalTaskId || '', api_key: $('#apiKey')?.value?.trim() || $('#videoApiKey')?.value?.trim() || '' }) });
    mjState.lastTaskId = taskId;
    if(ret.local_task_id) mjState.lastLocalTaskId = ret.local_task_id;
    if(ret.batch_id) mjState.lastBatchId = ret.batch_id;
    const displayProgress = mjStatusProgress(ret.status || 'processing', ret.progress || 0);
    const failed = /failed|fail|error|cancel|失败|取消/i.test(String(ret.status || ''));
    updateMjStatus(ret.status || 'processing', displayProgress, mjStatusLabel(ret.status || 'processing', displayProgress), ret.batch_name || ret.batch_id || '', ret.task_id || taskId || '', failed ? mjFailureText(ret) : '');
    mjState.lastJson = ret;
    if(mjState.tab === 'inpaint' && /modal|等待补充参数/i.test(String(ret.status || ''))){
      const modalTaskInput = $('#mjFormContainer [data-mj-field="modal_task_id"]');
      if(modalTaskInput && !String(modalTaskInput.value || '').trim()) modalTaskInput.value = ret.task_id || taskId || '';
      updateMjFloatingSubmit();
    }
    if(mjState.tab === 'describe') loadMjDescribeOutput();
    if(!opts.skipRefresh) refreshAll();
    return ret;
  }catch(e){
    updateMjStatus('failed', 0, '查询失败', '', taskId || '', e.message || '查询失败');
    throw e;
  }
}
function startMjPolling(taskId, localTaskId=''){
  clearInterval(mjState.pollingTimer);
  const poll = async()=>{
    try{
      const ret = await queryMjTask(taskId, localTaskId);
      const st = String(ret.status || '').toLowerCase();
      if(mjStatusFinished(st)) clearInterval(mjState.pollingTimer);
    }catch{}
  };
  poll();
  mjState.pollingTimer = setInterval(poll, 5000);
}
function startMjPollingMulti(tasks=[]){
  clearInterval(mjState.pollingTimer);
  const pending = new Map((tasks || []).filter(t=>t.task_id).map(t=>[t.task_id, t.local_task_id || '']));
  const poll = async()=>{
    for(const [taskId, localTaskId] of Array.from(pending.entries())){
      try{
        const ret = await queryMjTask(taskId, localTaskId, {skipRefresh:true});
        if(mjStatusFinished(ret.status || '')) pending.delete(taskId);
      }catch{}
    }
    refreshAll();
    if(!pending.size) clearInterval(mjState.pollingTimer);
  };
  poll();
  mjState.pollingTimer = setInterval(poll, 5000);
}

const uiScrollbarHideTimers = new WeakMap();
function revealUiScrollbar(target){
  const scroller = target === document
    ? (document.scrollingElement || document.documentElement)
    : target;
  if(!(scroller instanceof Element)) return;
  scroller.classList.add('ui-scrollbar-active');
  const previousTimer = uiScrollbarHideTimers.get(scroller);
  if(previousTimer) clearTimeout(previousTimer);
  const timer = setTimeout(()=>{
    scroller.classList.remove('ui-scrollbar-active');
    uiScrollbarHideTimers.delete(scroller);
  }, 950);
  uiScrollbarHideTimers.set(scroller, timer);
}
function setupAutoHideScrollbars(){
  const root = document.documentElement;
  if(root.dataset.autoHideScrollbars === 'ready') return;
  root.dataset.autoHideScrollbars = 'ready';
  document.addEventListener('scroll', event=>revealUiScrollbar(event.target), {capture:true, passive:true});
}

function imageMentionRows(inputs = {main:mainImages, ref:refImages}){
  return ['main','ref'].flatMap(kind => inputs[kind].map((item, index) => ({item, kind, index, name:item.name || '图片', src:item.data})));
}
function setupImagePromptMentions(){
  if(imagePromptMentions) return;
  imagePromptMentions = window.PromptMentions.create({
    input:$('#prompts'), getImages:imageMentionRows,
    loadAssets:async () => {
      const ret = await api('/api/assets/init');
      if(!Array.isArray(ret.assets) || !Array.isArray(ret.groups)) throw new Error('资产库返回数据异常');
      const groups = new Map(ret.groups.map(group => [group.id, group]));
      const groupPath = id => {
        const names = [], seen = new Set();
        while(id && groups.has(id) && !seen.has(id)){
          seen.add(id); const group = groups.get(id); names.unshift(group.name); id = group.parent_id;
        }
        return names.join(' / ');
      };
      return ret.assets.filter(asset => asset.type === 'image' && (/\.(png|jpe?g|webp|gif)$/i.test(asset.name || '') || /^image\/(png|jpeg|webp|gif)$/i.test(asset.mime_type || '')))
        .map(asset => ({...asset, src:withPublicAccess(asset.thumb_url || asset.url), group:groupPath(asset.group_id)}));
    },
    attachAsset:async asset => {
      const existing = [...mainImages, ...refImages].find(item => item.mention_asset_id === asset.id);
      if(existing) return existing;
      const source = asset.source_url || asset.url;
      if(!source) throw new Error('素材源文件不存在');
      const response = await fetch(withPublicAccess(source), {headers:assetSourceHeaders(), signal:AbortSignal.timeout(60000)});
      if(!response.ok) throw new Error(`读取素材失败 (${response.status})`);
      const blob = await response.blob();
      if(!/^image\//i.test(blob.type)) throw new Error('该素材不能作为参考图片');
      const item = await batchImageFileToItem(new File([blob], asset.name || 'asset.png', {type:blob.type}));
      item.mention_asset_id = asset.id;
      refImages.push(item); renderThumbs(); calcEstimate(); prestagePublicBatchMedia([item]);
      return item;
    },
    onChange:calcEstimate, onError:toast
  });
  renderThumbs();
}

async function startup(){
  try{
    setupAutoHideScrollbars();
    loadPreviewBgSettings();
    applyPreviewBgSettings();
    await loadConfig();
    if(['asset','prompt'].includes(standaloneLibrary)){
      document.body.classList.add('standalone-library', `standalone-${standaloneLibrary}`);
      if(standaloneLibrary === 'asset'){ setupAssetLibrary(); openAssetLibrary(); }
      else { setupPromptLibrary(); openPromptLibrary(); }
      window.libraryPanel.onRefresh(()=>standaloneLibrary === 'asset' ? loadAssetLibrary() : loadPromptLibrary());
      return;
    }
    window.libraryPanel?.onApplyPrompt(content=>{
      const el=$('#prompts'); if(!el) return;
      if(el.value.trim()){const replace=confirm('当前提示词不为空，确定替换吗？\n点击“取消”则追加到末尾。'); el.value=replace ? content : `${el.value.trim()}\n\n${content}`;}
      else el.value=content;
      el.dispatchEvent(new Event('input',{bubbles:true})); calcEstimate(); setPage('home'); toast('已应用到首页提示词');
    });
    setupImagePromptMentions();
    setupRecentUploadPanel();
    setupApimartBalance();
    setupModelUsageEstimate();
    calcEstimate();
    await refreshAll();
    if(globalRunningPollTimer) clearInterval(globalRunningPollTimer);
    globalRunningPollTimer = setInterval(refreshGlobalRunningState, 2000);
    setupVideoPage();
    bindImageApiPlatformSwitch();
    setupShortcutSettings();
    setupPromptLibrary();
    setupAssetLibrary();
    setupAgent();
    setupAnnouncements();
    initMidjourneyPage();
    initMjRegionModal();
    scheduleStartupSoftwareUpdateCheck();
  }catch(e){
    const msg = String(e.message || e);
    if(msg.includes('公网访问密码') || msg.includes('密码') || msg.includes('403')) showPublicLogin(msg);
    else showFatalOverlay(msg);
  }
}
startup();
function scheduleRefreshLoop(delay = 6500){
  clearTimeout(refreshLoopTimer);
  refreshLoopTimer = setTimeout(async()=>{
    let refreshFailed = false;
    try{
      if(!isInlineNoteEditing && !$('#publicLoginOverlay')?.classList.contains('active')) await refreshAll();
      refreshLoopFailureCount = 0;
    }catch(error){
      refreshFailed = true;
      refreshLoopFailureCount = Math.min(6, refreshLoopFailureCount + 1);
      console.warn('[status-refresh] polling failed and will retry', error);
    }finally{
      const activeWork = document.querySelector('.mini-task-card,.status.run,.video-pending:not(.failed)');
      const normalDelay = activeWork ? 2500 : 10000;
      const retryDelay = Math.min(15000, 1200 * (2 ** Math.max(0, refreshLoopFailureCount - 1)));
      scheduleRefreshLoop(refreshFailed ? retryDelay : normalDelay);
    }
  }, delay);
}

function requestImmediateStatusRefresh(reason = ''){
  if(standaloneLibrary || document.hidden || $('#publicLoginOverlay')?.classList.contains('active')) return;
  const now = Date.now();
  if(now - lastImmediateRefreshAt < 500) return;
  lastImmediateRefreshAt = now;
  refreshAll({immediate:true, forceBatches:true}).catch(error=>console.warn(`[status-refresh] ${reason || 'immediate'} refresh failed`, error));
}

window.addEventListener('focus', ()=>requestImmediateStatusRefresh('window-focus'));
window.addEventListener('online', ()=>requestImmediateStatusRefresh('network-online'));
document.addEventListener('visibilitychange', ()=>{
  if(!document.hidden) requestImmediateStatusRefresh('window-visible');
});
if(!standaloneLibrary) scheduleRefreshLoop(1800);

