/* global chrome, MNMHelper */
'use strict';
importScripts('core.js');
const { courseUrl, parse, queueFrom, matches, validEnd } = MNMHelper;
const KEY = 'mnmPlaybackSession';
let serial = Promise.resolve();
async function getState() { return (await chrome.storage.session.get(KEY))[KEY] ?? null; }
async function save(state) { await chrome.storage.session.set({ [KEY]: state }); return state; }
function summary(s) { return s ? { active: s.active, stage: s.stage, index: s.index, count: s.queue.length, title: s.queue[s.index]?.title || '', note: s.note || '', lastTitle: s.lastTitle || '', session: s.session } : {active:false, note:'강의 목록에서 시작하세요.'}; }
async function stop(s, note) { if (!s) return null; return save({...s,active:false,stage:'stopped',note}); }
async function navigate(s, url) {
  try { await chrome.tabs.update(s.ownerTabId, { url }); }
  catch { await stop(s, '강의 탭이 닫혔거나 이동할 수 없습니다.'); }
}
async function handle(msg, sender) {
  let s = await getState();
  const tabId = sender.tab?.id;
  const raw = sender.url || '';
  if (msg.type === 'status') return { state: summary(s), isOwner: tabId === s?.ownerTabId };
  if (msg.type === 'stop') {
    s = await stop(s, '자동 이동을 중지했습니다. 현재 영상은 그대로 둡니다.');
    return { state: summary(s) };
  }
  if (msg.type === 'start') {
    if (!parse(raw, 'course') || !Number.isInteger(tabId)) throw Error('제조공학 목록에서 시작해야 합니다.');
    if (s?.active) throw Error('이미 실행 중입니다. 먼저 중지하세요.');
    const queue = queueFrom(msg.links);
    const index = queue.findIndex(item => item.id === msg.startId);
    if (index < 0) throw Error('시작 영상을 선택해 주세요.');
    s = await save({ active:true, session: crypto.randomUUID(), ownerTabId:tabId, queue,index,stage:'detail',note:'강의 상세 화면으로 이동합니다.',lastTitle:'' });
    await navigate(s, queue[index].url);
    return { state:summary(s) };
  }
  if (msg.type === 'course-ready') {
    if (!matches(s,tabId,raw,'course') || s.stage !== 'returning') return { state:summary(s) };
    const present = queueFrom(msg.links).find(item => item.id === s.queue[s.index]?.id);
    if (!present) { s=await stop(s,'목록에 다음 영상이 없어 중지했습니다.'); return {state:summary(s)}; }
    s=await save({...s,stage:'detail',note:'다음 강의를 엽니다.'});
    await navigate(s,present.url);
    return {state:summary(s)};
  }
  if (msg.type === 'detail-ready') {
    if (!matches(s,tabId,raw,'detail') || s.stage !== 'detail') return {state:summary(s)};
    const target=parse(msg.viewerUrl,'viewer');
    if (!target || target.id !== s.queue[s.index].id) { s=await stop(s,'동영상 보기 링크를 확인하지 못했습니다. 수동으로 재생할 수 있습니다.'); return {state:summary(s)}; }
    s=await save({...s,stage:'viewer',note:'공식 동영상 화면을 엽니다.'});
    // The URL comes only from the site's visible "동영상 보기" anchor.
    await navigate(s,target.url);
    return {state:summary(s)};
  }
  if (msg.type === 'viewer-ready') {
    return {state:summary(s),authorized:matches(s,tabId,raw,'viewer') && s.stage==='viewer'};
  }
  if (msg.type === 'ended') {
    if (!matches(s,tabId,raw,'viewer') || s.stage !== 'viewer' || msg.session !== s.session || !validEnd(msg.sample)) return {state:summary(s),accepted:false};
    const lastTitle=s.queue[s.index].title;
    if (s.index+1 >= s.queue.length) s=await save({...s,active:false,stage:'finished',lastTitle,note:'선택한 시작 영상부터 마지막까지 자연 재생이 끝났습니다.'});
    else s=await save({...s,index:s.index+1,stage:'returning',lastTitle,note:'영상 종료 확인. 강의 목록으로 돌아갑니다.'});
    await navigate(s,courseUrl);
    return {state:summary(s),accepted:true};
  }
  if (msg.type==='problem' && s?.active && s.ownerTabId===tabId) {
    s=await stop(s,String(msg.note || '영상 오류로 중지했습니다.').slice(0,160));
    return {state:summary(s)};
  }
  return {state:summary(s)};
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  const job=serial.then(()=>handle(msg,sender));
  serial=job.catch(()=>{});
  job.then(reply,error=>reply({error:String(error.message || error)}));
  return true;
});
chrome.tabs.onRemoved.addListener(tabId=>{
  serial=serial.then(async()=>{const s=await getState();if(s?.active && s.ownerTabId===tabId)await stop(s,'강의 탭이 닫혀 자동 이동을 중지했습니다.');}).catch(()=>{});
});
