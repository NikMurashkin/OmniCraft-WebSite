// core/web_builder/templates/craft_minimalist/assets/js/cart_packer.js
// Клиентский модуль 3D-укладки и расчета объемного веса посылки (Паспорт #68, Этап 04)

(function (global) {
  "use strict";

  /**
   * Рассчитывает оптимальную транспортировочную тару для списка товаров корзины.
   *
   * @param {Array} items - Позиции корзины с габаритами (shipping_length, shipping_width, shipping_height, shipping_weight)
   * @param {Array} packages - Доступные коробки мастера (shipping_packages)
   * @param {number} volumetricDivisor - Объемный делитель (по умолчанию 5000)
   * @returns {Object} Информация о подобранной коробке, весе и габаритах
   */
  function calculatePackaging(items, packages = [], volumetricDivisor = 5000) {
    const divisor = Math.max(1000, parseInt(volumetricDivisor, 10) || 5000);
    const bulkyParcels = [];
    const standardUnits = [];

    (items || []).forEach((item) => {
      if (!item) return;
      const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
      const shipClass = (item.shipping_class || "standard").trim().toLowerCase();

      let baseL = parseInt(item.shipping_length_mm || item.shipping_length, 10) || 0;
      let baseW = parseInt(item.shipping_width_mm || item.shipping_width, 10) || 0;
      let baseH = parseInt(item.shipping_height_mm || item.shipping_height, 10) || 0;
      const baseWt = parseInt(item.shipping_weight_g || item.shipping_weight || item.weight_g, 10) || 0;

      let optWeightDelta = 0;
      let consumerPkgDims = null;
      (item.selected_variants || []).forEach((sv) => {
        if (!sv) return;
        optWeightDelta += parseInt(sv.weight_delta || sv.weight_delta_g, 10) || 0;
        if (sv.length_mm && sv.width_mm && sv.height_mm) {
          consumerPkgDims = [sv.length_mm, sv.width_mm, sv.height_mm];
        }
      });

      if (consumerPkgDims) {
        baseL = Math.max(baseL, consumerPkgDims[0]);
        baseW = Math.max(baseW, consumerPkgDims[1]);
        baseH = Math.max(baseH, consumerPkgDims[2]);
      }

      const unitWeight = Math.max(0, baseWt + optWeightDelta);
      const sortedDims = [baseL, baseW, baseH].sort((a, b) => b - a);
      const [uL, uW, uH] = sortedDims;

      for (let q = 0; q < qty; q++) {
        if (shipClass === "bulky") {
          const volKg = Math.round(((uL * uW * uH) / (divisor * 1000)) * 1000) / 1000;
          const billKg = Math.max(Math.round((unitWeight / 1000) * 1000) / 1000, volKg);
          bulkyParcels.push({
            name: item.name || "Крупногабаритный товар",
            length_mm: uL,
            width_mm: uW,
            height_mm: uH,
            gross_weight_g: unitWeight,
            volumetric_weight_kg: volKg,
            billable_weight_kg: billKg,
          });
        } else {
          standardUnits.push({
            length_mm: uL,
            width_mm: uW,
            height_mm: uH,
            weight_g: unitWeight,
          });
        }
      }
    });

    let standardParcel = null;
    if (standardUnits.length > 0) {
      const totalItemsWt = standardUnits.reduce((acc, u) => acc + u.weight_g, 0);
      const totalItemsVol = standardUnits.reduce((acc, u) => acc + u.length_mm * u.width_mm * u.height_mm, 0);
      const maxL = Math.max(...standardUnits.map((u) => u.length_mm));
      const maxW = Math.max(...standardUnits.map((u) => u.width_mm));
      const maxH = Math.max(...standardUnits.map((u) => u.height_mm));
      const sumH = standardUnits.reduce((acc, u) => acc + u.height_mm, 0);

      const reqLStack = Math.round(maxL * 1.1);
      const reqWStack = Math.round(maxW * 1.1);
      const reqHStack = Math.round(sumH * 1.15);

      const qualifying = [];
      (packages || []).forEach((b) => {
        if (!b) return;
        const bDims = [
          parseInt(b.length_mm, 10) || 0,
          parseInt(b.width_mm, 10) || 0,
          parseInt(b.height_mm, 10) || 0,
        ].sort((a, b) => b - a);
        const [bl, bw, bh] = bDims;
        const bVol = bl * bw * bh;
        const tareG = parseInt(b.tare_weight_g, 10) || 0;
        const maxPayload = parseInt(b.max_payload_g, 10) || 10000;

        if (totalItemsWt + tareG > maxPayload) return;

        const stackFits = bl >= reqLStack && bw >= reqWStack && bh >= reqHStack;
        const volFits =
          bVol >= Math.round(totalItemsVol * 1.25) &&
          bl >= Math.round(maxL * 1.1) &&
          bw >= Math.round(maxW * 1.1) &&
          bh >= Math.round(maxH * 1.1);

        if (stackFits || volFits) {
          qualifying.push({
            box: b,
            dims: [bl, bw, bh],
            volume: bVol,
            tare_weight_g: tareG,
            fit_mode: stackFits ? "stack" : "flat_volume",
          });
        }
      });

      let finL, finW, finH, finTare, isCust, pkgId, pkgName;
      if (qualifying.length > 0) {
        qualifying.sort((a, b) => {
          if (a.volume !== b.volume) return a.volume - b.volume;
          return a.tare_weight_g - b.tare_weight_g;
        });
        const chosen = qualifying[0];
        finL = chosen.dims[0];
        finW = chosen.dims[1];
        finH = chosen.dims[2];
        finTare = chosen.tare_weight_g;
        isCust = false;
        pkgId = chosen.box.id;
        pkgName = chosen.box.name || "Коробка";
      } else {
        finL = Math.max(100, reqLStack);
        finW = Math.max(100, reqWStack);
        finH = Math.max(20, reqHStack);
        finTare = 100;
        isCust = true;
        pkgId = null;
        pkgName = "Сборная посылка (негабарит)";
      }

      const grossWt = totalItemsWt + finTare;
      const volKg = Math.round(((finL * finW * finH) / (divisor * 1000)) * 1000) / 1000;
      const billKg = Math.max(Math.round((grossWt / 1000) * 1000) / 1000, volKg);

      standardParcel = {
        package_id: pkgId,
        package_name: pkgName,
        is_custom: isCust,
        length_mm: finL,
        width_mm: finW,
        height_mm: finH,
        items_weight_g: totalItemsWt,
        tare_weight_g: finTare,
        gross_weight_g: grossWt,
        volumetric_weight_kg: volKg,
        billable_weight_kg: billKg,
        items_count: standardUnits.length,
      };
    }

    const totalGross =
      (standardParcel ? standardParcel.gross_weight_g : 0) +
      bulkyParcels.reduce((acc, bp) => acc + bp.gross_weight_g, 0);
    const totalBillable =
      (standardParcel ? standardParcel.billable_weight_kg : 0) +
      bulkyParcels.reduce((acc, bp) => acc + bp.billable_weight_kg, 0);

    return {
      standard_parcel: standardParcel,
      bulky_parcels: bulkyParcels,
      total_gross_weight_g: totalGross,
      total_billable_weight_kg: Math.round(totalBillable * 1000) / 1000,
    };
  }

  global.OmniCraftPacker = {
    calculatePackaging,
  };
})(typeof window !== "undefined" ? window : this);

