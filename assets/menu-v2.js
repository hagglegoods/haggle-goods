  // haggle goods — Full 40/613 Desktop + Mobile Navigation (v2)
  // Every parent item with a destination stays a clickable <a> with a SEPARATE <button> expand toggle.
  // Preserves exact labels, capitalization, order, duplicates, and URLs from menu.json.
  // Flags placeholder /# links instead of inventing destinations.
  const HG_MENU_V2 = { data: null, query: '', openDesktopPanel: null, openDesktopBtn: null };

  function hgIsPlaceholder(url) {
    return /\/#$/.test(String(url || '').trim()) || String(url || '').trim() === '#';
  }

  function hgIsExternal(url) {
    const u = String(url || '').trim();
    return /^https?:\/\//i.test(u) && !/^https?:\/\/(www\.)?hagglegoods\.store/i.test(u);
  }

  function hgAttachRouteBehavior(a, item) {
    const url = String(item.url || '').trim();
    a.href = url || '#';

    if (hgIsPlaceholder(url)) {
      a.setAttribute('data-placeholder', 'true');
      a.setAttribute('title', 'Placeholder link — destination pending review');
      return;
    }

    if (hgIsExternal(url)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return;
    }

    // Internal hagglegoods.store links stay preserved verbatim in href,
    // and optionally route inside the SPA when an exact matching route exists
    // (never silently redirecting unrelated items to homepage).
    a.addEventListener('click', (e) => {
      if (typeof navigate !== 'function') return;
      const path = url.replace(/^https?:\/\/(www\.)?hagglegoods\.store/i, '') || '/';
      if (path === '/') {
        e.preventDefault();
        navigate('home');
      } else if (/^\/collections\/all\b/i.test(path)) {
        e.preventDefault();
        navigate('catalog', '');
      } else if (/^\/pages\/shop-by-city$/i.test(path)) {
        e.preventDefault();
        navigate('cities');
      } else if (/^\/pages\/shop-by-city#([a-z0-9-]+)$/i.test(path) || /^\/pages\/city-guide-([a-z0-9-]+)$/i.test(path)) {
        e.preventDefault();
        navigate('city-guide', item.label.replace(/\s*—.*$/, '').trim());
      } else if (/^\/collections\/([a-z0-9-]+)$/i.test(path)) {
        const handle = path.split('/').pop().toLowerCase();
        if (state && state.catalog && state.catalog.collectionMap && Array.isArray(state.catalog.collectionMap[handle])) {
          e.preventDefault();
          navigate('collection', handle);
        }
      } else {
        return; // Preserve original href verbatim without redirecting to homepage
      }
      const drawer = document.getElementById('hg-menu-drawer');
      if (drawer) drawer.classList.remove('open');
      closeDesktopPanel();
    });
  }

  function closeDesktopPanel() {
    if (HG_MENU_V2.openDesktopPanel) {
      HG_MENU_V2.openDesktopPanel.classList.remove('is-open');
      HG_MENU_V2.openDesktopPanel = null;
    }
    if (HG_MENU_V2.openDesktopBtn) {
      HG_MENU_V2.openDesktopBtn.setAttribute('aria-expanded', 'false');
      HG_MENU_V2.openDesktopBtn.closest('.hg-dnav-item').classList.remove('is-open');
      HG_MENU_V2.openDesktopBtn = null;
    }
  }

  function renderDesktopSubtree(nodes, depth) {
    const ul = document.createElement('ul');
    ul.className = depth === 0 ? 'hg-dnav-sublist' : 'hg-dnav-children';
    nodes.forEach(item => {
      const li = document.createElement('li');
      const hasKids = Array.isArray(item.children) && item.children.length > 0;
      li.className = 'hg-dnav-node';

      const row = document.createElement('div');
      row.className = 'hg-dnav-subrow';

      const a = document.createElement('a');
      a.className = 'hg-dnav-sublink hg-nav-link';
      a.textContent = item.label;
      if (hgIsPlaceholder(item.url)) {
        const tag = document.createElement('span');
        tag.className = 'hg-nav-placeholder';
        tag.textContent = '/#';
        a.appendChild(tag);
      }
      hgAttachRouteBehavior(a, item);
      row.appendChild(a);

      if (hasKids) {
        const tog = document.createElement('button');
        tog.type = 'button';
        tog.className = 'hg-dnav-subtoggle hg-nav-toggle';
        tog.setAttribute('aria-expanded', 'false');
        tog.setAttribute('aria-label', 'Expand ' + item.label + ' submenu');
        tog.textContent = '+';
        tog.addEventListener('click', (e) => {
          e.stopPropagation();
          const open = li.classList.toggle('is-open');
          tog.setAttribute('aria-expanded', open ? 'true' : 'false');
          tog.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + item.label + ' submenu');
          tog.textContent = open ? '−' : '+';
        });
        row.appendChild(tog);
      }

      li.appendChild(row);
      if (hasKids) li.appendChild(renderDesktopSubtree(item.children, depth + 1));
      ul.appendChild(li);
    });
    return ul;
  }

  function renderDesktopNav(items) {
    let nav = document.getElementById('hg-desktop-nav');
    if (!nav) {
      const header = document.querySelector('.hg-header');
      if (!header) return;
      nav = document.createElement('nav');
      nav.id = 'hg-desktop-nav';
      nav.className = 'hg-desktop-nav';
      nav.setAttribute('aria-label', 'Primary navigation');
      header.appendChild(nav);
    }
    nav.innerHTML = '';

    const bar = document.createElement('div');
    bar.className = 'hg-dnav-scroll';

    items.forEach(item => {
      const hasKids = Array.isArray(item.children) && item.children.length > 0;
      const wrap = document.createElement('div');
      wrap.className = 'hg-dnav-item';

      const pair = document.createElement('div');
      pair.className = 'hg-dnav-pair';

      const a = document.createElement('a');
      a.className = 'hg-dnav-link hg-nav-link';
      a.textContent = item.label;
      if (hgIsPlaceholder(item.url)) {
        const tag = document.createElement('span');
        tag.className = 'hg-nav-placeholder';
        tag.textContent = '/#';
        a.appendChild(tag);
      }
      hgAttachRouteBehavior(a, item);
      pair.appendChild(a);

      let panel = null;
      if (hasKids) {
        const tog = document.createElement('button');
        tog.type = 'button';
        tog.className = 'hg-dnav-toggle hg-nav-toggle';
        tog.setAttribute('aria-expanded', 'false');
        tog.setAttribute('aria-label', 'Expand ' + item.label + ' submenu');
        tog.textContent = '▾';

        panel = document.createElement('div');
        panel.className = 'hg-dnav-panel';
        panel.appendChild(renderDesktopSubtree(item.children, 0));
        document.body.appendChild(panel);

        tog.addEventListener('click', (e) => {
          e.stopPropagation();
          const alreadyOpen = HG_MENU_V2.openDesktopPanel === panel;
          closeDesktopPanel();
          if (!alreadyOpen) {
            const rect = wrap.getBoundingClientRect();
            const left = Math.min(rect.left, Math.max(8, window.innerWidth - 352));
            panel.style.top = (rect.bottom + 2) + 'px';
            panel.style.left = Math.max(8, left) + 'px';
            panel.classList.add('is-open');
            wrap.classList.add('is-open');
            tog.setAttribute('aria-expanded', 'true');
            tog.setAttribute('aria-label', 'Collapse ' + item.label + ' submenu');
            HG_MENU_V2.openDesktopPanel = panel;
            HG_MENU_V2.openDesktopBtn = tog;
          }
        });
        pair.appendChild(tog);
      }

      wrap.appendChild(pair);
      bar.appendChild(wrap);
    });

    nav.appendChild(bar);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeDesktopPanel();
        const drawer = document.getElementById('hg-menu-drawer');
        if (drawer) drawer.classList.remove('open');
      }
    });
    document.addEventListener('click', (e) => {
      if (HG_MENU_V2.openDesktopPanel && !HG_MENU_V2.openDesktopPanel.contains(e.target) && !e.target.closest('.hg-dnav-toggle')) {
        closeDesktopPanel();
      }
    });
  }

  function filterMenuV2(nodes, q) {
    if (!q) return nodes;
    const out = [];
    for (const n of nodes) {
      const selfMatch = n.label.toLowerCase().includes(q);
      const childMatches = Array.isArray(n.children) ? filterMenuV2(n.children, q) : [];
      if (selfMatch || childMatches.length > 0) {
        out.push({
          label: n.label,
          url: n.url,
          children: childMatches.length > 0 ? childMatches : (selfMatch && n.children ? n.children : undefined),
          _open: childMatches.length > 0
        });
      }
    }
    return out;
  }

  function renderMobileBranch(nodes, depth) {
    const ul = document.createElement('ul');
    ul.className = depth === 0 ? 'hg-mnav-list' : 'hg-mnav-sub';

    nodes.forEach(item => {
      const li = document.createElement('li');
      const hasKids = Array.isArray(item.children) && item.children.length > 0;
      if (hasKids) li.className = 'hg-mnav-branch' + (item._open ? ' is-open' : '');

      const row = document.createElement('div');
      row.className = 'hg-mnav-row';

      const a = document.createElement('a');
      a.className = 'hg-mnav-link hg-nav-link';
      a.textContent = item.label;
      if (hgIsPlaceholder(item.url)) {
        const tag = document.createElement('span');
        tag.className = 'hg-nav-placeholder';
        tag.textContent = '/#';
        a.appendChild(tag);
      }
      hgAttachRouteBehavior(a, item);
      row.appendChild(a);

      if (hasKids) {
        const tog = document.createElement('button');
        tog.type = 'button';
        tog.className = 'hg-mnav-toggle hg-nav-toggle';
        tog.setAttribute('aria-expanded', item._open ? 'true' : 'false');
        tog.setAttribute('aria-label', (item._open ? 'Collapse ' : 'Expand ') + item.label + ' submenu');
        tog.textContent = item._open ? '−' : '+';
        tog.addEventListener('click', (e) => {
          e.stopPropagation();
          const open = li.classList.toggle('is-open');
          tog.setAttribute('aria-expanded', open ? 'true' : 'false');
          tog.setAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + item.label + ' submenu');
          tog.textContent = open ? '−' : '+';
        });
        row.appendChild(tog);
      }

      li.appendChild(row);
      if (hasKids) li.appendChild(renderMobileBranch(item.children, depth + 1));
      ul.appendChild(li);
    });
    return ul;
  }

  function renderMobileDrawer(items) {
    const drawer = document.getElementById('hg-menu-drawer');
    if (!drawer) return;
    let body = drawer.querySelector('.drawer-body');
    if (!body) {
      const inner = drawer.querySelector('.drawer');
      if (!inner) return;
      body = document.createElement('div');
      body.className = 'drawer-body';
      inner.appendChild(body);
    }
    if (!body.querySelector('.hg-menu-search-wrap')) {
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'hg-menu-search-wrap';
      const input = document.createElement('input');
      input.type = 'search';
      input.className = 'hg-menu-search';
      input.placeholder = 'Search 613 menu items…';
      input.setAttribute('aria-label', 'Search navigation menu');
      input.addEventListener('input', (e) => {
        HG_MENU_V2.query = e.target.value.trim().toLowerCase();
        drawMobileSlot();
      });
      wrap.appendChild(input);
      body.appendChild(wrap);
      const slot = document.createElement('div');
      slot.id = 'hg-mnav-slot';
      body.appendChild(slot);
    }
    drawMobileSlot();
  }

  function drawMobileSlot() {
    const slot = document.getElementById('hg-mnav-slot');
    if (!slot || !HG_MENU_V2.data) return;
    slot.innerHTML = '';
    const filtered = filterMenuV2(HG_MENU_V2.data.items || [], HG_MENU_V2.query);
    if (!filtered.length) {
      slot.innerHTML = '<div class="hg-menu-empty">No matching menu items.</div>';
      return;
    }
    slot.appendChild(renderMobileBranch(filtered, 0));
  }

  async function loadFullMenuV2() {
    try {
      const res = await fetch('./menu.json?v=2');
      if (!res.ok) return;
      HG_MENU_V2.data = await res.json();
      renderDesktopNav(HG_MENU_V2.data.items || []);
      renderMobileDrawer(HG_MENU_V2.data.items || []);
    } catch (e) {
      console.error('Could not load menu.json:', e);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', loadFullMenuV2);
  } else {
    loadFullMenuV2();
  }
