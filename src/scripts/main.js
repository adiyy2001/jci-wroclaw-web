(() => {
  "use strict";
  const ripple = document.querySelector(".ripple-bg");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (ripple && !reduceMotion.matches) {
    const host = ripple.closest("section");
    let visible = false;
    let queued = false;
    const update = () => {
      queued = false;
      ripple.style.setProperty("--rot", `${(window.scrollY * 0.08).toFixed(2)}deg`);
    };
    const onScroll = () => {
      if (!visible || queued) return;
      queued = true;
      requestAnimationFrame(update);
    };
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) update();
    }).observe(host);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
  }
  const stacked = [...document.querySelectorAll("[data-stack]")];
  if (stacked.length) {
    const header = document.querySelector(".site-header");
    const placeStacked = () => {
      const navHeight = header ? header.offsetHeight : 0;
      stacked.forEach((section) => {
        const top = Math.min(navHeight, window.innerHeight - section.offsetHeight);
        section.style.top = `${top}px`;
      });
    };
    placeStacked();
    window.addEventListener("resize", placeStacked);
    if ("ResizeObserver" in window) {
      const sizes = new ResizeObserver(placeStacked);
      stacked.forEach((section) => sizes.observe(section));
    }
  }
  const hero = document.querySelector(".hero");
  const siteHeader = document.querySelector(".site-header");
  if (hero && siteHeader && hero.nextElementSibling) {
    const next = hero.nextElementSibling;
    const checkHero = () => {
      const past = next.getBoundingClientRect().top <= siteHeader.offsetHeight + 1;
      siteHeader.classList.toggle("is-past-hero", past);
    };
    checkHero();
    window.addEventListener("scroll", checkHero, { passive: true });
    window.addEventListener("resize", checkHero);
  }
  const REVEAL = [
    ".section-header",
    ".blog__header",
    ".area:not(.areas--b .area)",
    ".event-feature",
    ".event",
    ".past",
    ".step",
    ".partner-logo",
    ".partner-cta",
    ".contact__intro",
    ".support",
    ".contact-form",
    ".members__carousel:not(.members--b .members__carousel)",
    ".members__grid .member",
    ".post",
    ".prose > *",
    ".article__meta"
  ].join(",");
  if (!reduceMotion.matches && "IntersectionObserver" in window) {
    const seen = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        seen.unobserve(el);
        el.classList.add("is-in");
        setTimeout(() => {
          el.removeAttribute("data-reveal");
          el.classList.remove("is-in");
          el.style.removeProperty("--i");
        }, 1400);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    document.querySelectorAll(REVEAL).forEach((el) => {
      if (el.getBoundingClientRect().top < window.innerHeight) return;
      const item = el.parentElement.tagName === "LI" ? el.parentElement : el;
      const order = [...item.parentElement.children].indexOf(item);
      el.style.setProperty("--i", String(Math.max(0, Math.min(order, 5))));
      el.setAttribute("data-reveal", "");
      seen.observe(el);
    });
  }
  document.querySelectorAll("[data-carousel]").forEach((carousel) => {
    const track = carousel.querySelector("[data-carousel-track]");
    const prev = carousel.querySelector("[data-carousel-prev]");
    const next = carousel.querySelector("[data-carousel-next]");
    if (!track || !prev || !next) return;
    const sync = () => {
      const max = track.scrollWidth - track.clientWidth;
      prev.disabled = track.scrollLeft <= 1;
      next.disabled = track.scrollLeft >= max - 1;
      prev.parentElement.hidden = max <= 1;
    };
    const move = (direction) => {
      const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      track.scrollBy({
        left: direction * (track.clientWidth + gap),
        behavior: reduceMotion.matches ? "auto" : "smooth"
      });
    };
    prev.addEventListener("click", () => move(-1));
    next.addEventListener("click", () => move(1));
    track.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    sync();
  });
  const copyStatus = document.querySelector("[data-copy-status]");
  const copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
    }
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(helper);
    helper.select();
    const done = document.execCommand("copy");
    helper.remove();
    if (!done) throw new Error("copy failed");
  };
  document.querySelectorAll("[data-copy]").forEach((button) => {
    const label = button.querySelector(".copy-row__label");
    let timer;
    button.addEventListener("click", async () => {
      try {
        await copyText(button.dataset.copy);
      } catch {
        return;
      }
      clearTimeout(timer);
      button.classList.add("is-copied");
      if (label) label.textContent = "Skopiowano";
      if (copyStatus) copyStatus.textContent = `Skopiowano: ${button.dataset.label}`;
      timer = setTimeout(() => {
        button.classList.remove("is-copied");
        if (label) label.textContent = button.dataset.label;
      }, 1800);
    });
  });
  document.querySelectorAll("[data-form]").forEach((form) => {
    const status = form.querySelector(".form__status");
    const say = (text) => {
      if (status) status.textContent = text;
    };
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      say("");
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      const endpoint = form.dataset.endpoint;
      if (!endpoint) {
        say("Formularz nie jest jeszcze pod\u0142\u0105czony.");
        return;
      }
      try {
        const response = await fetch(endpoint, { method: "POST", body: new FormData(form) });
        if (!response.ok) throw new Error(String(response.status));
        form.reset();
        say("Dzi\u0119kujemy, wiadomo\u015B\u0107 zosta\u0142a wys\u0142ana.");
      } catch {
        say("Nie uda\u0142o si\u0119 wys\u0142a\u0107. Spr\xF3buj ponownie za chwil\u0119.");
      }
    });
  });
  const root = document.documentElement;
  const toggle = document.querySelector(".nav__toggle");
  const menu = document.getElementById("menu");
  if (!toggle || !menu) return;
  const desktop = window.matchMedia("(min-width: 1024px)");
  const isOpen = () => root.classList.contains("menu-open");
  const setOpen = (open) => {
    root.classList.toggle("menu-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => {
    root.classList.add("menu-anim");
    setOpen(!isOpen());
  });
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a")) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (!isOpen()) return;
    if (event.key === "Escape") {
      setOpen(false);
      toggle.focus();
      return;
    }
    if (event.key === "Tab") {
      const items = [toggle, ...menu.querySelectorAll("a, button")];
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  desktop.addEventListener("change", (event) => {
    if (!event.matches) return;
    root.classList.remove("menu-anim");
    setOpen(false);
  });
})();
