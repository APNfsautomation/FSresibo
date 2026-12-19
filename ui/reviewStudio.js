// Both review dialogs use the existing form elements and existing reorder engine.
const $ = (root, selector) => root.querySelector(selector);
const compact = globalThis.matchMedia?.('(max-width: 780px)');
const chevron = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const helpIcon = '<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.83Q12 12 12 14M12 16v2"/></svg>';

function setup(card) {
  const life=new AbortController();
  const nodes=[...card.children];
  const monthly = !!card.closest('#monthlyExportReviewModal');
  const title = $(card,'h2'), hint = $(card,'.export-review-hint');
  const message = title.nextElementSibling;
  const list = $(card,'ol'), summary = $(card,'dl'), ready = $(card,'.export-review-readiness');
  const reset = $(card,'.export-review-reset'), footer = $(card,'.export-review-actions');
  const originalTitle=title.textContent,originalHint=hint.textContent;
  $(card,'.eyebrow').hidden = true;
  title.textContent = 'Review & arrange';
  const header = document.createElement('header');
  header.className='reviewHeader';
  title.before(header);
  header.innerHTML = '<button class="reviewHelp" type="button" aria-expanded="false">'+helpIcon+'How it works</button><div class="reviewHelpBody" hidden><strong>Workbook order</strong><p>Drag a receipt or use the up and down buttons. On touch screens, press and hold before dragging. With a receipt focused, use the arrow keys, Home or End.</p><strong>Expense details</strong><p>Select a receipt to edit its details. Save Details &amp; Export saves your edits. Cancel drops unsaved changes and keeps earlier saves.</p></div>';
  header.prepend(title);
  const help = $(header,'button'), popup = $(header,'.reviewHelpBody');
  popup.id=hint.id+'Help';
  help.setAttribute('aria-controls',popup.id);
  const toggle = open => {popup.hidden=!open;help.setAttribute('aria-expanded',String(open))};
  help.onclick=()=>toggle(popup.hidden);
  card.addEventListener('focusout',e=>{if(!header.contains(e.relatedTarget))toggle(false)},{signal:life.signal});
  card.addEventListener('click',e=>{if(!header.contains(e.target))toggle(false)},{signal:life.signal});
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!popup.hidden&&!card.closest('section').hidden){
      e.preventDefault();e.stopImmediatePropagation();toggle(false);help.focus();
    }
  },{capture:true,signal:life.signal});
  hint.className='visually-hidden';
  hint.textContent='Select a receipt to edit. Use Up and Down, Home or End to change its workbook position.';
  const stats=document.createElement('div');
  stats.className='reviewStats';
  summary.before(stats);
  stats.append(summary,ready);
  const split=document.createElement('div');
  split.className='reviewSplit workbookSplit';
  list.before(split);
  split.innerHTML='<section class="reviewQueue"><header><h3>Workbook order</h3></header></section><section class="reviewDetail expenseDetail" aria-label="Selected receipt"><div class="detailHeading"><h3></h3><span></span></div><p class="detailMeta"></p><div class="detailFields"></div></section>';
  $(split,'.reviewQueue header').append(reset);
  $(split,'.reviewQueue').append(list);
  const tip=document.createElement('p');
  tip.className='orderTip';
  tip.textContent='Match the order of your paper copies.';
  $(split,'.reviewQueue header').after(tip);
  const consequence=document.createElement('p');
  consequence.textContent=monthly?'Export archives these receipts as read-only.':'Export marks these receipts as Consumed.';
  footer.prepend(consequence);
  message.setAttribute('role','status');
  message.classList.add('reviewNotice');
  const detail=$(split,'.expenseDetail'), fields=$(detail,'.detailFields');
  let chosen=null, items=[], rows=[];
  function select(item) {
    if(!item || !items.includes(item))return;
    const index=items.indexOf(item), row=rows[index];
    chosen=row.id;
    const block=item.reviewParts.expenseBlock;
    for (const other of items) {
      const active=other===item;
      if(active)other.setAttribute('aria-current','true');else other.removeAttribute('aria-current');
      const group=other.reviewParts.expenseBlock;
      if(group)group.hidden=!active;
    }
    if(!compact.matches)for(const other of items){
      const group=other.reviewParts.expenseBlock;
      if(group && other!==item && group.parentElement===other)group.remove();
    }
    $(detail,'h3').textContent=row.store;
    const status=$(detail,'.detailHeading span');
    const missing=item.classList.contains('needs-expense');
    status.textContent=missing?'Incomplete':'Complete';
    status.classList.toggle('incomplete',missing);
    status.hidden=!block;
    $(detail,'.detailMeta').textContent=['Item '+(index+1),row.invoice,row.date].join(' · ');
    if(!compact.matches) {
      if(block && block.parentElement!==fields)fields.replaceChildren(block);
      if(!block)fields.replaceChildren();
    }
  }
  function place(){
    if(compact.matches)for(const item of items){
      const block=item.reviewParts.expenseBlock;
      if(block)item.append(block);
    }
    select(items.find(i=>i.dataset.receiptId===chosen) || items.find(i=>i.classList.contains('needs-expense')) || items[0]);
  }
  compact.addEventListener('change',place,{signal:life.signal});
  // Expanding another receipt before pointerup would move the button away from the finger.
  list.addEventListener('focusin',e=>{
    if(e.target.matches('li') && (!compact.matches || e.target.matches(':focus-visible')))select(e.target);
  },{signal:life.signal});
  list.addEventListener('click',e=>{if(!e.target.closest('button,select,label')){
    const item=e.target.closest('li');
    select(item);
    if(compact.matches)item?.scrollIntoView({block:'nearest'});
  }},{signal:life.signal});
  list.addEventListener('keydown',e=>{
    if(e.target.matches('li') && (e.key==='Enter'||e.key===' ')){
      e.preventDefault();select(e.target);
      const parts=e.target.reviewParts;
      (parts.account||parts.classification)?.focus();
    }
  },{signal:life.signal});
  return {
    update(next, data, moved) {
      if(moved)chosen=moved;
      items=next;rows=data;
      items.forEach((item,i)=>{
        const row=rows[i];
        $(item,'.export-review-receipt').textContent=row.store;
        const meta=$(item,'.export-review-meta');
        meta.textContent=row.invoice+' · '+row.date;
        if(item.classList.contains('needs-expense'))meta.insertAdjacentHTML('afterend','<span class="missingFlag">Needs details</span>');
        for (const button of [item.reviewParts.up,item.reviewParts.down]){
          button.innerHTML=chevron;button.title=button.getAttribute('aria-label');
        }
        item.reviewParts.activate=()=>{select(item);item.scrollIntoView({block:'nearest'})};
      });
      place();
      if(!ready.hidden)ready.textContent=ready.textContent.replace('Export readiness: ','').replace(/ receipts? complete/,' ready');
    },
    clear(){
      life.abort();
      consequence.remove();footer.prepend(reset);
      title.textContent=originalTitle;hint.textContent=originalHint;hint.className='export-review-hint';
      message.removeAttribute('role');message.classList.remove('reviewNotice');
      card.replaceChildren(...nodes);$(card,'.eyebrow').hidden=false;
      views.delete(list);
    }
  };
}

const views = new WeakMap();
export function presentReview(list,items,rows,moved) {
  if(!globalThis.document?.documentElement?.classList?.contains?.('studio'))return;
  if(!views.has(list))views.set(list,setup(list.closest('.export-review-card')));
  views.get(list).update(items,rows,moved);
}
export function clearReview(list){views.get(list)?.clear()}
