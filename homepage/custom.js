// Jellybrid activity for a private Homepage dashboard
(() => {
  if (window.jellybridActivity) return;
  window.jellybridActivity = true;
  const element = (tag, value = '') => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  let busy = false;
  async function refresh() {
    const anchor = document.getElementById('information-widgets');
    if (!anchor || document.hidden || busy) return;
    busy = true;
    let panel = document.getElementById('jb-activity');
    if (!panel) {
      panel = element('section');
      panel.id = 'jb-activity';
      panel.setAttribute('aria-label', 'Current streams');
      anchor.after(panel);
      const align = () => {
        const style = getComputedStyle(anchor);
        panel.style.marginLeft = style.marginLeft;
        panel.style.marginRight = style.marginRight;
      };
      align();
      new ResizeObserver(align).observe(anchor);
    }
    try {
      const res = await fetch('/activity', {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(7000)});
      if (!res.ok) throw Error();
      const feeds = await res.json();
      const rows = feeds.flatMap(feed => feed.items);
      const offline = feeds.filter(feed => feed.offline).map(feed => feed.server);
      const head = element('h2', 'Current streams');
      head.append(element('span', String(rows.length)));
      const content = [head];
      for (const item of rows) {
        const line = element('div');
        const who = element('strong', item.user);
        who.append(element('small', [item.server, item.device].filter(Boolean).join(' · ')));
        const title = element('span', item.title);
        title.append(element('small', [item.paused ? 'Paused' : 'Playing', item.progress == null ? '' : item.progress + '%', item.method === 'Playing' ? '' : item.method].filter(Boolean).join(' · ')));
        const rate = element('b', item.mbps == null ? '—' : item.mbps.toFixed(1) + ' Mbps');
        rate.append(element('small', 'Media bitrate'));
        line.append(who, title, rate);
        content.push(line);
      }
      if (!rows.length && !offline.length) content.push(element('p', 'Nothing playing'));
      if (offline.length) content.push(element('p', offline.join(' and ') + ' unavailable'));
      panel.replaceChildren(...content);
    } catch {
      panel.replaceChildren(element('p', 'Stream activity unavailable'));
    } finally {
      busy = false;
    }
  }
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 10000);
  const ready = new MutationObserver(() => {
    if (document.getElementById('information-widgets')) {
      ready.disconnect();
      refresh();
    }
  });
  if (document.getElementById('information-widgets')) refresh();
  else ready.observe(document.documentElement, {childList: true, subtree: true});
})();
