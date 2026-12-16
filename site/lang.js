// Picks English or Portuguese: saved choice first, then the browser language.
(function () {
  var saved = null;
  try { saved = localStorage.getItem("lane-lang"); } catch (e) {}
  var lang = saved || ((navigator.language || "en").toLowerCase().indexOf("pt") === 0 ? "pt" : "en");
  document.documentElement.lang = lang;

  function sync() {
    var cur = document.documentElement.lang;
    document.querySelectorAll("[data-set-lang]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-set-lang") === cur);
    });
  }
  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("[data-set-lang]").forEach(function (b) {
      b.addEventListener("click", function () {
        var l = b.getAttribute("data-set-lang");
        document.documentElement.lang = l;
        try { localStorage.setItem("lane-lang", l); } catch (e) {}
        sync();
      });
    });
    sync();
  });
})();
