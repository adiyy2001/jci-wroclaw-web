(() => {
  "use strict";
  const root = document.documentElement;
  if (!root.classList.contains("anim")) return;
  const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const header = document.querySelector(".site-header");
  const navH = () => header ? header.offsetHeight : 0;
  const set = (el, prop, v) => el.style.setProperty(prop, typeof v === "number" ? v.toFixed(4) : v);
  const effects = [];
  const resizers = [];
  let queued = false;
  const run = () => {
    queued = false;
    const vh = window.innerHeight;
    effects.forEach((fn) => fn(vh));
  };
  const request = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  };
  const heroB = document.querySelector(".hero--b");
  if (heroB) {
    const start = () => {
      heroB.classList.add("is-loaded");
      countUp(heroB);
      setTimeout(() => heroB.classList.add("is-settled"), 1500);
    };
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(start));
    effects.push((vh) => set(heroB, "--hp", clamp(window.scrollY / (vh * 0.4))));
  }
  function countUp(scope) {
    scope.querySelectorAll("[data-count]").forEach((el) => {
      const target = Number(el.dataset.count);
      const format = (n) => Math.round(n).toLocaleString("pl-PL").replace(/\s/g, "\xA0");
      const t0 = performance.now() + 400;
      const tick = (now) => {
        const t = clamp((now - t0) / 1600);
        el.textContent = format(target * (1 - Math.pow(1 - t, 4)));
        if (t < 1) requestAnimationFrame(tick);
      };
      el.textContent = format(0);
      requestAnimationFrame(tick);
    });
  }
  const pileMQ = window.matchMedia("(min-width: 768px) and (min-height: 640px)");
  const title = document.querySelector(".areas--b [data-fill]");
  if (title) {
    const text = title.textContent.trim();
    title.setAttribute("aria-label", text.replace(/ /g, " "));
    title.textContent = "";
    text.split(/ +/).forEach((word, i, all) => {
      const wrap = document.createElement("span");
      wrap.className = "w-word";
      wrap.setAttribute("aria-hidden", "true");
      [...word].forEach((ch) => {
        const span = document.createElement("span");
        span.className = "w";
        span.textContent = ch;
        wrap.append(span);
      });
      title.append(wrap);
      if (i < all.length - 1) title.append(" ");
    });
    const spans = [...title.querySelectorAll(".w")];
    const marks = [...document.querySelectorAll(".areas-b__mark")];
    const lead = document.querySelector(".areas-b__lead");
    effects.push((vh) => {
      const r = title.getBoundingClientRect();
      const pin = title.closest(".deck-pin");
      const stuck = pin && pileMQ.matches ? parseFloat(pin.style.top) || navH() : vh * 0.3;
      const startTop = vh * 0.95;
      const endTop = Math.max(navH() + vh * 0.08, pin && pileMQ.matches ? stuck + (r.top - pin.getBoundingClientRect().top) : stuck);
      const p = clamp((startTop - r.top) / Math.max(1, startTop - endTop));
      const soft = 6;
      const fill = p * (spans.length + soft);
      spans.forEach((s, i) => set(s, "--w", clamp((fill - i) / soft)));
      const q = clamp((p - 0.65) / 0.35);
      marks.forEach((m, i) => set(m, "--m", clamp(q * 1.6 - i * 0.2)));
      if (lead) set(lead, "--lead", clamp(q * 1.4 - 0.4));
    });
  }
  const deckStage = document.querySelector(".deck-stage");
  const deckCards = [...document.querySelectorAll(".deck-card")];
  if (deckStage && deckCards.length) {
    const n = deckCards.length;
    const pin = deckStage.querySelector(".deck-pin");
    deckCards.forEach((card, i) => {
      card.style.zIndex = String(n - i);
    });
    const place = () => {
      if (!pileMQ.matches) {
        deckStage.style.removeProperty("height");
        pin.style.removeProperty("top");
        return;
      }
      const vh = window.innerHeight;
      const nav = navH();
      const pinH = pin.offsetHeight;
      const step = parseFloat(getComputedStyle(deckStage).getPropertyValue("--step")) || 280;
      const free = vh - nav - pinH;
      const top = free >= 48 ? nav + free / 2 : vh - pinH - 24;
      pin.style.top = `${Math.round(top)}px`;
      deckStage.style.height = `${Math.round(pinH + (n - 1) * step)}px`;
    };
    resizers.push(place);
    pileMQ.addEventListener("change", () => {
      place();
      request();
    });
    effects.push((vh) => {
      if (!pileMQ.matches) {
        deckCards.forEach((card) => {
          const r2 = card.getBoundingClientRect();
          const q = clamp((vh - r2.top) / (vh + r2.height));
          set(card, "--q", q);
          set(card, "--spin", `${((1 - q) * 70).toFixed(2)}deg`);
        });
        return;
      }
      const r = deckStage.getBoundingClientRect();
      const top = parseFloat(pin.style.top) || navH();
      const travel = Math.max(1, r.height - pin.offsetHeight);
      const f = clamp((top - r.top) / travel) * (n - 1);
      deckCards.forEach((card, i) => {
        set(card, "--t", i < n - 1 ? clamp(f - i) : 0);
        set(card, "--d", Math.max(0, i - f));
        const up = clamp(f - i + 1);
        set(card, "--spin", `${((1 - up) * 70).toFixed(2)}deg`);
        set(card, "--q", 0.3 + 0.4 * up);
      });
    });
  }
  const evCard = document.querySelector(".ev-card");
  if (evCard) {
    effects.push((vh) => {
      const top = evCard.parentElement.getBoundingClientRect().top;
      set(evCard, "--e", ease(clamp((vh - top) / (vh * 0.45))));
    });
  }
  const pastMedia = [...document.querySelectorAll(".ev-past .past__media")];
  if (pastMedia.length) {
    effects.push((vh) => {
      pastMedia.forEach((m) => {
        const r = m.getBoundingClientRect();
        const img = m.querySelector(":scope > picture > img");
        if (img) set(img, "--q", clamp((vh - r.top) / (vh + r.height)));
      });
    });
  }
  const onEnter = (selector, prop, startAt, span) => {
    const items = [...document.querySelectorAll(selector)];
    if (!items.length) return;
    effects.push((vh) => {
      items.forEach((el) => {
        const top = el.getBoundingClientRect().top;
        set(el, prop, clamp((vh * startAt - top) / (vh * span)));
      });
    });
  };
  onEnter(".ev-date", "--q", 0.95, 0.3);
  onEnter(".steps .step", "--s", 0.85, 0.3);
  const memTrack = document.querySelector(".members--b .members__track");
  if (memTrack) {
    const tiles = [...memTrack.children];
    effects.push((vh) => {
      const top = memTrack.getBoundingClientRect().top;
      const p = clamp((vh * 0.98 - top) / (vh * 0.4));
      tiles.forEach((el, i) => set(el, "--q", ease(clamp(p * 1.6 - Math.min(i, 5) * 0.12))));
    });
  }
  const resize = () => {
    resizers.forEach((fn) => fn());
    request();
  };
  window.addEventListener("scroll", request, { passive: true });
  window.addEventListener("resize", resize);
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(resize);
  resize();
})();
