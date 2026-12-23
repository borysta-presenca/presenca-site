// presenca.borysta.com. Without this script everything stays visible and readable. Nothing here talks to a server:
// the access forms and the login links lead straight to the app (/app/#/login and /app/#/cadastro).
(function () {
  "use strict";
  var root = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  root.classList.add("js");

  function all(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }

  // The access forms: forward the optional e-mail safely into the app's sign-up screen (preserving ?ref=), zero cookies
  all("[data-signup]").forEach(function (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      try {
        var u = new URL(form.action, location.href);
        var field = form.querySelector("input[type=email]");
        var mail = String((field && field.value) || '').trim().slice(0, 160);
        if (mail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) u.searchParams.set('email', mail);
        location.href = u.toString();
      } catch (err) {
        location.href = form.action;
      }
    });
  });

  // Referral attribution (?ref=CODE): functional propagation to the app sign-up and login links (no cookies, no network calls)
  (function () {
    var REF_KEY = 'presenca.referral.v1';
    var REF_TTL_MS = 60 * 86400000;
    function sanitizeRef(raw) {
      var code = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      return code.length >= 3 && code.length <= 40 ? code : null;
    }
    var activeRef = null;
    try {
      var urlRef = sanitizeRef(new URLSearchParams(location.search).get('ref'));
      if (urlRef) {
        activeRef = urlRef;
        localStorage.setItem(REF_KEY, JSON.stringify({ code: urlRef, expiresAt: Date.now() + REF_TTL_MS }));
      } else {
        var saved = JSON.parse(localStorage.getItem(REF_KEY) || 'null');
        if (saved && saved.expiresAt > Date.now()) activeRef = sanitizeRef(saved.code);
      }
    } catch (err) {
      // storage disabled or private mode: keep the code from the URL only if valid
      activeRef = sanitizeRef(new URLSearchParams(location.search).get('ref'));
    }
    if (!activeRef) return;
    function appendRef(rawHref) {
      try {
        var u = new URL(rawHref, location.href);
        if (u.hash.indexOf('#/cadastro') !== 0 && u.hash.indexOf('#/login') !== 0) return rawHref;
        u.searchParams.set('ref', activeRef);
        return u.toString();
      } catch (err) {
        return rawHref;
      }
    }
    all('a[href*="/#/cadastro"], a[href*="/#/login"]').forEach(function (a) { a.href = appendRef(a.href); });
    all('form[action*="/#/cadastro"], form[action*="/#/login"]').forEach(function (f) { f.action = appendRef(f.action); });
  })();

  // Reveal on scroll
  var reveals = all("[data-reveal]");
  if (reduce || !("IntersectionObserver" in window)) {
    reveals.forEach(function (el) { el.classList.add("is-in"); });
  } else {
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("is-in"); revealIO.unobserve(e.target); }
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -6% 0px" });
    reveals.forEach(function (el) { revealIO.observe(el); });
  }

  // Menu in narrow windows
  var menu = document.querySelector("[data-menu]");
  if (menu) {
    menu.addEventListener("click", function (e) { if (e.target.closest("a")) menu.open = false; });
    document.addEventListener("click", function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") menu.open = false; });
  }

  // Slider 19:30, without and with Presença
  (function () {
    var cmp = document.querySelector("[data-cmp]");
    if (!cmp) return;
    var range = cmp.querySelector("[data-cmp-range]");
    var btns = all("[data-cmp-to]");
    var pos = 0, raf = 0, touched = false, drag = null;
    function touch() { touched = true; cmp.classList.add("is-touched"); }

    function setPos(v) {
      pos = Math.max(0, Math.min(100, v));
      var w = cmp.clientWidth, x = w * pos / 100;
      cmp.style.setProperty("--pos", pos + "%");
      cmp.style.setProperty("--k", (Math.max(31, Math.min(w - 31, x)) - x) + "px");
      range.value = String(Math.round(pos));
      cmp.classList.toggle("is-com", pos > 99.9);
      cmp.classList.toggle("is-sem", pos < 0.1);
      btns.forEach(function (b) {
        b.setAttribute("aria-pressed", String((b.getAttribute("data-cmp-to") === "100") === (pos >= 50)));
      });
    }
    function tween(to, ms) {
      window.cancelAnimationFrame(raf);
      if (reduce) { setPos(to); return; }
      var from = pos, t0 = null;
      raf = window.requestAnimationFrame(function step(t) {
        if (t0 === null) t0 = t;
        var k = Math.min(1, (t - t0) / ms);
        setPos(from + (to - from) * (1 - Math.pow(1 - k, 3)));
        if (k < 1) raf = window.requestAnimationFrame(step);
      });
    }

    btns.forEach(function (b) {
      b.addEventListener("click", function () { touch(); tween(Number(b.getAttribute("data-cmp-to")), 700); });
    });
    range.addEventListener("input", function () { touch(); window.cancelAnimationFrame(raf); setPos(Number(range.value)); });

    cmp.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      drag = { id: e.pointerId, x: e.clientX, from: pos, moved: false };
    });
    cmp.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) < 6) return;
        drag.moved = true; touch(); window.cancelAnimationFrame(raf);
        try { cmp.setPointerCapture(e.pointerId); } catch (err) {}
      }
      setPos(drag.from + dx / cmp.clientWidth * 100);
    });
    cmp.addEventListener("pointerup", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) { touch(); tween(pos < 50 ? 100 : 0, 700); }
      else { tween(pos < 50 ? 0 : 100, 350); }
      drag = null;
    });
    cmp.addEventListener("pointercancel", function () { drag = null; });
    window.addEventListener("resize", function () { setPos(pos); });

    setPos(0);
    // At first sight the page performs the change once
    if (!reduce && "IntersectionObserver" in window) {
      new IntersectionObserver(function (entries, io) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          io.disconnect();
          window.setTimeout(function () { if (!touched) tween(100, 1500); }, 1600);
        });
      }, { threshold: 0.55 }).observe(cmp);
    }
  })();

  // Tabs Recepção, Profissional, Gestão
  (function () {
    var list = document.querySelector("[data-tabs]");
    if (!list) return;
    var tabs = all("[role=tab]", list);
    var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute("aria-controls")); });
    function select(i, focus) {
      tabs.forEach(function (t, k) {
        var on = k === i;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        panels[k].classList.toggle("is-on", on);
      });
      if (focus) tabs[i].focus();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(i); });
      t.addEventListener("keydown", function (e) {
        if (e.key === "ArrowRight") { e.preventDefault(); select((i + 1) % tabs.length, true); }
        if (e.key === "ArrowLeft") { e.preventDefault(); select((i + tabs.length - 1) % tabs.length, true); }
      });
    });
  })();

  // Features: the picture stays in place and changes with the text
  (function () {
    var box = document.querySelector("[data-feats]");
    if (!box || !("IntersectionObserver" in window)) return;
    var feats = all("[data-feat]", box);
    var shots = all(".feats__frame img", box);
    var dots = all(".feats__dots i", box);
    function show(i) {
      feats.forEach(function (f, k) { f.classList.toggle("is-on", k === i); });
      shots.forEach(function (s, k) { s.classList.toggle("is-on", k === i); });
      dots.forEach(function (d, k) { d.classList.toggle("is-on", k === i); });
    }
    // The picture shown belongs to the text that has the largest share in the window. This holds in both
    // scroll directions and also when the page runs inside a foreign frame (rootMargin does not count there).
    var ratios = feats.map(function () { return 0; });
    var active = 0, steps = [];
    for (var s = 0; s <= 20; s++) steps.push(s / 20);
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { ratios[feats.indexOf(e.target)] = e.isIntersecting ? e.intersectionRatio : 0; });
      var best = active;
      ratios.forEach(function (r, k) { if (r > ratios[best] + 0.01) best = k; });
      if (best !== active) { active = best; show(active); }
    }, { threshold: steps });
    feats.forEach(function (f) { io.observe(f); });
  })();

  // Segmented switch: the marker slides to the chosen button
  all(".seg").forEach(function (seg) {
    var btns = all("button", seg);
    function place() {
      var on = btns.filter(function (b) { return b.getAttribute("aria-pressed") === "true" || b.getAttribute("aria-selected") === "true"; })[0];
      if (!on || !on.offsetWidth) return;
      seg.style.setProperty("--tx", on.offsetLeft + "px");
      seg.style.setProperty("--tw", on.offsetWidth + "px");
      seg.classList.add("has-thumb");
    }
    place();
    if ("MutationObserver" in window) new MutationObserver(place).observe(seg, { attributes: true, subtree: true, attributeFilter: ["aria-pressed", "aria-selected"] });
    window.addEventListener("resize", place);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  });

  // On scroll: the top bar floats, the section in view is marked, stage and photos move slightly
  (function () {
    var nav = document.querySelector(".nav");
    var links = all(".nav__links a[href^='#']");
    var targets = links.map(function (a) { return document.querySelector(a.getAttribute("href")); });
    var end = document.getElementById("acesso");
    var stage = document.querySelector("[data-stage]");
    var cal = stage && stage.querySelector(".stage__cal");
    var phone = stage && stage.querySelector(".phone");
    var strip = document.querySelector(".strip");
    var photos = strip ? all("li", strip) : [];
    var waiting = false;
    function part(el, vh) {
      var r = el.getBoundingClientRect();
      return Math.max(0, Math.min(1, (vh - r.top) / (vh + r.height)));
    }
    function frame() {
      waiting = false;
      var vh = window.innerHeight, here = -1;
      if (nav) nav.classList.toggle("is-stuck", window.scrollY > 8);
      targets.forEach(function (t, i) { if (t && t.getBoundingClientRect().top < vh * 0.45) here = i; });
      if (end && end.getBoundingClientRect().top < vh * 0.45) here = -1;
      links.forEach(function (a, i) { a.classList.toggle("is-here", i === here); });
      if (reduce) return;
      if (cal && phone) {
        var p = Math.max(0, Math.min(1, (part(stage, vh) - 0.15) / 0.5));
        cal.style.setProperty("--py", (36 * (1 - p)).toFixed(1) + "px");
        phone.style.setProperty("--pp", (-26 * p).toFixed(1) + "px");
      }
      if (strip) {
        var k = part(strip, vh) - 0.5;
        photos.forEach(function (li, i) { li.style.setProperty("--sy", ((i % 2 ? -1 : 1) * k * 40).toFixed(1) + "px"); });
      }
    }
    function ask() { if (!waiting) { waiting = true; window.requestAnimationFrame(frame); } }
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    frame();
  })();

  // On a phone the three assurances stand below the stage
  var assure = document.querySelector(".assure");
  var cap = document.querySelector(".stage__cap");
  if (assure && cap) {
    var copy = assure.cloneNode(true);
    copy.classList.remove("rise", "rise--4");
    copy.classList.add("assure--after");
    copy.setAttribute("data-mobile-copy", "");
    cap.insertAdjacentElement("afterend", copy);
  }

  // Open a screen at full size. Without the script the link opens the picture itself.
  (function () {
    var dlg = document.querySelector("[data-zoom-dialog]");
    if (!dlg || typeof dlg.showModal !== "function") return;
    var big = dlg.querySelector("[data-zoom-img]");
    var scroll = dlg.querySelector(".zoom__scroll");
    function open(src, alt, tall) {
      big.src = src; big.alt = alt || "";
      big.classList.toggle("is-tall", !!tall);
      big.style.width = "";
      big.onload = function () { if (!tall) big.style.width = "max(100%, " + Math.min(1100, Math.round(big.naturalWidth / 2)) + "px)"; };
      dlg.showModal(); scroll.scrollTop = 0; scroll.scrollLeft = 0;
    }
    all("a[data-zoom]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        var img = a.querySelector("img");
        e.preventDefault();
        open(a.getAttribute("href"), img ? img.alt : "", img && img.naturalHeight > img.naturalWidth);
      });
    });
    var stage = document.querySelector(".feats__frame");
    if (stage) stage.addEventListener("click", function () {
      var on = stage.querySelector("img.is-on");
      if (on) open(on.getAttribute("src"), "", false);
    });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
  })();

  // The running conversation
  var chat = document.querySelector("[data-chat]");
  if (!chat || reduce) return;
  var msgs = Array.prototype.slice.call(chat.querySelectorAll(".msg:not([data-typing])"));
  var typing = chat.querySelector("[data-typing]");
  var chip = document.querySelector("[data-chip]");
  var clock = document.querySelector("[data-clock]");
  var replay = document.querySelector("[data-replay]");
  var timers = [];
  var started = false;

  function later(fn, ms) { timers.push(window.setTimeout(fn, ms)); }
  function reset() {
    timers.forEach(window.clearTimeout); timers = [];
    msgs.forEach(function (m) { m.classList.remove("is-on"); });
    typing.hidden = true; typing.classList.remove("is-on");
    if (chip) chip.classList.remove("is-on");
    if (clock) clock.textContent = "22:14";
    if (replay) replay.hidden = true;
  }
  function show(i) {
    if (i >= msgs.length) { later(function () { if (replay) replay.hidden = false; }, 900); return; }
    var m = msgs[i];
    var wait = Number(m.getAttribute("data-wait")) || 1200;
    var bot = m.classList.contains("msg--bot");
    if (bot) later(function () { typing.hidden = false; typing.classList.add("is-on"); }, 350);
    later(function () {
      typing.hidden = true; typing.classList.remove("is-on");
      m.classList.add("is-on");
      var t = m.querySelector(".msg__t");
      if (clock && t) clock.textContent = t.textContent;
      if (m.hasAttribute("data-done") && chip) later(function () { chip.classList.add("is-on"); }, 500);
      show(i + 1);
    }, wait);
  }
  function play() { reset(); show(0); }

  root.classList.add("js-chat");
  reset();
  if (replay) replay.addEventListener("click", play);

  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries, io) {
      entries.forEach(function (e) {
        if (e.isIntersecting && !started) { started = true; play(); io.disconnect(); }
      });
    }, { threshold: 0.15 }).observe(chat.closest(".phone"));
  } else {
    play();
  }
})();
