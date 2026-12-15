/*
 * thankyounext onboarding: a guided tour that highlights real parts of the page,
 * and a Guides window with step-by-step help for buyers, sellers and accounts.
 *
 * - Visitors see the welcome tour once, on their first visit.
 * - Signed-in buyers and sellers see a short member tour once, after their first sign-in.
 * - Anyone can replay a tour or open the guides from the top bar, the "How it works"
 *   section or the footer.
 *
 * Loaded after supabase-backend.js so it can wrap the final renderNav.
 * Uses only browser built-ins and the page's own helpers (setModal, closeModal, go, openModal, authModal).
 */
(function () {
  "use strict";

  var KEY_VISITOR = "tyn_tour_visitor_v1";
  var KEY_MEMBER = "tyn_tour_member_v1";

  function remembered(key) { try { return localStorage.getItem(key) === "done"; } catch (e) { return false; } }
  function remember(key) { try { localStorage.setItem(key, "done"); } catch (e) { /* private mode: tour may show again */ } }
  function currentUser() { try { return typeof user === "undefined" ? null : user; } catch (e) { return null; } }
  function isAdminUser() { var u = currentUser(); return !!(u && u.role === "Admin"); }
  function isBuyer() { var u = currentUser(); return !!(u && (u.role === "Buyer" || u.role === "Both")); }
  function isSeller() { var u = currentUser(); return !!(u && (u.role === "Seller" || u.role === "Both")); }
  // A saved Supabase session means a returning member is about to be signed in.
  // Signed-in people: also keep "member tour seen" on the account, so a new phone or browser doesn't show it again.
  function accountSawTour() { var u = currentUser(); return !!(u && u.tourSeen); }
  function saveTourSeenToAccount() {
    var u = currentUser(), db = window.thankyounextDb;
    if (!u || u.tourSeen || !db || !db.auth) return;
    u.tourSeen = true;
    try { db.auth.updateUser({ data: { tyn_member_tour_seen: true } }).catch(function () {}); } catch (e) {}
  }

  function hasSavedSession() {
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.*-auth-token$/.test(k)) return true; } } catch (e) {}
    return false;
  }
  function modalOpen() { var m = document.getElementById("modalback"); return !!(m && m.classList.contains("show")); }

  function isVisible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    var s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none";
  }
  // First visible element among the selectors, or null.
  function pick() {
    for (var i = 0; i < arguments.length; i++) {
      var list = document.querySelectorAll(arguments[i]);
      for (var j = 0; j < list.length; j++) if (isVisible(list[j])) return list[j];
    }
    return null;
  }
  function guidesEntry() { return pick("#navGuides", "#howGuidesBtn"); }

  /* ===== Tour steps ===== */

  function visitorSteps() {
    return [
      { title: "Welcome to thankyounext 👋",
        body: "We connect business owners planning their succession with people who want to take over a business. This quick tour shows you around. It takes about a minute." },
      { target: function () { return pick("#marketplaceFilters", ".listing-layout .filters"); },
        title: "Find businesses that fit you",
        body: "Narrow the marketplace by keyword, industry, location, maximum asking price and minimum revenue. On a phone, tap <b>Filter opportunities</b> to open the filters." },
      { target: function () { return pick("#listings .card", "#featured .card"); },
        title: "Every listing is confidential",
        body: "Business names stay private to protect owners. Tap a card to see the asking price, revenue, profit and why the owner is moving on. Tap ♡ to save it for later." },
      { target: function () { return pick("#listings .card", "#featured .card"); },
        title: "Interested? Tap Contact us",
        body: "Inside each listing, <b>Contact us</b> opens WhatsApp with the listing code already filled in. Our team replies with more details and helps you take the next step." },
      { target: function () { return pick("#navAuth .nb-sell", "#sell .btn.primary"); },
        title: "Selling your business?",
        body: "<b>Find a successor</b> lets owners list confidentially. You'll see a readiness score and value estimate as you fill in the form, and our team reviews every listing before buyers see it." },
      { target: function () { return pick("#navAuth button[onclick^=\"authModal('signup'\"]", "#navAuth"); },
        title: "Create your free account",
        body: "Sign up to save listings and contact sellers. Choose <b>Buyer</b>, <b>Seller</b> or <b>Both</b> when you sign up." },
      { target: guidesEntry,
        title: "Help is always here",
        body: "Open <b>Guides</b> any time for step-by-step help, or to replay this tour." }
    ];
  }

  function memberSteps() {
    var u = currentUser(), first = u && u.name ? String(u.name).split(" ")[0] : "";
    var steps = [
      { title: "You're signed in" + (first ? ", " + escText(first) : "") + "!",
        body: "Here's where to find the things you'll use most. This takes a few seconds." },
      { target: function () { return pick("#navAuth button[onclick^=\"openApprovalNotifications\"]"); },
        title: "Notifications",
        body: "Updates about your account and listing decisions appear here. The red number shows what you haven't read yet." }
    ];
    if (isBuyer()) steps.push({
      target: function () { return pick("#navAuth button[onclick^=\"openMyInterests\"]"); },
      title: "My Interests",
      body: "Every listing you save or contact is collected here, so you can come back to it." });
    if (isSeller()) steps.push({
      target: function () { return pick("#navAuth button[onclick^=\"openMyListings\"]", "#navAuth .nb-sell"); },
      title: "My Listings",
      body: "Track each listing's review status here. If a listing is declined, you'll see the reviewer's feedback and can edit and resubmit it." });
    if (isSeller()) steps.push({
      target: function () { return pick("#navAuth .nb-sell"); },
      title: "List a business",
      body: "Ready to sell? <b>Find a successor</b> opens the listing form. It saves nothing until you submit." });
    steps.push({
      target: function () { return pick("#navAuth button[onclick^=\"myAccount\"]"); },
      title: "Your account",
      body: "Check your name, email and account type here." });
    steps.push({
      target: guidesEntry,
      title: "Need a hand?",
      body: "<b>Guides</b> has step-by-step help for buying and selling, and lets you replay this tour." });
    return steps;
  }

  function escText(t) { return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  /* ===== Tour engine ===== */

  var tour = null; // { steps, i, key, els }

  function buildTourDom() {
    var blocker = document.createElement("div");
    blocker.className = "tyn-tour-blocker";
    blocker.addEventListener("click", function (e) { e.stopPropagation(); });
    var ring = document.createElement("div");
    ring.className = "tyn-tour-ring";
    var pop = document.createElement("div");
    pop.className = "tyn-tour-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-modal", "true");
    pop.setAttribute("aria-labelledby", "tynTourTitle");
    document.body.appendChild(blocker);
    document.body.appendChild(ring);
    document.body.appendChild(pop);
    return { blocker: blocker, ring: ring, pop: pop };
  }

  function startTour(kind) {
    if (tour) endTour(false);
    if (modalOpen() && typeof closeModal === "function") closeModal();
    var steps = kind === "member" ? memberSteps() : visitorSteps();
    tour = { steps: steps, i: 0, key: kind === "member" ? KEY_MEMBER : KEY_VISITOR, kind: kind, els: buildTourDom() };
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    show(0, 1);
  }

  function endTour(markDone) {
    if (!tour) return;
    if (markDone !== false) remember(tour.key);
    var els = tour.els;
    [els.blocker, els.ring, els.pop].forEach(function (el) { el.remove(); });
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
    tour = null;
  }

  // Show step i, skipping any whose target isn't on screen (e.g. a button hidden on mobile).
  function show(i, dir) {
    if (!tour) return;
    var steps = tour.steps;
    while (i >= 0 && i < steps.length && steps[i].target && !steps[i].target()) i += dir;
    if (i < 0) i = 0;
    if (i >= steps.length) return endTour(true);
    tour.i = i;
    var step = steps[i], target = step.target ? step.target() : null;
    if (target) target.scrollIntoView({ block: "center", inline: "nearest" });

    var shown = steps.filter(function (s) { return !s.target || s.target(); });
    var pos = shown.indexOf(step) + 1, last = pos === shown.length;
    var pop = tour.els.pop;
    pop.innerHTML =
      '<div class="tyn-tour-count">Step ' + pos + " of " + shown.length + "</div>" +
      '<h3 id="tynTourTitle">' + step.title + "</h3>" +
      "<p>" + step.body + "</p>" +
      '<div class="tyn-tour-actions">' +
        (last ? "<span></span>" : '<button type="button" class="tyn-tour-skip" data-act="skip">Skip tour</button>') +
        "<span>" +
          (pos > 1 ? '<button type="button" class="btn small" data-act="back">Back</button>' : "") +
          '<button type="button" class="btn small primary" data-act="next">' + (last ? "Done" : pos === 1 ? "Show me around" : "Next") + "</button>" +
        "</span>" +
      "</div>";
    pop.querySelectorAll("button[data-act]").forEach(function (b) {
      b.addEventListener("click", function () {
        var act = b.getAttribute("data-act");
        if (act === "skip") endTour(true);
        else if (act === "back") show(tour.i - 1, -1);
        else show(tour.i + 1, 1);
      });
    });
    place();
    var next = pop.querySelector('[data-act="next"]');
    if (next) next.focus({ preventScroll: true });
  }

  function place() {
    if (!tour) return;
    var step = tour.steps[tour.i], target = step.target ? step.target() : null;
    var ring = tour.els.ring, pop = tour.els.pop;
    var vw = window.innerWidth, vh = window.innerHeight, gap = 12, pad = 6;
    var width = Math.min(360, vw - 24);
    pop.style.width = width + "px";
    pop.classList.toggle("tyn-tour-center", !target);

    if (!target) {
      ring.style.cssText = "top:50%;left:50%;width:0;height:0";
      pop.style.left = Math.round((vw - width) / 2) + "px";
      pop.style.top = Math.max(12, Math.round((vh - pop.offsetHeight) / 2)) + "px";
      return;
    }
    var r = target.getBoundingClientRect();
    var top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
    var bottom = Math.min(vh - 4, r.bottom + pad), right = Math.min(vw - 4, r.right + pad);
    ring.style.cssText = "top:" + top + "px;left:" + left + "px;width:" + Math.max(0, right - left) + "px;height:" + Math.max(0, bottom - top) + "px";

    var h = pop.offsetHeight, y;
    if (bottom + gap + h <= vh - 8) y = bottom + gap;           // below the target
    else if (top - gap - h >= 8) y = top - gap - h;             // above it
    else y = vh - h - 12;                                       // tall target: pin to the bottom of the screen
    var x = Math.min(Math.max(12, r.left + r.width / 2 - width / 2), vw - width - 12);
    pop.style.left = Math.round(x) + "px";
    pop.style.top = Math.round(Math.max(8, y)) + "px";
  }

  function onKey(e) {
    if (!tour) return;
    if (e.key === "Escape") { e.preventDefault(); endTour(true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); show(tour.i + 1, 1); }
    else if (e.key === "ArrowLeft" && tour.i > 0) { e.preventDefault(); show(tour.i - 1, -1); }
    else if (e.key === "Tab") { // keep focus inside the tour card
      var f = tour.els.pop.querySelectorAll("button");
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  /* ===== Guides window ===== */

  function stepList(items) {
    return '<ol class="tyn-guide-steps">' + items.map(function (it, n) {
      return '<li><span class="tyn-guide-num">' + (n + 1) + "</span><div><b>" + it[0] + "</b><p>" + it[1] + "</p>" +
        (it[2] ? '<button type="button" class="btn small" onclick="' + it[2][1] + '">' + it[2][0] + "</button>" : "") + "</div></li>";
    }).join("") + "</ol>";
  }

  var GUIDES = {
    buy: {
      label: "Buying a business",
      intro: "Find a business that fits your budget and experience, then talk to our team about it.",
      steps: [
        ["Browse and filter", "Scroll to the marketplace and use the filters to narrow by keyword, industry, location, maximum asking price and minimum annual revenue. Use the sort menu to order by price, revenue or newest. On a phone, tap <b>Filter opportunities</b> to open the filters.", ["Browse businesses", "tynGuideGo('businesses')"]],
        ["Open a listing", "Tap any business card to see its asking price, annual revenue and profit, employees, what's included and why the owner is moving on. Business names are kept confidential to protect owners, so each listing shows a description such as “Specialty Café in Bangsar” and a listing code."],
        ["Create a buyer account", "Sign up with your name, email and a password of at least 8 characters, and choose <b>Buyer</b> (or <b>Both</b> if you also want to sell). Confirm your email with the link we send you, then log in.", ["Sign up", "authModal('signup')"]],
        ["Save the ones you like", "Tap ♡ on a card, or <b>Save listing</b> inside it, to shortlist a business."],
        ["Tap Contact us", "Inside a listing, <b>Contact us</b> opens WhatsApp with a message that already includes the listing code, business and asking price. Send it and our team will reply with more details and help you with next steps."],
        ["Keep track in My Interests", "Every listing you save or contact is collected under <b>My Interests</b> in the top bar."]
      ]
    },
    sell: {
      label: "Selling your business",
      intro: "List your business confidentially and let the right successor find you. Your business name is never shown publicly.",
      steps: [
        ["Create a seller account", "Sign up and choose <b>Seller</b> (or <b>Both</b>). Confirm your email, then log in.", ["Sign up", "authModal('signup')"]],
        ["Open Find a successor", "Tap <b>Find a successor</b> in the top bar. Fill in your business name, industry, location, years operating, employees, annual revenue and profit. Your business name stays private and is only seen by you and our review team.", ["Find a successor", "tynGuideSell()"]],
        ["Check your readiness score", "As you enter your revenue and profit, the form shows a <b>readiness score</b> out of 100 and an <b>estimated value range</b>. Use it to set your asking price. If you leave the price blank, we use the middle of the range."],
        ["Add photos, videos and documents", "Upload at least 2 photos of the business (JPG, PNG or WebP, up to 5 MB each) and any videos you like (MP4, MOV or WebM, up to 50 MB each). You can also add your business registration, financial statements and other documents (PDF, JPG or PNG, up to 5 MB each). Documents stay private."],
        ["Describe your business", "Tap <b>Next</b> to write about your business in your own words: a short description, a business overview, highlights (one per line), your succession context, and what is included in the transition. Each one shows as its own section on your listing."],
        ["Wait for review", "Every listing is checked by our team before buyers can see it. Until then only you can see it. You'll get a <b>Notification</b> when a decision is made."],
        ["Manage it in My Listings", "<b>My Listings</b> shows whether each listing is awaiting approval, published or declined. If it was declined, you'll see the reviewer's feedback and can <b>Edit &amp; resubmit</b>. You can also <b>Edit listing</b> while it is still awaiting approval. Changes to a published listing are reviewed too, and the current version stays live meanwhile."],
        ["Hear from buyers", "Buyers see an anonymous title, the listing code and your figures. When a buyer is interested they contact our team, and we follow up with you."]
      ]
    },
    account: {
      label: "Your account",
      intro: "Everything about signing in and keeping up to date.",
      steps: [
        ["Sign up or log in", "Use <b>Sign up</b> or <b>Log in</b> in the top bar. New accounts need to confirm their email with the link we send.", ["Log in", "authModal('login')"]],
        ["Forgot your password?", "On the log in screen, tap <b>Forgot password?</b> and enter your email. We'll send you a link to choose a new one."],
        ["Notifications", "The <b>Notifications</b> button shows updates about your account and listings. A red number means there's something you haven't read."],
        ["Account", "Tap <b>Account</b> to see your name, email, account type (Buyer, Seller or Both) and your listings."],
        ["Replay the tour", "Want the walkthrough again? Start it any time.", ["Take the tour", "tynGuideTour()"]]
      ]
    }
  };

  window.openGuides = function (tab) {
    if (tour) endTour(false);
    tab = GUIDES[tab] ? tab : (isSeller() && !isBuyer() ? "sell" : "buy");
    var tabs = Object.keys(GUIDES).map(function (k) {
      return '<button type="button" class="' + (k === tab ? "on" : "") + '" aria-pressed="' + (k === tab) + '" onclick="openGuides(\'' + k + '\')">' + GUIDES[k].label + "</button>";
    }).join("");
    var g = GUIDES[tab];
    setModal("Guides", '<div class="tabs tyn-guide-tabs">' + tabs + "</div>" +
      '<p class="tyn-guide-intro">' + g.intro + "</p>" + stepList(g.steps) +
      '<div class="tyn-guide-foot"><span>Prefer a quick walkthrough?</span><button type="button" class="btn small primary" onclick="tynGuideTour()">Take the tour</button></div>');
  };
  window.tynGuideGo = function (anchor) { closeModal(); go("home", anchor); };
  window.tynGuideSell = function () { closeModal(); openModal("sell"); };
  window.tynGuideTour = function () { window.startTour(); };
  window.startTour = function (kind) {
    if (!kind) kind = currentUser() && !isAdminUser() ? "member" : "visitor";
    if (typeof go === "function" && typeof curPage !== "undefined" && curPage !== "home") go("home");
    startTour(kind);
  };

  /* ===== Automatic first-time tours ===== */

  var autoTimer = null, autoTries = 0;
  function scheduleAutoTour(delay) {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(maybeAutoTour, delay);
  }
  function maybeAutoTour() {
    if (tour || isAdminUser()) return;
    if (/type=recovery|access_token=/.test(location.hash)) return; // password reset links
    var u = currentUser();
    if (!u && hasSavedSession() && ++autoTries < 6) return scheduleAutoTour(1500); // let the sign-in finish first
    var kind = u ? "member" : "visitor";
    if (u) remember(KEY_VISITOR); // signed-in people don't need the visitor tour later
    if (kind === "member" && accountSawTour()) remember(KEY_MEMBER);
    if (remembered(kind === "member" ? KEY_MEMBER : KEY_VISITOR)) return;
    if (modalOpen() || (typeof curPage !== "undefined" && curPage !== "home")) {
      if (++autoTries < 20) scheduleAutoTour(3000); // try again once the window is closed
      return;
    }
    if (kind === "visitor" && !document.querySelector("#listings .card, #featured .card")) {
      if (++autoTries < 20) scheduleAutoTour(1500); // wait for listings to load
      return;
    }
    autoTries = 0;
    // Count the tour as seen as soon as it opens, so leaving or refreshing halfway doesn't bring it back.
    remember(kind === "member" ? KEY_MEMBER : KEY_VISITOR);
    if (kind === "member") saveTourSeenToAccount();
    startTour(kind);
  }

  // Keep the tour in place when the top bar re-renders, and start the member tour after a first sign-in.
  var lastUserId = null;
  var _renderNav = renderNav;
  renderNav = function () {
    var result = _renderNav.apply(this, arguments);
    var u = currentUser(), id = u ? (u.id || u.email || "signed-in") : null;
    if (id !== lastUserId) {
      lastUserId = id;
      if (u && !isAdminUser() && !remembered(KEY_MEMBER) && !accountSawTour()) { autoTries = 0; scheduleAutoTour(1200); }
    }
    if (tour) requestAnimationFrame(place);
    return result;
  };

  scheduleAutoTour(1800);
})();
