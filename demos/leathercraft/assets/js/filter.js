/**
 * OmniCraft ERP — Фасетный фильтр и быстрый поиск (filter.js)
 * 100% клиентская фильтрация по catalog-data.json с синхронизацией URL Query State.
 * Архитектура Quiet Luxury: мгновенный отклик (0 мс), счетчики (N), поддержка URL-ссылок.
 */
class CraftCatalogFilter {
  constructor(options = {}) {
    this.container = document.querySelector(
      options.containerSelector || '#catalog-products-list, #catalog-grid, .products-grid'
    );
    this.searchInput = document.querySelector(options.searchSelector || '#catalog-search, .search-input');
    this.categorySelect = document.querySelector(options.categorySelector || '#catalog-category-filter');
    this.inStockCheckbox = document.querySelector(options.inStockSelector || '#filter-in-stock');
    this.sortSelect = document.querySelector(options.sortSelector || '#catalog-sort');
    this.counterEl = document.querySelector(options.counterSelector || '#catalog-count, #catalog-products-counter strong');
    this.emptyNoticeEl = document.querySelector(options.emptyNoticeSelector || '#catalog-empty-notice');
    this.activeSummaryEl = document.querySelector('#facets-active-summary');
    this.activeTagsEl = document.querySelector('#active-facets-tags');
    this.categoryTitle = document.querySelector('[data-catalog-category-title]');
    this.catalogPage = document.querySelector('[data-catalog-scope]');
    this.categoryLinks = document.querySelectorAll('[data-filter-type="category"]');
    this.breadcrumb = {
      root: document.querySelector('#catalog-breadcrumb-root'),
      separator: document.querySelector('#catalog-breadcrumb-separator'),
      parent: document.querySelector('#catalog-breadcrumb-parent'),
      colon: document.querySelector('#catalog-breadcrumb-colon'),
      current: document.querySelector('#catalog-breadcrumb-current'),
    };
    this.categories = new Map();
    this.categoryUrls = new Map();
    this.categoryLinks.forEach(link => {
      const { filterValue: slug, categoryId: id, parentSlug } = link.dataset;
      this.categoryUrls.set(slug, link.href);
      if (slug !== 'all') {
        this.categories.set(slug, { slug, id, parentSlug, name: link.querySelector('.facet-item__value').textContent });
      }
    });

    // Определение относительного пути к манифесту данных
    let dataUrl = options.dataUrl || this.catalogPage?.dataset.catalogManifest;
    if (!dataUrl) {
      const path = window.location.pathname;
      const isSubdir = path.includes('/catalog/') || path.includes('/pages/') || path.includes('/blog/');
      dataUrl = isSubdir ? '../catalog-data.json' : 'catalog-data.json';
    }
    this.dataUrl = dataUrl;

    this.catalogData = null;
    this.filteredProducts = [];
    this.selectedCategory = 'all';
    this.selectedSubcategories = new Set();
    this.selectedModel = null;
    this.selectedFacets = {}; // { [code: string]: Set<string> }

    this.init();
  }

  async init() {
    try {
      const resp = await fetch(this.dataUrl);
      if (!resp.ok) {
        // Запасная попытка загрузить из корня если открыт подкаталог
        if (!this.dataUrl.startsWith('../')) {
          const fallbackResp = await fetch('../' + this.dataUrl);
          if (fallbackResp.ok) {
            this.catalogData = await fallbackResp.json();
          }
        }
      } else {
        this.catalogData = await resp.json();
      }

    } catch (e) {
      console.warn('OmniCraft: Ошибка загрузки catalog-data.json:', e);
    }
    this.readUrlState();
    this.bindEvents();
    this.applyFilter();
  }

