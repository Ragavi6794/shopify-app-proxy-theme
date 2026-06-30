/* Share Cart — Scenario 1 (cart permalink) + Scenario 2 (token link + address). */
(function () {
  var I18N = (typeof window !== "undefined" && window.SHARE_CART_I18N) || {};
  function t(key, fallback) {
    var v = I18N[key];
    return v == null || v === "" ? fallback : v;
  }
  function init(root) {
    if (root.dataset.scInit) return;
    root.dataset.scInit = "1";
    var includeAddress = root.dataset.includeAddress === "true";
    var proxyPath = root.dataset.proxyPath || "/apps/cart-share";
    root.querySelector("[data-share-cart-open]").addEventListener("click", function () {
      onOpen(includeAddress, proxyPath);
    });
  }
  async function getCart() {
    var res = await fetch("/cart.js", { headers: { Accept: "application/json" } });
    return res.json();
  }
  function toItems(cart) {
    return (cart.items || []).map(function (i) {
      var item = { variantId: i.variant_id, quantity: i.quantity };
      // Keep ALL line item properties, including underscore-prefixed keys that
      // bundle apps use to link components - needed for bundle support.
      if (i.properties && Object.keys(i.properties).length) {
        item.properties = i.properties;
      }
      if (i.selling_plan_allocation && i.selling_plan_allocation.selling_plan)
        item.sellingPlanId = i.selling_plan_allocation.selling_plan.id;
      return item;
    });
  }
  async function onOpen(includeAddress, proxyPath) {
    var cart;
    try { cart = await getCart(); } catch (e) { alert(t("read_error", "Couldn't read your cart.")); return; }
    if (!cart.items || !cart.items.length) { alert(t("empty_cart", "Your cart is empty.")); return; }
    if (!includeAddress) {
      var pairs = cart.items.map(function (i) { return i.variant_id + ":" + i.quantity; }).join(",");
      // ?storefront=true lands the recipient on the CART page (cart restored),
      // not straight to checkout - matches "restores the cart contents".
      showResultModal(t("share_title", "Share your cart"), t("share_subtitle", "Anyone with this link gets these items in their cart."),
        window.location.origin + "/cart/" + pairs + "?storefront=true");
    } else {
      showAddressModal(async function (address, modal) {
        var statusEl = modal.querySelector(".sc-status");
        var submitBtn = modal.querySelector("[data-sc-submit]");
        submitBtn.disabled = true; setStatus(statusEl, t("generating", "Creating share link…"), false);
        try {
          var payload = {
            items: toItems(cart),
            note: cart.note || "",
            attributes: cart.attributes || {},
            shippingAddress: address
          };
          var res = await fetch(proxyPath + "/create", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify(payload) });
          var data = await res.json();
          if (!res.ok || !data.token) throw new Error(data.error || "Could not create link.");
          closeModal(modal);
          showResultModal(t("share_title", "Share your cart"),
            t("share_subtitle_address", "This link includes your cart items and delivery address. It expires in 7 days."),
            window.location.origin + "/apps/cart-share/" + data.token);
        } catch (e) { setStatus(statusEl, e.message || t("error", "Something went wrong."), true); submitBtn.disabled = false; }
      });
    }
  }
  function overlay(html) {
    var ov = document.createElement("div");
    ov.className = "sc-modal__overlay";
    ov.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true">' + html + "</div>";
    ov.addEventListener("click", function (e) { if (e.target === ov) document.body.removeChild(ov); });
    document.addEventListener("keydown", function esc(e) { if (e.key === "Escape" && ov.parentNode) { ov.parentNode.removeChild(ov); document.removeEventListener("keydown", esc); } });
    document.body.appendChild(ov);
    return ov.querySelector(".sc-modal");
  }
  function closeModal(modal) { var ov = modal.closest(".sc-modal__overlay"); if (ov && ov.parentNode) ov.parentNode.removeChild(ov); }
  function setStatus(el, msg, isError) { el.textContent = msg || ""; el.className = "sc-status" + (isError ? " sc-error" : ""); }
  function field(id, label, opts) {
    opts = opts || {};
    return '<div class="sc-field"><label for="sc-' + id + '">' + label + '</label>' +
      '<input id="sc-' + id + '" name="' + id + '" type="' + (opts.type || "text") + '"' +
      (opts.required ? " required" : "") + ' /></div>';
  }
  function showAddressModal(onSubmit) {
    var modal = overlay(
      '<button class="sc-close" data-sc-close aria-label="' + t("close", "Close") + '">&times;</button>' +
      "<h2>" + t("address_heading", "Delivery address") + "</h2><p class=\"sc-sub\">" + t("address_subtitle", "We'll include this with your shared cart.") + "</p>" +
      '<form data-sc-form><div class="sc-grid">' + field("firstName", t("first_name", "First name"), {required:true}) + field("lastName", t("last_name", "Last name")) + "</div>" +
      field("address1", t("address1", "Address"), {required:true}) +
      '<div class="sc-grid">' + field("city", t("city", "City"), {required:true}) + field("province", t("province", "Province / State")) + "</div>" +
      '<div class="sc-grid">' + field("zip", t("zip", "ZIP / Postal code"), {required:true}) + field("country", t("country", "Country")) + "</div>" +
      field("phone", t("phone", "Phone"), {type:"tel"}) +
      '<button type="submit" class="sc-btn sc-btn--primary" data-sc-submit>' + t("generate_link", "Generate link") + '</button>' +
      '<div class="sc-status" role="status"></div></form>');
    modal.querySelector("[data-sc-close]").addEventListener("click", function () { closeModal(modal); });
    modal.querySelector("[data-sc-form]").addEventListener("submit", function (e) {
      e.preventDefault();
      var fd = new FormData(e.target), address = {};
      fd.forEach(function (v, k) { if (String(v).trim()) address[k] = String(v).trim(); });
      onSubmit(address, modal);
    });
  }
  function showResultModal(title, subtitle, link) {
    var modal = overlay(
      '<button class="sc-close" data-sc-close aria-label="' + t("close", "Close") + '">&times;</button>' +
      "<h2>" + title + "</h2><p class=\"sc-sub\">" + subtitle + "</p>" +
      '<div class="sc-result"><input type="text" readonly value="' + link.replace(/"/g, "&quot;") + '" data-sc-link />' +
      '<button class="sc-btn sc-btn--ghost" data-sc-copy>' + t("copy_link", "Copy") + '</button></div><div class="sc-status" role="status"></div>');
    modal.querySelector("[data-sc-close]").addEventListener("click", function () { closeModal(modal); });
    var input = modal.querySelector("[data-sc-link]");
    input.addEventListener("focus", function () { input.select(); });
    modal.querySelector("[data-sc-copy]").addEventListener("click", async function () {
      var statusEl = modal.querySelector(".sc-status");
      try {
        if (navigator.share) { await navigator.share({ title: "My cart", url: link }); }
        else { await navigator.clipboard.writeText(link); setStatus(statusEl, t("copied", "Link copied!"), false); }
      } catch (e) { input.select(); document.execCommand("copy"); setStatus(statusEl, t("copied", "Link copied!"), false); }
    });
  }
  function boot() { document.querySelectorAll("[data-share-cart]").forEach(init); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
