// The Frog Theater — Main Controller (7 Acts + Act VII Penny Toy + Shop-Ready Cloakroom)
(function () {
  const CONTENT = window.FROG_CONTENT;
  const ASSETS = window.FROG_ASSETS;
  const SHOP = window.FROG_SHOP || { items: [] };

  const audio = new window.FrogAudioEngine();
  const canvas = document.getElementById("stage-canvas");
  const engine = new window.FrogWebGLEngine(canvas, ASSETS, CONTENT, (err) => {
    console.warn("WebGL2 note:", err);
  });

  // UI elements
  const body = document.body;
  const doorsGrid = document.getElementById("doors-grid");
  const pennyDoorSlot = document.getElementById("penny-door-slot");
  const encoreDoorSlot = document.getElementById("encore-door-slot");
  const foyerProgress = document.getElementById("foyer-progress");
  const cloakroomGrid = document.getElementById("cloakroom-grid");
  const shopTabs = Array.from(document.querySelectorAll(".shop-tab"));
  const doorTransition = document.getElementById("door-transition");

  const btnFoyer = document.getElementById("btn-foyer");
  const actCrumb = document.getElementById("act-crumb");
  const btnMatinee = document.getElementById("btn-matinee");
  const btnMatineeBar = document.getElementById("btn-matinee-bar");
  const matineeBarLabel = document.getElementById("matinee-bar-label");
  const matineeProgress = document.getElementById("matinee-progress");
  const matineeProgressFill = document.getElementById("matinee-progress-fill");
  const btnStoryToggle = document.getElementById("btn-story-toggle");
  const btnMute = document.getElementById("btn-mute");
  const muteLabel = document.getElementById("mute-label");

  const storyPanel = document.getElementById("story-panel");
  const storyActNum = document.getElementById("story-act-num");
  const storyTitle = document.getElementById("story-title");
  const storyBody = document.getElementById("story-body");
  const btnPrevAct = document.getElementById("btn-prev-act");
  const btnNextAct = document.getElementById("btn-next-act");
  const stageHintPill = document.getElementById("stage-hint-pill");

  const lanternHandle = document.getElementById("lantern-handle");
  const moonButtons = Array.from(document.querySelectorAll(".moon-hotspot"));
  const breathGuide = document.getElementById("breath-guide");
  const breathRingBtn = document.getElementById("breath-ring-btn");
  const breathOrb = document.getElementById("breath-orb");
  const breathLabel = document.getElementById("breath-label");

  // Act VII: The Penny UI
  const pennyCoin = document.getElementById("penny-coin");
  const pennyTarget = document.getElementById("penny-target");
  const pennyStatusBubble = document.getElementById("penny-status-bubble");
  const pennyReceipt = document.getElementById("penny-receipt");
  const receiptDateEl = document.getElementById("receipt-date");
  const receiptNumEl = document.getElementById("receipt-num");
  const receiptFoldBtn = document.getElementById("receipt-fold-btn");

  // Lightbox
  const gearModal = document.getElementById("gear-modal");
  const gearModalImgWrap = document.getElementById("gear-modal-img-wrap");
  const gearModalImg = document.getElementById("gear-modal-img");
  const gearModalFrameToggle = document.getElementById("gear-modal-frame-toggle");
  const gearModalAct = document.getElementById("gear-modal-act");
  const gearModalName = document.getElementById("gear-modal-name");
  const gearModalMat = document.getElementById("gear-modal-mat");
  const gearModalNote = document.getElementById("gear-modal-note");
  const gearModalActions = document.getElementById("gear-modal-actions");
  const gearModalVisitAct = document.getElementById("gear-modal-visit-act");
  const gearModalPrev = document.getElementById("gear-modal-prev");
  const gearModalNext = document.getElementById("gear-modal-next");
  const gearModalClose = document.getElementById("gear-modal-close");
  const liveAnnouncer = document.getElementById("live-announcer");

  // State
  const STORAGE_KEY = "frog-theater-state-v2";
  let mode = "foyer";
  let currentAct = -1;
  let storyOpen = window.innerWidth >= 980;
  const visitedActs = new Set();
  let totalBoatsLaunched = 0;
  let encoreUnlocked = false;
  let isHoldingStage = false;
  let isDraggingLantern = false;
  let lastLanternNoteStep = -1;
  let lastBreathPhase = "";
  let birdsTapCount = 0;
  let hillNoteTimer = 0;
  let activeShopFilter = "all";
  let activeShopItems = [];
  let modalItemIdx = -1;
  let modalFramed = true;

  // Seated Matinee state
  let matineeActive = false;
  let matineePaused = false;
  let matineeTimers = [];
  let matineeStepIdx = 0;
  let matineeActStartMs = 0;
  let matineeActDurMs = 13500;
  let matineeLanternAnim = null;

  // Act VII Penny Toy state
  let isDraggingPenny = false;
  let pennyBusy = false;
  let receiptCount = 0;
  let pennyTimers = [];
  let reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (Array.isArray(d.visited)) d.visited.forEach((n) => visitedActs.add(Number(n)));
      if (typeof d.boats === "number") totalBoatsLaunched = d.boats;
      if (d.encoreUnlocked) encoreUnlocked = true;
    } catch (_) {}
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        visited: Array.from(visitedActs),
        boats: totalBoatsLaunched,
        encoreUnlocked
      }));
    } catch (_) {}
  }

  function checkEncoreUnlock(forceUnlock = false) {
    const mainVisited = [0, 1, 2, 3, 4, 5, 6].filter((i) => visitedActs.has(i)).length;
    const shouldUnlock = forceUnlock || mainVisited >= 7 || totalBoatsLaunched >= 3;
    const newlyUnlocked = shouldUnlock && !encoreUnlocked;
    if (shouldUnlock) encoreUnlocked = true;
    saveProgress();
    renderEncoreSlot();
    updateFoyerProgressText();
    if (newlyUnlocked) {
      announce("A hidden eighth room, After Closing, has unlocked in the Foyer.");
    }
  }

  function updateFoyerProgressText() {
    if (!foyerProgress) return;
    const mainVisited = [0, 1, 2, 3, 4, 5, 6].filter((i) => visitedActs.has(i)).length;
    if (encoreUnlocked) {
      foyerProgress.textContent = "All doors illuminated · After Closing awaits at the end of the hall";
    } else if (mainVisited > 0) {
      foyerProgress.textContent = `${mainVisited} of 7 rooms visited · Sound begins on tap · Keyboard & touch ready`;
    } else {
      foyerProgress.textContent = "Sound begins on your first tap · Keyboard & touch ready";
    }
  }

  function announce(msg) { if (liveAnnouncer) liveAnnouncer.textContent = msg; }
  function unlockAudio() { audio.ensureContext(); }

  function clearPennyTimers() {
    pennyTimers.forEach((t) => clearTimeout(t));
    pennyTimers = [];
  }

  function clearMatineeTimers() {
    matineeTimers.forEach((t) => clearTimeout(t));
    matineeTimers = [];
    matineeLanternAnim = null;
  }

  // ==================== BUILD FOYER (6 ARCHED DOORS + SMALL 7TH DOOR + HIDDEN ENCORE) ====================
  function makeDoorButton(act, idx, extraClass = "") {
    const btn = document.createElement("button");
    btn.className = `door-card ${extraClass} ${visitedActs.has(idx) ? "visited" : ""}`.trim();
    btn.type = "button";
    btn.dataset.act = String(idx);
    const labelPrefix = act.isEncore ? "EPILOGUE" : `ACT ${act.roman}`;
    btn.setAttribute("aria-label", `${labelPrefix}: ${act.title}. ${act.subtitle}`);
    btn.innerHTML = `
      <img class="door-painting" src="${ASSETS.paintings[idx]}" alt="" loading="eager" />
      <div class="door-scrim"></div>
      <div class="door-arch-frame"></div>
      <div class="door-knob" aria-hidden="true"></div>
      <div class="door-label">
        <span class="door-roman">${labelPrefix}</span>
        <span class="door-name">${act.title}</span>
        <span class="door-cue">${act.subtitle}</span>
      </div>
    `;
    btn.addEventListener("click", () => {
      unlockAudio();
      stopMatinee(true);
      openAct(idx, true);
    });
    return btn;
  }

  function renderEncoreSlot() {
    if (!encoreDoorSlot) return;
    encoreDoorSlot.innerHTML = "";
    const encoreAct = CONTENT.acts[7];
    if (!encoreAct) return;
    if (encoreUnlocked) {
      encoreDoorSlot.appendChild(makeDoorButton(encoreAct, 7, "door-encore"));
    } else {
      const mainVisited = [0, 1, 2, 3, 4, 5, 6].filter((i) => visitedActs.has(i)).length;
      const lock = document.createElement("div");
      lock.className = "encore-locked";
      lock.innerHTML = `<span class="encore-keyhole-icon" aria-hidden="true">⚷</span><span>After Closing — unlocks after all 7 rooms (${mainVisited}/7) or 3 paper boats</span>`;
      encoreDoorSlot.appendChild(lock);
    }
  }

  function buildFoyer() {
    doorsGrid.innerHTML = "";
    pennyDoorSlot.innerHTML = "";
    CONTENT.acts.forEach((act, idx) => {
      if (act.isEncore) return;
      if (act.isSmallDoor) {
        pennyDoorSlot.appendChild(makeDoorButton(act, idx, "door-penny"));
      } else {
        doorsGrid.appendChild(makeDoorButton(act, idx));
      }
    });
    renderEncoreSlot();
    updateFoyerProgressText();
  }

  // ==================== BUILD SHOP-READY CLOAKROOM FROM shop.json ====================
  function formatKindLabel(kind) {
    if (kind === "art-print") return "Art Print";
    if (kind === "digital-edition") return "Digital Edition";
    return "Garment";
  }

  function buildCtaHtml(item) {
    const buy = (item.buyUrl || "").trim();
    const mint = (item.mintUrl || "").trim();
    const parts = [];
    if (buy) {
      parts.push(`<a class="gear-cta-link" href="${buy}" target="_blank" rel="noopener noreferrer">Buy ↗</a>`);
    }
    if (mint) {
      parts.push(`<a class="gear-cta-link" href="${mint}" target="_blank" rel="noopener noreferrer">Collect ↗</a>`);
    }
    if (!parts.length) {
      parts.push(`<span class="gear-cta-soon">Soon</span>`);
    }
    return parts.join(" ");
  }

  function formatPrice(item) {
    const p = (item.price === null || item.price === undefined) ? "" : String(item.price).trim();
    if (!p) return "";
    const cur = (item.currency || SHOP.currencyDefault || "").trim();
    return cur ? `${p} ${cur}` : p;
  }

  function resolveActIdxFromItem(item) {
    if (typeof item.paintIdx === "number" && item.paintIdx >= 0 && item.paintIdx < 7) return item.paintIdx;
    const m = String(item.act || "").match(/Act\s+(VII|VI|V|IV|III|II|I)\b/i);
    const map = { I: 0, II: 1, III: 2, IV: 3, V: 4, VI: 5, VII: 6 };
    return m ? (map[m[1].toUpperCase()] ?? -1) : -1;
  }

  function buildCloakroom(filter = "all") {
    activeShopFilter = filter;
    cloakroomGrid.innerHTML = "";
    activeShopItems = (SHOP.items || []).filter((it) => filter === "all" || it.kind === filter);
    activeShopItems.forEach((item, idx) => {
      const card = document.createElement("article");
      card.className = `gear-card kind-${item.kind || "garment"}`;
      const imgSrc = item.dataUri || "";
      const priceText = formatPrice(item);
      card.innerHTML = `
        <button class="gear-photo-btn" type="button" aria-label="Inspect ${item.name}">
          <img class="gear-photo" src="${imgSrc}" alt="${item.name}" loading="lazy" />
        </button>
        <div class="gear-info">
          <div class="gear-top-row">
            <span class="gear-act">${item.act}</span>
            <span class="gear-kind-pill">${formatKindLabel(item.kind)}</span>
          </div>
          <h3 class="gear-name">${item.name}</h3>
          <p class="gear-material">${item.material}</p>
          <p class="gear-note">${item.blurb}</p>
          <div class="gear-action-row">
            <span class="gear-price">${priceText}</span>
            <div>${buildCtaHtml(item)}</div>
          </div>
        </div>
      `;
      card.querySelector(".gear-photo-btn").addEventListener("click", () => {
        unlockAudio();
        const actScale = CONTENT.acts[idx % 7].scale;
        audio.playScaleNote(actScale, 2, 0.34, ((idx % 3) - 1) * 0.25, 24);
        openGearModalByIndex(idx);
      });
      cloakroomGrid.appendChild(card);
    });
  }

  shopTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      unlockAudio();
      shopTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      buildCloakroom(tab.dataset.kind || "all");
      audio.playScaleNote(CONTENT.acts[4].scale, 2, 0.22, 0, 18);
    });
  });

  function applyModalFrameStyle(item) {
    gearModalImgWrap.classList.remove("framed-print", "framed-digital");
    if (item.kind === "art-print") {
      gearModalFrameToggle.style.display = "inline-block";
      gearModalFrameToggle.textContent = modalFramed ? "Full bleed" : "Framed view";
      if (modalFramed) gearModalImgWrap.classList.add("framed-print");
      gearModalImg.style.objectFit = "contain";
    } else if (item.kind === "digital-edition") {
      gearModalFrameToggle.style.display = "none";
      gearModalImgWrap.classList.add("framed-digital");
      gearModalImg.style.objectFit = "contain";
    } else {
      gearModalFrameToggle.style.display = "none";
      gearModalImg.style.objectFit = "cover";
    }
  }

  function openGearModalByIndex(idx) {
    if (!activeShopItems.length) return;
    modalItemIdx = ((idx % activeShopItems.length) + activeShopItems.length) % activeShopItems.length;
    const item = activeShopItems[modalItemIdx];
    modalFramed = true;
    gearModalImg.src = item.dataUri || "";
    gearModalImg.alt = item.name;
    applyModalFrameStyle(item);
    const kindLbl = formatKindLabel(item.kind);
    gearModalAct.textContent = String(item.act || "").toLowerCase().includes(kindLbl.toLowerCase())
      ? item.act
      : `${item.act} · ${kindLbl}`;
    gearModalName.textContent = item.name;
    gearModalMat.textContent = item.material;
    gearModalNote.textContent = item.blurb;
    const priceText = formatPrice(item);
    gearModalActions.innerHTML = `${priceText ? `<span class="gear-price" style="margin-right:10px">${priceText}</span>` : ""}${buildCtaHtml(item)}`;

    const targetActIdx = resolveActIdxFromItem(item);
    if (targetActIdx >= 0) {
      gearModalVisitAct.style.display = "inline-flex";
      gearModalVisitAct.dataset.actIdx = String(targetActIdx);
    } else {
      gearModalVisitAct.style.display = "none";
    }

    gearModal.classList.add("open");
    gearModal.setAttribute("aria-hidden", "false");
    gearModalClose.focus();
  }

  function closeGearModal() {
    gearModal.classList.remove("open");
    gearModal.setAttribute("aria-hidden", "true");
  }

  gearModalFrameToggle.addEventListener("click", () => {
    if (modalItemIdx < 0 || !activeShopItems[modalItemIdx]) return;
    modalFramed = !modalFramed;
    applyModalFrameStyle(activeShopItems[modalItemIdx]);
  });
  gearModalPrev.addEventListener("click", () => openGearModalByIndex(modalItemIdx - 1));
  gearModalNext.addEventListener("click", () => openGearModalByIndex(modalItemIdx + 1));
  gearModalVisitAct.addEventListener("click", () => {
    const idx = Number(gearModalVisitAct.dataset.actIdx);
    closeGearModal();
    if (!Number.isNaN(idx) && idx >= 0) openAct(idx, true);
  });
  gearModalClose.addEventListener("click", closeGearModal);
  gearModal.addEventListener("click", (e) => { if (e.target === gearModal) closeGearModal(); });

  // ==================== NAVIGATION & TRANSITIONS ====================
  function hidePennyOverlays() {
    clearPennyTimers();
    pennyBusy = false;
    isDraggingPenny = false;
    pennyCoin.style.display = "none";
    pennyTarget.style.display = "none";
    pennyTarget.classList.remove("near");
    pennyStatusBubble.classList.remove("show");
    pennyReceipt.classList.remove("show", "folding");
  }

  function setMode(nextMode) {
    mode = nextMode;
    body.classList.remove("mode-foyer", "mode-act", "mode-cloakroom");
    body.classList.add("mode-" + nextMode);

    btnFoyer.style.display = nextMode === "foyer" ? "none" : "inline-flex";
    actCrumb.classList.toggle("is-visible", nextMode === "act");
    btnStoryToggle.style.display = nextMode === "act" ? "inline-flex" : "none";

    if (nextMode !== "act") {
      audio.stopSungBowl(1.8);
      isHoldingStage = false;
      isDraggingLantern = false;
      hidePennyOverlays();
      engine.setRiverListening(false);
      engine.setHillHolding(false);
      audio.setBed("foyer");
    }
  }

  function openAct(idx, withDoorAnim = true) {
    const act = CONTENT.acts[idx];
    if (!act) return;

    visitedActs.add(idx);
    const doorCard = document.querySelector(`.door-card[data-act="${idx}"]`);
    if (doorCard) doorCard.classList.add("visited");
    checkEncoreUnlock();

    audio.stopSungBowl(1.4);
    hidePennyOverlays();
    audio.playDoorTransition(act.scale, idx === 6);
    audio.setBed(act.bedType);

    const applyAct = () => {
      currentAct = idx;
      setMode("act");
      storyOpen = window.innerWidth >= 980;
      syncStoryUI();

      storyActNum.textContent = act.isEncore ? "Epilogue · Encore" : `Act ${act.roman} of VII`;
      storyTitle.textContent = act.title;
      storyBody.innerHTML = act.story.map((p) => `<p>${p}</p>`).join("");
      storyBody.scrollTop = 0;

      actCrumb.innerHTML = act.isEncore
        ? `Epilogue · <strong>${act.title}</strong>`
        : `Act ${act.roman} · <strong>${act.title}</strong>`;
      stageHintPill.textContent = window.innerWidth < 820 ? act.mobileHint : act.keyHint;
      stageHintPill.classList.remove("engaged");

      btnPrevAct.textContent = idx === 0 ? "← Foyer" : `← Act ${CONTENT.acts[idx - 1].roman}`;
      if (idx === 6 && !encoreUnlocked) {
        btnNextAct.textContent = "The Cloakroom →";
        btnNextAct.classList.add("primary");
      } else if (idx === 6 && encoreUnlocked) {
        btnNextAct.textContent = "After Closing →";
        btnNextAct.classList.add("primary");
      } else if (idx >= CONTENT.acts.length - 1) {
        btnNextAct.textContent = "The Cloakroom →";
        btnNextAct.classList.add("primary");
      } else {
        btnNextAct.textContent = `Act ${CONTENT.acts[idx + 1].roman} →`;
        btnNextAct.classList.remove("primary");
      }

      lanternHandle.style.display = idx === 1 ? "block" : "none";
      moonButtons.forEach((b, mIdx) => {
        b.style.display = idx === 4 ? "flex" : "none";
        if (idx === 4 && act.moons && act.moons[mIdx]) {
          b.setAttribute("aria-label", `${act.moons[mIdx].name}, press ${act.moons[mIdx].key} to strike singing bowl`);
        }
      });
      breathGuide.style.display = idx === 5 ? "flex" : "none";

      if (idx === 6) {
        pennyCoin.style.display = "flex";
        pennyCoin.style.opacity = "1";
        pennyTarget.style.display = "block";
      }

      engine.setStoryOpen(storyOpen);
      engine.setAct(idx, true);
      updateStageHotspots();
      announce(`${act.isEncore ? "Epilogue" : "Act " + act.roman}: ${act.title}. ${act.subtitle}`);
    };

    if (withDoorAnim && !reducedMotion) {
      doorTransition.classList.remove("active");
      void doorTransition.offsetWidth;
      doorTransition.classList.add("active");
      setTimeout(applyAct, 340);
      setTimeout(() => doorTransition.classList.remove("active"), 1020);
    } else {
      applyAct();
    }
  }

  function openFoyer() {
    unlockAudio();
    stopMatinee(true);
    currentAct = -1;
    engine.actIndex = -1;
    setMode("foyer");
    renderEncoreSlot();
    updateFoyerProgressText();
    announce("Returned to The Frog Theater Foyer");
  }

  function openCloakroom() {
    unlockAudio();
    stopMatinee(true);
    currentAct = -1;
    engine.actIndex = -1;
    setMode("cloakroom");
    audio.playScaleNote(CONTENT.acts[5].scale, 3, 0.34, 0, 28);
    announce("Entered The Cloakroom");
  }

  // ==================== SEATED MATINEE AUTOPLAY MODE ====================
  const MATINEE_DURS = [13500, 14000, 12500, 13500, 13000, 14500, 15500, 12500];

  function updateMatineeUI() {
    if (!btnMatineeBar) return;
    btnMatineeBar.style.display = matineeActive ? "inline-flex" : "none";
    btnMatineeBar.classList.toggle("paused", matineePaused);
    matineeBarLabel.textContent = matineePaused ? "Matinee · Resume" : "Matinee · Pause";
    if (matineeProgress) matineeProgress.classList.toggle("active", matineeActive);
  }

  function stopMatinee(silent = false) {
    if (!matineeActive) return;
    matineeActive = false;
    matineePaused = false;
    clearMatineeTimers();
    engine.setRiverListening(false);
    engine.setHillHolding(false);
    if (matineeProgressFill) matineeProgressFill.style.width = "0%";
    updateMatineeUI();
    if (!silent) announce("Seated Matinee stopped");
  }

  function pauseMatineeQuietly() {
    if (!matineeActive || matineePaused) return;
    matineePaused = true;
    clearMatineeTimers();
    updateMatineeUI();
    announce("Seated Matinee paused for your touch");
  }

  function runMatineeStep(stepIdx) {
    if (!matineeActive || matineePaused) return;
    clearMatineeTimers();

    if (stepIdx >= CONTENT.acts.length) {
      stopMatinee(true);
      openCloakroom();
      return;
    }

    matineeStepIdx = stepIdx;
    matineeActStartMs = performance.now();
    matineeActDurMs = MATINEE_DURS[stepIdx] || 13500;
    if (stepIdx === 7) checkEncoreUnlock(true);

    openAct(stepIdx, true);

    const schedule = (ms, fn) => {
      matineeTimers.push(setTimeout(() => {
        if (!matineeActive || matineePaused || currentAct !== stepIdx) return;
        fn();
      }, ms));
    };

    // Choreograph each room's signature gesture gently during the Seated Matinee
    if (stepIdx === 0) {
      schedule(1800, () => {
        engine.setRiverListening(true, 0.66, 0.77);
        engine.dropRiverRipple(0.66, 0.77, 0.34);
        audio.playScaleNote(CONTENT.acts[0].scale, 0, 0.36, 0, 34);
        audio.startSungBowl(CONTENT.acts[0].sungFreq, 0.16);
        stageHintPill.textContent = "Matinee · Listening to the river…";
        stageHintPill.classList.add("engaged");
      });
      schedule(5800, () => {
        engine.dropRiverRipple(0.56, 0.80, 0.30);
        audio.playScaleNote(CONTENT.acts[0].scale, 3, 0.30, -0.2, 32);
      });
      schedule(10600, () => {
        engine.setRiverListening(false);
        audio.stopSungBowl(2.8);
      });
    } else if (stepIdx === 1) {
      schedule(2000, () => {
        matineeLanternAnim = { startMs: performance.now(), durMs: 5200, fromU: 0.46, toU: 0.78, fromV: 0.59, toV: 0.67 };
      });
    } else if (stepIdx === 2) {
      [1800, 4400, 7200].forEach((ms, k) => {
        schedule(ms, () => {
          engine.releaseBirds(11);
          audio.playScaleNote(CONTENT.acts[2].scale, (k * 2) % CONTENT.acts[2].scale.length, 0.38, (k - 1) * 0.3, 30);
          stageHintPill.textContent = "Matinee · The songs take wing…";
          stageHintPill.classList.add("engaged");
        });
      });
    } else if (stepIdx === 3) {
      schedule(1600, () => {
        engine.setHillHolding(true);
        audio.playScaleNote(CONTENT.acts[3].scale, 2, 0.34, 0, 34);
        audio.startSungBowl(CONTENT.acts[3].sungFreq, 0.17);
        stageHintPill.textContent = "Matinee · Breathing with the hill…";
        stageHintPill.classList.add("engaged");
      });
      schedule(6400, () => audio.playScaleNote(CONTENT.acts[3].scale, 4, 0.26, 0.2, 30));
      schedule(10800, () => {
        engine.setHillHolding(false);
        audio.stopSungBowl(2.6);
      });
    } else if (stepIdx === 4) {
      [1500, 3200, 4900, 6600, 8300].forEach((ms, mIdx) => {
        schedule(ms, () => strikeMoonByIndex(mIdx));
      });
    } else if (stepIdx === 5) {
      schedule(1400, () => {
        if (!engine.breathActive) engine.toggleBreathGuide();
        stageHintPill.textContent = "Matinee · Five breaths a minute…";
      });
    } else if (stepIdx === 6) {
      schedule(2100, () => deliverPennyToFerryman());
    } else if (stepIdx === 7) {
      [2200, 5600, 8800].forEach((ms, k) => {
        schedule(ms, () => {
          const u = 0.32 + k * 0.22;
          const v = 0.72 + (k % 2) * 0.10;
          engine.launchPaperBoat(u, v);
          audio.playEncoreChord(CONTENT.acts[7].scale, k * 2, (u - 0.5) * 1.1);
          stageHintPill.textContent = "Matinee · Paper lanterns drifting at dawn…";
          stageHintPill.classList.add("engaged");
        });
      });
    }

    matineeTimers.push(setTimeout(() => {
      if (matineeActive && !matineePaused) runMatineeStep(stepIdx + 1);
    }, matineeActDurMs));
  }

  function startMatinee(fromAct = 0) {
    unlockAudio();
    matineeActive = true;
    matineePaused = false;
    updateMatineeUI();
    announce("Starting Seated Matinee across all rooms");
    runMatineeStep(fromAct);
  }

  function toggleMatineePause() {
    if (!matineeActive) return;
    if (matineePaused) {
      matineePaused = false;
      updateMatineeUI();
      announce("Resuming Seated Matinee");
      runMatineeStep(Math.min(CONTENT.acts.length - 1, Math.max(0, currentAct + 1)));
    } else {
      pauseMatineeQuietly();
    }
  }

  function syncStoryUI() {
    storyPanel.classList.toggle("collapsed", !storyOpen);
    btnStoryToggle.setAttribute("aria-pressed", String(storyOpen));
    engine.setStoryOpen(storyOpen);
  }

  // ==================== ACT VII: PENNY -> 402 -> RECEIPT -> FOLDED PAPER BOAT ====================
  function deliverPennyToFerryman() {
    if (pennyBusy || currentAct !== 6) return;
    pennyBusy = true;
    isDraggingPenny = false;

    const act = CONTENT.acts[6];
    const hand = act.ferrymanHand;
    engine.pennyPos.u = hand.u;
    engine.pennyPos.v = hand.v;
    pennyTarget.classList.remove("near");
    updateStageHotspots();

    // 1. Ferryman answers with old web status 402 Payment Required and a price (thirty cents)
    const handPx = engine.paintUVToClient(hand.u, hand.v - 0.08);
    pennyStatusBubble.style.left = `${handPx.x}px`;
    pennyStatusBubble.style.top = `${handPx.y}px`;
    pennyStatusBubble.classList.add("show");
    audio.pluckThumbPiano(act.scale[0], 0.48, 0.05);
    stageHintPill.textContent = "402 Payment Required — Passage is thirty cents";
    stageHintPill.classList.add("engaged");
    announce("402 Payment Required. Passage is thirty cents.");

    // 2. Then he takes the penny anyway: small copper bell sounds + paper receipt handed back!
    pennyTimers.push(setTimeout(() => {
      if (currentAct !== 6) return;
      pennyStatusBubble.classList.remove("show");
      engine.pennyVisible = 0.0;
      pennyCoin.style.opacity = "0";
      pennyCoin.style.pointerEvents = "none";
      audio.ringCopperBell(0.08);
      audio.playPennyPhrase(act.scale, receiptCount % 3);

      receiptCount++;
      const now = new Date();
      const dateStr = now.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
      receiptDateEl.textContent = dateStr;
      receiptNumEl.textContent = `No. ${String(receiptCount).padStart(3, "0")}`;

      pennyReceipt.classList.remove("folding");
      pennyReceipt.classList.add("show");
      stageHintPill.textContent = "One cent, received with thanks";
      announce(`Receipt number ${receiptCount}: one cent, received with thanks.`);

      // Auto-fold into a lit paper boat after a comfortable reading pause (or user can tap Fold sooner!)
      pennyTimers.push(setTimeout(() => {
        if (currentAct === 6 && pennyReceipt.classList.contains("show") && !pennyReceipt.classList.contains("folding")) {
          foldReceiptIntoBoat();
        }
      }, 5200));
    }, 1550));
  }

  function foldReceiptIntoBoat() {
    if (currentAct !== 6 || pennyReceipt.classList.contains("folding")) return;
    clearPennyTimers();
    pennyReceipt.classList.add("folding");
    audio.pluckThumbPiano(CONTENT.acts[6].scale[4], 0.45, -0.1);
    setTimeout(() => audio.pluckThumbPiano(CONTENT.acts[6].scale[5], 0.42, 0.12), 210);

    pennyTimers.push(setTimeout(() => {
      if (currentAct !== 6) return;
      pennyReceipt.classList.remove("show", "folding");
      engine.launchPaperBoat();
      totalBoatsLaunched++;
      const wasUnlocked = encoreUnlocked;
      checkEncoreUnlock();
      if (!wasUnlocked && encoreUnlocked && currentAct === 6) {
        btnNextAct.textContent = "After Closing →";
      }
      const count = engine.paperBoats.length;
      stageHintPill.textContent = (!wasUnlocked && encoreUnlocked)
        ? `${count} paper boats adrift · After Closing has unlocked`
        : (count === 1
          ? "One paper boat light drifting on the river"
          : `${count} paper boat lights drifting on the river`);
      announce(`Paper boat launched. ${count} light${count === 1 ? "" : "s"} on the river.`);

      // Return a fresh glowing penny to the frog's hand so another boat can be sent
      pennyTimers.push(setTimeout(() => {
        if (currentAct !== 6) return;
        const orig = CONTENT.acts[6].pennyOrigin;
        engine.pennyPos.u = orig.u;
        engine.pennyPos.v = orig.v;
        engine.pennyVisible = 1.0;
        pennyCoin.style.opacity = "1";
        pennyCoin.style.pointerEvents = "auto";
        pennyBusy = false;
        updateStageHotspots();
      }, 650));
    }, 680));
  }

  receiptFoldBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    unlockAudio();
    foldReceiptIntoBoat();
  });

  // ==================== POSITION DYNAMIC HOTSPOTS ====================
  function updateStageHotspots() {
    if (mode !== "act") return;
    if (currentAct === 1) {
      const pt = engine.paintUVToClient(engine.lantern.u, engine.lantern.v);
      lanternHandle.style.left = `${pt.x}px`;
      lanternHandle.style.top = `${pt.y}px`;
      const liveLabel = engine.doorMorph > 0.62 ? "Shadow: Frog" : (engine.doorMorph < 0.28 ? "Shadow: Wolf" : "Shadow turning…");
      if (isDraggingLantern || Math.abs(engine.lantern.u - 0.553) > 0.04) {
        stageHintPill.textContent = liveLabel;
        stageHintPill.classList.toggle("engaged", engine.doorMorph > 0.55);
      }
    } else if (currentAct === 4) {
      const moons = CONTENT.acts[4].moons;
      for (let i = 0; i < 5; i++) {
        const pt = engine.paintUVToClient(moons[i].u, moons[i].v);
        moonButtons[i].style.left = `${pt.x}px`;
        moonButtons[i].style.top = `${pt.y}px`;
      }
    } else if (currentAct === 5) {
      const sc = 0.68 + engine.breathVal * 1.15;
      breathOrb.style.transform = `scale(${sc.toFixed(3)})`;
      breathOrb.style.opacity = String((0.45 + engine.breathVal * 0.5).toFixed(2));
      const phase = engine.breathActive ? engine.getBreathPhaseLabel() : "Paused · Tap to resume";
      if (phase !== lastBreathPhase) {
        breathLabel.textContent = phase;
        if (engine.breathActive && audio.initialized && !audio.muted) {
          const scale = CONTENT.acts[5].scale;
          if (phase === "Breathe in") {
            audio.stopSungBowl(3.2);
            audio.playScaleNote(scale, 0, 0.28, -0.15, 36);
          } else if (phase === "Breathe out") {
            audio.playScaleNote(scale, 3, 0.24, 0.15, 34);
            audio.startSungBowl(CONTENT.acts[5].sungFreq, 0.15);
          } else if (phase === "Rest") {
            audio.stopSungBowl(3.0);
          }
        }
        lastBreathPhase = phase;
      }
    } else if (currentAct === 6) {
      const act = CONTENT.acts[6];
      const coinPt = engine.paintUVToClient(engine.pennyPos.u, engine.pennyPos.v);
      pennyCoin.style.left = `${coinPt.x}px`;
      pennyCoin.style.top = `${coinPt.y}px`;
      const handPt = engine.paintUVToClient(act.ferrymanHand.u, act.ferrymanHand.v);
      pennyTarget.style.left = `${handPt.x}px`;
      pennyTarget.style.top = `${handPt.y}px`;
    }
  }

  // ==================== STAGE INTERACTIONS ====================
  function triggerActDown(clientX, clientY) {
    if (mode !== "act") return;
    unlockAudio();
    const act = CONTENT.acts[currentAct];
    const uv = engine.clientToPaintUV(clientX, clientY);
    const pan = Math.max(-0.65, Math.min(0.65, (uv.u - 0.5) * 1.3));

    if (currentAct === 0) {
      isHoldingStage = true;
      engine.setRiverListening(true, uv.u, uv.v);
      engine.dropRiverRipple(uv.u, uv.v, 0.34);
      const noteIdx = Math.floor(Math.max(0, Math.min(0.99, uv.u)) * act.scale.length);
      audio.playScaleNote(act.scale, noteIdx, 0.44, pan, 36);
      audio.startSungBowl(act.sungFreq, 0.18);
      stageHintPill.textContent = "Listening to the river…";
      stageHintPill.classList.add("engaged");
    } else if (currentAct === 1) {
      isDraggingLantern = true;
      moveLanternTo(uv.u, uv.v);
    } else if (currentAct === 2) {
      engine.releaseBirds(10);
      birdsTapCount++;
      audio.playScaleNote(act.scale, birdsTapCount % act.scale.length, 0.46, pan * 0.7, 34);
      setTimeout(() => audio.playScaleNote(act.scale, (birdsTapCount + 2) % act.scale.length, 0.30, -pan * 0.5, 30), 110);
      stageHintPill.textContent = "The songs take wing…";
      stageHintPill.classList.add("engaged");
      setTimeout(() => {
        if (currentAct === 2) {
          stageHintPill.textContent = window.innerWidth < 820 ? act.mobileHint : act.keyHint;
          stageHintPill.classList.remove("engaged");
        }
      }, 1500);
    } else if (currentAct === 3) {
      isHoldingStage = true;
      engine.setHillHolding(true);
      audio.playScaleNote(act.scale, Math.floor(Math.random() * act.scale.length), 0.38, pan, 36);
      audio.startSungBowl(act.sungFreq, 0.19);
      stageHintPill.textContent = "Breathing with the hill…";
      stageHintPill.classList.add("engaged");
    } else if (currentAct === 4) {
      const moons = act.moons;
      let nearest = 0, bestD = 99;
      for (let i = 0; i < 5; i++) {
        const d = Math.hypot(uv.u - moons[i].u, uv.v - moons[i].v);
        if (d < bestD) { bestD = d; nearest = i; }
      }
      if (bestD < 0.16) strikeMoonByIndex(nearest);
      else audio.playScaleNote(act.scale, Math.floor(Math.max(0, Math.min(0.99, uv.u)) * act.scale.length), 0.30, pan, 32);
    } else if (currentAct === 5) {
      audio.playScaleNote(act.scale, Math.floor(Math.max(0, Math.min(0.99, uv.u)) * act.scale.length), 0.34, pan, 38);
    } else if (currentAct === 6) {
      // Soft thumb piano note on tapping dusk river water
      const noteIdx = Math.floor(Math.max(0, Math.min(0.99, uv.u)) * act.scale.length);
      audio.pluckThumbPiano(act.scale[noteIdx], 0.42, pan);
    } else if (currentAct === 7) {
      // Encore: tap the dawn pond to set a lit origami paper boat adrift & ring harmonic bowl chord
      const launchV = Math.max(0.56, Math.min(0.92, uv.v));
      engine.launchPaperBoat(uv.u, launchV);
      const noteIdx = Math.floor(Math.max(0, Math.min(0.99, uv.u)) * act.scale.length);
      audio.playEncoreChord(act.scale, noteIdx, pan);
      const count = engine.paperBoats.length;
      stageHintPill.textContent = `${count} paper lantern${count === 1 ? "" : "s"} drifting on the dawn pond`;
      stageHintPill.classList.add("engaged");
    }
  }

  function moveLanternTo(u, v) {
    engine.setLanternUV(u, v);
    const step = Math.floor(Math.max(0, Math.min(0.99, (u - 0.25) / 0.60)) * 7);
    if (step !== lastLanternNoteStep) {
      lastLanternNoteStep = step;
      audio.playScaleNote(CONTENT.acts[1].scale, step, 0.26, (u - 0.5) * 1.1, 28);
    }
  }

  function triggerActUp() {
    if (currentAct === 0 && isHoldingStage) {
      isHoldingStage = false;
      engine.setRiverListening(false);
      audio.stopSungBowl(3.6);
      const act = CONTENT.acts[0];
      stageHintPill.textContent = window.innerWidth < 820 ? act.mobileHint : act.keyHint;
      stageHintPill.classList.remove("engaged");
    } else if (currentAct === 1 && isDraggingLantern) {
      isDraggingLantern = false;
    } else if (currentAct === 3 && isHoldingStage) {
      isHoldingStage = false;
      engine.setHillHolding(false);
      audio.stopSungBowl(3.8);
      const act = CONTENT.acts[3];
      stageHintPill.textContent = window.innerWidth < 820 ? act.mobileHint : act.keyHint;
      stageHintPill.classList.remove("engaged");
    }
  }

  function strikeMoonByIndex(idx) {
    unlockAudio();
    const m = CONTENT.acts[4].moons[idx];
    if (!m) return;
    engine.strikeMoon(idx);
    audio.strikeBowl(m.freq, 0.56, (m.u - 0.5) * 1.3, 40);
    stageHintPill.textContent = `${m.name} rings…`;
    stageHintPill.classList.add("engaged");
    announce(`${m.name} struck`);
  }

  // Canvas pointer events
  canvas.addEventListener("pointerdown", (e) => {
    if (mode !== "act") return;
    pauseMatineeQuietly();
    canvas.setPointerCapture(e.pointerId);
    triggerActDown(e.clientX, e.clientY);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (mode !== "act") return;
    engine.setPointerNormalized((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    const uv = engine.clientToPaintUV(e.clientX, e.clientY);
    if (currentAct === 0 && isHoldingStage) engine.setRiverListening(true, uv.u, uv.v);
    else if (currentAct === 1 && isDraggingLantern) moveLanternTo(uv.u, uv.v);
  });

  canvas.addEventListener("pointerup", () => triggerActUp());
  canvas.addEventListener("pointercancel", () => triggerActUp());

  // Act II Lantern drag handle
  lanternHandle.addEventListener("pointerdown", (e) => {
    e.stopPropagation(); unlockAudio(); pauseMatineeQuietly(); isDraggingLantern = true;
    lanternHandle.setPointerCapture(e.pointerId);
  });
  lanternHandle.addEventListener("pointermove", (e) => {
    if (!isDraggingLantern) return;
    const uv = engine.clientToPaintUV(e.clientX, e.clientY);
    moveLanternTo(uv.u, uv.v);
  });
  lanternHandle.addEventListener("pointerup", () => { isDraggingLantern = false; });
  lanternHandle.addEventListener("pointercancel", () => { isDraggingLantern = false; });

  // Act VII Glowing Penny drag handle
  pennyCoin.addEventListener("pointerdown", (e) => {
    if (pennyBusy || currentAct !== 6) return;
    e.stopPropagation();
    unlockAudio();
    pauseMatineeQuietly();
    isDraggingPenny = true;
    pennyCoin.setPointerCapture(e.pointerId);
    audio.pluckThumbPiano(CONTENT.acts[6].scale[2], 0.35, -0.2);
  });

  pennyCoin.addEventListener("pointermove", (e) => {
    if (!isDraggingPenny || pennyBusy) return;
    const uv = engine.clientToPaintUV(e.clientX, e.clientY);
    engine.pennyPos.u = Math.max(0.15, Math.min(0.85, uv.u));
    engine.pennyPos.v = Math.max(0.25, Math.min(0.82, uv.v));
    const hand = CONTENT.acts[6].ferrymanHand;
    const dist = Math.hypot((engine.pennyPos.u - hand.u) * 1.6, engine.pennyPos.v - hand.v);
    pennyTarget.classList.toggle("near", dist < 0.14);
    updateStageHotspots();
  });

  const finishPennyDrag = () => {
    if (!isDraggingPenny) return;
    isDraggingPenny = false;
    const hand = CONTENT.acts[6].ferrymanHand;
    const dist = Math.hypot((engine.pennyPos.u - hand.u) * 1.6, engine.pennyPos.v - hand.v);
    if (dist < 0.16) {
      deliverPennyToFerryman();
    } else {
      const orig = CONTENT.acts[6].pennyOrigin;
      engine.pennyPos.u = orig.u;
      engine.pennyPos.v = orig.v;
      pennyTarget.classList.remove("near");
      updateStageHotspots();
    }
  };
  pennyCoin.addEventListener("pointerup", finishPennyDrag);
  pennyCoin.addEventListener("pointercancel", finishPennyDrag);

  pennyCoin.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") {
      e.preventDefault();
      unlockAudio();
      pauseMatineeQuietly();
      deliverPennyToFerryman();
    }
  });

  // Five Moons buttons
  moonButtons.forEach((btn, idx) => {
    btn.addEventListener("click", (e) => { e.stopPropagation(); pauseMatineeQuietly(); strikeMoonByIndex(idx); });
  });

  // Act VI Breathing ring
  breathRingBtn.addEventListener("click", (e) => {
    e.stopPropagation(); unlockAudio(); pauseMatineeQuietly();
    const active = engine.toggleBreathGuide();
    audio.playScaleNote(CONTENT.acts[5].scale, active ? 0 : 4, 0.34, 0, 32);
    if (!active) audio.stopSungBowl(2.2);
    lastBreathPhase = "";
    updateStageHotspots();
  });

  window.addEventListener("pointermove", (e) => {
    if (mode !== "act") return;
    engine.setPointerNormalized((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
  }, { passive: true });

  // Top bar & story navigation
  btnFoyer.addEventListener("click", openFoyer);
  if (btnMatinee) btnMatinee.addEventListener("click", () => startMatinee(0));
  if (btnMatineeBar) btnMatineeBar.addEventListener("click", toggleMatineePause);
  document.getElementById("btn-foyer-cloakroom").addEventListener("click", openCloakroom);
  document.getElementById("btn-cloakroom-back").addEventListener("click", openFoyer);
  btnStoryToggle.addEventListener("click", () => { unlockAudio(); storyOpen = !storyOpen; syncStoryUI(); });

  btnMute.addEventListener("click", () => {
    unlockAudio();
    const muted = audio.toggleMute();
    btnMute.setAttribute("aria-pressed", String(muted));
    muteLabel.textContent = muted ? "Muted" : "Sound";
    announce(muted ? "Sound muted" : "Sound unmuted");
  });

  btnPrevAct.addEventListener("click", () => {
    unlockAudio();
    stopMatinee(true);
    if (currentAct <= 0) openFoyer();
    else openAct(currentAct - 1, true);
  });

  btnNextAct.addEventListener("click", () => {
    unlockAudio();
    stopMatinee(true);
    if (currentAct === 6 && !encoreUnlocked) openCloakroom();
    else if (currentAct >= CONTENT.acts.length - 1) openCloakroom();
    else openAct(currentAct + 1, true);
  });

  // ==================== KEYBOARD ACCESSIBILITY ====================
  window.addEventListener("keydown", (e) => {
    if (gearModal.classList.contains("open")) {
      if (e.key === "Escape") closeGearModal();
      else if (e.key === "ArrowLeft") openGearModalByIndex(modalItemIdx - 1);
      else if (e.key === "ArrowRight") openGearModalByIndex(modalItemIdx + 1);
      return;
    }

    if (e.key === "m" || e.key === "M") {
      unlockAudio();
      const muted = audio.toggleMute();
      btnMute.setAttribute("aria-pressed", String(muted));
      muteLabel.textContent = muted ? "Muted" : "Sound";
      return;
    }

    if (mode !== "act") return;
    if (e.key === "Escape") { openFoyer(); return; }
    if (e.key === "s" || e.key === "S") { storyOpen = !storyOpen; syncStoryUI(); return; }

    if ((e.key === " " || e.key === "Enter") && document.activeElement === body) {
      e.preventDefault();
      if (e.repeat) return;
      unlockAudio();
      pauseMatineeQuietly();
      if (currentAct === 0) {
        isHoldingStage = true;
        engine.setRiverListening(true, 0.66, 0.77);
        engine.dropRiverRipple(0.66, 0.77, 0.34);
        audio.playScaleNote(CONTENT.acts[0].scale, 0, 0.42, 0, 36);
        audio.startSungBowl(CONTENT.acts[0].sungFreq, 0.18);
        stageHintPill.textContent = "Listening to the river…";
        stageHintPill.classList.add("engaged");
      } else if (currentAct === 2) {
        triggerActDown(window.innerWidth * 0.45, window.innerHeight * 0.45);
      } else if (currentAct === 3) {
        isHoldingStage = true;
        engine.setHillHolding(true);
        audio.playScaleNote(CONTENT.acts[3].scale, 2, 0.38, 0, 36);
        audio.startSungBowl(CONTENT.acts[3].sungFreq, 0.19);
        stageHintPill.textContent = "Breathing with the hill…";
        stageHintPill.classList.add("engaged");
      } else if (currentAct === 5) {
        const active = engine.toggleBreathGuide();
        audio.playScaleNote(CONTENT.acts[5].scale, active ? 0 : 4, 0.34, 0, 32);
        if (!active) audio.stopSungBowl(2.0);
        lastBreathPhase = "";
      } else if (currentAct === 6) {
        if (pennyReceipt.classList.contains("show")) foldReceiptIntoBoat();
        else deliverPennyToFerryman();
      } else if (currentAct === 7) {
        const u = 0.28 + Math.random() * 0.48;
        const v = 0.68 + Math.random() * 0.20;
        engine.launchPaperBoat(u, v);
        audio.playEncoreChord(CONTENT.acts[7].scale, engine.paperBoats.length, (u - 0.5) * 1.1);
        stageHintPill.textContent = `${engine.paperBoats.length} paper lanterns drifting on the dawn pond`;
        stageHintPill.classList.add("engaged");
      }
      return;
    }

    if (currentAct === 1 && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault(); unlockAudio(); pauseMatineeQuietly();
      moveLanternTo(engine.lanternTarget.u + (e.key === "ArrowRight" ? 0.065 : -0.065), engine.lanternTarget.v);
      return;
    }

    if (currentAct === 4 && ["1", "2", "3", "4", "5"].includes(e.key)) {
      e.preventDefault(); pauseMatineeQuietly(); strikeMoonByIndex(Number(e.key) - 1); return;
    }

    if (e.key === "[" || (e.key === "ArrowLeft" && currentAct !== 1)) {
      stopMatinee(true);
      if (currentAct > 0) openAct(currentAct - 1, true);
    } else if (e.key === "]" || (e.key === "ArrowRight" && currentAct !== 1)) {
      stopMatinee(true);
      if (currentAct === 6 && !encoreUnlocked) openCloakroom();
      else if (currentAct < CONTENT.acts.length - 1) openAct(currentAct + 1, true);
      else openCloakroom();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (mode !== "act") return;
    if (e.key === " " || e.key === "Enter") triggerActUp();
  });

  document.addEventListener("visibilitychange", () => {
    engine.paused = document.hidden;
    audio.onVisibilityChange(document.hidden);
    if (!document.hidden) engine.lastFrameTime = performance.now();
  });

  window.addEventListener("resize", () => { engine.resize(); updateStageHotspots(); });

  if (window.matchMedia) {
    window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", (ev) => {
      reducedMotion = ev.matches;
      engine.reducedMotion = ev.matches;
    });
  }

  function loop(nowMs) {
    if (!document.hidden && mode === "act") {
      if (matineeActive && !matineePaused) {
        if (matineeLanternAnim && currentAct === 1) {
          const p = Math.min(1, (nowMs - matineeLanternAnim.startMs) / matineeLanternAnim.durMs);
          const ep = 0.5 - 0.5 * Math.cos(p * Math.PI);
          const lu = matineeLanternAnim.fromU + (matineeLanternAnim.toU - matineeLanternAnim.fromU) * ep;
          const lv = matineeLanternAnim.fromV + (matineeLanternAnim.toV - matineeLanternAnim.fromV) * ep;
          moveLanternTo(lu, lv);
          if (p >= 1) matineeLanternAnim = null;
        }
        if (matineeProgressFill) {
          const actFrac = Math.min(1, Math.max(0, (nowMs - matineeActStartMs) / Math.max(1, matineeActDurMs)));
          const totalFrac = ((matineeStepIdx + actFrac) / CONTENT.acts.length) * 100;
          matineeProgressFill.style.width = `${totalFrac.toFixed(1)}%`;
        }
      }
      engine.stepAndRender(nowMs);
      updateStageHotspots();
      if (currentAct === 3 && isHoldingStage && audio.initialized && !audio.muted) {
        hillNoteTimer += 0.016;
        if (hillNoteTimer > 2.4) {
          hillNoteTimer = 0;
          const sc = CONTENT.acts[3].scale;
          audio.playScaleNote(sc, Math.floor(Math.random() * sc.length), 0.22, (Math.random() - 0.5) * 0.8, 30);
        }
      }
    }
    requestAnimationFrame(loop);
  }

  window.__FROG_THEATER__ = {
    openAct,
    openFoyer,
    openCloakroom,
    startMatinee,
    stopMatinee,
    unlockEncore: () => checkEncoreUnlock(true),
    openGearModalByIndex,
    engine,
    audio,
    setStoryOpen: (v) => { storyOpen = !!v; syncStoryUI(); },
    strikeMoon: strikeMoonByIndex,
    moveLanternTo,
    deliverPennyToFerryman,
    foldReceiptIntoBoat,
    filterShop: (kind) => buildCloakroom(kind)
  };

  loadProgress();
  buildFoyer();
  buildCloakroom("all");
  setMode("foyer");
  requestAnimationFrame(loop);
})();
