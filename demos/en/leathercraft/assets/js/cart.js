// core/web_builder/templates/craft_minimalist/assets/js/cart.js
// Автономная корзина интернет-магазина (LocalStorage + Direct Checkout в мессенджеры)

(function () {
  "use strict";

  const STORAGE_KEY = "omnicraft_cart";

  function getCart() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch (e) {
      return [];
    }
  }

  function saveCart(cart) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    } catch (e) {
      console.error("Не удалось сохранить корзину в LocalStorage", e);
    }
    updateCartUI();
    initCheckoutPage();
  }

  async function refreshCheckoutCart(catalogUrl) {
    try {
      const response = await fetch(catalogUrl, { cache: "no-cache" });
      if (!response.ok) throw new Error("Catalog unavailable");
      const { products } = await response.json();
      const catalog = new Map(products.map((product) => [String(product.id), product]));
      const cart = getCart();
      if (!cart.length) {
        alert("Корзина пуста.");
        return false;
      }

      const quantities = new Map();
      for (const item of cart) {
        const id = String(item.id);
        quantities.set(id, (quantities.get(id) || 0) + Number(item.quantity || 1));
      }
      const unavailable = new Set();
      const refreshed = cart.map((item) => {
        const id = String(item.id);
        const product = catalog.get(id);
        if (!product?.is_purchasable || (!product.allow_backorder && quantities.get(id) > product.available_quantity)) {
          unavailable.add(product?.name || item.name);
          return item;
        }
        return { ...item, name: product.name, slug: product.slug };
      });
      saveCart(refreshed);
      if (unavailable.size) {
        alert("Изменилось наличие. Уберите недоступные позиции или уменьшите количество: " +
          [...unavailable].join(", "));
        return false;
      }
      return true;
    } catch (error) {
      console.error("Could not check the storefront catalog:", error);
      alert("Не удалось проверить наличие. Повторите попытку.");
      return false;
    }
  }

  function showCheckoutSuccess(orderNum) {
    saveCart([]);
    const modal = document.getElementById("order-success-modal");
    const orderNumEl = document.getElementById("success-order-num");
    if (orderNumEl) orderNumEl.textContent = orderNum;
    if (modal) {
      modal.style.display = "flex";
    } else {
      alert(`Заказ ${orderNum} успешно оформлен! Мастер свяжется с вами.`);
      window.location.href = "./";
    }
  }

  function getItemKey(item) {
    const optStr = item.options ? JSON.stringify(item.options) : "";
    return `${item.id}_${optStr}`;
  }

  function addToCart(item, quantity = 1) {
    const cart = getCart();
    const key = getItemKey(item);
    const existingIndex = cart.findIndex((i) => getItemKey(i) === key);

    if (existingIndex > -1) {
      cart[existingIndex].quantity = (cart[existingIndex].quantity || 1) + quantity;
    } else {
      cart.push({
        id: item.id,
        name: item.name,
        slug: item.slug,
        price: parseFloat(item.price) || 0,
        thumb: item.thumb || "",
        options: item.options || {},
        selected_variants: item.selected_variants || [],
        shipping_class: item.shipping_class || "standard",
        shipping_length_mm: parseInt(item.shipping_length_mm || item.shipping_length, 10) || 0,
        shipping_width_mm: parseInt(item.shipping_width_mm || item.shipping_width, 10) || 0,
        shipping_height_mm: parseInt(item.shipping_height_mm || item.shipping_height, 10) || 0,
        shipping_weight_g: parseInt(item.shipping_weight_g || item.shipping_weight, 10) || 0,
        package_type_id: item.package_type_id ? parseInt(item.package_type_id, 10) : null,
        is_digital: Boolean(item.is_digital),
        quantity: Math.max(1, quantity),
      });
    }

    saveCart(cart);
    openCart();
  }

  function updateQuantity(key, delta) {
    let cart = getCart();
    const index = cart.findIndex((i) => getItemKey(i) === key);
    if (index > -1) {
      cart[index].quantity += delta;
      if (cart[index].quantity <= 0) {
        cart.splice(index, 1);
      }
      saveCart(cart);
    }
  }

  function removeFromCart(key) {
    let cart = getCart();
    cart = cart.filter((i) => getItemKey(i) !== key);
    saveCart(cart);
  }

  function formatPrice(num, symbol = "₽") {
    return `${Math.round(num).toLocaleString("ru-RU")} ${symbol}`;
  }

  function escapeTelegramHtml(value) {
    return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  }

  function cleanTgUsername(raw) {
    let val = String(raw || "").trim();
    val = val.replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, "");
    val = val.replace(/^@+/, "");
    return val.split(/[/?#]/)[0].trim();
  }

  function getDefaultPhoneRegion() {
    const lang = (document.documentElement.lang || "ru").toLowerCase();
    return lang.startsWith("en") ? "US" : "RU";
  }

  function normalizeWaDigits(raw) {
    const text = String(raw || "").trim();
    if (!text) return "";
    const lib = window.libphonenumber;
    if (lib && typeof lib.parsePhoneNumberFromString === "function") {
      try {
        const parsed = lib.parsePhoneNumberFromString(text, getDefaultPhoneRegion());
        if (parsed && parsed.number) {
          return String(parsed.number).replace(/\D/g, "");
        }
      } catch (e) {}
    }
    const digits = text.replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("8")) {
      return `7${digits.slice(1)}`;
    }
    return digits;
  }

  function formatPhoneAsYouTypeJs(raw, region) {
    const text = String(raw || "");
    if (!text.trim()) return "";
    const lib = window.libphonenumber;
    if (!lib || typeof lib.AsYouType !== "function") return text;
    const targetRegion = region || getDefaultPhoneRegion();
    const cleaned = text.trim().startsWith("+")
      ? `+${text.replace(/\D/g, "")}`
      : text.replace(/\D/g, "");
    if (!cleaned) return "";
    return new lib.AsYouType(targetRegion).input(cleaned);
  }

  function formatPhoneDisplayJs(raw, region) {
    const text = String(raw || "").trim();
    if (!text) return "";
    const lib = window.libphonenumber;
    if (!lib || typeof lib.parsePhoneNumberFromString !== "function") return text;
    const targetRegion = region || getDefaultPhoneRegion();
    try {
      const parsed = lib.parsePhoneNumberFromString(text, targetRegion);
      if (parsed && (parsed.isValid() || (typeof parsed.isPossible === "function" && parsed.isPossible()))) {
        return parsed.formatInternational();
      }
    } catch (e) {}
    return text;
  }

  function attachCheckoutPhoneFormatter(inputEl) {
    if (!inputEl || inputEl.dataset.phoneFormatterAttached === "1") return;
    inputEl.dataset.phoneFormatterAttached = "1";
    let prevValue = inputEl.value || "";

    inputEl.addEventListener("input", () => {
      const raw = inputEl.value || "";
      const rawDigits = raw.replace(/\D/g, "");
      const prevDigits = prevValue.replace(/\D/g, "");

      if (raw.length < prevValue.length && rawDigits === prevDigits && prevDigits !== "") {
        prevValue = raw;
        return;
      }

      const selStart = inputEl.selectionStart;
      const beforeCursor = typeof selStart === "number" ? raw.slice(0, selStart) : raw;
      const tokensBefore = (beforeCursor.match(/[+\d]/g) || []).length;

      const formatted = formatPhoneAsYouTypeJs(raw);
      prevValue = formatted;
      if (formatted && formatted !== raw) {
        inputEl.value = formatted;
        if (typeof selStart === "number" && typeof inputEl.setSelectionRange === "function") {
          let seen = 0;
          let nextPos = formatted.length;
          for (let i = 0; i < formatted.length; i++) {
            if (/[+\d]/.test(formatted[i])) {
              seen++;
            }
            if (seen >= tokensBefore) {
              nextPos = i + 1;
              break;
            }
          }
          if (tokensBefore === 0) nextPos = 0;
          inputEl.setSelectionRange(nextPos, nextPos);
        }
      }
    });

    inputEl.addEventListener("blur", () => {
      const raw = (inputEl.value || "").trim();
      if (!raw) {
        prevValue = "";
        return;
      }
      const formatted = formatPhoneDisplayJs(raw);
      prevValue = formatted;
      if (formatted && formatted !== inputEl.value) {
        inputEl.value = formatted;
      }
    });
  }

  function openCart() {
    document.body.classList.add("cart-open");
    const drawer = document.querySelector(".cart-drawer");
    const backdrop = document.querySelector(".cart-modal-backdrop");
    if (drawer) drawer.classList.add("open");
    if (backdrop) backdrop.classList.add("open");
  }

  function closeCart() {
    document.body.classList.remove("cart-open");
    const drawer = document.querySelector(".cart-drawer");
    const backdrop = document.querySelector(".cart-modal-backdrop");
    if (drawer) drawer.classList.remove("open");
    if (backdrop) backdrop.classList.remove("open");
  }

  function updateCartUI() {
    const cart = getCart();
    const countEls = document.querySelectorAll(".cart-count, .cart-badge");
    const totalCount = cart.reduce((acc, i) => acc + (i.quantity || 1), 0);

    countEls.forEach((el) => {
      el.textContent = totalCount;
      if (el.classList.contains("cart-badge")) {
        if (totalCount > 0) {
          el.style.setProperty("display", "inline-flex", "important");
          el.classList.add("has-items");
        } else {
          el.style.setProperty("display", "none", "important");
          el.classList.remove("has-items");
        }
      }
    });

    const itemsContainer = document.querySelector(".cart-items");
    const totalEl = document.querySelector(".cart-total-amount");
    const tgBtn = document.querySelector(".btn-checkout-tg");
    const waBtn = document.querySelector(".btn-checkout-wa");
    const webBtn = document.querySelector(".btn-checkout");
    const configEl = document.getElementById("store-meta-config");
    const currencySymbol = configEl ? (configEl.dataset.currency || "₽") : "₽";

    if (!itemsContainer) return;

    if (cart.length === 0) {
      itemsContainer.innerHTML = '<div style="text-align: center; color: var(--color-text-muted); padding: 3rem 0;">Корзина пока пуста</div>';
      if (totalEl) totalEl.textContent = `0 ${currencySymbol}`;
      if (tgBtn) tgBtn.style.display = "none";
      if (waBtn) waBtn.style.display = "none";
      if (webBtn) webBtn.style.display = "none";
      return;
    }

    let totalSum = 0;
    let itemsHtml = "";

    cart.forEach((item) => {
      const key = getItemKey(item);
      const itemSum = item.price * item.quantity;
      totalSum += itemSum;

      let optBadge = "";
      if (item.options && Object.keys(item.options).length > 0) {
        const parts = Object.entries(item.options).map(([k, v]) => `${k}: ${v}`);
        optBadge = `<div class="cart-item-opt">${parts.join(", ")}</div>`;
      }

      itemsHtml += `
        <div class="cart-item" data-key="${key}">
          <img src="${item.thumb || 'assets/images/placeholder.webp'}" alt="${item.name}" class="cart-item-img" />
          <div class="cart-item-info">
            <div class="cart-item-name">${item.name}</div>
            ${optBadge}
            <div class="cart-item-price">${formatPrice(item.price)}</div>
            <div class="cart-item-controls">
              <button type="button" class="btn-qty btn-minus" data-key="${key}">−</button>
              <span style="font-weight: 600; min-width: 1.5rem; text-align: center;">${item.quantity}</span>
              <button type="button" class="btn-qty btn-plus" data-key="${key}">+</button>
              <button type="button" class="btn-qty btn-remove" data-key="${key}" style="margin-left: auto; color: #ef4444;" title="Удалить">✕</button>
            </div>
          </div>
        </div>
      `;
    });

    itemsContainer.innerHTML = itemsHtml;
    if (totalEl) totalEl.textContent = formatPrice(totalSum);

    // Поддержка автономной страницы чекаута (/checkout/)
    const checkoutItemsEl = document.getElementById("checkout-items-list");
    const checkoutGoodsSumEl = document.getElementById("summary-goods-sum");
    const checkoutFinalTotalEl = document.getElementById("summary-final-total");
    const checkoutHiddenJson = document.getElementById("order-items-json");
    const checkoutHiddenTotal = document.getElementById("order-total-price");

    if (checkoutItemsEl) {
      if (cart.length === 0) {
        checkoutItemsEl.innerHTML = '<div style="color: var(--color-text-muted); padding: 1rem 0;">Корзина пока пуста</div>';
      } else {
        let chHtml = "";
        cart.forEach((item) => {
          let optBadge = "";
          if (item.options && Object.keys(item.options).length > 0) {
            const parts = Object.entries(item.options).map(([k, v]) => `${k}: ${v}`);
            optBadge = `<div class="checkout-item-opt" style="font-size: 12px; color: var(--color-text-muted); margin-top: 2px;">${parts.join(", ")}</div>`;
          }
          chHtml += `
            <div class="checkout-item-row" style="display: flex; justify-content: space-between; margin-bottom: 0.75rem; font-size: 14px; border-bottom: 1px solid var(--color-border); padding-bottom: 0.5rem;">
              <div>
                <strong>${item.name}</strong> × ${item.quantity}
                ${optBadge}
              </div>
              <div style="font-weight: 600;">${formatPrice(item.price * item.quantity)}</div>
            </div>
          `;
        });
        checkoutItemsEl.innerHTML = chHtml;
      }
      if (checkoutGoodsSumEl) checkoutGoodsSumEl.textContent = formatPrice(totalSum);
      if (checkoutFinalTotalEl) checkoutFinalTotalEl.textContent = formatPrice(totalSum);
      if (checkoutHiddenJson) checkoutHiddenJson.value = JSON.stringify(cart);
      if (checkoutHiddenTotal) checkoutHiddenTotal.value = totalSum.toString();
    }

    // Подготовка текста заказа для мессенджеров
    const tgUsername = configEl ? (configEl.dataset.telegram || "").trim() : "";
    const waPhone = configEl ? (configEl.dataset.whatsapp || "").trim() : "";
    const showMessenger = configEl ? configEl.dataset.ctaShowMessenger !== "0" : true;
    const showWeb = configEl ? configEl.dataset.ctaShowWeb !== "0" : true;

    if (webBtn) {
      // Если мессенджер скрыт или нет контактов, веб-кнопка обязательна
      webBtn.style.display = (showWeb || !showMessenger || (!tgUsername && !waPhone)) ? "block" : "none";
    }

    let orderMsg = "Здравствуйте! Хочу оформить заказ из витрины:\n\n";
    cart.forEach((item, idx) => {
      let optStr = "";
      if (item.options && Object.keys(item.options).length > 0) {
        optStr = ` (${Object.entries(item.options).map(([k, v]) => `${k}: ${v}`).join(", ")})`;
      }
      orderMsg += `${idx + 1}. ${item.name}${optStr} — ${item.quantity} шт. × ${formatPrice(item.price, currencySymbol)}\n`;
    });
    orderMsg += `\n───────────────────────────────\nИтого к оплате: ${formatPrice(totalSum, currencySymbol)}`;

    if (!showMessenger) {
      if (tgBtn) tgBtn.style.display = "none";
      if (waBtn) waBtn.style.display = "none";
    } else {
      if (tgBtn) {
        const cleanTg = cleanTgUsername(tgUsername);
        if (cleanTg) {
          tgBtn.style.display = "block";
          tgBtn.href = `https://t.me/${cleanTg}?text=${encodeURIComponent(orderMsg)}`;
        } else {
          tgBtn.style.display = "none";
        }
      }

      if (waBtn) {
        const cleanWa = normalizeWaDigits(waPhone);
        if (cleanWa) {
          waBtn.style.display = "block";
          waBtn.href = `https://wa.me/${cleanWa}?text=${encodeURIComponent(orderMsg)}`;
        } else {
          waBtn.style.display = "none";
        }
      }
    }
  }


  // Инициализация автономной страницы оформления заказа (/checkout/)
  function initCheckoutPage() {
    const form = document.getElementById("checkout-form");
    if (!form) return;

    const goodsSumEl = document.getElementById("summary-goods-sum");
    const deliverySumEl = document.getElementById("summary-delivery-sum");
    const parcelRowEl = document.getElementById("summary-parcel-row");
    const parcelInfoEl = document.getElementById("summary-parcel-info");
    const freeHintRowEl = document.getElementById("summary-free-hint-row");
    const freeHintTextEl = document.getElementById("summary-free-hint-text");
    const feeRowEl = document.getElementById("summary-payment-fee-row");
    const feeLabelEl = document.getElementById("summary-payment-fee-label");
    const feeSumEl = document.getElementById("summary-payment-fee-sum");
    const finalTotalEl = document.getElementById("summary-final-total");

    const hiddenTotalPrice = document.getElementById("order-total-price");
    const hiddenDeliveryId = document.getElementById("selected-delivery-id");
    const hiddenDeliveryCode = document.getElementById("selected-delivery-code");
    const hiddenDeliveryTitle = document.getElementById("selected-delivery-title");
    const hiddenDeliveryPrice = document.getElementById("selected-delivery-price");
    const hiddenDeliveryRegion = document.getElementById("selected-delivery-region");
    const hiddenParcelSummary = document.getElementById("order-parcel-summary");
    const hiddenPaymentId = document.getElementById("selected-payment-id");
    const hiddenPaymentCode = document.getElementById("selected-payment-code");
    const hiddenPaymentTitle = document.getElementById("selected-payment-title");
    const hiddenPaymentFee = document.getElementById("selected-payment-fee");

    const regionSelect = document.getElementById("delivery-region-select");
    const addressGroup = document.getElementById("delivery-address-group");
    const regionGroup = document.getElementById("delivery-region-group");

    let shippingPackages = [];
    try {
      const pkgScript = document.getElementById("checkout-shipping-packages");
      if (pkgScript && pkgScript.textContent) {
        shippingPackages = JSON.parse(pkgScript.textContent) || [];
      }
    } catch (e) {
      shippingPackages = [];
    }

    const messengerBtn = document.getElementById("btn-messenger-order");

    function getCartGoodsTotal() {
      const cart = getCart();
      return cart.reduce((acc, item) => acc + (parseFloat(item.price) || 0) * (parseInt(item.quantity, 10) || 1), 0);
    }

    function matchZoneForRegion(zones, regionName) {
      if (!Array.isArray(zones) || zones.length === 0 || !regionName) return null;
      const target = regionName.trim().toLowerCase();
      if (!target) return null;
      return (
        zones.find((z) => {
          const regions = Array.isArray(z.regions) ? z.regions : [];
          return regions.some((r) => {
            const rl = String(r || "").trim().toLowerCase();
            return rl && (rl === target || target.includes(rl) || rl.includes(target));
          });
        }) || null
      );
    }

    function computeDeliveryForRadio(radio, regionName, goodsTotal, cart) {
      const isDigitalOnly = cart.length > 0 && cart.every((it) => Boolean(it.is_digital));
      if (isDigitalOnly) {
        return {
          price: 0,
          freeFrom: 0,
          estDays: "Мгновенно",
          billableKg: 0,
          parcelText: "Цифровой товар",
          isDigitalOnly: true,
        };
      }

      const physicalItems = cart.filter((it) => !it.is_digital);
      const divisor = parseInt(radio.dataset.divisor, 10) || 5000;
      const baseWeightG = parseInt(radio.dataset.baseWeightG, 10) || 1000;

      let zones = [];
      try {
        zones = JSON.parse(radio.dataset.zones || "[]") || [];
      } catch (e) {
        zones = [];
      }
      const matchedZone = matchZoneForRegion(zones, regionName);

      const basePrice = matchedZone ? parseFloat(matchedZone.price) || 0 : parseFloat(radio.dataset.price) || 0;
      const extraKgPrice = matchedZone
        ? parseFloat(matchedZone.extra_kg_price) || 0
        : parseFloat(radio.dataset.extraKgPrice) || 0;
      const freeFrom = matchedZone
        ? parseFloat(matchedZone.free_from_amount) || 0
        : parseFloat(radio.dataset.freeFrom) || 0;
      const estDays = (matchedZone && matchedZone.estimated_days) || radio.dataset.estimatedDays || "";

      let parcel = null;
      if (window.CartPacker && typeof window.CartPacker.calculatePackaging === "function" && physicalItems.length > 0) {
        parcel = window.CartPacker.calculatePackaging(physicalItems, shippingPackages, divisor);
      }

      const billableKg = parcel ? parseFloat(parcel.total_billable_weight_kg) || 0 : 0;
      const billableG = Math.round(billableKg * 1000);
      const extraKgSteps =
        extraKgPrice > 0 && billableG > baseWeightG ? Math.ceil((billableG - baseWeightG) / 1000) : 0;
      const rateWithWeight = basePrice + extraKgSteps * extraKgPrice;
      const finalPrice = freeFrom > 0 && goodsTotal >= freeFrom ? 0 : rateWithWeight;

      let parcelText = "";
      if (parcel && billableKg > 0) {
        const boxName =
          parcel.standard_parcel && parcel.standard_parcel.box_name ? `${parcel.standard_parcel.box_name}, ` : "";
        parcelText = `${boxName}${billableKg.toFixed(2)} кг`;
      }

      return {
        price: finalPrice,
        freeFrom: freeFrom,
        estDays: estDays,
        billableKg: billableKg,
        parcelText: parcelText,
        isDigitalOnly: false,
      };
    }

    function refreshDeliveryCardsUI(regionName, goodsTotal, cart) {
      form.querySelectorAll('input[name="delivery_id"]').forEach((radio) => {
        const card = radio.closest(".delivery-option-card");
        if (!card) return;
        const res = computeDeliveryForRadio(radio, regionName, goodsTotal, cart);
        const priceEl = card.querySelector(".delivery-card-price");
        if (priceEl) {
          priceEl.textContent = res.price <= 0 ? "Бесплатно" : formatPrice(res.price);
        }
        const daysEl = card.querySelector(".delivery-card-days");
        if (daysEl) {
          if (res.estDays) {
            daysEl.textContent = `Срок: ${res.estDays}`;
            daysEl.style.display = "";
          } else {
            daysEl.style.display = "none";
          }
        }
      });
    }

    function updateOrderTotals() {
      const cart = getCart();
      const goodsTotal = getCartGoodsTotal();
      const selectedRegion = regionSelect ? (regionSelect.value || "").trim() : "";
      const checkedDelivery = form.querySelector('input[name="delivery_id"]:checked');
      const checkedPayment = form.querySelector('input[name="payment_id"]:checked');

      refreshDeliveryCardsUI(selectedRegion, goodsTotal, cart);

      let deliveryPrice = 0;
      let deliveryTitle = "Самовывоз / По согласованию";
      let deliveryCode = "standard";
      let deliveryId = "0";
      let deliveryCalc = { price: 0, freeFrom: 0, estDays: "", billableKg: 0, parcelText: "", isDigitalOnly: false };

      if (checkedDelivery) {
        deliveryId = checkedDelivery.value;
        deliveryCode = checkedDelivery.dataset.code || "";
        deliveryTitle = checkedDelivery.dataset.title || "";
        deliveryCalc = computeDeliveryForRadio(checkedDelivery, selectedRegion, goodsTotal, cart);
        deliveryPrice = deliveryCalc.price;
      }

      if (regionGroup) {
        regionGroup.style.display = deliveryCalc.isDigitalOnly ? "none" : "";
      }
      if (addressGroup) {
        addressGroup.style.display = deliveryCalc.isDigitalOnly ? "none" : "";
      }

      let paymentId = "0";
      let paymentCode = "standard";
      let paymentTitle = "Оплата по согласованию";
      let feePercent = 0;

      if (checkedPayment) {
        paymentId = checkedPayment.value;
        paymentCode = checkedPayment.dataset.code || "";
        paymentTitle = checkedPayment.dataset.title || "";
        feePercent = parseFloat(checkedPayment.dataset.feePercent) || 0;
      }

      const feeAmount = Math.round(goodsTotal * (feePercent / 100));
      const grandTotal = Math.max(0, goodsTotal + deliveryPrice + feeAmount);

      if (goodsSumEl) goodsSumEl.textContent = formatPrice(goodsTotal);
      if (deliverySumEl) deliverySumEl.textContent = deliveryPrice === 0 ? "Бесплатно" : formatPrice(deliveryPrice);

      if (parcelRowEl && parcelInfoEl) {
        if (deliveryCalc.parcelText) {
          parcelRowEl.style.display = "flex";
          parcelInfoEl.textContent = deliveryCalc.parcelText;
        } else {
          parcelRowEl.style.display = "none";
        }
      }

      if (freeHintRowEl && freeHintTextEl) {
        if (deliveryCalc.freeFrom > 0 && goodsTotal < deliveryCalc.freeFrom && deliveryPrice > 0) {
          const left = Math.ceil(deliveryCalc.freeFrom - goodsTotal);
          freeHintRowEl.style.display = "flex";
          freeHintTextEl.textContent = `До бесплатной доставки: ${formatPrice(left)}`;
        } else {
          freeHintRowEl.style.display = "none";
        }
      }

      if (feeRowEl) {
        if (feePercent !== 0) {
          feeRowEl.style.display = "flex";
          if (feeLabelEl) {
            feeLabelEl.textContent = feePercent > 0 ? `Комиссия (+${feePercent}%):` : `Скидка (${feePercent}%):`;
          }
          if (feeSumEl) {
            feeSumEl.textContent = formatPrice(feeAmount);
          }
        } else {
          feeRowEl.style.display = "none";
        }
      }

      if (finalTotalEl) finalTotalEl.textContent = formatPrice(grandTotal);

      if (hiddenTotalPrice) hiddenTotalPrice.value = grandTotal.toString();
      if (hiddenDeliveryId) hiddenDeliveryId.value = deliveryId;
      if (hiddenDeliveryCode) hiddenDeliveryCode.value = deliveryCode;
      if (hiddenDeliveryTitle) hiddenDeliveryTitle.value = deliveryTitle;
      if (hiddenDeliveryPrice) hiddenDeliveryPrice.value = deliveryPrice.toString();
      if (hiddenDeliveryRegion) hiddenDeliveryRegion.value = selectedRegion;
      if (hiddenParcelSummary) hiddenParcelSummary.value = deliveryCalc.parcelText || "";
      if (hiddenPaymentId) hiddenPaymentId.value = paymentId;
      if (hiddenPaymentCode) hiddenPaymentCode.value = paymentCode;
      if (hiddenPaymentTitle) hiddenPaymentTitle.value = paymentTitle;
      if (hiddenPaymentFee) hiddenPaymentFee.value = feeAmount.toString();
    }

    function filterPaymentsForSelectedDelivery() {
      const checkedDelivery = form.querySelector('input[name="delivery_id"]:checked');
      if (!checkedDelivery) return;

      let allowedPayments = [];
      try {
        const rawAllowed = checkedDelivery.dataset.allowedPayments;
        if (rawAllowed) {
          allowedPayments = JSON.parse(rawAllowed);
        }
      } catch (e) {
        allowedPayments = [];
      }

      const paymentCards = form.querySelectorAll(".payment-option-card");
      const hasAllowedRestriction = Array.isArray(allowedPayments) && allowedPayments.length > 0;
      let currentlyCheckedAllowed = false;
      let firstAvailableRadio = null;

      paymentCards.forEach((card) => {
        const pId = parseInt(card.dataset.paymentId || "0", 10);
        const radio = card.querySelector('input[name="payment_id"]');
        const isAllowed = !hasAllowedRestriction || allowedPayments.includes(pId);

        if (isAllowed) {
          card.style.display = "flex";
          if (radio) {
            radio.disabled = false;
            if (!firstAvailableRadio) firstAvailableRadio = radio;
            if (radio.checked) currentlyCheckedAllowed = true;
          }
        } else {
          card.style.display = "none";
          if (radio) {
            radio.disabled = true;
            if (radio.checked) radio.checked = false;
          }
        }
      });

      if (!currentlyCheckedAllowed && firstAvailableRadio) {
        firstAvailableRadio.checked = true;
      }

      updateOrderTotals();
    }

    filterPaymentsForSelectedDelivery();

    if (form.dataset.checkoutInitialized === "1") return;
    form.dataset.checkoutInitialized = "1";

    const clientPhoneInput = document.getElementById("client-phone");
    attachCheckoutPhoneFormatter(clientPhoneInput);

    form.querySelectorAll('input[name="delivery_id"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        filterPaymentsForSelectedDelivery();
      });
    });

    if (regionSelect) {
      regionSelect.addEventListener("change", () => {
        updateOrderTotals();
      });
    }

    form.querySelectorAll('input[name="payment_id"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        updateOrderTotals();
      });
    });

    // Обработка сценария подарка
    const isGiftCb = document.getElementById("is-gift-checkbox");
    const giftFieldsGroup = document.getElementById("gift-fields-group");
    const recipientNameInput = document.getElementById("recipient-name");
    const recipientPhoneInput = document.getElementById("recipient-phone");
    attachCheckoutPhoneFormatter(recipientPhoneInput);
    if (isGiftCb && giftFieldsGroup) {
      isGiftCb.addEventListener("change", () => {
        const isGift = isGiftCb.checked;
        giftFieldsGroup.style.display = isGift ? "block" : "none";
        if (recipientNameInput) recipientNameInput.required = isGift;
        if (recipientPhoneInput) recipientPhoneInput.required = isGift;
      });
    }

    // Обработка блока плательщика
    const billingSameCb = document.getElementById("billing-same-checkbox");
    const billingFieldsGroup = document.getElementById("billing-fields-group");
    const payerNameInput = document.getElementById("payer-name");
    const payerPhoneInput = document.getElementById("payer-phone");
    const payerEmailInput = document.getElementById("payer-email");
    attachCheckoutPhoneFormatter(payerPhoneInput);
    if (billingSameCb && billingFieldsGroup) {
      billingSameCb.addEventListener("change", () => {
        const isSeparate = !billingSameCb.checked;
        billingFieldsGroup.style.display = isSeparate ? "block" : "none";
        if (payerNameInput) payerNameInput.required = isSeparate;
        if (payerPhoneInput) payerPhoneInput.required = isSeparate;
        if (payerEmailInput) payerEmailInput.required = isSeparate;
      });
    }

    const consentCb = document.getElementById("consent-152fz");
    const clientNameInput = document.getElementById("client-name");
    const clientEmailInput = document.getElementById("client-email");
    const deliveryAddressInput = document.getElementById("delivery-address");
    const orderCommentInput = document.getElementById("order-comment");
    const telegramError = document.getElementById("checkout-telegram-error");
    const telegramFallback = document.getElementById("checkout-telegram-fallback");

    if (messengerBtn) {
      messengerBtn.addEventListener("click", async () => {
        if (consentCb && !consentCb.checked) {
          alert("Пожалуйста, подтвердите согласие на обработку персональных данных и условия оферты.");
          consentCb.focus();
          return;
        }

        const clientName = (document.getElementById("client-name")?.value || "").trim();
        const clientPhone = formatPhoneDisplayJs((document.getElementById("client-phone")?.value || "").trim());
        const clientEmail = (document.getElementById("client-email")?.value || "").trim();
        const deliveryAddress = (document.getElementById("delivery-address")?.value || "").trim();
        const comment = (document.getElementById("order-comment")?.value || "").trim();

        if (!clientName || !clientPhone) {
          alert("Пожалуйста, укажите имя и телефон для связи.");
          return;
        }

        if (isGiftCb && isGiftCb.checked) {
          const recName = (recipientNameInput?.value || "").trim();
          const recPhone = (recipientPhoneInput?.value || "").trim();
          if (!recName || !recPhone) {
            alert("Пожалуйста, укажите имя и телефон получателя подарка.");
            return;
          }
        }

        if (billingSameCb && !billingSameCb.checked) {
          const pName = (payerNameInput?.value || "").trim();
          const pPhone = (payerPhoneInput?.value || "").trim();
          const pEmail = (payerEmailInput?.value || "").trim();
          if (!pName || !pPhone || !pEmail) {
            alert("Пожалуйста, заполните данные плательщика.");
            return;
          }
        }

        messengerBtn.disabled = true;
        const canOrder = await refreshCheckoutCart(form.dataset.catalogUrl);
        messengerBtn.disabled = false;
        if (!canOrder) return;
        const cart = getCart();

        const checkedDelivery = form.querySelector('input[name="delivery_id"]:checked');
        const deliveryTitle = checkedDelivery ? checkedDelivery.dataset.title || "Самовывоз" : "Самовывоз";
        const deliveryPrice = hiddenDeliveryPrice ? parseFloat(hiddenDeliveryPrice.value) || 0 : 0;

        const checkedPayment = form.querySelector('input[name="payment_id"]:checked');
        const paymentTitle = checkedPayment ? checkedPayment.dataset.title || "По согласованию" : "По согласованию";
        const grandTotal = hiddenTotalPrice ? hiddenTotalPrice.value : getCartGoodsTotal().toString();

        let msg = "🛍️ *Новый заказ с сайта:*\n\n";
        msg += `👤 *Клиент:* ${clientName}\n`;
        msg += `📞 *Телефон:* ${clientPhone}\n`;
        if (clientEmail) {
          msg += `✉️ *Email:* ${clientEmail}\n`;
        }

        // Подарок
        if (isGiftCb && isGiftCb.checked) {
          const recName = (recipientNameInput?.value || "").trim();
          const recPhone = (recipientPhoneInput?.value || "").trim();
          const giftDate = (document.getElementById("gift-delivery-date")?.value || "").trim();
          const isSurprise = document.getElementById("is-surprise-checkbox")?.checked;
          const giftCard = (document.getElementById("gift-card-text")?.value || "").trim();

          msg += `\n🎁 *Заказ в подарок:*\n`;
          if (recName) msg += `• Получатель: ${recName}\n`;
          if (recPhone) msg += `• Тел. получателя: ${recPhone}\n`;
          if (giftDate) msg += `• Дата вручения: ${giftDate}\n`;
          if (isSurprise) msg += `• Режим: Сюрприз (без SMS получателю)\n`;
          if (giftCard) msg += `• Открытка: "${giftCard}"\n`;
        }

        // Плательщик
        if (billingSameCb && !billingSameCb.checked) {
          const pName = (payerNameInput?.value || "").trim();
          const pPhone = (payerPhoneInput?.value || "").trim();
          const pEmail = (payerEmailInput?.value || "").trim();
          msg += `\n🧾 *Плательщик:*\n`;
          if (pName) msg += `• Имя: ${pName}\n`;
          if (pPhone) msg += `• Телефон: ${pPhone}\n`;
          if (pEmail) msg += `• Email: ${pEmail}\n`;
        }

        msg += `\n🚚 *Доставка:* ${deliveryTitle} (${deliveryPrice === 0 ? "Бесплатно" : formatPrice(deliveryPrice)})\n`;
        const selReg = hiddenDeliveryRegion ? hiddenDeliveryRegion.value.trim() : "";
        if (selReg) {
          msg += `🗺️ *Регион:* ${selReg}\n`;
        }
        if (deliveryAddress) {
          msg += `📍 *Адрес:* ${deliveryAddress}\n`;
        }
        const parcelNote = hiddenParcelSummary ? hiddenParcelSummary.value.trim() : "";
        if (parcelNote) {
          msg += `📦 *Посылка:* ${parcelNote}\n`;
        }
        msg += `💳 *Оплата:* ${paymentTitle}\n`;
        msg += "\n📦 *Состав заказа:*\n";

        cart.forEach((it, idx) => {
          let optStr = "";
          if (it.options && Object.keys(it.options).length > 0) {
            optStr = ` (${Object.entries(it.options)
              .map(([k, v]) => `${k}: ${v}`)
              .join(", ")})`;
          }
          msg += `${idx + 1}. ${it.name}${optStr} — ${it.quantity} шт. × ${formatPrice(it.price)}\n`;
        });

        if (comment) {
          msg += `\n💬 *Комментарий:* ${comment}\n`;
        }

        msg += `\n💰 *Итого к оплате:* ${formatPrice(parseFloat(grandTotal))}`;

        const configEl = document.getElementById("store-meta-config");
        const tgUsername = configEl ? configEl.dataset.telegram : "";
        const waPhone = configEl ? configEl.dataset.whatsapp : "";

        const cleanTg = cleanTgUsername(tgUsername);
        const cleanWa = normalizeWaDigits(waPhone);

        if (cleanTg) {
          window.location.assign(`https://t.me/${cleanTg}?text=${encodeURIComponent(msg)}`);
        } else if (cleanWa) {
          window.location.assign(`https://wa.me/${cleanWa}?text=${encodeURIComponent(msg)}`);
        }
      });
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (consentCb && !consentCb.checked) {
        alert("Пожалуйста, подтвердите согласие на обработку персональных данных и условия оферты.");
        consentCb.focus();
        return;
      }

      const configEl = document.getElementById("store-meta-config");
      const orderChannel = configEl ? (configEl.dataset.orderChannel || "telegram") : "telegram";

      const btnSubmit = document.getElementById("btn-submit-order");
      if (btnSubmit?.disabled) return;
      if (telegramError) telegramError.textContent = "";
      if (telegramFallback) telegramFallback.hidden = true;
      const originalBtnText = btnSubmit ? btnSubmit.textContent : "";
      if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.textContent = "Отправка заказа...";
      }

      try {
        if (!await refreshCheckoutCart(form.dataset.catalogUrl)) return;
        if (orderChannel === "php_host" || orderChannel === "php") {
          const response = await fetch(form.action, { method: "POST", body: new FormData(form) });
          const result = await response.json();
          if (!response.ok || !result.success) {
            alert(result.error || "Не удалось оформить заказ. Повторите попытку.");
            return;
          }
          showCheckoutSuccess(result.order_id);
          return;
        }
        if (orderChannel !== "telegram") {
          alert("Этот способ оформления заказа недоступен. Свяжитесь с продавцом.");
          return;
        }

        const clientName = (clientNameInput?.value || "").trim();
        const clientPhone = formatPhoneDisplayJs((clientPhoneInput?.value || "").trim());
        const clientEmail = (clientEmailInput?.value || "").trim();
        const deliveryAddress = (deliveryAddressInput?.value || "").trim();
        const comment = (orderCommentInput?.value || "").trim();

        const checkedDelivery = document.querySelector('input[name="delivery_id"]:checked');
        const deliveryId = checkedDelivery ? checkedDelivery.value : "0";
        const deliveryTitle = checkedDelivery ? checkedDelivery.dataset.title || "Стандартная доставка" : "Стандартная доставка";
        const deliveryPrice = checkedDelivery ? parseFloat(checkedDelivery.dataset.price) || 0 : 0;

        const checkedPayment = document.querySelector('input[name="payment_id"]:checked');
        const paymentId = checkedPayment ? checkedPayment.value : "0";
        const paymentTitle = checkedPayment ? checkedPayment.dataset.title || "По согласованию" : "По согласованию";
        const grandTotal = hiddenTotalPrice ? hiddenTotalPrice.value : getCartGoodsTotal().toString();
        const currency = configEl ? (configEl.dataset.currency || "₽") : "₽";

        // Генерация номера заказа: OC-ГГММ-СЛУЧАЙНЫЕ4ЦИФРЫ
        const now = new Date();
        const yr = String(now.getFullYear()).slice(-2);
        const mo = String(now.getMonth() + 1).padStart(2, "0");
        const rnd = String(Math.floor(1000 + Math.random() * 9000));
        const orderNum = `OC-${yr}${mo}-${rnd}`;

        const cart = getCart();
        const orderData = {
          order_num: orderNum,
          created_at: now.toISOString(),
          customer: {
            name: clientName,
            phone: clientPhone,
            email: clientEmail
          },
          delivery: {
            id: deliveryId,
            title: deliveryTitle,
            price: deliveryPrice,
            address: deliveryAddress
          },
          payment: {
            id: paymentId,
            title: paymentTitle
          },
          items: cart.map(it => ({
            id: it.id,
            name: it.name,
            quantity: it.quantity,
            price: it.price,
            options: it.options || {},
            selected_variants: it.selected_variants || []
          })),
          total_price: parseFloat(grandTotal),
          currency: currency,
          comment: comment
        };

        if (isGiftCb && isGiftCb.checked) {
          orderData.gift = {
            recipient_name: (recipientNameInput?.value || "").trim(),
            recipient_phone: formatPhoneDisplayJs((recipientPhoneInput?.value || "").trim()),
            delivery_date: (document.getElementById("gift-delivery-date")?.value || "").trim(),
            is_surprise: !!document.getElementById("is-surprise-checkbox")?.checked,
            card_text: (document.getElementById("gift-card-text")?.value || "").trim()
          };
        }

        if (billingSameCb && !billingSameCb.checked) {
          orderData.billing = {
            name: (payerNameInput?.value || "").trim(),
            phone: formatPhoneDisplayJs((payerPhoneInput?.value || "").trim()),
            email: (payerEmailInput?.value || "").trim()
          };
        }

        const e2eeEnabled = configEl ? configEl.dataset.e2eeEnabled === "1" : false;
        const pubKeyPem = configEl ? configEl.dataset.e2eePublicKey : "";
        let encryptedPackage = null;

        if (e2eeEnabled && pubKeyPem && window.OmniCraftCrypto && window.OmniCraftCrypto.isSupported()) {
          try {
            encryptedPackage = await window.OmniCraftCrypto.encryptPayload(orderData, pubKeyPem);
          } catch (cryptoErr) {
            console.warn("E2EE encryption failed, proceeding with standard delivery:", cryptoErr);
          }
        }

        // Telegram Bot
        const tgToken = configEl?.dataset.telegramBotToken?.trim();
        const tgChatId = configEl?.dataset.telegramChatId?.trim();
        if (!tgToken || !tgChatId) throw new Error("Telegram checkout is not configured");
        const tgMode = configEl ? (configEl.dataset.telegramCryptoMode || "encrypted") : "encrypted";

        const safeDeliveryTitle = escapeTelegramHtml(deliveryTitle);
        let messageText = "";
        if (tgMode === "encrypted" && encryptedPackage) {
          messageText = `🛍️ <b>Новый заказ: ${orderNum}</b>\n💰 <b>Итого:</b> ${escapeTelegramHtml(grandTotal)} ${escapeTelegramHtml(currency)}\n🚚 <b>Доставка:</b> ${safeDeliveryTitle}\n\n🔒 <i>Данные покупателя зашифрованы (E2EE):</i>\n<code>${escapeTelegramHtml(JSON.stringify(encryptedPackage))}</code>`;
        } else {
          messageText = `🛍️ <b>Новый заказ: ${orderNum}</b>\n👤 <b>Клиент:</b> ${escapeTelegramHtml(clientName)}\n📞 <b>Телефон:</b> ${escapeTelegramHtml(clientPhone)}\n`;
          if (clientEmail) messageText += `✉️ <b>Email:</b> ${escapeTelegramHtml(clientEmail)}\n`;
          if (deliveryAddress) messageText += `📍 <b>Адрес:</b> ${escapeTelegramHtml(deliveryAddress)}\n`;
          messageText += `🚚 <b>Доставка:</b> ${safeDeliveryTitle} (${deliveryPrice === 0 ? "Бесплатно" : formatPrice(deliveryPrice)})\n💳 <b>Оплата:</b> ${escapeTelegramHtml(paymentTitle)}\n`;
          messageText += `\n📦 <b>Состав заказа:</b>\n` + cart.map((it, idx) => `${idx + 1}. ${escapeTelegramHtml(it.name)} — ${escapeTelegramHtml(it.quantity)} шт. × ${formatPrice(it.price)} [ID:${escapeTelegramHtml(it.id)}]`).join("\n");
          if (comment) messageText += `\n\n💬 <b>Комментарий:</b> ${escapeTelegramHtml(comment)}`;
          messageText += `\n\n💰 <b>Итого к оплате:</b> ${formatPrice(parseFloat(grandTotal))}`;
        }

        const response = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: tgChatId,
            text: messageText,
            parse_mode: "HTML"
          })
        });
        if (!response.ok || (await response.json())?.ok !== true) {
          throw new Error("Telegram did not confirm the order");
        }

        showCheckoutSuccess(orderNum);
      } catch (err) {
        if (orderChannel === "telegram" && telegramError) {
          telegramError.textContent = telegramFallback
            ? "Не удалось подтвердить отправку заказа. Напишите продавцу в мессенджере."
            : "Не удалось подтвердить отправку заказа. Попробуйте ещё раз.";
          if (telegramFallback) telegramFallback.hidden = false;
        } else {
          console.error("Order submit error:", err);
          alert("Произошла ошибка при отправке заказа. Пожалуйста, оформите заказ через мессенджер.");
        }
      } finally {
        if (btnSubmit) {
          btnSubmit.disabled = false;
          btnSubmit.textContent = originalBtnText;
        }
      }
    });
  }

  // Делегирование событий клика
  document.addEventListener("DOMContentLoaded", () => {
    updateCartUI();
    initCheckoutPage();

    // Переключатель светлой / темной темы
    const themeBtn = document.getElementById("theme-toggle-btn");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => {
        const curTheme = document.documentElement.getAttribute("data-theme") || "light";
        const nextTheme = curTheme === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", nextTheme);
        if (document.body) {
          document.body.setAttribute("data-theme", nextTheme);
        }
        try {
          localStorage.setItem("omnicraft_theme", nextTheme);
        } catch (e) {}
      });
    }

    // Кнопка открытия корзины
    document.querySelectorAll(".btn-cart").forEach((btn) => {
      btn.addEventListener("click", openCart);
    });

    // Кнопки закрытия корзины
    document.querySelectorAll(".btn-close-cart, .cart-modal-backdrop").forEach((el) => {
      el.addEventListener("click", closeCart);
    });

    // Быстрая покупка с карточки в каталоге
    document.querySelectorAll("button.btn-buy-mini[data-id], button.btn-add-to-cart-mini[data-id]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const data = {
          id: btn.dataset.id,
          name: btn.dataset.name,
          slug: btn.dataset.slug,
          price: parseFloat(btn.dataset.price),
          thumb: btn.dataset.thumb,
          options: Object.fromEntries(Array.from(
            btn.closest("[data-product-id]")?.querySelectorAll(".card-option-select") || [],
            (select) => [select.dataset.optionName, select.value]
          )),
        };
        addToCart(data, 1);
      });
    });

    // Обработка кликов внутри корзины (плюс, минус, удалить)
    const cartDrawer = document.querySelector(".cart-drawer");
    if (cartDrawer) {
      cartDrawer.addEventListener("click", (e) => {
        const btnMinus = e.target.closest(".btn-minus");
        const btnPlus = e.target.closest(".btn-plus");
        const btnRemove = e.target.closest(".btn-remove");

        if (btnMinus) {
          updateQuantity(btnMinus.dataset.key, -1);
        } else if (btnPlus) {
          updateQuantity(btnPlus.dataset.key, 1);
        } else if (btnRemove) {
          removeFromCart(btnRemove.dataset.key);
        }
      });
    }

    // Добавление в корзину со страницы товара
    const btnDetailAdd = document.getElementById("btn-add-to-cart-detail");
    if (btnDetailAdd) {
      btnDetailAdd.addEventListener("click", () => {
        const prodId = btnDetailAdd.dataset.id;
        const prodName = btnDetailAdd.dataset.name;
        const prodSlug = btnDetailAdd.dataset.slug;
        const prodPrice = parseFloat(btnDetailAdd.dataset.price) || parseFloat(btnDetailAdd.dataset.basePrice) || 0;
        const prodThumb = btnDetailAdd.dataset.thumb;

        // Собираем выбранные опции (новые радио-кнопки и legacy селекты)
        const options = {};
        const selectedVariants = [];

        // 1. Новые структурированные радио-опции
        document.querySelectorAll(".option-radio:checked").forEach((radio) => {
          const optTitle = radio.dataset.optionTitle || radio.dataset.optionName || "Опция";
          const varName = radio.dataset.variantName || radio.value;
          const delta = parseFloat(radio.dataset.priceDelta) || 0;
          let deltaStr = "";
          if (delta > 0) {
            deltaStr = ` (+${delta} ₽)`;
          } else if (delta < 0) {
            deltaStr = ` (${delta} ₽)`;
          }
          options[optTitle] = `${varName}${deltaStr}`;

          selectedVariants.push({
            option_id: radio.dataset.optionId,
            option_title: optTitle,
            variant_id: radio.dataset.variantId || radio.value,
            name_snapshot: varName,
            price_delta: delta,
            price_delta_scaled: parseInt(radio.dataset.priceDeltaScaled, 10) || 0,
            weight_delta_g: parseInt(radio.dataset.weightDelta, 10) || 0,
            packaging_type_id: radio.dataset.packagingTypeId ? parseInt(radio.dataset.packagingTypeId, 10) : null,
          });
        });

        // 2. Устаревшие выпадающие списки (обратная совместимость)
        document.querySelectorAll(".option-select").forEach((sel) => {
          const optName = sel.dataset.optionName;
          if (optName && sel.value) {
            options[optName] = sel.value;
          }
        });

        const qtyInput = document.getElementById("detail-qty-input");
        const qty = qtyInput ? parseInt(qtyInput.value) || 1 : 1;

        const shipClass = btnDetailAdd.dataset.shippingClass || "standard";
        const shipL = parseInt(btnDetailAdd.dataset.shippingLength, 10) || 0;
        const shipW = parseInt(btnDetailAdd.dataset.shippingWidth, 10) || 0;
        const shipH = parseInt(btnDetailAdd.dataset.shippingHeight, 10) || 0;
        const shipWt = parseInt(btnDetailAdd.dataset.shippingWeight, 10) || 0;
        const pkgTypeId = btnDetailAdd.dataset.packageTypeId ? parseInt(btnDetailAdd.dataset.packageTypeId, 10) : null;
        const isDigital = btnDetailAdd.dataset.isDigital === "1";

        addToCart(
          {
            id: prodId,
            name: prodName,
            slug: prodSlug,
            price: prodPrice,
            thumb: prodThumb,
            options: options,
            selected_variants: selectedVariants,
            shipping_class: shipClass,
            shipping_length_mm: shipL,
            shipping_width_mm: shipW,
            shipping_height_mm: shipH,
            shipping_weight_g: shipWt,
            package_type_id: pkgTypeId,
            is_digital: isDigital,
          },
          qty
        );
      });
    }

    // Верхняя инфо-лента (Announcement Bar)
    const announcementBar = document.getElementById("site-announcement-bar");
    const announcementClose = document.getElementById("btn-close-announcement");
    if (announcementBar) {
      try {
        if (sessionStorage.getItem("omnicraft_ann_closed") === "1") {
          announcementBar.style.display = "none";
        }
      } catch (e) {}
      if (announcementClose) {
        announcementClose.addEventListener("click", () => {
          announcementBar.style.display = "none";
          try {
            sessionStorage.setItem("omnicraft_ann_closed", "1");
          } catch (e) {}
        });
      }
    }

    document.querySelectorAll("[data-contact-trigger]").forEach((button) => {
      const dialog = document.getElementById(button.getAttribute("aria-controls"));
      if (dialog) button.addEventListener("click", () => dialog.showModal());
    });
    document.querySelectorAll("[data-contact-dialog]").forEach((dialog) => {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
      });
    });

    // Слайдер баннеров первого экрана (ручное переключение + свайп)
    document.querySelectorAll("[data-hero-slider]").forEach((slider) => {
      const slides = Array.from(slider.querySelectorAll(".hero-slide"));
      if (slides.length <= 1) return;

      const dots = Array.from(slider.querySelectorAll(".hero-slider-dot"));
      const prevBtn = slider.querySelector(".hero-slider-arrow--prev");
      const nextBtn = slider.querySelector(".hero-slider-arrow--next");
      const bannerTitle = slider.querySelector("[data-hero-banner-title]");
      const bannerSubtitle = slider.querySelector("[data-hero-banner-subtitle]");
      let activeIdx = slides.findIndex((s) => s.classList.contains("is-active"));
      if (activeIdx < 0) activeIdx = 0;

      function setSlide(idx) {
        activeIdx = (idx + slides.length) % slides.length;
        slides.forEach((s, i) => s.classList.toggle("is-active", i === activeIdx));
        dots.forEach((d, i) => d.classList.toggle("is-active", i === activeIdx));
        const activeSlide = slides[activeIdx];
        if (bannerTitle) bannerTitle.textContent = activeSlide.dataset.bannerTitle;
        if (bannerSubtitle) {
          bannerSubtitle.textContent = activeSlide.dataset.bannerSubtitle;
          bannerSubtitle.hidden = !activeSlide.dataset.bannerSubtitle;
        }
      }

      if (prevBtn) prevBtn.addEventListener("click", (e) => { e.preventDefault(); setSlide(activeIdx - 1); });
      if (nextBtn) nextBtn.addEventListener("click", (e) => { e.preventDefault(); setSlide(activeIdx + 1); });
      dots.forEach((dot) => {
        dot.addEventListener("click", (e) => {
          e.preventDefault();
          const target = parseInt(dot.dataset.slideTo || "0", 10);
          if (!Number.isNaN(target)) setSlide(target);
        });
      });

      let touchStartX = 0;
      slider.addEventListener("touchstart", (e) => {
        if (e.touches && e.touches.length === 1) touchStartX = e.touches[0].clientX;
      }, { passive: true });
      slider.addEventListener("touchend", (e) => {
        if (!e.changedTouches || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(dx) > 40) setSlide(dx < 0 ? activeIdx + 1 : activeIdx - 1);
      }, { passive: true });
    });

    // Согласованная фильтрация мини-каталога на главной (категория + поиск)
    const homeCatalogSection = document.getElementById("catalog");
    if (homeCatalogSection) {
      const catTabs = homeCatalogSection.querySelectorAll(".cat-tab");
      const searchInput = homeCatalogSection.querySelector(".search-input");
      const productCards = homeCatalogSection.querySelectorAll("#home-catalog-grid .product-card, .products-grid .product-card");
      const emptyNotice = document.getElementById("home-catalog-empty");
      let activeCatSlug = "all";

      function applyHomeCatalogFilter() {
        const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
        let visibleCount = 0;
        productCards.forEach((card) => {
          const cardCat = card.dataset.categorySlug || "";
          const catMatch = !activeCatSlug || activeCatSlug === "all" || cardCat === activeCatSlug;
          const title = (card.querySelector(".card-title")?.textContent || "").toLowerCase();
          const summary = (card.querySelector(".card-summary")?.textContent || "").toLowerCase();
          const catLabel = (card.querySelector(".card-category")?.textContent || "").toLowerCase();
          const textMatch = !query || title.includes(query) || summary.includes(query) || catLabel.includes(query) || cardCat.toLowerCase().includes(query);

          if (catMatch && textMatch) {
            card.style.display = "flex";
            visibleCount++;
          } else {
            card.style.display = "none";
          }
        });
        if (emptyNotice) {
          emptyNotice.style.display = visibleCount === 0 && productCards.length > 0 ? "block" : "none";
        }
      }

      catTabs.forEach((tab) => {
        tab.addEventListener("click", (e) => {
          e.preventDefault();
          catTabs.forEach((t) => t.classList.remove("active"));
          tab.classList.add("active");
          activeCatSlug = tab.dataset.slug || "all";
          applyHomeCatalogFilter();
        });
      });

      if (searchInput) {
        searchInput.addEventListener("input", applyHomeCatalogFilter);
      }
    }
  });

  window.OmniCraftCart = {
    addToCart,
    openCart,
    closeCart,
    getCart,
  };
})();
