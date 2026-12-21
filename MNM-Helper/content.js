/* global chrome, MNMHelper */
'use strict';
(() => {
  const { parse, queueFrom } = MNMHelper;
  const course = parse(location.href,'course');
  const detail = parse(location.href,'detail');
  const viewer = parse(location.href,'viewer');
  if (!course && !detail && !viewer) return;
  const communicate = async (msg) => {
    try {
      const result = await chrome.runtime.sendMessage(msg);
      if (result?.error) throw Error(result.error);
      return result;
    } catch(e) { show(`도우미 오류: ${e.message}`); return null; }
  };
  let panel, status, stopButton, startButton, chooser;
  function createPanel() {
    if (panel) return;
    const host=document.createElement('div');
    host.id='mnm-accessibility-helper';
    host.style.cssText='position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:calc(100vw - 32px);';
    panel=host.attachShadow({mode:'open'});
    const style=document.createElement('style');
    style.textContent='*{box-sizing:border-box} :host{color:#152a3d} .box{font:15px/1.5 system-ui,sans-serif;background:#fff;border:1px solid #bac9dc;border-radius:12px;box-shadow:0 4px 18px #10294035;padding:12px;width:330px;max-width:calc(100vw - 32px)} h2{font-size:16px;margin:0 0 6px} p{margin:6px 0;color:#253c52;overflow-wrap:anywhere} select{width:100%;padding:8px;border:1px solid #8aa1b6;border-radius:6px;margin:6px 0;font:inherit;background:#f8fafc;color:#142c43} button{font:inherit;color:#17334c;border:1px solid #8da9bd;background:#fff;border-radius:7px;padding:8px 12px;margin:4px 5px 0 0;cursor:pointer;min-height:42px} button.primary{background:#135bad;color:white;border-color:#135bad} button:disabled{opacity:.55;cursor:default} button:focus-visible,select:focus-visible{outline:3px solid #ffbf47;outline-offset:2px} .small{font-size:13px}';
    panel.append(style);
    const box=document.createElement('section');box.className='box';box.setAttribute('aria-label','MNM 연속재생 도우미');
    const heading=document.createElement('h2');heading.textContent='MNM 연속재생 도우미';box.append(heading);
    status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');box.append(status);
    if(course){
      chooser=document.createElement('select');chooser.setAttribute('aria-label','시작 영상');box.append(chooser);
      startButton=document.createElement('button');startButton.className='primary';startButton.textContent='연속재생 시작';box.append(startButton);
    }
    stopButton=document.createElement('button');stopButton.textContent='자동 이동 중지';box.append(stopButton);
    stopButton.addEventListener('click',async()=>{const r=await communicate({type:'stop'});if(r){show(r.state?.note||'중지했습니다.'); if(startButton)startButton.disabled=false; if(chooser)chooser.disabled=false;}});
    const note=document.createElement('p');note.className='small';note.textContent='영상이 실제로 끝나면 다음 강의로 이동합니다. 퀴즈, 시험, 출석 데이터는 조작하지 않습니다.';box.append(note);
    panel.append(box);document.body.append(host);
  }
  function show(message) { createPanel();status.textContent=message; }
  function links() {
    return queueFrom(Array.from(document.querySelectorAll('a[href]')).filter(a=>a.getClientRects().length>0).map(a=>({url:a.href,title:a.innerText}))).map(x=>({url:x.url,title:x.title,id:x.id}));
  }
  async function waitForPage(find, timeout=30000) {
    const deadline=Date.now()+timeout;
    while(Date.now()<deadline){const value=find();if(value)return value;await new Promise(resolve=>setTimeout(resolve,500));}
    return null;
  }
  async function onCourse() {
    createPanel();
    startButton.disabled=true;chooser.disabled=true;
    show('강의 목록을 불러오는 중…');
    let queue=await waitForPage(()=>{const q=links();return q.length?q:null;});
    if(!queue){
      show('영상 목록이 아직 보이지 않습니다. 전체 강의 목록을 열고 다시 시도하세요.');
      startButton.disabled=false;startButton.textContent='목록 다시 찾기';
      startButton.addEventListener('click',()=>{startButton.disabled=true;startButton.textContent='연속재생 시작';void onCourse();},{once:true});
      return;
    }
    chooser.replaceChildren();startButton.disabled=false;chooser.disabled=false;
    for(const [i,item] of queue.entries()){
      const opt=document.createElement('option');opt.value=item.id;opt.textContent=`${i+1}. ${item.title}`;chooser.append(opt);
    }
    startButton.addEventListener('click',async()=>{
      startButton.disabled=true;chooser.disabled=true;show('선택한 강의를 여는 중…');
      const r=await communicate({type:'start',startId:chooser.value,links:queue});
      if(!r?.state?.active){startButton.disabled=false;chooser.disabled=false;}
    });
    const r=await communicate({type:'course-ready',links:queue});
    if(!r)return;
    const s=r.state;
    if(s?.active){if(s.index<queue.length)chooser.selectedIndex=s.index;startButton.disabled=true;chooser.disabled=true;show(s.note||'연속재생이 진행 중입니다.');}
    else {show(s?.stage==='finished'?s.note:`영상 ${queue.length}개 · 시작할 영상을 직접 선택하세요.`);}
  }
  async function onDetail(){
    const r=await communicate({type:'status'});
    if(!r?.isOwner||!r.state?.active||r.state.stage!=='detail')return;
    show(`${r.state.index+1}/${r.state.count} · ${r.state.title}`);
    const a=await waitForPage(()=>Array.from(document.querySelectorAll('a[href]')).find(a=>{const v=parse(a.href,'viewer');return v?.id===detail.id && a.getClientRects().length>0;}));
    await communicate({type:'detail-ready',viewerUrl:a?.href||''});
  }
  async function onViewer(){
    const r=await communicate({type:'viewer-ready'});
    if(!r?.authorized)return;
    const s=r.state;
    const session=s.session;
    const title=`${s.index+1}/${s.count} · ${s.title}`;
    show(`${title} — 영상 종료 대기`);
    let video=null, timer=null, played=false, armed=false, sent=false, ending=false;
    let last=0;
    const attemptPlay=()=>{
      if(!video||document.visibilityState!=='visible'||video.ended||!video.paused||armed)return;
      armed=true;
      video.play().catch(()=>show(`${title} — 브라우저가 자동 재생을 허용하지 않았습니다. 재생 버튼을 한 번 눌러 주세요.`));
    };
    const endWhenVisible=async()=>{
      if(!ending||sent||document.visibilityState!=='visible'||!video?.ended)return;
      sent=true;
      show(`${title} — 종료 확인, 강의 목록으로 돌아가는 중…`);
      // Leave time for the original player to handle its own completion normally.
      await new Promise(resolve=>setTimeout(resolve,5000));
      if(document.visibilityState!=='visible'){sent=false;show('영상이 끝났습니다. 다시 이 탭을 보면 다음 강의를 엽니다.');return;}
      const sample={trusted:true,ended:video.ended,played,visible:document.visibilityState==='visible',currentTime:video.currentTime,duration:video.duration};
      const result=await communicate({type:'ended',session,sample});
      if(!result?.accepted){show('자동 이동이 중지되었거나 완료 조건을 확인하지 못했습니다.');}
    };
    const attach=()=>{
      const v=document.querySelector('video#my-video_html5_api')||document.querySelector('video');
      if(!v)return false;
      video=v;last=video.currentTime||0;
      video.addEventListener('timeupdate',()=>{const t=video.currentTime;if(!video.seeking && !video.paused && t>last && t-last<3)played=true;last=t;});
      video.addEventListener('playing',()=>show(`${title} — 정상 재생 중`));
      video.addEventListener('pause',()=>{if(!video.ended&&!ending)show(`${title} — 일시정지. 재생할 때까지 대기합니다.`);});
      video.addEventListener('ended',e=>{
        if(!e.isTrusted||!video.ended||!played||!Number.isFinite(video.duration)||Math.abs(video.currentTime-video.duration)>=1)return;
        ending=true;
        if(document.visibilityState!=='visible')show('영상이 끝났습니다. 다시 이 탭을 보면 다음 강의를 엽니다.');
        void endWhenVisible();
      });
      video.addEventListener('error',()=>void communicate({type:'problem',note:'영상 재생 오류로 자동 이동하지 않았습니다.'}));
      document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){attemptPlay();void endWhenVisible();}});
      if(!video.paused){armed=true;show(`${title} — 정상 재생 중`);}else attemptPlay();
      // Already-ended videos are not advanced: a genuine new ended event is required.
      if(video.ended)show(`${title} — 이미 끝난 영상입니다. 목록에서 다음 시작 영상을 선택하세요.`);
      return true;
    };
    if(!attach()){
      let tries=0;
      timer=setInterval(()=>{if(attach()){clearInterval(timer);return;}if(++tries>=30){clearInterval(timer);show('동영상 요소를 찾지 못했습니다. 자동 이동하지 않습니다.');void communicate({type:'problem',note:'동영상 요소를 찾지 못했습니다.'});}},1000);
    }
  }
  if(course) void onCourse(); else if(detail) void onDetail(); else if(viewer) void onViewer();
})();
