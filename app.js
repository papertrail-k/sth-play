(function () {
  const DATA = window.HONGCUN_DATA;
  const CAT_MAP = Object.fromEntries(DATA.categories.map((c) => [c.id, c]));

  const $query = document.getElementById("query");
  const $cat = document.getElementById("cat");
  const $area = document.getElementById("area");
  const $summaryText = document.getElementById("summary-text");
  const $reset = document.getElementById("reset-filters");
  const $notice = document.getElementById("notice");
  const $list = document.getElementById("list");
  const $quick = document.getElementById("quick");
  const $routeToggle = document.getElementById("route-toggle");
  const $fallback = document.getElementById("map-fallback");

  const $guideBtn = document.getElementById("open-guide");
  const $guideClose = document.getElementById("close-guide");
  const $guideBackdrop = document.getElementById("guide-backdrop");
  const $guideDrawer = document.getElementById("guide-drawer");

  let map = null;
  let markerLayer = null;
  let routeLayer = null;
  let routesVisible = true;
  let activeId = null;
  let currentPreset = "hongcun";
  const markersById = new Map();

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function amapMarkerUrl(p) {
    const pos = encodeURIComponent(`${p.lng},${p.lat}`);
    const name = encodeURIComponent(p.name);
    return `https://uri.amap.com/marker?position=${pos}&name=${name}&coordinate=gaode&callnative=1`;
  }

  function amapSearchUrl(p) {
    const kw = encodeURIComponent(p.amapQuery || p.name);
    return `https://uri.amap.com/search?keyword=${kw}&city=${encodeURIComponent("黄山")}`;
  }

  function populateFilters() {
    const catCounts = new Map();
    const areaCounts = new Map();
    DATA.places.forEach((p) => {
      catCounts.set(p.cat, (catCounts.get(p.cat) || 0) + 1);
      areaCounts.set(p.area, (areaCounts.get(p.area) || 0) + 1);
    });

    DATA.categories.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = `${c.label} (${catCounts.get(c.id) || 0})`;
      $cat.appendChild(opt);
    });

    DATA.areas.forEach((a) => {
      const opt = document.createElement("option");
      opt.value = a;
      opt.textContent = `${a} (${areaCounts.get(a) || 0})`;
      $area.appendChild(opt);
    });
  }

  function buildQuickButtons() {
    $quick.innerHTML = "";
    DATA.presets.forEach((preset) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = preset.label;
      btn.dataset.preset = preset.id;
      if (preset.id === currentPreset) btn.classList.add("is-current");
      btn.addEventListener("click", () => applyPreset(preset.id, true));
      $quick.appendChild(btn);
    });
  }

  function setQuickHighlight(id) {
    currentPreset = id;
    $quick.querySelectorAll("button").forEach((b) => {
      b.classList.toggle("is-current", b.dataset.preset === id);
    });
  }

  function applyPreset(id, clearNotice) {
    const preset = DATA.presets.find((p) => p.id === id);
    if (!preset || !map) return;
    setQuickHighlight(id);
    if (clearNotice) $notice.innerHTML = "";
    if (preset.bounds) {
      map.fitBounds(preset.bounds, { padding: [36, 36] });
    } else {
      map.setView(preset.center, preset.zoom, { animate: true });
    }
  }

  function getFiltered() {
    const q = $query.value.trim().toLowerCase();
    const cat = $cat.value;
    const area = $area.value;
    return DATA.places.filter((p) => {
      if (cat && p.cat !== cat) return false;
      if (area && p.area !== area) return false;
      if (!q) return true;
      const hay = `${p.id} ${p.name} ${p.short} ${p.cat} ${p.area} ${p.addr} ${p.note} ${(p.facts || []).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function createPopupHtml(p) {
    const color = (CAT_MAP[p.cat] && CAT_MAP[p.cat].color) || "#22654b";
    const locTag = p.approx ? "参考片区/门店" : "已定位";
    const factsHtml = (p.facts || [])
      .map((f) => `<span class="pop-fact">${esc(f)}</span>`)
      .join("");
    return `
      <div class="pop">
        <div class="pop-meta">
          <span class="pop-dot" style="--c:${color}"></span>
          <span>${esc(p.area)} · ${esc(p.cat)} · ${locTag}</span>
        </div>
        <h2>#${p.id} ${esc(p.name)}</h2>
        <p class="pop-addr">${esc(p.addr)}</p>
        ${factsHtml ? `<div class="pop-facts">${factsHtml}</div>` : ""}
        <p class="pop-note">${esc(p.note)}</p>
        <div class="pop-links">
          <a href="${amapMarkerUrl(p)}" target="_blank" rel="noopener">高德看点 / 导航</a>
          <a href="${amapSearchUrl(p)}" target="_blank" rel="noopener">高德搜店</a>
        </div>
      </div>
    `;
  }

  function updatePinHighlight(prevId, nextId) {
    [prevId, nextId].forEach((id) => {
      if (!id) return;
      const m = markersById.get(id);
      if (!m) return;
      const el = m.getElement();
      if (!el) return;
      const pin = el.querySelector(".pin");
      if (pin) pin.classList.toggle("is-active", id === nextId);
      m.setZIndexOffset(id === nextId ? 1000 : 0);
    });
  }

  function highlightListRow(id, scrollIntoView) {
    $list.querySelectorAll(".row").forEach((row) => {
      const match = Number(row.dataset.id) === id;
      row.classList.toggle("is-active", match);
      if (match && scrollIntoView) {
        row.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    });
  }

  function focusPlace(id, options = {}) {
    const place = DATA.places.find((p) => p.id === id);
    if (!place) return;

    // If filtered out, clear filters so the user can always reach clicked itinerary chips
    if (options.ensureVisible && !markersById.has(id)) {
      $query.value = "";
      $cat.value = "";
      $area.value = "";
      render();
    }

    const prevId = activeId;
    activeId = id;
    highlightListRow(id, Boolean(options.scrollList));
    updatePinHighlight(prevId, id);

    if (place.approx) {
      $notice.innerHTML = `<b>#${place.id} ${esc(place.name)}</b> 为片区/街巷参考定位，建议到村后点 <a href="${amapSearchUrl(place)}" target="_blank" rel="noopener">高德搜店</a> 获取精准门牌步行导航。`;
    } else {
      $notice.innerHTML = "";
    }

    const marker = markersById.get(id);
    if (map && marker) {
      const targetZoom =
        place.area === "宏村村内"
          ? Math.max(map.getZoom(), 16)
          : place.cat === "交通枢纽" || place.cat === "住宿参考"
            ? 14
            : 15;
      map.setView([place.lat, place.lng], Math.min(targetZoom, 17), { animate: true });
      marker.openPopup();
    }
  }

  function render() {
    const items = getFiltered();
    const hasFilter = Boolean($query.value.trim() || $cat.value || $area.value);
    $reset.hidden = !hasFilter;
    $summaryText.textContent = `${items.length} 项 · ${items.length} 个标记　虚线为参考片区或摊位`;

    // Render list
    if (!items.length) {
      $list.innerHTML = `<div class="empty">没有匹配的地点，试试清空关键词或切换片区。</div>`;
    } else {
      const frag = document.createDocumentFragment();
      items.forEach((p) => {
        const color = (CAT_MAP[p.cat] && CAT_MAP[p.cat].color) || "#22654b";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "row" + (p.id === activeId ? " is-active" : "");
        btn.dataset.id = String(p.id);
        const sub = `${p.approx ? "参考位置 · " : ""}${p.area} · ${p.facts && p.facts[0] ? p.facts[0] : p.cat}`;
        btn.innerHTML = `
          <span class="badge${p.approx ? " approx" : ""}" style="--c:${color}">${p.id}</span>
          <span class="row-body">
            <b>${esc(p.name)}</b>
            <small>${esc(sub)}</small>
          </span>
        `;
        btn.addEventListener("click", () => focusPlace(p.id, { scrollList: false }));
        frag.appendChild(btn);
      });
      $list.innerHTML = "";
      $list.appendChild(frag);
    }

    // Render map markers
    if (!map || !markerLayer) return;
    markerLayer.clearLayers();
    markersById.clear();

    items.forEach((p) => {
      const color = (CAT_MAP[p.cat] && CAT_MAP[p.cat].color) || "#22654b";
      const isAct = p.id === activeId;
      const icon = window.L.divIcon({
        className: "pin-icon",
        html: `<div class="pin${p.approx ? " approx" : ""}${isAct ? " is-active" : ""}" style="--c:${color}">${p.id}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
        popupAnchor: [0, -14]
      });

      const marker = window.L.marker([p.lat, p.lng], {
        icon,
        zIndexOffset: isAct ? 1000 : 0
      });

      marker.bindTooltip(p.short || p.name, {
        direction: "top",
        offset: [0, -14]
      });
      marker.bindPopup(createPopupHtml(p), {
        maxWidth: 310,
        autoPanPadding: [24, 56]
      });

      marker.on("click", () => {
        const prev = activeId;
        activeId = p.id;
        highlightListRow(p.id, true);
        updatePinHighlight(prev, p.id);
        if (p.approx) {
          $notice.innerHTML = `<b>#${p.id} ${esc(p.name)}</b> 为片区/街巷参考定位，建议点 <a href="${amapSearchUrl(p)}" target="_blank" rel="noopener">高德搜店</a> 精准导航。`;
        } else {
          $notice.innerHTML = "";
        }
      });

      marker.addTo(markerLayer);
      markersById.set(p.id, marker);
    });

    if (hasFilter && items.length > 0) {
      setQuickHighlight("");
      if (items.length === 1) {
        map.setView([items[0].lat, items[0].lng], items[0].area === "宏村村内" ? 16 : 13, { animate: true });
      } else {
        const bounds = window.L.latLngBounds(items.map((p) => [p.lat, p.lng]));
        map.fitBounds(bounds, { padding: [46, 46], maxZoom: 16 });
      }
    }
  }

  function renderRoutes() {
    if (!map || !routeLayer) return;
    routeLayer.clearLayers();
    if (!routesVisible) return;

    DATA.routes.forEach((r) => {
      // White halo casing (matches reference street polyline style)
      window.L.polyline(r.points, {
        color: "#ffffff",
        weight: r.dashed ? 6 : 8,
        opacity: 0.9,
        dashArray: r.dashed ? "8 8" : null,
        interactive: false
      }).addTo(routeLayer);

      const line = window.L.polyline(r.points, {
        color: r.color,
        weight: r.dashed ? 3.5 : 5,
        opacity: 0.88,
        dashArray: r.dashed ? "8 8" : null
      }).addTo(routeLayer);

      line.bindTooltip(r.name, { sticky: true });
    });
  }

  function initMap() {
    if (!window.L) {
      $fallback.hidden = false;
      $fallback.textContent = "地图组件加载失败，请刷新页面或检查网络；左侧完整列表与攻略仍可正常浏览。";
      return;
    }

    $fallback.hidden = true;
    map = window.L.map("map", {
      center: [30.0020, 117.9897],
      zoom: 16,
      minZoom: 10,
      maxZoom: 18,
      zoomControl: false,
      fadeAnimation: false
    });

    window.L.tileLayer(
      "https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}",
      {
        subdomains: "1234",
        maxZoom: 18,
        maxNativeZoom: 18,
        attribution: "底图 © 高德地图"
      }
    ).addTo(map);

    window.L.control.zoom({ position: "bottomright" }).addTo(map);
    window.L.control.scale({ position: "bottomleft", imperial: false }).addTo(map);

    routeLayer = window.L.layerGroup().addTo(map);
    markerLayer = window.L.layerGroup().addTo(map);

    renderRoutes();
    render();
  }

  function openGuide() {
    $guideBackdrop.classList.add("is-open");
    $guideDrawer.classList.add("is-open");
    $guideDrawer.setAttribute("aria-hidden", "false");
  }

  function closeGuide() {
    $guideBackdrop.classList.remove("is-open");
    $guideDrawer.classList.remove("is-open");
    $guideDrawer.setAttribute("aria-hidden", "true");
  }

  function wireGuideDrawer() {
    $guideBtn.addEventListener("click", openGuide);
    $guideClose.addEventListener("click", closeGuide);
    $guideBackdrop.addEventListener("click", closeGuide);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeGuide();
    });

    document.querySelectorAll(".guide-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const key = tab.dataset.tab;
        document.querySelectorAll(".guide-tab").forEach((t) => {
          t.classList.toggle("is-active", t.dataset.tab === key);
        });
        document.querySelectorAll(".guide-panel").forEach((p) => {
          p.classList.toggle("is-active", p.dataset.panel === key);
        });
      });
    });

    // Hydrate color dots on interactive jump chips inside the guide
    document.querySelectorAll(".jump-chip[data-jump]").forEach((chip) => {
      const id = Number(chip.dataset.jump);
      const p = DATA.places.find((x) => x.id === id);
      if (p) {
        const color = (CAT_MAP[p.cat] && CAT_MAP[p.cat].color) || "#22654b";
        const num = chip.querySelector(".jump-num");
        if (num) num.style.setProperty("--c", color);
      }
      chip.addEventListener("click", () => {
        closeGuide();
        focusPlace(id, { ensureVisible: true, scrollList: true });
      });
    });
  }

  // Wire controls
  populateFilters();
  buildQuickButtons();
  wireGuideDrawer();

  $query.addEventListener("input", render);
  $cat.addEventListener("change", render);
  $area.addEventListener("change", render);

  $reset.addEventListener("click", () => {
    $query.value = "";
    $cat.value = "";
    $area.value = "";
    $notice.innerHTML = "";
    render();
    applyPreset("hongcun", true);
  });

  $routeToggle.addEventListener("click", () => {
    routesVisible = !routesVisible;
    $routeToggle.classList.toggle("is-off", !routesVisible);
    $routeToggle.setAttribute("aria-pressed", String(routesVisible));
    renderRoutes();
  });

  // Render list immediately even before Leaflet finishes loading
  render();

  // Sequential multi-CDN Leaflet loader (China-friendly first, global fallback)
  const LEAFLET_CDNS = [
    {
      css: "https://cdn.bootcdn.net/ajax/libs/leaflet/1.9.4/leaflet.min.css",
      js: "https://cdn.bootcdn.net/ajax/libs/leaflet/1.9.4/leaflet.min.js"
    },
    {
      css: "https://s4.zstatic.net/ajax/libs/leaflet/1.9.4/leaflet.min.css",
      js: "https://s4.zstatic.net/ajax/libs/leaflet/1.9.4/leaflet.min.js"
    },
    {
      css: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
      js: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"
    },
    {
      css: "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css",
      js: "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"
    }
  ];

  let leafletLoaded = false;

  function loadLeaflet(index) {
    if (leafletLoaded) return;
    if (window.L) {
      leafletLoaded = true;
      initMap();
      return;
    }
    if (index >= LEAFLET_CDNS.length) {
      initMap();
      return;
    }
    const cdn = LEAFLET_CDNS[index];
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = cdn.css;
    document.head.appendChild(link);

    const script = document.createElement("script");
    script.src = cdn.js;
    script.async = true;

    let settled = false;
    const failOver = () => {
      if (settled || leafletLoaded) return;
      settled = true;
      clearTimeout(timer);
      link.remove();
      script.remove();
      loadLeaflet(index + 1);
    };

    const timer = setTimeout(failOver, 4500);

    script.onload = () => {
      if (settled || leafletLoaded) return;
      settled = true;
      clearTimeout(timer);
      if (window.L) {
        leafletLoaded = true;
        initMap();
      } else {
        link.remove();
        script.remove();
        loadLeaflet(index + 1);
      }
    };
    script.onerror = failOver;
    document.head.appendChild(script);
  }

  loadLeaflet(0);
})();
