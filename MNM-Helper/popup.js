'use strict';
const state=document.getElementById('state');
const stop=document.getElementById('stop');
async function update(type){
  try{const r=await chrome.runtime.sendMessage({type});if(r.error)throw Error(r.error);const s=r.state;state.textContent=s.active?`${s.index+1}/${s.count} · ${s.title}\n${s.note}`:s.note;stop.disabled=!s.active;}catch(e){state.textContent=`확인 실패: ${e.message}`;}
}
stop.addEventListener('click',()=>void update('stop'));
void update('status');
