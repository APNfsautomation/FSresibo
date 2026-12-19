const tabs = ['Inbox', 'Sent', 'History'];
const headings = ['Awaiting review', 'Awaiting a response', 'Past transfers'];
const empty = ['No incoming transfers.', 'No outgoing transfers pending.', 'No transfer history yet.'];
const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const tabOf = batch => batch.state === 'pending' ? (batch.incoming ? 0 : 1) : 2;
const create = (tag, className, text = '') => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  if (tag === 'button') node.type = 'button';
  return node;
};

export function createTransferCenter() {
  let active = 0;
  let selected;
  function reset(sent = false) {
    active = sent ? 1 : 0;
    selected = undefined;
  }

  function render(host, batches, redraw) {
    const controls = create('div', 'centerTabs');
    const group = batches.filter(batch => tabOf(batch) === active);
    const current = group.find(batch => batch.id === selected) ?? group[0];
    selected = current?.id;
    tabs.forEach((title, index) => {
      const button = create('button', '', title + ' ' + batches.filter(batch => tabOf(batch) === index).length);
      button.setAttribute('aria-pressed', String(index === active));
      button.onclick = () => {
        active = index;
        selected = undefined;
        redraw();
        host.querySelector('.centerTabs [aria-pressed=true]').focus();
      };
      controls.append(button);
    });
    const split = create('div', 'reviewSplit');
    host.replaceChildren(controls, split);
    if (!current) {
      split.classList.add('noRows');
      split.textContent = empty[active];
      return {};
    }
    const queue = create('div', 'reviewQueue');
    const detail = create('div', 'reviewDetail');
    split.append(queue, detail);
    queue.append(create('h3', '', headings[active]));
    for (const batch of group) {
      const button = create('button', 'reviewPick');
      button.setAttribute('aria-pressed', String(batch === current));
      const prefix = active === 2 ? (batch.incoming ? 'From ' : 'To ') : '';
      const info = create('span', '');
      const status = active === 2 ? batch.state : date.format(new Date(batch.sentAt));
      const count = batch.count + (batch.count === 1 ? ' receipt' : ' receipts');
      info.append(create('b', '', prefix + (batch.peerName || batch.peer)), ...(batch.peerName ? [create('small', '', batch.peer)] : []), create('small', '', count + ' · ' + status));
      const avatar = create('span', 'transferAvatar', (batch.peerName || batch.peer).slice(0, 1).toUpperCase());
      avatar.setAttribute('aria-hidden', 'true');
      button.append(avatar, info, create('strong', '', pesos.format(batch.amount)));
      button.onclick = () => {
        selected = batch.id;
        redraw();
        host.querySelector('.reviewPick[aria-pressed=true]').focus();
        if (matchMedia('(max-width:780px)').matches) host.querySelector('.reviewDetail').scrollIntoView({block:'nearest'});
      };
      queue.append(button);
    }
    return { current, detail };
  }
  return { reset, render };
}
