import { installPatchNotes } from './patchNotes.js';
import { installPersonal, displayIdentity } from './personal.js';
import { appMetadata } from '../config/appMetadata.js';
import { createTransferCenter } from './transferCenter.js';

const $=s=>document.querySelector(s);
const paths={
  calculator:'M6 2h12q2 0 2 2v16q0 2-2 2H6q-2 0-2-2V4q0-2 2-2ZM8 6h8v3H8zM8 13h.2m3.8 0h.2m3.8 0h.2M8 17h.2m3.8 0h.2m3.8 0h.2',
  more:'M4 12a1 1 0 1 0 2 0 1 1 0 1 0-2 0m7 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0m7 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  chevron:'m6 9 6 6 6-6',
  receipts:'M4 3h16v18l-4-2-4 2-4-2-4 2V3ZM8 8h8M8 12h5',
  optimize:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
  calendar:'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  bolt:'m14 2-11 12h7l-1 8 11-12h-7z',
  transfers:'M3 7h17l-4-4m4 4-4 4M21 17H4l4 4m-4-4 4-4',
  fuel:'M4 21V4q0-1 1-1h8q1 0 1 1v17M2 21h14M4 10h10M14 13h2q1 0 1 2v2a2 2 0 0 0 4 0V8l-4-4M18 5v4h3',
  basket:'M3 10h18l-2 10H5L3 10ZM6 10l4-7m8 7-4-7m-5 11v2m6-2v2',
  book:'M4 5q0-2 2-2h13v18H6q-2 0-2-2V5Zm0 14q0-2 2-2h13M9 3v14',
  tools:'M14 4a6 6 0 0 0-6 7L3 16a3 3 0 0 0 5 5l5-6a6 6 0 0 0 7-7l-4 4-4-1-1-4z',
  shop:'M4 11v10h16V11M3 8l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM9 21v-6h6v6',
  pencil:'m4 16 12-12q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
  x:'m6 6 12 12m0-12L6 18',
  arrow:'m5 19 14-14M6 5h13v13',
  down:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  moon:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  filter:'M2 5h20m-17 7h14m-11 7h8',
  bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 21h4',
  paste:'M9 5H5v16h14V5h-4M9 3h6v4H9zM9 12h6m-6 4h4',

};
const icon=key=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>';

const cash=new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'});
const categories={'Gasoline':'fuel','Grocery':'basket','Office Supplies':'book','Equipment':'tools','Building Maintenance and Repairs':'tools'};

function decorateRow(row, receipt) {
  const key = Object.hasOwn(categories, receipt.classification) ? categories[receipt.classification] : 'shop';
  const store = row.querySelector('.compact-store');
  const name = document.createElement('span');
  name.className = 'storeName';
  name.textContent = receipt.store.trim() || 'Store not set';
  const badge = store.querySelector('.transfer-origin');
  store.replaceChildren(name);
  if (badge) store.append(badge);
  store.insertAdjacentHTML('afterbegin', '<i class="merchant '+key+'">'+icon(key)+'</i>');
  row.querySelector('.invoiceCell').textContent = receipt.invoice || '—';
  const edit = row.querySelector('.compact-edit');
  edit.innerHTML = icon('pencil');
  edit.title = 'Edit ' + name.textContent;
  edit.setAttribute('aria-label', edit.title);
  row.querySelector('.compact-restore').title = 'Mark available';
}
// Keep the native summary in charge of keyboard activation and expanded state.
function decorateDisclosures(){
 for(const [selector,key] of [['.kept-details','receipts'],['.admin','calculator'],['.monthly-more-actions','more'],
   ['.quick-bulk','paste'],['#encodingMoreFilters','filter']]){
  const section=$(selector);
  section.classList.add('studioDisclosure');
  const summary=section.querySelector('summary');
  summary.insertAdjacentHTML('afterbegin','<span class="disclosureIcon">'+icon(key)+'</span>');
  summary.insertAdjacentHTML('beforeend','<span class="disclosureAction" aria-hidden="true">'+icon('chevron')+'</span>');
 }
 $('#keptReceipts').insertAdjacentHTML('afterend','<p class="emptyPull">Find a best match to see which receipts to pull.</p>');
}

