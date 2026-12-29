/* haggle goods — Shared Storefront Engine (assets/store.js?v=1)
 * Single source of truth: reads catalog.json, manages hg_shared_cart_v1 in localStorage,
 * runs synchronous price-sync before render/checkout, uses live PayPal Business JS SDK
 * with exact integer-cent math (no legacy static payment links),
 * and routes all Contact Us links to Formelle (7dbc9775-7ade-4d13-9f1e-6f53e2d4915e).
 */
(function () {
  'use strict';

  const HG_CONFIG = {
    brand: 'haggle goods',
    catalogUrl: 'catalog.json?v=1',
    cartKey: 'hg_shared_cart_v1',
    likesKey: 'hg_shared_likes_v1',
    // Public PayPal Business Live Client ID ONLY (never commit secrets).
    // Replace with haggle goods' own PayPal Business Live Client ID from developer.paypal.com
    // if using a separate REST app from golden glow body oils.
    paypalClientId: 'BAAEsvnVfLD1squ5dTAsRu5bfUVGordMMEaxPXhQitvWFa3eOCCXG2l9rz74Rv8oTY_m9bUmIozCdoGDvg',
    formelleFormId: '7dbc9775-7ade-4d13-9f1e-6f53e2d4915e',
    formelleBaseUrl: 'https://formelle.appyss.store/',
    domainRef: 'hagglegoods.store',
    logoUrl: 'https://charger.hagglegoods.store/haggle-goods-logo.png'
  };

  const CITY_GUIDES = [
    { name: 'Atlanta, GA', state: 'GA' }, { name: 'Austin, TX', state: 'TX' },
    { name: 'Baltimore, MD', state: 'MD' }, { name: 'Boston, MA', state: 'MA' },
    { name: 'Charlotte, NC', state: 'NC' }, { name: 'Chicago, IL', state: 'IL' },
    { name: 'Cleveland, OH', state: 'OH', featured: true }, { name: 'Columbus, OH', state: 'OH' },
    { name: 'Dallas, TX', state: 'TX' }, { name: 'Denver, CO', state: 'CO' },
    { name: 'Detroit, MI', state: 'MI' }, { name: 'Houston, TX', state: 'TX' },
    { name: 'Indianapolis, IN', state: 'IN' }, { name: 'Jacksonville, FL', state: 'FL' },
    { name: 'Las Vegas, NV', state: 'NV' }, { name: 'Los Angeles, CA', state: 'CA' },
    { name: 'Memphis, TN', state: 'TN' }, { name: 'Miami, FL', state: 'FL' },
    { name: 'Nashville, TN', state: 'TN' }, { name: 'New Orleans, LA', state: 'LA' },
    { name: 'New York, NY', state: 'NY' }, { name: 'Philadelphia, PA', state: 'PA' },
    { name: 'Phoenix, AZ', state: 'AZ' }, { name: 'San Antonio, TX', state: 'TX' },
    { name: 'San Diego, CA', state: 'CA' }, { name: 'San Francisco, CA', state: 'CA' },
    { name: 'Seattle, WA', state: 'WA' }, { name: 'Sugar Land, TX', state: 'TX' }
  ];

  const state = {
    catalog: { products: [], collections: [], collectionMap: {} },
    productsByHandle: new Map(),
    cart: [],
    likes: new Set(),
    route: 'home',
    searchQuery: '',
    activeCollectionHandle: '',
    pageLimit: 24,
    paymentCanceled: false,
    lastOrderReceipt: null,
    paypalSdkLoaded: false,
    paypalRenderedKey: '',
    filter: {
      sort: 'featured',
      onSale: false,
      priceMin: '',
      priceMax: '',
      vendors: new Set(),
      types: new Set(),
      genders: new Set(),
      conditions: new Set()
    },
    colQuery: '',
    cityQuery: '',
    cityState: 'all'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function centsToStr(cents) {
    const c = Math.max(0, Math.round(Number(cents) || 0));
    return (c / 100).toFixed(2);
  }

  function formatMoneyCents(cents) {
    return '$' + centsToStr(cents);
  }

  function buildFormelleUrl(itemTitle, category) {
    const params = new URLSearchParams();
    params.set('form', HG_CONFIG.formelleFormId);
    if (itemTitle) params.set('item', String(itemTitle).slice(0, 140));
    if (category) params.set('category', String(category).slice(0, 80));
    params.set('ref', HG_CONFIG.domainRef);
    params.set('lock', '1');
    return HG_CONFIG.formelleBaseUrl + '?' + params.toString();
  }

  function safeLoadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function safeSaveJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('hg-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  /* Synchronous price-sync & migration check on localStorage cart load.
   * Ensures stale prices in a customer's saved cart never reach PayPal.
   */
  function syncCartWithCatalog() {
    const raw = safeLoadJson(HG_CONFIG.cartKey, []);
    if (!Array.isArray(raw)) { state.cart = []; return; }
    const migrated = [];
    let changed = false;
    for (const item of raw) {
      if (!item || !item.handle) { changed = true; continue; }
      const prod = state.productsByHandle.get(item.handle);
      if (!prod || prod.status !== 'active') { changed = true; continue; }
      const vIdx = Math.max(0, Math.min((prod.variants || []).length - 1, Number(item.variantIndex) || 0));
      const variant = (prod.variants || [])[vIdx];
      const liveCents = variant ? Math.round(Number(variant.priceCents) || 0) : Math.round(Number(prod.minPriceCents) || 0);
      if (liveCents <= 0) { changed = true; continue; }
      const qty = Math.max(1, Math.min(99, Math.round(Number(item.qty) || 1)));
      if (item.priceCents !== liveCents || item.title !== prod.title || item.qty !== qty) changed = true;
      migrated.push({
        handle: prod.handle,
        variantIndex: vIdx,
        variantTitle: variant ? variant.title : 'Default Title',
        title: prod.title,
        image: (prod.images && prod.images[0]) || HG_CONFIG.logoUrl,
        category: prod.category || 'general',
        priceCents: liveCents,
        qty: qty
      });
    }
    state.cart = migrated;
    if (changed) safeSaveJson(HG_CONFIG.cartKey, state.cart);
  }

  function saveCart() {
    safeSaveJson(HG_CONFIG.cartKey, state.cart);
    if (state.cart.length === 0) state.paymentCanceled = false;
    updateCartBadges();
  }

  function updateCartBadges() {
    const totalQty = state.cart.reduce((s, i) => s + i.qty, 0);
    document.querySelectorAll('[data-cart-count]').forEach(el => {
      el.textContent = totalQty;
      el.classList.toggle('show', totalQty > 0);
    });
  }

  function addToCart(handle, variantIndex) {
    const prod = state.productsByHandle.get(handle);
    if (!prod) return;
    const vIdx = Math.max(0, Math.min((prod.variants || []).length - 1, Number(variantIndex) || 0));
    const variant = (prod.variants || [])[vIdx];
    const priceCents = variant ? Math.round(Number(variant.priceCents) || 0) : Math.round(Number(prod.minPriceCents) || 0);
    if (priceCents <= 0) {
      showToast('Use Contact Us to inquire about this item');
      return;
    }
    const existing = state.cart.find(i => i.handle === handle && i.variantIndex === vIdx);
    if (existing) {
      existing.qty = Math.min(99, existing.qty + 1);
      existing.priceCents = priceCents;
    } else {
      state.cart.push({
        handle: prod.handle,
        variantIndex: vIdx,
        variantTitle: variant ? variant.title : 'Default Title',
        title: prod.title,
        image: (prod.images && prod.images[0]) || HG_CONFIG.logoUrl,
        category: prod.category || 'general',
        priceCents: priceCents,
        qty: 1
      });
    }
    state.lastOrderReceipt = null;
    saveCart();
    renderCartDrawer();
    showToast('Added to cart');
  }

  function updateCartQty(idx, delta) {
    if (!state.cart[idx]) return;
    state.cart[idx].qty += delta;
    if (state.cart[idx].qty <= 0) state.cart.splice(idx, 1);
    saveCart();
    renderCartDrawer();
  }

  /* Pure exact integer-cent PayPal createOrder payload builder.
   * Zero floating-point drift; shipping_preference: "GET_FROM_FILE".
   */
  function buildPayPalOrderPayload(cartItems) {
    let itemTotalCents = 0;
    const items = cartItems.map(item => {
      const unitCents = Math.max(0, Math.round(Number(item.priceCents) || 0));
      const qty = Math.max(1, Math.round(Number(item.qty) || 1));
      itemTotalCents += unitCents * qty;
      return {
        name: (item.title + (item.variantTitle && item.variantTitle !== 'Default Title' ? ' (' + item.variantTitle + ')' : '')).slice(0, 127),
        quantity: String(qty),
        unit_amount: { currency_code: 'USD', value: centsToStr(unitCents) },
        category: 'PHYSICAL_GOODS'
      };
    });
    const totalStr = centsToStr(itemTotalCents);
    return {
      intent: 'CAPTURE',
      application_context: {
        brand_name: 'haggle goods',
        shipping_preference: 'GET_FROM_FILE',
        user_action: 'PAY_NOW'
      },
      purchase_units: [{
        description: 'haggle goods order',
        amount: {
          currency_code: 'USD',
          value: totalStr,
          breakdown: {
            item_total: { currency_code: 'USD', value: totalStr }
          }
        },
        items: items
      }]
    };
  }

  function ensurePayPalSdk() {
    if (state.paypalSdkLoaded) return Promise.resolve(true);
    if (!HG_CONFIG.paypalClientId || HG_CONFIG.paypalClientId.startsWith('REPLACE_WITH_')) {
      return Promise.resolve(false);
    }
    return new Promise(resolve => {
      const s = document.createElement('script');
      s.src = 'https://www.paypal.com/sdk/js?client-id=' + encodeURIComponent(HG_CONFIG.paypalClientId) + '&currency=USD&intent=capture&components=buttons';
      s.async = true;
      s.onload = () => { state.paypalSdkLoaded = true; resolve(true); };
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }

  function renderPayPalButtons() {
    const slot = document.getElementById('paypal-sdk-buttons');
    if (!slot) return;
    if (!state.cart.length) {
      slot.innerHTML = '';
      state.paypalRenderedKey = '';
      return;
    }
    const key = state.cart.map(i => i.handle + ':' + i.variantIndex + ':' + i.qty + ':' + i.priceCents).join('|');
    if (state.paypalRenderedKey === key && slot.children.length > 0) return;

    ensurePayPalSdk().then(ready => {
      if (!ready || !window.paypal) {
        slot.innerHTML = '<div style="font-size:12px;color:#4e6056;background:#f3f8f4;border:1px solid #d4e4d9;border-radius:10px;padding:10px;text-align:center;">Live PayPal JS SDK buttons load here once you paste your PayPal Business Live Client ID into <code>assets/store.js</code>.</div>';
        return;
      }
      slot.innerHTML = '';
      state.paypalRenderedKey = key;
      window.paypal.Buttons({
        style: { layout: 'vertical', shape: 'pill', label: 'paypal', height: 42 },
        createOrder: function (_data, actions) {
          syncCartWithCatalog();
          if (!state.cart.length) return Promise.reject(new Error('Cart is empty'));
          return actions.order.create(buildPayPalOrderPayload(state.cart));
        },
        onApprove: function (_data, actions) {
          return actions.order.capture().then(function (details) {
            const totalCents = state.cart.reduce((s, i) => s + i.priceCents * i.qty, 0);
            state.lastOrderReceipt = {
              id: details.id || 'CONFIRMED',
              totalCents: totalCents,
              items: state.cart.map(i => ({ title: i.title, qty: i.qty, priceCents: i.priceCents })),
              date: new Date().toLocaleDateString()
            };
            state.paymentCanceled = false;
            state.cart = [];
            saveCart();
            renderCartDrawer();
            showToast('Order confirmed');
          });
        },
        onCancel: function () {
          state.paymentCanceled = true;
          renderCartDrawer();
        },
        onError: function () {
          showToast('Checkout could not be completed — please try again');
        }
      }).render('#paypal-sdk-buttons');
    });
  }

  function renderCartDrawer() {
    const body = document.getElementById('hg-cart-body');
    const footer = document.getElementById('hg-cart-footer');
    if (!body || !footer) return;

    let html = '';
    if (state.lastOrderReceipt) {
      const r = state.lastOrderReceipt;
      html += `<div class="hg-banner-success">
        <strong>Order Confirmed</strong><br>
        Order ID: <code>${esc(r.id)}</code><br>
        Date: ${esc(r.date)} · Total: <strong>${formatMoneyCents(r.totalCents)}</strong><br>
        <div style="margin-top:6px;">${r.items.map(i => `${i.qty}× ${esc(i.title)}`).join('<br>')}</div>
        <div style="margin-top:8px;">Shipping details collected via PayPal. Need help? <a href="${esc(buildFormelleUrl('Order ' + r.id, 'Order Support'))}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;font-weight:700;">Contact Us</a>.</div>
      </div>`;
    }
    if (state.paymentCanceled && state.cart.length > 0) {
      html += `<div class="hg-banner-cancel">Payment canceled — your items are still saved in your cart whenever you're ready.</div>`;
    }
    if (!state.cart.length) {
      if (!state.lastOrderReceipt) {
        html += `<p style="text-align:center;color:#4e6056;padding:28px 10px;font-size:14px;">Your cart is empty.</p>`;
      }
      body.innerHTML = html;
      footer.classList.add('hidden');
      return;
    }

    let subtotalCents = 0;
    html += state.cart.map((item, idx) => {
      subtotalCents += item.priceCents * item.qty;
      return `<div class="hg-cart-item">
        <img src="${esc(item.image)}" alt="${esc(item.title)}" loading="lazy" />
        <div style="flex:1;min-width:0;">
          <div style="font-size:13px;font-weight:700;color:#152019;line-height:1.3;">${esc(item.title)}</div>
          ${item.variantTitle && item.variantTitle !== 'Default Title' ? `<div style="font-size:11.5px;color:#4e6056;">${esc(item.variantTitle)}</div>` : ''}
          <div style="font-size:13px;font-weight:800;color:#103829;margin-top:2px;">${formatMoneyCents(item.priceCents)}</div>
          <div class="hg-qty-row">
            <button type="button" class="hg-qty-btn" data-qty-minus="${idx}">−</button>
            <span style="font-size:13px;font-weight:700;min-width:18px;text-align:center;">${item.qty}</span>
            <button type="button" class="hg-qty-btn" data-qty-plus="${idx}">+</button>
            <button type="button" data-qty-rm="${idx}" style="margin-left:auto;border:0;background:none;color:#991b1b;font-size:11.5px;font-weight:700;">Remove</button>
          </div>
        </div>
      </div>`;
    }).join('');
    body.innerHTML = html;
    footer.classList.remove('hidden');

    const subEl = document.getElementById('hg-cart-subtotal');
    if (subEl) subEl.textContent = formatMoneyCents(subtotalCents);

    body.querySelectorAll('[data-qty-minus]').forEach(b => b.addEventListener('click', () => updateCartQty(Number(b.dataset.qtyMinus), -1)));
    body.querySelectorAll('[data-qty-plus]').forEach(b => b.addEventListener('click', () => updateCartQty(Number(b.dataset.qtyPlus), 1)));
    body.querySelectorAll('[data-qty-rm]').forEach(b => b.addEventListener('click', () => {
      state.cart.splice(Number(b.dataset.qtyRm), 1);
      saveCart();
      renderCartDrawer();
    }));

    renderPayPalButtons();
  }

  function getProductPriceLabel(p) {
    const vars = (p.variants || []).map(v => Number(v.priceCents) || 0).filter(c => c > 0);
    if (!vars.length) return p.minPriceCents ? formatMoneyCents(p.minPriceCents) : 'Inquire';
    const mn = Math.min(...vars);
    const mx = Math.max(...vars);
    return mn === mx ? formatMoneyCents(mn) : 'From ' + formatMoneyCents(mn);
  }

  function getCompareAtCents(p) {
    const vals = (p.variants || []).map(v => Number(v.compareAtCents) || 0).filter(c => c > (p.minPriceCents || 0));
    return vals.length ? Math.max(...vals) : 0;
  }

  function productCardHtml(p) {
    const liked = state.likes.has(p.handle);
    const img = (p.images && p.images[0]) || HG_CONFIG.logoUrl;
    const cmp = getCompareAtCents(p);
    return `<article class="hg-card">
      <div class="hg-card-img-wrap" data-open-prod="${esc(p.handle)}">
        <img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy" />
        <button type="button" class="hg-card-icon-btn top-left ${liked ? 'liked' : ''}" data-like-handle="${esc(p.handle)}" aria-label="Save item">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
        </button>
        <button type="button" class="hg-card-icon-btn bottom-right" data-add-handle="${esc(p.handle)}" aria-label="Add to cart">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
        </button>
      </div>
      <div class="hg-card-title" data-open-prod="${esc(p.handle)}">${esc(p.title)}</div>
      <div class="hg-card-divider"></div>
      <div class="hg-card-price">${esc(getProductPriceLabel(p))}${cmp ? `<span class="hg-card-compare">${formatMoneyCents(cmp)}</span>` : ''}</div>
    </article>`;
  }

  function bindProductGrid(root) {
    root.querySelectorAll('[data-like-handle]').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const h = btn.dataset.likeHandle;
      if (state.likes.has(h)) { state.likes.delete(h); showToast('Removed from Likes'); }
      else { state.likes.add(h); showToast('Saved to Likes'); }
      safeSaveJson(HG_CONFIG.likesKey, [...state.likes]);
      renderView();
    }));
    root.querySelectorAll('[data-add-handle]').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      addToCart(btn.dataset.addHandle, 0);
    }));
    root.querySelectorAll('[data-open-prod]').forEach(el => el.addEventListener('click', () => {
      openProductModal(el.dataset.openProd);
    }));
  }

  function openProductModal(handle) {
    const p = state.productsByHandle.get(handle);
    const modal = document.getElementById('hg-product-modal');
    const content = document.getElementById('hg-product-modal-content');
    if (!p || !modal || !content) return;
    const vars = p.variants || [{ title: 'Default Title', priceCents: p.minPriceCents || 0 }];
    const img = (p.images && p.images[0]) || HG_CONFIG.logoUrl;
    const inquiryUrl = buildFormelleUrl(p.title, p.category);
    const mfEntries = p.metafields ? Object.entries(p.metafields) : [];

    content.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:12px;">
        <span style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#26664b;">${esc(p.category || 'haggle goods')}</span>
        <button type="button" id="hg-pm-close" style="border:0;background:#f3f8f4;color:#103829;width:32px;height:32px;border-radius:999px;font-size:20px;line-height:1;">×</button>
      </div>
      <div style="background:#f6f7f2;border-radius:14px;aspect-ratio:1/1;max-height:280px;margin:0 auto 14px;display:flex;align-items:center;justify-content:center;overflow:hidden;">
        <img src="${esc(img)}" alt="${esc(p.title)}" style="max-height:100%;object-fit:contain;padding:10px;" />
      </div>
      <h2 style="margin:0 0 6px;font-size:20px;font-weight:800;color:#152019;line-height:1.25;">${esc(p.title)}</h2>
      <div id="hg-pm-price" style="font-size:20px;font-weight:800;color:#103829;margin-bottom:12px;">${formatMoneyCents(vars[0].priceCents || 0)}</div>
      ${vars.length > 1 ? `<label style="display:block;font-size:12px;font-weight:700;color:#4e6056;margin-bottom:12px;">Select option:
        <select id="hg-pm-variant" class="hg-select" style="width:100%;margin-top:4px;border-radius:10px;">
          ${vars.map((v, i) => `<option value="${i}">${esc(v.title)} — ${formatMoneyCents(v.priceCents || 0)}</option>`).join('')}
        </select></label>` : ''}
      ${p.description ? `<p style="font-size:13.5px;color:#3f5247;line-height:1.55;margin:0 0 14px;">${esc(p.description)}</p>` : ''}
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        <button type="button" id="hg-pm-add" class="hg-btn-green" style="flex:1;">Add to Cart</button>
        <a href="${esc(inquiryUrl)}" target="_blank" rel="noopener noreferrer" class="hg-btn-outline" style="flex:1;">Ask about this item</a>
      </div>
      <div style="font-size:12px;color:#4e6056;border-top:1px solid #e6ece8;padding-top:10px;">Shipping only · 14-day return window · Tracked checkout via PayPal</div>
      ${mfEntries.length ? `<details style="margin-top:10px;border-top:1px solid #e6ece8;padding-top:10px;">
        <summary style="font-size:12.5px;font-weight:700;color:#103829;cursor:pointer;">Product Details (${mfEntries.length})</summary>
        <div style="margin-top:8px;display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:6px;">
          ${mfEntries.map(([k, v]) => `<div style="border:1px solid #e6ece8;border-radius:8px;padding:6px 8px;font-size:11.5px;"><strong style="color:#103829;display:block;">${esc(k.split('.').pop().replace(/_/g, ' '))}</strong><span>${esc(v)}</span></div>`).join('')}
        </div>
      </details>` : ''}`;

    modal.classList.add('open');
    document.getElementById('hg-pm-close').addEventListener('click', () => modal.classList.remove('open'));
    const vSel = document.getElementById('hg-pm-variant');
    if (vSel) vSel.addEventListener('change', () => {
      const v = vars[Number(vSel.value)] || vars[0];
      document.getElementById('hg-pm-price').textContent = formatMoneyCents(v.priceCents || 0);
    });
    document.getElementById('hg-pm-add').addEventListener('click', () => {
      const idx = vSel ? Number(vSel.value) : 0;
      addToCart(p.handle, idx);
      modal.classList.remove('open');
      openDrawer('hg-cart-drawer');
    });
  }

  function applyFiltersAndSort(list) {
    const f = state.filter;
    let out = list.filter(p => {
      const cents = Number(p.minPriceCents) || 0;
      if (f.onSale && !getCompareAtCents(p)) return false;
      if (f.priceMin !== '' && cents < Math.round(Number(f.priceMin) * 100)) return false;
      if (f.priceMax !== '' && cents > Math.round(Number(f.priceMax) * 100)) return false;
      if (f.vendors.size && !f.vendors.has(p.vendor || 'haggle goods')) return false;
      if (f.types.size && !f.types.has(p.productType || '')) return false;
      return true;
    });
    if (f.sort === 'title-asc') out = [...out].sort((a, b) => a.title.localeCompare(b.title));
    else if (f.sort === 'title-desc') out = [...out].sort((a, b) => b.title.localeCompare(a.title));
    else if (f.sort === 'price-asc') out = [...out].sort((a, b) => (a.minPriceCents || 0) - (b.minPriceCents || 0));
    else if (f.sort === 'price-desc') out = [...out].sort((a, b) => (b.minPriceCents || 0) - (a.minPriceCents || 0));
    else if (f.sort === 'created-desc') out = [...out].reverse();
    return out;
  }

  function getActiveProducts() {
    return (state.catalog.products || []).filter(p => p.status === 'active');
  }

  function getProductsForCollection(handle) {
    const handles = state.catalog.collectionMap[handle] || [];
    return handles.map(h => state.productsByHandle.get(h)).filter(p => p && p.status === 'active');
  }

  function renderToolbar(totalCount) {
    const f = state.filter;
    const cnt = (f.onSale ? 1 : 0) + (f.priceMin !== '' || f.priceMax !== '' ? 1 : 0) + f.vendors.size + f.types.size;
    return `<div class="hg-toolbar">
      <div style="display:flex;align-items:center;gap:8px;">
        <button type="button" id="hg-toggle-sale" class="hg-chip ${f.onSale ? 'active' : ''}">On sale</button>
        <span style="font-size:12.5px;font-weight:700;color:#4e6056;">${totalCount.toLocaleString()} product${totalCount === 1 ? '' : 's'}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <input id="hg-min-p" type="number" min="0" placeholder="$ Min" value="${esc(f.priceMin)}" class="hg-select" style="width:74px;background:#fff;" />
        <input id="hg-max-p" type="number" min="0" placeholder="$ Max" value="${esc(f.priceMax)}" class="hg-select" style="width:74px;background:#fff;" />
        <select id="hg-sort" class="hg-select">
          <option value="featured" ${f.sort === 'featured' ? 'selected' : ''}>Featured</option>
          <option value="title-asc" ${f.sort === 'title-asc' ? 'selected' : ''}>A–Z</option>
          <option value="title-desc" ${f.sort === 'title-desc' ? 'selected' : ''}>Z–A</option>
          <option value="price-asc" ${f.sort === 'price-asc' ? 'selected' : ''}>Price: Low–High</option>
          <option value="price-desc" ${f.sort === 'price-desc' ? 'selected' : ''}>Price: High–Low</option>
          <option value="created-desc" ${f.sort === 'created-desc' ? 'selected' : ''}>Newest</option>
        </select>
        ${cnt ? `<button type="button" id="hg-clear-filters" class="hg-chip">Clear</button>` : ''}
      </div>
    </div>`;
  }

  function bindToolbar(root) {
    const sale = root.querySelector('#hg-toggle-sale');
    if (sale) sale.addEventListener('click', () => { state.filter.onSale = !state.filter.onSale; state.pageLimit = 24; renderView(); });
    const sort = root.querySelector('#hg-sort');
    if (sort) sort.addEventListener('change', () => { state.filter.sort = sort.value; state.pageLimit = 24; renderView(); });
    const mn = root.querySelector('#hg-min-p');
    if (mn) mn.addEventListener('change', () => { state.filter.priceMin = mn.value; state.pageLimit = 24; renderView(); });
    const mx = root.querySelector('#hg-max-p');
    if (mx) mx.addEventListener('change', () => { state.filter.priceMax = mx.value; state.pageLimit = 24; renderView(); });
    const clr = root.querySelector('#hg-clear-filters');
    if (clr) clr.addEventListener('click', () => {
      state.filter = { sort: 'featured', onSale: false, priceMin: '', priceMax: '', vendors: new Set(), types: new Set(), genders: new Set(), conditions: new Set() };
      state.pageLimit = 24;
      renderView();
    });
  }

  function renderView() {
    const main = document.getElementById('hg-main');
    if (!main) return;
    const allActive = getActiveProducts();

    document.querySelectorAll('.hg-dock button').forEach(b => {
      b.classList.toggle('active', b.dataset.nav === state.route);
    });

    if (state.route === 'home') {
      const topPick = allActive.slice(0, 8);
      const featuredCols = (state.catalog.collections || []).filter(c => (state.catalog.collectionMap[c.handle] || []).length > 0).slice(0, 8);
      main.innerHTML = `
        <section class="hg-hero">
          <div>
            <div class="hg-kicker">haggle goods</div>
            <h1 class="hg-serif">Good finds.<br>Great variety.</h1>
            <p>Shop ${allActive.length.toLocaleString()} curated items across ${(state.catalog.collections || []).length} collections — shipping only with secure PayPal checkout.</p>
            <div class="hg-hero-actions">
              <button type="button" class="hg-btn-mint" id="hg-hero-shop">Shop all products</button>
              <button type="button" class="hg-btn-outline" id="hg-hero-cols" style="background:transparent;color:#fff;border-color:rgba(255,255,255,0.6);">Browse collections</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;">
            ${allActive.slice(0, 2).map(p => `<div data-open-prod="${esc(p.handle)}" style="background:#f6f7f2;border-radius:14px;padding:10px;text-align:center;color:#152019;cursor:pointer;">
              <img src="${esc((p.images && p.images[0]) || HG_CONFIG.logoUrl)}" alt="${esc(p.title)}" style="aspect-ratio:1/1;object-fit:contain;margin:0 auto 6px;" />
              <div style="font-size:12px;font-weight:700;line-height:1.25;">${esc(p.title.slice(0, 32))}</div>
            </div>`).join('')}
          </div>
        </section>

        <div class="hg-section-head">
          <h2>New arrivals</h2>
          <button type="button" class="hg-btn-outline" id="hg-see-all">View all (${allActive.length.toLocaleString()})</button>
        </div>
        <div class="hg-grid">${topPick.map(productCardHtml).join('')}</div>

        <div class="hg-section-head">
          <h2>Shop by collection</h2>
          <button type="button" class="hg-btn-outline" id="hg-see-cols">All ${(state.catalog.collections || []).length}</button>
        </div>
        <div class="hg-col-grid">
          ${featuredCols.map(c => `<button type="button" class="hg-col-card" data-open-col="${esc(c.handle)}">
            <div class="hg-col-title">${esc(c.title)}</div>
            <div class="hg-col-meta">${(state.catalog.collectionMap[c.handle] || []).length} product(s)</div>
          </button>`).join('')}
        </div>`;

      bindProductGrid(main);
      main.querySelector('#hg-hero-shop').addEventListener('click', () => navigate('catalog'));
      main.querySelector('#hg-hero-cols').addEventListener('click', () => navigate('collections'));
      main.querySelector('#hg-see-all').addEventListener('click', () => navigate('catalog'));
      main.querySelector('#hg-see-cols').addEventListener('click', () => navigate('collections'));
      main.querySelectorAll('[data-open-col]').forEach(b => b.addEventListener('click', () => navigate('collection', b.dataset.openCol)));
      return;
    }

    if (state.route === 'collections') {
      const q = state.colQuery.trim().toLowerCase();
      const cols = (state.catalog.collections || []).filter(c => !q || c.title.toLowerCase().includes(q) || c.handle.includes(q));
      main.innerHTML = `
        <div class="hg-section-head">
          <h2>All collections (${cols.length})</h2>
          <button type="button" class="hg-btn-outline" data-go-home>← Home</button>
        </div>
        <input id="hg-col-search" type="search" value="${esc(state.colQuery)}" placeholder="Search collections…" class="hg-search-input" style="width:100%;margin-bottom:14px;" />
        <div class="hg-col-grid">
          ${cols.slice(0, 120).map(c => `<button type="button" class="hg-col-card" data-open-col="${esc(c.handle)}">
            <div class="hg-col-title">${esc(c.title)}</div>
            <div class="hg-col-meta">${(state.catalog.collectionMap[c.handle] || []).length} product(s)</div>
          </button>`).join('')}
        </div>`;
      main.querySelector('[data-go-home]').addEventListener('click', () => navigate('home'));
      main.querySelector('#hg-col-search').addEventListener('input', e => { state.colQuery = e.target.value; renderView(); });
      main.querySelectorAll('[data-open-col]').forEach(b => b.addEventListener('click', () => navigate('collection', b.dataset.openCol)));
      return;
    }

      if (state.route === 'city-houston') {
      const submitUrl = HG_CONFIG.formelleBaseUrl + '?form=' + encodeURIComponent(HG_CONFIG.formelleFormId) + '&topic=City+Guide+Submission';
      main.innerHTML = `
        <div class="hg-guide">
          <div class="hg-guide-top">
            <button type="button" class="hg-btn-outline" data-go-cities>← All cities</button>
            <button type="button" class="hg-btn-outline" data-go-home>← Home</button>
          </div>
          <section class="hg-guide-hero">
            <div class="hg-guide-kicker">EXPLORE LOCAL WITH haggle goods</div>
            <h1>Your guide to Houston, TX</h1>
            <p class="hg-guide-intro">Visiting Houston, TX or exploring your hometown? Browse food, shopping, entertainment, everyday essentials, and local services.</p>
            <p class="hg-guide-sub">Local business listings are opening. Businesses will appear in these categories as their profiles are added.</p>
            <div class="hg-guide-actions">
              <a class="hg-btn-green" href="${esc(submitUrl)}" target="_blank" rel="noopener noreferrer">Submit a business</a>
              <button type="button" class="hg-btn-outline" data-go-cities>Browse all 28 cities</button>
            </div>
          </section>

          <h2 class="hg-guide-sec-title">Explore by Category</h2>
          <div class="hg-guide-list">
            <details class="hg-guide-cat">
              <summary>Information &amp; Things to Know</summary>
              <div class="hg-guide-body"><p>Local tips, helpful visitor notes, and neighborhood highlights will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat" open>
              <summary>Restaurants &amp; Takeout</summary>
              <div class="hg-guide-body">
                <div class="hg-biz-card">
                  <img class="hg-biz-logo" src="https://cdn.shopify.com/s/files/1/1008/4384/7955/files/mikes-seafood-official-logo.png?v=1794968632" alt="Mike’s Seafood logo" loading="lazy" />
                  <h3>Mike’s Seafood</h3>
                  <p class="hg-biz-desc">Seafood restaurant on South Texas 6 serving fried fish and other seafood dishes, with takeout available.</p>
                  <p class="hg-biz-addr">9449 S Texas 6, Houston, TX 77083</p>
                  <a class="hg-btn-green" href="https://maps.app.goo.gl/LnNcafa3eCMgAiGb6?g_st=ac" target="_blank" rel="noopener">View Map &amp; Directions</a>
                </div>
              </div>
            </details>

            <details class="hg-guide-cat">
              <summary>Groceries &amp; Essentials</summary>
              <div class="hg-guide-body"><p>Local markets, specialty grocers, and everyday essentials will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Water Pickup &amp; Delivery</summary>
              <div class="hg-guide-body"><p>Local drinking water refill stations, pickup spots, and delivery providers will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Shopping</summary>
              <div class="hg-guide-body">
                <p>Explore local shops and markets across Houston, TX:</p>
                <ul>
                  <li>Flea markets</li>
                  <li>Farmers markets</li>
                  <li>Artisan markets</li>
                  <li>Pop-up markets</li>
                </ul>
              </div>
            </details>

            <details class="hg-guide-cat">
              <summary>Garage &amp; Yard Sales</summary>
              <div class="hg-guide-body">
                <p>Neighborhood garage sales, yard sales, and estate finds will appear here as listings are added.</p>
                <p><button type="button" class="hg-btn-outline" data-go-catalog>Browse haggle goods finds</button></p>
              </div>
            </details>

            <details class="hg-guide-cat">
              <summary>Attractions &amp; Things to Do</summary>
              <div class="hg-guide-body"><p>Local attractions, museums, and must-see spots will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Events &amp; Festivals</summary>
              <div class="hg-guide-body"><p>Upcoming community events, fairs, and seasonal festivals will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Fitness &amp; Gyms</summary>
              <div class="hg-guide-body"><p>Local gyms, studios, and training centers will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Places to Go Fishing</summary>
              <div class="hg-guide-body"><p>Local fishing spots, piers, and tackle shops will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Parks &amp; Outdoor Recreation</summary>
              <div class="hg-guide-body"><p>Parks, walking trails, and outdoor recreation areas will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Kids &amp; Family Entertainment</summary>
              <div class="hg-guide-body"><p>Family-friendly activities and attractions will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Nightlife &amp; Adults-Only Entertainment</summary>
              <div class="hg-guide-body"><p>Lounges, live music venues, and evening entertainment will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Local Services</summary>
              <div class="hg-guide-body"><p>Trusted neighborhood and business services will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Transportation &amp; Delivery</summary>
              <div class="hg-guide-body"><p>Local transit, shuttle, and delivery services will appear here as profiles are added.</p></div>
            </details>

            <details class="hg-guide-cat">
              <summary>Places to Stay</summary>
              <div class="hg-guide-body"><p>Local hotels and visitor lodging options will appear here as profiles are added.</p></div>
            </details>
          </div>

          <p class="hg-guide-foot">Business owners: submit your city, category, service area, and official website through the City Guide form. A one-time $1 submission fee is collected at checkout.</p>
        </div>`;
      main.querySelectorAll('[data-go-cities]').forEach(b => b.addEventListener('click', () => navigate('cities')));
      main.querySelectorAll('[data-go-home]').forEach(b => b.addEventListener('click', () => navigate('home')));
      main.querySelectorAll('[data-go-catalog]').forEach(b => b.addEventListener('click', () => navigate('catalog', '')));
      return;
    }

    if (state.route === 'cities') {
      const q = state.cityQuery.trim().toLowerCase();
      const list = CITY_GUIDES.filter(c => (state.cityState === 'all' || c.state === state.cityState) && (!q || c.name.toLowerCase().includes(q)));
      main.innerHTML = `
        <div class="hg-section-head">
          <h2>Shop by city (28)</h2>
          <button type="button" class="hg-btn-outline" data-go-home>← Home</button>
        </div>
        <div class="hg-featured-city-banner">
          <div class="hg-guide-kicker">Featured City Guide</div>
          <h3 style="margin:6px 0 8px;font-size:20px;color:#152019;">Your guide to Houston, TX</h3>
          <p style="margin:0 auto 14px;max-width:520px;font-size:13.5px;color:#4e6056;">Browse 16 local categories including Restaurants &amp; Takeout featuring Mike’s Seafood.</p>
          <button type="button" class="hg-btn-green" data-open-houston>Open Houston, TX Guide</button>
        </div>
        <div class="hg-chips">
          <button type="button" class="hg-chip ${state.cityState === 'all' ? 'active' : ''}" data-cstate="all">All cities</button>
          <button type="button" class="hg-chip ${state.cityState === 'TX' ? 'active' : ''}" data-cstate="TX">Texas</button>
        </div>
        <input id="hg-city-search" type="search" value="${esc(state.cityQuery)}" placeholder="Try Sugar Land or TX" class="hg-search-input" style="width:100%;margin-bottom:14px;" />
        <div class="hg-col-grid">
          ${list.map(c => {
            const isHouston = c.name === 'Houston, TX';
            return `<div class="hg-city-card ${c.featured || isHouston ? 'featured' : ''}">
              <div style="font-size:14px;font-weight:800;color:#152019;">${esc(c.name)}</div>
              <div style="font-size:11.5px;color:#4e6056;">${isHouston ? 'Full guide live' : (c.featured ? 'Featured city' : 'Local directory')}</div>
              ${isHouston
                ? `<button type="button" class="hg-btn-green" style="padding:6px 14px;font-size:12px;margin-top:4px;" data-open-houston>Open city guide</button>`
                : `<a class="hg-btn-green" style="padding:6px 14px;font-size:12px;margin-top:4px;" href="${esc(buildFormelleUrl(c.name + ' City Guide', 'City Guide'))}" target="_blank" rel="noopener noreferrer">Open city guide</a>`}
            </div>`;
          }).join('')}
        </div>`;
      main.querySelector('[data-go-home]').addEventListener('click', () => navigate('home'));
      main.querySelectorAll('[data-open-houston]').forEach(b => b.addEventListener('click', () => navigate('city-houston')));
      main.querySelector('#hg-city-search').addEventListener('input', e => { state.cityQuery = e.target.value; renderView(); });
      main.querySelectorAll('[data-cstate]').forEach(b => b.addEventListener('click', () => { state.cityState = b.dataset.cstate; renderView(); }));
      return;
    }

    if (state.route === 'likes') {
      const liked = allActive.filter(p => state.likes.has(p.handle));
      main.innerHTML = `
        <div class="hg-section-head">
          <h2>Saved likes (${liked.length})</h2>
          <button type="button" class="hg-btn-outline" data-go-home>← Home</button>
        </div>
        ${liked.length ? `<div class="hg-grid">${liked.map(productCardHtml).join('')}</div>` : `<p style="text-align:center;color:#4e6056;padding:30px;">No saved items yet. Tap the heart on any product to save it here.</p>`}`;
      main.querySelector('[data-go-home]').addEventListener('click', () => navigate('home'));
      bindProductGrid(main);
      return;
    }

    // Catalog, Search, or Collection view
    let baseList = allActive;
    let heading = 'All products';
    let backTarget = 'home';
    if (state.route === 'collection') {
      const col = (state.catalog.collections || []).find(c => c.handle === state.activeCollectionHandle);
      heading = col ? col.title : state.activeCollectionHandle;
      baseList = getProductsForCollection(state.activeCollectionHandle);
      backTarget = 'collections';
    } else if (state.searchQuery.trim()) {
      const q = state.searchQuery.trim().toLowerCase();
      heading = `Results for “${state.searchQuery.trim()}”`;
      baseList = allActive.filter(p =>
        p.title.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.tags || []).some(t => t.toLowerCase().includes(q)) ||
        (p.variants || []).some(v => (v.sku || '').toLowerCase().includes(q))
      );
    }

    const filtered = applyFiltersAndSort(baseList);
    const visible = filtered.slice(0, state.pageLimit);
    main.innerHTML = `
      <div class="hg-section-head">
        <h2>${esc(heading)}</h2>
        <button type="button" class="hg-btn-outline" data-back>← Back</button>
      </div>
      ${renderToolbar(filtered.length)}
      ${visible.length
        ? `<div class="hg-grid">${visible.map(productCardHtml).join('')}</div>`
        : `<p style="text-align:center;color:#4e6056;padding:30px;">No products match your search or filters.</p>`}
      ${filtered.length > state.pageLimit
        ? `<div style="text-align:center;margin-top:20px;"><button type="button" id="hg-load-more" class="hg-btn-green">Load more (${(filtered.length - state.pageLimit).toLocaleString()} remaining)</button></div>`
        : ''}`;
    main.querySelector('[data-back]').addEventListener('click', () => navigate(backTarget));
    bindToolbar(main);
    bindProductGrid(main);
    const lm = main.querySelector('#hg-load-more');
    if (lm) lm.addEventListener('click', () => { state.pageLimit += 24; renderView(); });
  }

  function navigate(route, param) {
    state.route = route;
    state.pageLimit = 24;
    if (route === 'collection') state.activeCollectionHandle = param || '';
    if (route === 'catalog' && typeof param === 'string') state.searchQuery = param;
    if (route === 'home') state.searchQuery = '';
    closeAllDrawers();
    renderView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openDrawer(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }
  function closeAllDrawers() {
    document.querySelectorAll('.hg-backdrop, .hg-modal-backdrop').forEach(el => el.classList.remove('open'));
  }

  function wireStaticLinks() {
    // Wire every Contact Us link/button to haggle goods' dedicated Formelle form
    document.querySelectorAll('[data-formelle]').forEach(el => {
      el.setAttribute('href', buildFormelleUrl(el.dataset.formelleItem || '', el.dataset.formelleCat || 'General Inquiry'));
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    });

    document.querySelectorAll('[data-nav]').forEach(el => {
      el.addEventListener('click', () => navigate(el.dataset.nav));
    });
    const cartOpen = document.getElementById('hg-open-cart');
    if (cartOpen) cartOpen.addEventListener('click', () => { syncCartWithCatalog(); renderCartDrawer(); openDrawer('hg-cart-drawer'); });
    const dockCart = document.getElementById('hg-dock-cart');
    if (dockCart) dockCart.addEventListener('click', () => { syncCartWithCatalog(); renderCartDrawer(); openDrawer('hg-cart-drawer'); });
    const menuOpen = document.getElementById('hg-open-menu');
    if (menuOpen) menuOpen.addEventListener('click', () => openDrawer('hg-menu-drawer'));
    const askBtn = document.getElementById('hg-ask-btn');
    if (askBtn) askBtn.addEventListener('click', () => openDrawer('hg-ask-modal'));

    document.querySelectorAll('.hg-backdrop').forEach(bd => {
      bd.addEventListener('click', e => { if (e.target === bd) bd.classList.remove('open'); });
    });
    document.querySelectorAll('[data-close-drawer]').forEach(btn => {
      btn.addEventListener('click', closeAllDrawers);
    });
    const sf = document.getElementById('hg-search-form');
    if (sf) sf.addEventListener('submit', e => {
      e.preventDefault();
      navigate('catalog', document.getElementById('hg-search-input').value || '');
    });
    const af = document.getElementById('hg-ask-form');
    if (af) af.addEventListener('submit', e => {
      e.preventDefault();
      const q = document.getElementById('hg-ask-input').value || '';
      closeAllDrawers();
      navigate('catalog', q);
    });
  }

  async function init() {
    state.likes = new Set(safeLoadJson(HG_CONFIG.likesKey, []));
    wireStaticLinks();
    try {
      const res = await fetch(HG_CONFIG.catalogUrl);
      const data = await res.json();
      state.catalog = data;
      state.productsByHandle = new Map();
      (data.products || []).forEach(p => { if (p.handle) state.productsByHandle.set(p.handle, p); });
    } catch (e) {
      console.error('Could not load catalog.json:', e);
    }
    syncCartWithCatalog();
    updateCartBadges();
    renderCartDrawer();
    renderView();
  }
  // PWA 1-tap Install (beforeinstallprompt + service worker + standalone auto-hide)
  (function setupPwaInstall() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
    const btn = document.getElementById('hg-install-btn');
    const modal = document.getElementById('hg-install-modal');
    const closeBtn = document.getElementById('hg-install-close');
    const isStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    let deferredPrompt = null;

    if (btn && isStandalone()) btn.hidden = true;

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (btn && !isStandalone()) btn.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      if (btn) btn.hidden = true;
    });

    if (btn) {
      btn.addEventListener('click', async () => {
        if (deferredPrompt) {
          deferredPrompt.prompt();
          try { await deferredPrompt.userChoice; } catch (_) {}
          deferredPrompt = null;
        } else if (modal) {
          modal.classList.add('open');
        }
      });
    }
    if (closeBtn && modal) closeBtn.addEventListener('click', () => modal.classList.remove('open'));
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('open'); });
  })();
  
  // Expose pure math helper for automated verification checks
  window.HG_STORE = { buildPayPalOrderPayload, buildFormelleUrl, HG_CONFIG };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
