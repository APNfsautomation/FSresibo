import {editProfile,profileName} from './FSResibo_profile.js';
import {getSupabaseClient} from '../config/supabase.js';
const $ = s => document.querySelector(s);
const salutations = [['en','Hey'],['fil','Kumusta'],['es','Hola'],['fr','Bonjour'],['it','Ciao'],['de','Hallo'],['ja','こんにちは'],['ko','안녕하세요']];
function greeting() {
  // Pick once when the application starts. Moving between workspaces never changes it.
  let index=Math.floor(Math.random()*salutations.length);
  try {
    const last=sessionStorage.getItem('fsGreeting');
    if(String(index)===last)index=(index+1)%salutations.length;
    sessionStorage.setItem('fsGreeting',index);
  } catch {}
  return salutations[index];
}
function tooltips(){
  for(const action of document.querySelectorAll('button[aria-keyshortcuts]')){
    const tip=document.createElement('div');
    tip.className='keyTip';tip.setAttribute('role','tooltip');tip.hidden=true;
    tip.id=action.id+'Tip';tip.textContent=action.getAttribute('aria-keyshortcuts').replace('Control','Ctrl').replace('+',' + ');
    document.body.append(tip);
    action.setAttribute('aria-describedby',tip.id);
    const hide=()=>tip.hidden=true;
    function show(){
      if(!document.documentElement.classList.contains('studio'))return;
      const r=action.getBoundingClientRect();
      tip.hidden=false;
      tip.style.left=Math.max(6,Math.min(innerWidth-tip.offsetWidth-6,r.left+(r.width-tip.offsetWidth)/2))+'px';
      tip.style.top=(r.top>=tip.offsetHeight+10?r.top-tip.offsetHeight-7:r.bottom+7)+'px';
    }
    action.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')show()});
    action.addEventListener('focus',()=>{if(action.matches(':focus-visible'))show()});
    for(const evt of ['blur','pointerleave','click'])action.addEventListener(evt,hide);
    document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
    window.addEventListener('scroll',hide,true);window.addEventListener('resize',hide);
  }
}
function path(){
  for(const fromEncoding of [true,false]){
    const workspace=$(fromEncoding?'#encodingWorkspace':'#optimizationWorkspace');
    const line=document.createElement('p');line.className='sharedReceipts';
    line.innerHTML=fromEncoding?'Save your receipts here, then <button type="button">open Optimization</button> to export or transfer them.':'Choose from the receipts you saved in <button type="button">Encoding</button>.';
    line.querySelector('button').onclick=()=>{
      $(fromEncoding?'#optimizationTab':'#encodingTab').click();
      const dest=$(fromEncoding?'#optimizationWorkspace':'#encodingWorkspace');
      if(!dest.hidden){
        const next=dest.querySelector('.sharedReceipts button');
        next.focus({preventScroll:true});dest.scrollIntoView({block:'nearest'});
      }
    };
    workspace.querySelector('.workspace-heading').after(line);
  }
}
const [language, hello] = greeting();
export function displayIdentity(user) {
  for (const el of [$('#greeting'), $('#mobileGreeting')]) {
    el.lang = language;
    el.textContent = hello + ', ' + profileName(user) + '!';
    el.title = user.email;
  }
  $('#accountEmail').textContent = user.email;
}
export function installPersonal() {
  tooltips();
  path();
  $('#editProfile').onclick = async () => {
    $('.accountMenu').open = false;
    const menu = $('#navigationMenuButton');
    if (menu.getAttribute('aria-expanded') === 'true') menu.click();
    else $('.accountMenu summary').focus();
    try { await editProfile(await getSupabaseClient(), displayIdentity); }
    catch { $('#sessionFeedback').textContent = 'Unable to open profile. Please try again.'; }
  };
}