function installHeader(root, small) {
  $('.studioLogo span').textContent = appMetadata.name;
  const account = $('#accountSlot');
  $('#themePreference').setAttribute('aria-label', 'Theme');
  $('#logout').setAttribute('aria-label', 'Log out');
  const menu = $('.accountMenu');
  menu.querySelector('summary').insertAdjacentHTML('beforeend', icon('chevron'));
  const placeAccount = () => {
    menu.open = false;
    (small.matches ? $('#navigationDrawer') : menu).append(account);
  };
  small.addEventListener('change', placeAccount);
  placeAccount();
  document.addEventListener('click', event => {
    if (!menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
  new MutationObserver(() => {
    if ($('#appView').hidden) menu.open = false;
  }).observe($('#appView'), { attributes: true, attributeFilter: ['hidden'] });
  if (appMetadata.version.includes('-uat+')) $('.environment').textContent = 'UAT';
  const bell = $('#bell');
  bell.insertAdjacentHTML('afterbegin', icon('bell'));
  bell.onclick = () => $('#transferInbox').click();
  const notice = $('#transferNotice');
  const syncNotice = () => {
    bell.querySelector('b').hidden = notice.hidden;
    bell.title = notice.hidden ? $('#transferInbox').textContent : notice.textContent;
    bell.setAttribute('aria-label', bell.title);
  };
  const updates = new MutationObserver(syncNotice);
  updates.observe(notice, {childList:true,attributes:true});
  updates.observe($('#transferInbox'), {childList:true});
  syncNotice();
  $('#transferInbox').addEventListener('click', () => {
    if (document.body.classList.contains('drawer-open')) $('#navigationMenuButton').click();
  }, true);
 const links=[['receipts','Encoding','encodingTab'],['optimize','Optimization','optimizationTab'],['calendar','Monthly Filing','monthlyFilingNavigationItem'],['bolt','Quick Optimizer','quickOptimizerNavigationItem'],['transfers','Transfers','transferInbox']];
 for(const [key,title,id] of links){
  const el = document.createElement('button');
  el.type = 'button';
  el.innerHTML = icon(key)+'<span>'+title+'</span>';
  el.id = 'go'+id;
  if (id === 'transferInbox') el.setAttribute('aria-haspopup', 'dialog');
  el.onclick = () => $('#'+id).click();
  $('.studioNav').append(el);
 }
 const activeNav=()=>links.forEach(([,title,id])=>{
  const active=id.endsWith('Tab')?($('#receiptsNavigationItem').getAttribute('aria-current')==='page'&&$('#'+id).getAttribute('aria-selected')==='true'):$('#'+id).getAttribute('aria-current')==='page';
  $('#go'+id).setAttribute('aria-current',active?'page':'false');
 });
 const navObserver=new MutationObserver(activeNav);
 navObserver.observe($('#receiptsNavigationItem'),{attributes:true,attributeFilter:['aria-current']});
 links.forEach(([,title,id])=>navObserver.observe($('#'+id),{attributes:true}));activeNav();
 const themeButton=$('#modeSwitch');
 function reflect(){const dark=root.dataset.theme==='dark';themeButton.innerHTML=icon(dark?'sun':'moon');themeButton.title=dark?'Use light mode':'Use dark mode'}
 reflect();new MutationObserver(reflect).observe(root,{attributes:true,attributeFilter:['data-theme']});
 themeButton.onclick=()=>{const field=$('#themePreference');field.value=root.dataset.theme==='dark'?'light':'dark';field.dispatchEvent(new Event('change'))};

}

export function initStudio() {
 const root = document.documentElement;
 const small = matchMedia('(max-width:980px)');
 root.classList.add('studio');
 installHeader(root, small);
 installPersonal();
 installPatchNotes();
 const dock = document.createElement('div');
 dock.className = 'dock';
 dock.hidden = true;
 dock.innerHTML = `<div class="dockSummary"><b></b><strong></strong><small></small></div>
    <div class="dockActions">
      <button type="button" class="ghost" id="clearMobile">Clear selection</button>
      <button type="button" class="secondary" id="excelMobile">Export Excel</button>
      <button type="button" class="primary" id="sendMobile">Transfer</button>
    </div>`;
 $('#optimizationWorkspace').append(dock);
 $('#clearMobile').onclick = () => $('#manualClearSelection').click();
 $('#excelMobile').onclick = () => $($('#exportModeManual').checked ? '#manualExportSelected' : '#exportSelected').click();
 $('#sendMobile').onclick = () => $($('#exportModeManual').checked ? '#manualTransferSelected' : '#transferSelected').click();
 $('#optimizationReceiptList').addEventListener('click', event => {
   if (!$('#exportModeManual').checked || event.target.closest('button,input')) return;
   event.target.closest('article')?.querySelector('.manual-select')?.click();
 });
 decorateDisclosures();
 $('.optimization-toolbar .optimization-search-wrap').insertAdjacentHTML('afterbegin','<i class="glass">'+icon('search')+'</i>');
 $('#optimizationMoreFilters summary').insertAdjacentHTML('afterbegin','<i class="glass">'+icon('filter')+'</i>');
 const workspace=$('#optimizationWorkspace');
 $('.optimization-layout').insertAdjacentHTML('beforeend',`
 <aside class="ticket" aria-label="Review selection">
  <div class="ticketHead"><span>Selected total</span><strong id="ticketTotal"></strong>
   <svg class="linework" viewBox="0 0 180 124" fill="none" aria-hidden="true">${Array.from({length:18},(_,i)=>'<path d="M'+(2+i*7)+' 152 Q '+(16+i*8)+' '+(58+i*3)+' '+(91+i*5)+' '+(63+i*3)+' T '+(170+i*4)+' -22" stroke="white" stroke-width="1.4"/>').join('')}</svg>
  </div>
  <div class="ticketBody"><div class="ticketHeading"><b id="ticketCount"></b><button id="emptyTicket">Clear all</button></div>
  <ol id="ticketRows"></ol><p id="ticketNote"></p>
  <div class="ticketActions"><button id="ticketTransfer" class="primary">${icon('arrow')}Transfer</button><button id="ticketExcel" class="secondary">${icon('down')}Export Excel</button></div>
  </div>
 </aside>`);
 $('#emptyTicket').onclick=()=>$('#clearMobile').click();
 $('#ticketTransfer').onclick=()=>$('#sendMobile').click();$('#ticketExcel').onclick=()=>$('#excelMobile').click();

 const review=$('#ticketRows');
 $('.dockSummary').insertAdjacentHTML('afterbegin','<button id="showSelection" aria-controls="ticketRows" aria-expanded="false">Review</button>');
 const expand=$('#showSelection');
 function expanded(on){
   expand.setAttribute('aria-expanded',String(on));
   expand.textContent=on?'Hide':'Review';
 }
 expand.onclick=()=>expanded(expand.getAttribute('aria-expanded')!=='true');
 function placeReview(){
   if(small.matches)$('.dockSummary').after(review);
   else $('#ticketNote').before(review);
   expanded(false);
 }
 small.addEventListener('change',placeReview);
 function renderSelection(current, isManual) {
  const count=current.length;if(!count)expanded(false);
  $('#ticketTotal').textContent=count?$(isManual?'#manualSelectedTotal':'#resultAmount').textContent:cash.format(0);
  $('#ticketCount').textContent=count+(count===1?' receipt':' receipts');
  $('#emptyTicket').hidden=!count||!isManual;
  $('#ticketExcel').disabled=$('#ticketTransfer').disabled=!count;
  const list=$('#ticketRows');list.replaceChildren();
  current.forEach((rec,i)=>{
    const li=document.createElement('li');
    const name=rec.store||rec.label;
    li.innerHTML='<span class="seq"></span><span class="ticketName"></span><b></b>';
    li.querySelector('.seq').textContent=String(i+1).padStart(2,'0');
    li.querySelector('.ticketName').textContent=name;
    li.querySelector('b').textContent=rec.amount==null||rec.amount===''?'No amount':cash.format(rec.amount);
    if(rec.remove){
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = icon('x');
      b.setAttribute('aria-label', 'Remove '+name+' from selection');
      b.onclick = () => {
        rec.remove();
        const buttons = list.querySelectorAll('button');
        (buttons[i] || buttons[i-1] || $('#optimizationSearch')).focus({preventScroll:true});
      };
      li.append(b);
    }
    list.append(li);
  });
  const notes=[];
  if(!count)notes.push(isManual?'Select receipts from the list to review them here.':'Enter a target and run Best Match to review the result.');
  if(isManual&&!$('#manualHiddenGroup').hidden)notes.push($('#manualHidden').textContent+' hidden by filters');
  if(isManual&&!$('#manualNoAmountGroup').hidden)notes.push('Missing amounts are excluded from the total.');
  $('#ticketNote').textContent=notes.join(' · ');
  dock.hidden=!count;
  $('#clearMobile').hidden=!isManual;
  $('.dockSummary b').textContent=$('#ticketCount').textContent+' selected';
  $('.dockSummary strong').textContent=$('#ticketTotal').textContent;
  $('.dockSummary small').textContent=count ? notes.join(' · ') : '';
 };

 $('.optimization-receipts-panel').insertAdjacentHTML('afterend','<span id="poolCount"></span>');
 function sync(){ $('#poolCount').textContent=$('#optimizationResultCount').textContent.replace('Showing ','') }
 new MutationObserver(sync).observe($('#optimizationResultCount'),{childList:true});sync();
 const status=$('#receiptStatusControl'),holder=$('#receiptsBar');
 const select=$('#manualSelectShown'),actions=select.parentElement;
 const toolbar=$('.optimization-toolbar');
 const align=()=>{
   const on=!workspace.hidden;
   if(on){
    $('.optimization-workspace .workspace-heading').append(status);
    toolbar.append(select);
   }else{
    holder.append(status);actions.prepend(select);
   }
 };
 new MutationObserver(align).observe(workspace,{attributes:true,attributeFilter:['hidden']});

 placeReview();
 align();
 $('#optimizationSearch').placeholder = 'Search store, invoice or TIN';
 $('#optimizationSort option').textContent = 'Receipt order';
 return {
   displayIdentity, renderSelection, decorateRow, center: createTransferCenter(),
   exportTrigger: () => $(small.matches ? '#excelMobile' : '#ticketExcel')
 };
}