  readUrlState() {
    const params = new URLSearchParams(window.location.search);

    // 1. Поисковый запрос
    if (this.searchInput) this.searchInput.value = params.get('q') || '';

    // 2. Категория
    const categoryParam = this.catalogPage?.dataset.catalogScope || params.get('category');
    this.selectedCategory = 'all';
    this.selectedSubcategories.clear();
    if (categoryParam && categoryParam !== 'all') {
      const category = this.categories.get(categoryParam) ||
        Array.from(this.categories.values()).find(entry => entry.id === categoryParam);
      this.selectedCategory = category?.parentSlug || category?.slug || categoryParam;
      this.selectedSubcategories = new Set(
        category?.parentSlug ? [category.slug] :
          params.getAll('subcategory').filter(slug => this.categories.get(slug)?.parentSlug === this.selectedCategory)
      );
    }
    if (this.categorySelect) this.categorySelect.value = this.selectedCategory;

    // 3. Модель
    this.selectedModel = params.get('model');

    // 4. Наличие
    if (this.inStockCheckbox) this.inStockCheckbox.checked = params.get('in_stock') === '1';

    // 5. Сортировка
    if (this.sortSelect) this.sortSelect.value = params.get('sort') || 'default';

    // 6. Фасеты таксономии (?f[code]=val)
    this.selectedFacets = {};
    for (const [key, val] of params.entries()) {
      const match = key.match(/^f\[(.*)\]$/);
      if (match) {
        const code = match[1];
        if (!this.selectedFacets[code]) {
          this.selectedFacets[code] = new Set();
        }
        val.split(',').forEach(v => {
          if (v.trim()) this.selectedFacets[code].add(v.trim());
        });
      }
    }
  }

  syncUrlState() {
    const params = new URLSearchParams(window.location.search);
    for (const key of new Set(params.keys())) {
      if (['q', 'category', 'subcategory', 'model', 'in_stock', 'sort'].includes(key) || key.startsWith('f[')) {
        params.delete(key);
      }
    }

    if (this.searchInput && this.searchInput.value.trim()) {
      params.set('q', this.searchInput.value.trim());
    }

    const children = [...this.selectedSubcategories].sort();
    const listing = this.categoryUrls.get(children.length === 1 ? children[0] : this.selectedCategory);
    if (!listing && this.selectedCategory !== 'all') {
      params.set('category', this.selectedCategory);
    }
    if (!listing || children.length > 1) {
      children.forEach(slug => params.append('subcategory', slug));
    }

    if (this.selectedModel) {
      params.set('model', this.selectedModel);
    }

    if (this.inStockCheckbox && this.inStockCheckbox.checked) {
      params.set('in_stock', '1');
    }

    if (this.sortSelect && this.sortSelect.value && this.sortSelect.value !== 'default') {
      params.set('sort', this.sortSelect.value);
    }

    for (const [code, valSet] of Object.entries(this.selectedFacets)) {
      if (valSet && valSet.size > 0) {
        params.set(`f[${code}]`, Array.from(valSet).join(','));
      }
    }

    const url = new URL(listing || window.location.href);
    url.search = params.toString();
    url.hash = window.location.hash;
    if (url.pathname !== window.location.pathname) {
      window.location.assign(url);
      return true;
    }
    if (url.href !== window.location.href) {
      window.history.replaceState({}, '', url);
    }
    return false;
  }

