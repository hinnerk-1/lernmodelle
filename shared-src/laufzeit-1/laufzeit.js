/* Laufzeit-Hilfe für alle Modelle (iPad-Stabilität). Wird vom Build als erstes Skript eingefügt.
   - devicePixelRatio höchstens 2 (spart Grafikspeicher und Wärme)
   - WebGL-Kontextverlust: Hinweis statt weißer Seite, nach 4 s Knopf „Neu laden“
   - Ladefehler bei Skripten/Stilen (schwaches WLAN): Hinweis mit Knopf „Neu laden“
   - Pull-to-Refresh/Überscrollen am Seitenrand unterbinden */
(function () {
  "use strict";
  try {
    var d = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
    var holen = d && d.get ? d.get.bind(window) : function () { return 1; };
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, get: function () { return Math.min(holen() || 1, 2); } });
  } catch (e) { /* unkritisch */ }

  var box = null, timer = 0;
  function zeige(text, knopf) {
    if (!box) {
      box = document.createElement("div");
      box.setAttribute("role", "alert");
      box.style.cssText = "position:fixed;left:50%;top:max(16px,env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,420px);padding:12px 16px;border-radius:14px;background:#1d2530;color:#fff;font:600 15px/1.35 system-ui,-apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);text-align:center";
      (document.body || document.documentElement).appendChild(box);
    }
    box.textContent = text;
    if (knopf) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = "Neu laden";
      b.style.cssText = "display:block;margin:10px auto 0;min-height:44px;min-width:120px;padding:0 18px;border:0;border-radius:10px;background:#ffe3a6;color:#1d2530;font:700 15px system-ui,-apple-system,sans-serif";
      b.addEventListener("click", function () { location.reload(); });
      box.appendChild(b);
    }
    box.style.display = "block";
  }
  function verberge() { if (box) box.style.display = "none"; }

  document.addEventListener("webglcontextlost", function (e) {
    e.preventDefault();
    zeige("Die Grafik wird neu aufgebaut …");
    clearTimeout(timer);
    timer = setTimeout(function () { zeige("Die Grafik konnte nicht wiederhergestellt werden.", true); }, 4000);
  }, true);
  document.addEventListener("webglcontextrestored", function () { clearTimeout(timer); verberge(); }, true);

  window.addEventListener("error", function (e) {
    var t = e.target;
    if (t && t !== window && (t.tagName === "SCRIPT" || (t.tagName === "LINK" && /stylesheet/.test(t.rel)))) {
      zeige("Eine Datei konnte nicht geladen werden. Bitte WLAN prüfen.", true);
    }
  }, true);

  var st = document.createElement("style");
  st.textContent = "html,body{overscroll-behavior:none}";
  document.head.appendChild(st);
})();
