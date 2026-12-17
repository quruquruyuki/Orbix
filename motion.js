/* ───────────────────────────────────────────────
   motion.js — 自作アプリ共通の「小さな動き」
   使い方：<script src="https://quruquruyuki.github.io/app-settings/motion.js"></script>
   読み込むと window.Motion が使える。折り畳み（details）とリップルは自動でつく。
   ─────────────────────────────────────────────── */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = ms => new Promise(r => setTimeout(r, reduce ? 0 : ms));
  const ICON = {
    ok: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    error: '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg>',
    info: '<svg viewBox="0 0 24 24"><path d="M12 7v.5M12 11v6"/></svg>',
  };

  // ── 09 トースト ──
  let wrap;
  function toast(msg, opt = {}) {
    if (typeof opt === "number") opt = { ms: opt };
    const type = opt.type || "ok", ms = opt.ms || (type === "error" ? 4000 : 2400);
    if (!wrap) { wrap = document.createElement("div"); wrap.className = "m-toast-wrap"; document.body.appendChild(wrap); }
    while (wrap.children.length >= 2) wrap.firstChild.remove();
    const t = document.createElement("div");
    t.className = `m-toast ${type}`;
    t.setAttribute("role", type === "error" ? "alert" : "status");
    t.innerHTML = `<span class="m-ic">${ICON[type] || ICON.info}</span><span></span>`;
    t.lastChild.textContent = msg;
    wrap.appendChild(t);
    requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add("in")));
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 260); }, ms);
  }

  // ── 保存ボタン：回る → チェック（または ×） ──
  function busy(btn) {
    if (!btn) return { done: async () => {}, fail: async () => {} };
    btn.style.minWidth = btn.offsetWidth + "px";
    btn.classList.add("m-busy");
    btn.disabled = true;
    const end = async (cls, icon, ms) => {
      btn.classList.remove("m-busy");
      btn.classList.add(cls);
      const ic = document.createElement("span");
      ic.innerHTML = icon; ic.firstChild.classList.add("m-btn-icon");
      btn.appendChild(ic.firstChild);
      await wait(ms);
      btn.querySelector(".m-btn-icon")?.remove();
      btn.classList.remove(cls);
      btn.style.minWidth = "";
    };
    return {
      done: () => end("m-done", ICON.ok, 750),
      fail: async () => { shake(btn); await end("m-fail", ICON.error, 650); btn.disabled = false; },
    };
  }

  // ── 12 シェイク ──
  function shake(el) {
    if (!el) return;
    el.classList.remove("m-shake"); void el.offsetWidth; el.classList.add("m-shake");
    setTimeout(() => el.classList.remove("m-shake"), 450);
  }

  // ── 押せるようになったら弾む ──
  function pop(el) {
    if (!el) return;
    el.classList.remove("m-pop"); void el.offsetWidth; el.classList.add("m-pop");
    setTimeout(() => el.classList.remove("m-pop"), 450);
  }

  // ── 10 リップル（.primary ボタンと .m-ripple-host に自動） ──
  document.addEventListener("pointerdown", e => {
    if (reduce) return;
    const host = e.target.closest("button.primary, .m-ripple-host");
    if (!host || host.disabled) return;
    host.classList.add("m-ripple-host");
    const r = host.getBoundingClientRect(), size = Math.max(r.width, r.height) * 2.2;
    const d = document.createElement("span");
    d.className = "m-ripple";
    d.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    host.appendChild(d);
    setTimeout(() => d.remove(), 650);
  }, { passive: true });

  // ── 折り畳み（details）を滑らかに開け閉め ──
  document.addEventListener("click", e => {
    const sum = e.target.closest("summary");
    if (!sum || reduce || e.target.closest("a, button, input, select")) return;
    const d = sum.parentElement;
    if (!d || d.tagName !== "DETAILS" || d.dataset.mAnim === "off") return;
    e.preventDefault();
    if (d._mAnim) d._mAnim.cancel();
    const start = d.offsetHeight;
    const closing = d.open;
    if (!closing) d.open = true;
    const end = closing ? sum.offsetHeight : d.scrollHeight;
    d.style.overflow = "hidden";
    const a = d.animate([{ height: start + "px" }, { height: end + "px" }], { duration: closing ? 240 : 320, easing: "cubic-bezier(.22,1,.36,1)" });
    d._mAnim = a;
    if (!closing) [...d.children].filter(c => c !== sum).forEach((c, i) =>
      c.animate([{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 260, delay: 40 + i * 25, easing: "ease-out", fill: "backwards" }));
    a.onfinish = () => { if (closing) d.open = false; d.style.overflow = ""; d._mAnim = null; };
    a.oncancel = () => { d.style.overflow = ""; };
  });

  // ── 08 スケルトン（読み込み中の仮の形） ──
  function skeleton(el, rows = 6) {
    if (!el) return;
    el.innerHTML = Array.from({ length: rows }, () =>
      `<div class="m-skel-row"><div style="flex:1"><div class="m-skel a"></div><div class="m-skel b"></div></div><div class="m-skel c"></div></div>`).join("");
  }

  // ── 一覧を下から順に出す ──
  function rise(el, step = 35) {
    if (!el || reduce) return;
    [...el.children].forEach((c, i) => { c.style.animationDelay = Math.min(i * step, 500) + "ms"; c.classList.add("m-rise");
      c.addEventListener("animationend", () => { c.classList.remove("m-rise"); c.style.animationDelay = ""; }, { once: true }); });
  }

  // ── 数字が変わったら軽く跳ねる ──
  function bump(el, text) {
    if (!el) return;
    const changed = el.textContent !== String(text);
    el.textContent = text;
    if (changed && el.dataset.mSeen) { el.classList.remove("m-bump"); void el.offsetWidth; el.classList.add("m-bump"); }
    el.dataset.mSeen = "1";
  }

  // ── 13 バッジがぽんと出る ──
  function badges(root = document) { root.querySelectorAll(".dot, .m-badge").forEach((b, i) => { b.style.animationDelay = 200 + i * 60 + "ms"; b.classList.add("m-badge-pop"); }); }

  // ── 14 引っぱって更新（画面の一番上で下に引く） ──
  function pullToRefresh(onRefresh, { threshold = 70 } = {}) {
    const ind = document.createElement("div");
    ind.className = "m-ptr";
    ind.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg>';
    document.body.appendChild(ind);
    const circle = ind.querySelector("circle");
    let y0 = null, dist = 0, running = false;
    addEventListener("touchstart", e => { if (running || scrollY > 0 || e.touches.length > 1) return; y0 = e.touches[0].clientY; dist = 0; ind.classList.remove("back"); }, { passive: true });
    addEventListener("touchmove", e => {
      if (y0 == null) return;
      dist = Math.max(0, e.touches[0].clientY - y0);
      if (scrollY > 0) { y0 = null; return; }
      const p = Math.min(dist / threshold, 1), eased = Math.min(dist * .5, threshold * .9);
      ind.style.transform = `translateY(${eased - 50}px) rotate(${p * 270}deg)`;
      ind.style.opacity = Math.min(p * 1.4, 1);
      circle.style.strokeDashoffset = 44 - p * 36;
    }, { passive: true });
    addEventListener("touchend", async () => {
      if (y0 == null) return;
      y0 = null;
      ind.classList.add("back");
      if (dist < threshold) { ind.style.transform = "translateY(-60px)"; ind.style.opacity = 0; return; }
      running = true;
      ind.style.transform = "translateY(22px)"; ind.style.opacity = 1;
      ind.classList.add("spin");
      try { await onRefresh(); } finally {
        await wait(250);
        ind.classList.remove("spin");
        ind.style.transform = "translateY(-60px)"; ind.style.opacity = 0;
        running = false;
      }
    });
  }

  window.Motion = { toast, busy, shake, pop, skeleton, rise, bump, badges, pullToRefresh, wait, reduce };
})();