  bindEvents() {
    window.addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      this.readUrlState();
      this.applyFilter();
    });

    // Поле поиска
    if (this.searchInput) {
      this.searchInput.addEventListener('input', () => this.applyFilter());
    }

    // Селект категории
    if (this.categorySelect) {
      this.categorySelect.addEventListener('change', (e) => {
        this.selectedCategory = e.target.value || 'all';
        this.selectedSubcategories.clear();
        this.applyFilter();
      });
    }

    // Наличие и сортировка
    if (this.inStockCheckbox) {
      this.inStockCheckbox.addEventListener('change', () => this.applyFilter());
    }
    if (this.sortSelect) {
      this.sortSelect.addEventListener('change', () => this.applyFilter());
    }

    // Клики по категориям в сайдбаре каталога
    this.categoryLinks.forEach(link => {
      link.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        const slug = link.dataset.filterValue;
        const parentSlug = this.categories.get(slug)?.parentSlug;
        if (parentSlug) {
          if (this.selectedCategory !== parentSlug) this.selectedSubcategories.clear();
          this.selectedCategory = parentSlug;
          if (!this.selectedSubcategories.delete(slug)) this.selectedSubcategories.add(slug);
        } else {
          this.selectedCategory = this.selectedCategory === slug && !this.selectedSubcategories.size ? 'all' : slug;
          this.selectedSubcategories.clear();
        }
        this.applyFilter();
      });
    });
    this.breadcrumb.parent?.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      this.selectedSubcategories.clear();
      this.applyFilter();
    });

    // Клики по плашкам моделей
    document.querySelectorAll('[data-filter-type="model"]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const modelVal = link.getAttribute('data-filter-value');
        this.selectedModel = (this.selectedModel === modelVal) ? null : modelVal;
        this.applyFilter();
      });
    });

    // Клики по атрибутам таксономии
    document.querySelectorAll('[data-filter-type="attr"]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const code = link.getAttribute('data-attr-code');
        const val = link.getAttribute('data-filter-value');
        if (!code || !val) return;

        if (!this.selectedFacets[code]) {
          this.selectedFacets[code] = new Set();
        }

        if (this.selectedFacets[code].has(val)) {
          this.selectedFacets[code].delete(val);
          if (this.selectedFacets[code].size === 0) {
            delete this.selectedFacets[code];
          }
        } else {
          this.selectedFacets[code].add(val);
        }

        this.applyFilter();
      });
    });

    // Переключатель мягкого лимита моделей («СВЕРНУТЬ / ПОКАЗАТЬ ВСЕ»)
    const toggleModelsBtn = document.querySelector('#toggle-models-soft-limit');
    const modelsList = document.querySelector('#facet-models-list');
    if (toggleModelsBtn && modelsList) {
      toggleModelsBtn.addEventListener('click', (e) => {
        e.preventDefault();
        modelsList.classList.toggle('is-expanded');
        const isExp = modelsList.classList.contains('is-expanded');
        toggleModelsBtn.textContent = isExp ? 'СВЕРНУТЬ' : 'ПОКАЗАТЬ ВСЕ';
      });
    }

    // Кнопки сброса всех фильтров
    const resetBtns = document.querySelectorAll('#btn-reset-all-facets, #btn-reset-empty-facets');
    resetBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        this.resetAllFilters();
      });
    });

    // Поддержка переключения табов на главной странице (.cat-tab)
    document.querySelectorAll('.cat-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.cat-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.selectedCategory = tab.getAttribute('data-slug') || 'all';
        this.selectedSubcategories.clear();
        this.applyFilter();
      });
    });
  }

  resetAllFilters() {
    this.selectedCategory = 'all';
    this.selectedSubcategories.clear();
    this.selectedModel = null;
    this.selectedFacets = {};
    if (this.searchInput) this.searchInput.value = '';
    if (this.inStockCheckbox) this.inStockCheckbox.checked = false;
    if (this.sortSelect) this.sortSelect.value = 'default';
    if (this.categorySelect) this.categorySelect.value = 'all';

    this.applyFilter();
  }

  updateCategoryBreadcrumb(category, children) {
    if (!this.categoryTitle) return;
    const title = category?.name || this.categoryTitle.dataset.catalogCategoryTitle;
    const hasChildren = children.length > 0;
    const { root, separator, parent, colon, current } = this.breadcrumb;
    this.categoryTitle.textContent = children.length === 1 ? children[0].name : title;
    root.hidden = separator.hidden = !category;
    parent.hidden = colon.hidden = !hasChildren;
    parent.textContent = hasChildren ? title : '';
    if (hasChildren) {
      parent.href = this.categoryUrls.get(category.slug);
    }
    current.textContent = hasChildren ? children.map(child => child.name).join(', ') : title;
  }

  categoryValues(slug, selectedChildren = new Set()) {
    const values = new Set();
    if (!selectedChildren.size) values.add(slug);
    for (const entry of this.categories.values()) {
      const inBranch = entry.slug === slug || entry.parentSlug === slug;
      if (selectedChildren.size ? selectedChildren.has(entry.slug) : inBranch) {
        values.add(entry.slug);
        values.add(entry.id);
      }
    }
    return values;
  }

  updateActiveFacetUI() {
    // 1. Подсветка активной категории
    const hasCatFilter = this.selectedCategory !== 'all';
    const category = this.categories.get(this.selectedCategory);
    const children = Array.from(this.categories.values()).filter(entry => this.selectedSubcategories.has(entry.slug));
    this.categoryLinks.forEach(link => {
      const slug = link.dataset.filterValue;
      link.classList.toggle('is-active', slug === this.selectedCategory || this.selectedSubcategories.has(slug));
    });
    this.updateCategoryBreadcrumb(category, children);

    // 2. Подсветка выбранной модели
    document.querySelectorAll('[data-filter-type="model"]').forEach(link => {
      const val = link.getAttribute('data-filter-value');
      if (val === this.selectedModel) {
        link.classList.add('is-active');
      } else {
        link.classList.remove('is-active');
      }
    });

    // 3. Подсветка выбранных атрибутов
    document.querySelectorAll('[data-filter-type="attr"]').forEach(link => {
      const code = link.getAttribute('data-attr-code');
      const val = link.getAttribute('data-filter-value');
      if (this.selectedFacets[code] && this.selectedFacets[code].has(val)) {
        link.classList.add('is-active');
      } else {
        link.classList.remove('is-active');
      }
    });

    // 4. Отрисовка плашек в блоке активных фильтров (#facets-active-summary)
    if (this.activeSummaryEl && this.activeTagsEl) {
      const hasModelFilter = Boolean(this.selectedModel);
      const hasFacetFilter = Object.keys(this.selectedFacets).length > 0;
      const isAnyActive = hasCatFilter || hasModelFilter || hasFacetFilter;

      if (isAnyActive) {
        this.activeSummaryEl.style.display = 'block';
        this.activeTagsEl.innerHTML = '';

        // Тег категории
        if (hasCatFilter) {
          this.createActiveTag(`Категория: ${category?.name || this.selectedCategory}`, () => {
            this.selectedCategory = 'all';
            this.selectedSubcategories.clear();
            this.applyFilter();
          });
          children.forEach(child => {
            this.createActiveTag(child.name, () => {
              this.selectedSubcategories.delete(child.slug);
              this.applyFilter();
            });
          });
        }

        // Тег модели
        if (hasModelFilter) {
          const modelLink = document.querySelector(`[data-filter-type="model"][data-filter-value="${this.selectedModel}"]`);
          const modelName = modelLink ? modelLink.querySelector('.facet-item__value').textContent : `Модель #${this.selectedModel}`;
          this.createActiveTag(`Модель: ${modelName}`, () => {
            this.selectedModel = null;
            this.applyFilter();
          });
        }

        // Теги фасетов
        for (const [code, valSet] of Object.entries(this.selectedFacets)) {
          for (const val of valSet) {
            this.createActiveTag(val, () => {
              this.selectedFacets[code].delete(val);
              if (this.selectedFacets[code].size === 0) {
                delete this.selectedFacets[code];
              }
              this.applyFilter();
            });
          }
        }
      } else {
        this.activeSummaryEl.style.display = 'none';
        this.activeTagsEl.innerHTML = '';
      }
    }
  }

  createActiveTag(text, onRemove) {
    const tag = document.createElement('span');
    tag.className = 'active-facet-tag';
    tag.textContent = text + ' ';

    const removeBtn = document.createElement('span');
    removeBtn.className = 'remove-tag';
    removeBtn.textContent = '✕';
    removeBtn.title = 'Удалить фильтр';
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onRemove();
    });

    tag.appendChild(removeBtn);
    this.activeTagsEl.appendChild(tag);
  }

  matchesCatalogContext(product, context, includeModel = true) {
    const { query, onlyInStock, categoryValues } = context;
    return (!query || !product.search_text || product.search_text.toLowerCase().includes(query))
      && (!categoryValues || categoryValues.has(product.category_slug) || categoryValues.has(String(product.category_id)))
      && (!includeModel || !this.selectedModel || String(product.model_id) === String(this.selectedModel) || product.model_slug === this.selectedModel)
      && (!onlyInStock || product.in_stock);
  }

  matchesAttributes(product, excludedCode = null) {
    return Object.entries(this.selectedFacets).every(([code, selected]) => {
      if (code === excludedCode || !selected.size) return true;
      return (product.taxonomy?.[code] || []).some(value => selected.has(String(value).trim()));
    });
  }

  applyFilter() {
    if (this.syncUrlState()) return;

    const query = this.searchInput ? this.searchInput.value.toLowerCase().trim() : '';
    const onlyInStock = this.inStockCheckbox ? this.inStockCheckbox.checked : false;
    const sortBy = this.sortSelect ? this.sortSelect.value : 'default';
    const categoryValues = this.selectedCategory === 'all'
      ? null
      : this.categoryValues(this.selectedCategory, this.selectedSubcategories);

    const context = { query, onlyInStock, categoryValues };
    if (this.catalogData?.products) {
      this.filteredProducts = this.catalogData.products.filter(product =>
        this.matchesCatalogContext(product, context) && this.matchesAttributes(product)
      );

      // Сортировка
      if (sortBy === 'price_asc') {
        this.filteredProducts.sort((a, b) => a.price - b.price);
      } else if (sortBy === 'price_desc') {
        this.filteredProducts.sort((a, b) => b.price - a.price);
      } else if (sortBy === 'name_asc') {
        this.filteredProducts.sort((a, b) => a.name.localeCompare(b.name));
      }
    } else {
      // Резервная клиентская фильтрация чисто по DOM-атрибутам
      const domCards = document.querySelectorAll('[data-product-id]');
      this.filteredProducts = [];
      domCards.forEach(card => {
        const catSlug = card.getAttribute('data-category-slug');
        const catId = card.getAttribute('data-category-id');
        const modelId = card.getAttribute('data-model-id');

        let match = true;
        if (categoryValues && !categoryValues.has(catSlug) && !categoryValues.has(catId)) {
          match = false;
        }
        if (this.selectedModel && modelId !== this.selectedModel) {
          match = false;
        }
        if (match) {
          this.filteredProducts.push({ id: card.getAttribute('data-product-id') });
        }
      });
    }

    this.renderProducts();
    this.updateDynamicFacetCounts(context);
    this.updateActiveFacetUI();
  }

  renderProducts() {
    const totalCount = this.filteredProducts.length;

    if (this.counterEl) {
      this.counterEl.textContent = totalCount;
    }

    const domCards = document.querySelectorAll('[data-product-id]');
    if (domCards.length > 0) {
      const allowedIds = new Set(this.filteredProducts.map(p => String(p.id)));
      let visibleCount = 0;

      domCards.forEach(card => {
        const pid = card.getAttribute('data-product-id');
        if (allowedIds.has(pid)) {
          card.style.display = '';
          visibleCount++;
        } else {
          card.style.display = 'none';
        }
      });

      if (this.emptyNoticeEl) {
        this.emptyNoticeEl.style.display = visibleCount === 0 ? 'block' : 'none';
      }
    }
  }

  updateDynamicFacetCounts(context) {
    if (!this.catalogData || !this.catalogData.products) return;

    const allProducts = this.catalogData.products;

    // 1. Счетчики категорий
    this.categoryLinks.forEach(link => {
      const catVal = link.getAttribute('data-filter-value');
      const countEl = link.querySelector('.facet-item__count');
      if (!countEl) return;

      if (catVal === 'all') {
        countEl.textContent = `(${allProducts.length})`;
      } else {
        const values = this.categoryValues(catVal);
        const count = allProducts.filter(p => values.has(p.category_slug) || values.has(String(p.category_id))).length;
        countEl.textContent = `(${count})`;
      }
    });

    const modelCandidates = allProducts.filter(product =>
      this.matchesCatalogContext(product, context, false) && this.matchesAttributes(product)
    );
    document.querySelectorAll('[data-filter-type="model"]').forEach(link => {
      const modelVal = link.getAttribute('data-filter-value');
      const countEl = link.querySelector('.facet-item__count');
      if (!countEl) return;

      const count = modelCandidates.filter(p => String(p.model_id) === String(modelVal) || p.model_slug === modelVal).length;
      countEl.textContent = `(${count})`;
      link.style.display = !count && String(this.selectedModel) !== modelVal ? 'none' : '';
    });

    const candidates = allProducts.filter(product => this.matchesCatalogContext(product, context));
    const countsByAttribute = new Map();
    document.querySelectorAll('[data-filter-type="attr"]').forEach(link => {
      const code = link.dataset.attrCode;
      const value = link.dataset.filterValue;
      const countEl = link.querySelector('.facet-item__count');
      if (!countEl || !code || !value) return;

      if (!countsByAttribute.has(code)) {
        const counts = new Map();
        candidates.forEach(product => {
          if (!this.matchesAttributes(product, code)) return;
          const values = new Set((product.taxonomy?.[code] || []).map(item => String(item).trim()));
          values.forEach(item => counts.set(item, (counts.get(item) || 0) + 1));
        });
        countsByAttribute.set(code, counts);
      }
      const count = countsByAttribute.get(code).get(value) || 0;
      countEl.textContent = `(${count})`;
      link.closest('.facet-item').hidden = !count && !this.selectedFacets[code]?.has(value);
    });

    document.querySelectorAll('.block-facet-attr').forEach(group => {
      group.hidden = !group.querySelector('.facet-item:not([hidden])');
    });

  }
}

// Автоинициализация при загрузке DOM
document.addEventListener('DOMContentLoaded', () => {
  if (
    document.querySelector('#catalog-products-list') ||
    document.querySelector('#catalog-sidebar') ||
    document.querySelector('#catalog-grid') ||
    document.querySelector('#catalog-facets')
  ) {
    window.craftFilter = new CraftCatalogFilter();
  }
});
