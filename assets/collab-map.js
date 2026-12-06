/**
 * Editorial Collaboration Network Map — Dr. Odei Barreñada
 * Interactive D3/TopoJSON vector map featuring:
 *   - 50m Natural Earth coastlines with subtle country choropleth shading
 *   - World, North America & Europe projections + button/drag zoom & pan (without trapping page scroll)
 *   - Live filtering by Research Topic (and by Researcher when multiple profiles exist)
 *   - Floating hover tooltips (hubs & countries) + click-to-pin paper inspector
 */
(function () {
  const WIDTH = 960;
  const HEIGHT = 460;

  // ISO 3166-1 numeric (world-atlas feature.id) -> ISO 3166-1 alpha-2 (OpenAlex country_code)
  const NUM_TO_ISO2 = {
    "004":"AF","008":"AL","012":"DZ","020":"AD","024":"AO","032":"AR","036":"AU","040":"AT","031":"AZ",
    "044":"BS","048":"BH","050":"BD","051":"AM","052":"BB","056":"BE","064":"BT","068":"BO","070":"BA",
    "072":"BW","076":"BR","084":"BZ","090":"SB","096":"BN","100":"BG","104":"MM","108":"BI","112":"BY",
    "116":"KH","120":"CM","124":"CA","132":"CV","140":"CF","144":"LK","148":"TD","152":"CL","156":"CN",
    "158":"TW","170":"CO","174":"KM","178":"CG","180":"CD","188":"CR","191":"HR","192":"CU","196":"CY",
    "203":"CZ","204":"BJ","208":"DK","214":"DO","218":"EC","222":"SV","226":"GQ","231":"ET","232":"ER",
    "233":"EE","242":"FJ","246":"FI","250":"FR","262":"DJ","266":"GA","268":"GE","270":"GM","275":"PS",
    "276":"DE","288":"GH","300":"GR","304":"GL","320":"GT","324":"GN","328":"GY","332":"HT","340":"HN",
    "344":"HK","348":"HU","352":"IS","356":"IN","360":"ID","364":"IR","368":"IQ","372":"IE","376":"IL",
    "380":"IT","384":"CI","388":"JM","392":"JP","398":"KZ","400":"JO","404":"KE","408":"KP","410":"KR",
    "414":"KW","417":"KG","418":"LA","422":"LB","426":"LS","428":"LV","430":"LR","434":"LY","440":"LT",
    "442":"LU","450":"MG","454":"MW","458":"MY","462":"MV","466":"ML","470":"MT","478":"MR","480":"MU",
    "484":"MX","496":"MN","498":"MD","499":"ME","504":"MA","508":"MZ","512":"OM","516":"NA","524":"NP",
    "528":"NL","540":"NC","554":"NZ","558":"NI","562":"NE","566":"NG","578":"NO","586":"PK","591":"PA",
    "598":"PG","600":"PY","604":"PE","608":"PH","616":"PL","620":"PT","626":"TL","630":"PR","634":"QA",
    "642":"RO","643":"RU","646":"RW","682":"SA","686":"SN","688":"RS","694":"SL","702":"SG","703":"SK",
    "704":"VN","705":"SI","706":"SO","710":"ZA","716":"ZW","724":"ES","728":"SS","729":"SD","740":"SR",
    "748":"SZ","752":"SE","756":"CH","760":"SY","762":"TJ","764":"TH","768":"TG","780":"TT","784":"AE",
    "788":"TN","792":"TR","795":"TM","800":"UG","804":"UA","807":"MK","818":"EG","826":"GB","834":"TZ",
    "840":"US","854":"BF","858":"UY","860":"UZ","862":"VE","887":"YE","894":"ZM","-99":"XK"
  };

  function padIsoNum(id) {
    const s = String(id ?? "");
    return /^\d+$/.test(s) ? s.padStart(3, "0") : s;
  }

  function buildArcPath(x1, y1, x2, y2, viewMode) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return `M${x1},${y1} L${x2},${y2}`;

    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const curvature =
      viewMode === "world" ? Math.min(dist * 0.22, 68) : Math.min(dist * 0.24, 42);

    let nx = -dy / dist;
    let ny = dx / dist;
    if (ny > 0.15) {
      nx = -nx;
      ny = -ny;
    }

    const cx = mx + nx * curvature;
    const cy = my + ny * curvature;
    return `M${x1.toFixed(1)},${y1.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getChoroplethTiers(countryCounts, homeIso2) {
    const vals = Object.entries(countryCounts || {})
      .filter(([cc, c]) => cc !== homeIso2 && c > 0)
      .map(([, c]) => c);
    const maxVal = vals.length > 0 ? Math.max(...vals) : 1;
    if (maxVal >= 20) {
      return { mid: 5, high: 20, labels: ["1–4", "5–19", "20+"] };
    }
    if (maxVal >= 6) {
      return { mid: 3, high: 6, labels: ["1–2", "3–5", "6+"] };
    }
    return { mid: 2, high: 4, labels: ["1", "2–3", "4+"] };
  }

  function choroplethFill(iso2, count, homeIso2, tiers) {
    if (iso2 === homeIso2) return "#EBE0D9";
    if (!count || count <= 0) return "#E6EDE7";
    if (count >= tiers.high) return "#69A485";
    if (count >= tiers.mid) return "#A4CEB6";
    return "#D5E8DC";
  }

  function initCollabMap() {
    const container = document.getElementById("collab-map-canvas");
    if (!container) return;

    const worldAtlas = window.__WORLD_ATLAS_50M__ || window.__WORLD_ATLAS_110M__;
    const data = window.__COLLAB_DATA__;

    if (!window.d3 || !window.topojson || !worldAtlas || !data || !Array.isArray(data.partners)) {
      container.innerHTML =
        '<div class="collab-map-fallback">Collaboration network data is currently unavailable.</div>';
      return;
    }

    const d3 = window.d3;
    const topojson = window.topojson;

    const allCountries = topojson.feature(worldAtlas, worldAtlas.objects.countries);
    const landFeatures = {
      type: "FeatureCollection",
      features: allCountries.features.filter((f) => padIsoNum(f.id) !== "010"),
    };
    const bordersMesh = topojson.mesh(
      worldAtlas,
      worldAtlas.objects.countries,
      (a, b) => a !== b && padIsoNum(a.id) !== "010" && padIsoNum(b.id) !== "010"
    );

    const origin = data.origin || {
      name: "Magee-Womens Research Institute · University of Pittsburgh",
      short_name: "Pittsburgh",
      city: "Pittsburgh",
      country: "United States",
      country_code: "US",
      lat: 40.4406,
      lon: -79.9959,
    };
    const homeIso2 = (origin.country_code || "US").toUpperCase();
    const originShortLabel = origin.short_name || origin.city || origin.name;
    const allPartners = data.partners;

    let currentView = "world";
    let filterType = "all"; // "all" | "topic" | "member"
    let filterValue = "";
    let pinnedId = null;
    let hoveredId = null;
    let currentZoomK = 1;
    let currentTiers = getChoroplethTiers(data.country_papers || {}, homeIso2);

    const svg = d3
      .select(container)
      .html("")
      .append("svg")
      .attr("viewBox", `0 0 ${WIDTH} ${HEIGHT}`)
      .attr("class", "collab-map-svg")
      .attr("role", "img")
      .attr(
        "aria-label",
        `Collaboration map showing research connections from ${originShortLabel} to ${data.total_institutions} partner institutions in ${data.total_countries} countries across ${data.total_continents || 4} continents`
      );

    svg
      .append("rect")
      .attr("x", 0)
      .attr("y", 0)
      .attr("width", WIDTH)
      .attr("height", HEIGHT)
      .attr("fill", "#F1F5F2");

    const zoomRoot = svg.append("g").attr("class", "map-zoom-root");
    const mapLayer = zoomRoot.append("g").attr("class", "map-base-layer");
    const arcsLayer = zoomRoot.append("g").attr("class", "map-arcs-layer");
    const nodesLayer = zoomRoot.append("g").attr("class", "map-nodes-layer");
    const labelsLayer = zoomRoot.append("g").attr("class", "map-labels-layer");

    const frameEl = container.closest(".collab-map-frame");
    const tooltipEl = document.getElementById("collab-tooltip");
    const detailEl = document.getElementById("collab-detail");
    const quickChipsEl = document.getElementById("collab-quick-chips");
    const filterSelectEl = document.getElementById("collab-filter-select");
    const filterSummaryEl = document.getElementById("collab-filter-summary");

    // Populate filter dropdown automatically from synced topics (and members if >1)
    if (filterSelectEl) {
      const topics = Array.isArray(data.available_topics) ? data.available_topics : [];
      const members = Array.isArray(data.available_members) ? data.available_members : [];
      let html = '<option value="all::">All collaborations</option>';
      if (topics.length > 0) {
        html += '<optgroup label="By Research Topic">';
        for (const t of topics) {
          html += `<option value="topic::${escapeHtml(t)}">${escapeHtml(t)}</option>`;
        }
        html += "</optgroup>";
      }
      if (members.length > 1) {
        html += '<optgroup label="By Researcher">';
        for (const m of members) {
          html += `<option value="member::${escapeHtml(m)}">${escapeHtml(m)}</option>`;
        }
        html += "</optgroup>";
      }
      filterSelectEl.innerHTML = html;
    }

    // D3 zoom & pan (wheel intentionally disabled so normal page scrolling never gets trapped)
    const zoom = d3
      .zoom()
      .scaleExtent([1, 8])
      .translateExtent([
        [0, 0],
        [WIDTH, HEIGHT],
      ])
      .filter((event) => {
        if (event.type === "wheel") return false;
        return !event.ctrlKey && !event.button;
      })
      .on("zoom", (event) => {
        const t = event.transform;
        currentZoomK = t.k;
        zoomRoot.attr("transform", t.toString());
        applyZoomScaling(t.k);
      });

    svg.call(zoom);

    function applyZoomScaling(k) {
      const inv = 1 / Math.pow(k, 0.72);
      const borderInv = 1 / Math.pow(k, 0.85);
      mapLayer.selectAll("path.map-graticule").attr("stroke-width", 0.5 * borderInv);
      mapLayer.selectAll("path.map-country").attr("stroke-width", 0.45 * borderInv);
      mapLayer.selectAll("path.map-borders").attr("stroke-width", 0.55 * borderInv);
      labelsLayer.selectAll("text.map-label").style("font-size", `${(9.5 * inv).toFixed(2)}px`);
      labelsLayer.selectAll("text.map-label-origin").style("font-size", `${(10 * inv).toFixed(2)}px`);
      nodesLayer.selectAll("circle.origin-ring").attr("r", 8.5 * inv).attr("stroke-width", 1.2 * inv);
      nodesLayer.selectAll("circle.origin-dot").attr("r", 4.6 * inv).attr("stroke-width", 1.4 * inv);
      updateHighlight();
    }

    function showTooltip(event, htmlContent) {
      if (!tooltipEl || !frameEl) return;
      const rect = frameEl.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      tooltipEl.innerHTML = htmlContent;
      tooltipEl.classList.remove("d-none");

      const tw = tooltipEl.offsetWidth || 200;
      const th = tooltipEl.offsetHeight || 48;
      let left = x + 14;
      let top = y - th - 12;
      if (left + tw > rect.width - 10) left = x - tw - 14;
      if (left < 8) left = 8;
      if (top < 8) top = y + 16;
      tooltipEl.style.left = `${Math.round(left)}px`;
      tooltipEl.style.top = `${Math.round(top)}px`;
    }

    function hideTooltip() {
      if (tooltipEl) tooltipEl.classList.add("d-none");
    }

    function getActiveCountryCounts() {
      if (filterType === "topic" && data.country_papers_by_topic?.[filterValue]) {
        return data.country_papers_by_topic[filterValue];
      }
      if (filterType === "member" && data.country_papers_by_member?.[filterValue]) {
        return data.country_papers_by_member[filterValue];
      }
      return data.country_papers || {};
    }

    function getActivePartners() {
      return allPartners
        .map((p) => {
          let count = p.papers;
          if (filterType === "topic") count = (p.by_topic && p.by_topic[filterValue]) || 0;
          else if (filterType === "member") count = (p.by_member && p.by_member[filterValue]) || 0;
          return { ...p, activePapers: count };
        })
        .filter((p) => p.activePapers > 0)
        .sort((a, b) => b.activePapers - a.activePapers);
    }

    let activePartners = getActivePartners();
    let radiusScale = d3.scaleSqrt().domain([1, 10]).range([3.2, 7.2]);
    let strokeScale = d3.scaleLog().domain([1, 11]).range([0.95, 2.25]);
    let opacityScale = d3.scaleLog().domain([1, 11]).range([0.26, 0.62]);

    function getProjection(viewMode) {
      if (viewMode === "europe") {
        const europeBounds = {
          type: "MultiPoint",
          coordinates: [
            [-10.5, 36.0],
            [27.5, 58.0],
          ],
        };
        return d3
          .geoAzimuthalEqualArea()
          .rotate([-8.5, -47.5, 0])
          .fitExtent(
            [
              [22, 16],
              [WIDTH - 22, HEIGHT - 16],
            ],
            europeBounds
          );
      }

      if (viewMode === "north-america") {
        const naBounds = {
          type: "MultiPoint",
          coordinates: [
            [-125.0, 26.0],
            [-68.0, 51.0],
          ],
        };
        return d3
          .geoAlbers()
          .rotate([96, 0])
          .center([0, 39])
          .parallels([30, 48])
          .fitExtent(
            [
              [26, 18],
              [WIDTH - 26, HEIGHT - 18],
            ],
            naBounds
          );
      }

      return d3
        .geoNaturalEarth1()
        .fitExtent(
          [
            [12, 12],
            [WIDTH - 12, HEIGHT - 12],
          ],
          landFeatures
        );
    }

    function isInsideViewport(pt, pad = 6) {
      return (
        Array.isArray(pt) &&
        Number.isFinite(pt[0]) &&
        Number.isFinite(pt[1]) &&
        pt[0] >= pad &&
        pt[0] <= WIDTH - pad &&
        pt[1] >= pad &&
        pt[1] <= HEIGHT - pad
      );
    }

    function renderDetail(partner) {
      if (!detailEl) return;
      if (!partner) {
        const [l1, l2, l3] = currentTiers.labels;
        detailEl.innerHTML = `
          <div class="collab-detail-empty">
            <span>Hover any country or hub to inspect; click a hub to pin partner institutions and joint papers.</span>
            <span class="collab-legend">
              <span class="legend-item"><span class="legend-dot legend-dot-origin"></span>${escapeHtml(originShortLabel)}</span>
              <span class="legend-item"><span class="legend-dot legend-dot-partner"></span>Hub</span>
              <span class="legend-scale" aria-label="Country collaboration intensity">
                <span class="legend-swatch" style="background:#D5E8DC"></span>${escapeHtml(l1)}
                <span class="legend-swatch" style="background:#A4CEB6"></span>${escapeHtml(l2)}
                <span class="legend-swatch" style="background:#69A485"></span>${escapeHtml(l3)} papers
              </span>
            </span>
          </div>
        `;
        return;
      }

      const otherInsts = (partner.institutions || [])
        .slice(1)
        .map((i) => `${escapeHtml(i.name)} (${i.papers})`)
        .join(" · ");

      let papers = partner.recent_papers || [];
      if (filterType === "topic") {
        const filtered = papers.filter((p) => (p.topics || []).includes(filterValue));
        if (filtered.length > 0) papers = filtered;
      } else if (filterType === "member") {
        const filtered = papers.filter((p) => (p.members || []).includes(filterValue));
        if (filtered.length > 0) papers = filtered;
      }

      const paperItems = papers
        .slice(0, 4)
        .map((p) => {
          const titleHtml = p.url
            ? `<a href="${escapeHtml(p.url)}" target="_blank" rel="noopener">${escapeHtml(p.title)}</a>`
            : escapeHtml(p.title);
          return `<li><span class="collab-paper-year">${escapeHtml(p.year)}</span> ${titleHtml}</li>`;
        })
        .join("");

      const count = partner.activePapers ?? partner.papers;
      const paperWord = count === 1 ? "joint publication" : "joint publications";
      const scopeSuffix = filterType === "all" ? "" : ` in ${filterValue}`;
      const locationStr = [partner.city, partner.country].filter(Boolean).join(", ");

      detailEl.innerHTML = `
        <div class="collab-detail-card">
          <div class="collab-detail-head">
            <div>
              <div class="collab-detail-title">${escapeHtml(partner.name)}</div>
              <div class="collab-detail-loc">${escapeHtml(locationStr)}</div>
              ${otherInsts ? `<div class="collab-detail-also">Also in ${escapeHtml(partner.city)}: ${otherInsts}</div>` : ""}
            </div>
            <div class="collab-detail-right">
              <span class="collab-detail-count">${count} ${paperWord}${escapeHtml(scopeSuffix)}</span>
              ${pinnedId === partner.id ? '<button type="button" class="collab-unpin-btn" id="collab-clear-pin">Reset</button>' : ""}
            </div>
          </div>
          ${paperItems ? `<ul class="collab-detail-papers">${paperItems}</ul>` : ""}
        </div>
      `;

      const clearBtn = document.getElementById("collab-clear-pin");
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          pinnedId = null;
          hoveredId = null;
          updateHighlight();
        });
      }
    }

    function updateHighlight() {
      const activeId = hoveredId || pinnedId;
      const inv = 1 / Math.pow(currentZoomK, 0.72);

      arcsLayer.selectAll("path.collab-arc").each(function (d) {
        const isActive = activeId && d.id === activeId;
        const sel = d3.select(this);
        if (!activeId) {
          sel
            .attr("stroke-opacity", opacityScale(d.activePapers + 1))
            .attr("stroke-width", strokeScale(d.activePapers + 1) * inv)
            .classed("is-highlighted", false);
        } else if (isActive) {
          sel
            .attr("stroke-opacity", 0.95)
            .attr("stroke-width", Math.max(strokeScale(d.activePapers + 1) + 0.9, 2.3) * inv)
            .classed("is-highlighted", true)
            .raise();
        } else {
          sel
            .attr("stroke-opacity", 0.08)
            .attr("stroke-width", Math.max(strokeScale(d.activePapers + 1) * 0.85, 0.7) * inv)
            .classed("is-highlighted", false);
        }
      });

      nodesLayer.selectAll("circle.collab-node").each(function (d) {
        const isActive = activeId && d.id === activeId;
        const sel = d3.select(this);
        const baseR = radiusScale(d.activePapers) * inv;
        sel.attr("stroke-width", 1.1 * inv);
        if (!activeId) {
          sel.attr("fill-opacity", 0.86).attr("r", baseR).classed("is-active", false);
        } else if (isActive) {
          sel
            .attr("fill-opacity", 1)
            .attr("r", baseR + 2 * inv)
            .classed("is-active", true)
            .raise();
        } else {
          sel.attr("fill-opacity", 0.28).attr("r", baseR).classed("is-active", false);
        }
      });

      if (quickChipsEl) {
        quickChipsEl.querySelectorAll("[data-hub-id]").forEach((btn) => {
          btn.classList.toggle("is-active", btn.getAttribute("data-hub-id") === activeId);
        });
      }

      const activePartner = activeId ? activePartners.find((p) => p.id === activeId) : null;
      renderDetail(activePartner || null);
    }

    function updateQuickChips() {
      if (!quickChipsEl) return;
      const topHubs = activePartners.slice(0, 8);
      quickChipsEl.innerHTML = topHubs
        .map(
          (p) =>
            `<button type="button" class="collab-quick-chip" data-hub-id="${escapeHtml(p.id)}">${escapeHtml(p.city)} <span class="collab-quick-count">${p.activePapers}</span></button>`
        )
        .join("");

      quickChipsEl.querySelectorAll("[data-hub-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-hub-id");
          pinnedId = pinnedId === id ? null : id;
          hoveredId = null;
          updateHighlight();
        });
      });
    }

    function renderMap(viewMode, resetZoom = true) {
      currentView = viewMode;
      activePartners = getActivePartners();
      const countryCounts = getActiveCountryCounts();
      currentTiers = getChoroplethTiers(countryCounts, homeIso2);

      if (pinnedId && !activePartners.some((p) => p.id === pinnedId)) {
        pinnedId = null;
      }

      const maxPapers = d3.max(activePartners, (d) => d.activePapers) || 1;
      radiusScale = d3.scaleSqrt().domain([1, Math.max(maxPapers, 2)]).range([3.2, 7.2]);
      strokeScale = d3.scaleLog().domain([1, Math.max(maxPapers, 2) + 1]).range([0.95, 2.25]);
      opacityScale = d3.scaleLog().domain([1, Math.max(maxPapers, 2) + 1]).range([0.26, 0.62]);

      if (filterSummaryEl) {
        if (filterType === "all") {
          filterSummaryEl.classList.add("d-none");
          filterSummaryEl.textContent = "";
        } else {
          const activeCountryTotal = Object.keys(countryCounts).length;
          filterSummaryEl.textContent = `${filterValue}: ${activePartners.length} mapped hubs across ${activeCountryTotal} ${activeCountryTotal === 1 ? "country" : "countries"}`;
          filterSummaryEl.classList.remove("d-none");
        }
      }

      if (resetZoom) {
        currentZoomK = 1;
        svg.call(zoom.transform, d3.zoomIdentity);
      }

      const projection = getProjection(viewMode);
      const pathGen = d3.geoPath(projection);

      mapLayer.selectAll("*").remove();
      arcsLayer.selectAll("*").remove();
      nodesLayer.selectAll("*").remove();
      labelsLayer.selectAll("*").remove();

      // Subtle cartographic graticule
      const graticule = d3.geoGraticule().step(viewMode === "world" ? [30, 30] : [10, 5]);
      mapLayer
        .append("path")
        .datum(graticule())
        .attr("class", "map-graticule")
        .attr("d", pathGen)
        .attr("fill", "none")
        .attr("stroke", "#DFE8E1")
        .attr("stroke-width", 0.5);

      // Individual countries with restrained choropleth tinting
      mapLayer
        .selectAll("path.map-country")
        .data(landFeatures.features)
        .enter()
        .append("path")
        .attr("class", (f) => {
          const iso2 = NUM_TO_ISO2[padIsoNum(f.id)] || "";
          const c = countryCounts[iso2] || 0;
          return c > 0 || iso2 === homeIso2 ? "map-country map-country-active" : "map-country";
        })
        .attr("d", pathGen)
        .attr("fill", (f) => {
          const iso2 = NUM_TO_ISO2[padIsoNum(f.id)] || "";
          return choroplethFill(iso2, countryCounts[iso2] || 0, homeIso2, currentTiers);
        })
        .attr("stroke", "#C7D3C9")
        .attr("stroke-width", 0.45)
        .on("mousemove", (event, f) => {
          if (hoveredId) return;
          const iso2 = NUM_TO_ISO2[padIsoNum(f.id)] || "";
          const c = countryCounts[iso2] || 0;
          if (!c && iso2 !== homeIso2) {
            hideTooltip();
            return;
          }
          const cname = (f.properties && f.properties.name) || iso2;
          const label =
            iso2 === homeIso2
              ? `<strong>${escapeHtml(cname)}</strong><div class="tt-sub">Current home base (${escapeHtml(originShortLabel)})${c ? ` · ${c} ${c === 1 ? "paper" : "papers"} with external US partners` : ""}</div>`
              : `<strong>${escapeHtml(cname)}</strong><div class="tt-sub">${c} ${c === 1 ? "joint publication" : "joint publications"}${filterType !== "all" ? ` (${escapeHtml(filterValue)})` : ""}</div>`;
          showTooltip(event, label);
        })
        .on("mouseleave", () => {
          if (!hoveredId) hideTooltip();
        });

      // Clean interior country borders
      mapLayer
        .append("path")
        .datum(bordersMesh)
        .attr("class", "map-borders")
        .attr("d", pathGen)
        .attr("fill", "none")
        .attr("stroke", "#C0CEC2")
        .attr("stroke-width", 0.55)
        .attr("pointer-events", "none");

      const originPt = projection([origin.lon, origin.lat]);
      const originVisible = isInsideViewport(originPt, 0);

      const visiblePartners = activePartners
        .map((p) => ({ ...p, pt: projection([p.lon, p.lat]) }))
        .filter((p) => isInsideViewport(p.pt, 10));

      const byAsc = [...visiblePartners].sort((a, b) => a.activePapers - b.activePapers);

      // Draw arcs from Pittsburgh whenever Pittsburgh is inside the active projection (World / North America);
      // in Europe view, connect European hubs softly to Madrid (doctoral base) if present or omit off-screen arcs
      if (originVisible) {
        arcsLayer
          .selectAll("path.collab-arc")
          .data(byAsc, (d) => d.id)
          .enter()
          .append("path")
          .attr("class", "collab-arc")
          .attr("d", (d) => buildArcPath(originPt[0], originPt[1], d.pt[0], d.pt[1], viewMode))
          .attr("fill", "none")
          .attr("stroke", "#1B5E43")
          .attr("stroke-linecap", "round")
          .attr("stroke-width", (d) => strokeScale(d.activePapers + 1))
          .attr("stroke-opacity", (d) => opacityScale(d.activePapers + 1));
      } else if (viewMode === "europe") {
        // In Europe zoom, subtly link European hubs to Madrid (CIB-CSIC) when Madrid is visible
        const madridHub = visiblePartners.find((p) => p.country_code === "ES" && /madrid/i.test(p.city));
        if (madridHub) {
          arcsLayer
            .selectAll("path.collab-arc")
            .data(byAsc.filter((d) => d.id !== madridHub.id), (d) => d.id)
            .enter()
            .append("path")
            .attr("class", "collab-arc")
            .attr("d", (d) => buildArcPath(madridHub.pt[0], madridHub.pt[1], d.pt[0], d.pt[1], viewMode))
            .attr("fill", "none")
            .attr("stroke", "#1B5E43")
            .attr("stroke-linecap", "round")
            .attr("stroke-width", (d) => strokeScale(d.activePapers + 1))
            .attr("stroke-opacity", (d) => opacityScale(d.activePapers + 1));
        }
      }

      nodesLayer
        .selectAll("circle.collab-node")
        .data(byAsc, (d) => d.id)
        .enter()
        .append("circle")
        .attr("class", "collab-node")
        .attr("cx", (d) => d.pt[0])
        .attr("cy", (d) => d.pt[1])
        .attr("r", (d) => radiusScale(d.activePapers))
        .attr("fill", "#1B5E43")
        .attr("fill-opacity", 0.86)
        .attr("stroke", "#F6F8F6")
        .attr("stroke-width", 1.1)
        .attr("tabindex", "0")
        .attr("role", "button")
        .attr("aria-label", (d) => `${d.name}, ${d.city}, ${d.activePapers} joint publications`)
        .on("mouseenter", (event, d) => {
          hoveredId = d.id;
          updateHighlight();
          const loc = [d.city, d.country].filter(Boolean).join(", ");
          const pw = d.activePapers === 1 ? "joint paper" : "joint papers";
          showTooltip(
            event,
            `<strong>${escapeHtml(d.name)}</strong><div class="tt-sub">${escapeHtml(loc)} · ${d.activePapers} ${pw}</div>`
          );
        })
        .on("mousemove", (event, d) => {
          const loc = [d.city, d.country].filter(Boolean).join(", ");
          const pw = d.activePapers === 1 ? "joint paper" : "joint papers";
          showTooltip(
            event,
            `<strong>${escapeHtml(d.name)}</strong><div class="tt-sub">${escapeHtml(loc)} · ${d.activePapers} ${pw}</div>`
          );
        })
        .on("mouseleave", () => {
          hoveredId = null;
          hideTooltip();
          updateHighlight();
        })
        .on("click", (_e, d) => {
          pinnedId = pinnedId === d.id ? null : d.id;
          hoveredId = null;
          hideTooltip();
          updateHighlight();
        })
        .on("keydown", (e, d) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            pinnedId = pinnedId === d.id ? null : d.id;
            updateHighlight();
          }
        });

      // Origin hub marker (Pittsburgh)
      if (originVisible) {
        nodesLayer
          .append("circle")
          .attr("class", "origin-ring")
          .attr("cx", originPt[0])
          .attr("cy", originPt[1])
          .attr("r", 8.5)
          .attr("fill", "none")
          .attr("stroke", "#A44A2D")
          .attr("stroke-width", 1.2)
          .attr("stroke-opacity", 0.55)
          .attr("pointer-events", "none");

        nodesLayer
          .append("circle")
          .attr("class", "origin-dot")
          .attr("cx", originPt[0])
          .attr("cy", originPt[1])
          .attr("r", 4.6)
          .attr("fill", "#A44A2D")
          .attr("stroke", "#F6F8F6")
          .attr("stroke-width", 1.4)
          .attr("pointer-events", "none");
      }

      // Collision-free cartographic labels
      const placedBoxes = [];
      const padX = viewMode === "world" ? 11 : 8;
      const padY = viewMode === "world" ? 6 : 5;

      function canPlaceLabel(x, y, text) {
        const w = text.length * 5.7 + 8;
        const h = 13;
        const box = {
          x1: x - padX,
          y1: y - h - padY,
          x2: x + w + padX,
          y2: y + padY,
        };
        if (x < 8 || x + w > WIDTH - 8 || y - h < 8 || y > HEIGHT - 8) return false;
        for (const b of placedBoxes) {
          if (box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1) return false;
        }
        placedBoxes.push(box);
        return true;
      }

      function addLabel(pt, text, isOrigin) {
        const offsets = isOrigin
          ? [
              [10, -10],
              [-66, -8],
              [10, 12],
            ]
          : [
              [8, 3],
              [8, -7],
              [-text.length * 5.7 - 9, 3],
              [-text.length * 2.8, -10],
              [-text.length * 2.8, 16],
            ];

        for (const [ox, oy] of offsets) {
          const lx = pt[0] + ox;
          const ly = pt[1] + oy;
          if (canPlaceLabel(lx, ly, text)) {
            labelsLayer
              .append("text")
              .attr("x", lx)
              .attr("y", ly)
              .attr("class", isOrigin ? "map-label map-label-origin" : "map-label")
              .text(text);
            return true;
          }
        }
        return false;
      }

      if (originVisible) {
        addLabel(originPt, originShortLabel, true);
      }

      const byDesc = [...visiblePartners].sort((a, b) => b.activePapers - a.activePapers);
      const maxLabels = viewMode === "world" ? 15 : 16;
      let labelCount = 0;
      for (const p of byDesc) {
        if (labelCount >= maxLabels) break;
        const label = p.city === "Rondebosch" ? "Cape Town" : p.city || p.name;
        if (addLabel(p.pt, label, false)) {
          labelCount++;
        }
      }

      updateQuickChips();
      updateHighlight();
    }

    // Bind view toggle buttons (World / North America / Europe)
    document.querySelectorAll("[data-map-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.getAttribute("data-map-view") || "world";
        if (view === currentView) return;
        document.querySelectorAll("[data-map-view]").forEach((b) => {
          const active = b.getAttribute("data-map-view") === view;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-pressed", active ? "true" : "false");
        });
        renderMap(view, true);
      });
    });

    // Bind Topic filter selector
    if (filterSelectEl) {
      filterSelectEl.addEventListener("change", () => {
        const raw = filterSelectEl.value || "all::";
        const idx = raw.indexOf("::");
        filterType = idx > -1 ? raw.slice(0, idx) : "all";
        filterValue = idx > -1 ? raw.slice(idx + 2) : "";
        hoveredId = null;
        hideTooltip();
        renderMap(currentView, false);
      });
    }

    // Bind Zoom controls (+ / - / Reset)
    const zoomInBtn = document.getElementById("map-zoom-in");
    const zoomOutBtn = document.getElementById("map-zoom-out");
    const zoomResetBtn = document.getElementById("map-zoom-reset");

    if (zoomInBtn) {
      zoomInBtn.addEventListener("click", () => {
        svg.transition().duration(240).call(zoom.scaleBy, 1.55);
      });
    }
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener("click", () => {
        svg.transition().duration(240).call(zoom.scaleBy, 1 / 1.55);
      });
    }
    if (zoomResetBtn) {
      zoomResetBtn.addEventListener("click", () => {
        svg.transition().duration(260).call(zoom.transform, d3.zoomIdentity);
      });
    }

    renderMap("world", true);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCollabMap);
  } else {
    initCollabMap();
  }
})();
