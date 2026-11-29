// Shared by the storefront, VitePress and the service dashboards.
if (typeof document !== 'undefined') {
  initTooltips()
}

function initTooltips() {
  const selector = '[title]:not(iframe), [data-tooltip], .VPSocialLink, .breakdown-segment'
  let target = null
  let tooltip = null
  let nativeTitle = null
  let generatedName = false
  let timer = null

  function findTarget(element) {
    if (element instanceof Element) {
      const excluded = element.closest('.VPDocAside, .VPDocOutlineItem, .outline-link, .aside, .doc-breadcrumb, .doc-breadcrumb-link, .doc-breadcrumb-item, .article-breadcrumb')
      if (excluded) {
        if (element.hasAttribute('title')) element.removeAttribute('title')
        const link = element.closest('a')
        if (link && link.hasAttribute('title')) link.removeAttribute('title')
        return null
      }
      return element.closest(selector)
    }
    return null
  }

  function getText() {
    return (
      target.getAttribute('data-tooltip') ||
      nativeTitle ||
      (target.matches('.VPSocialLink') && target.getAttribute('aria-label')) ||
      (target.matches('.breakdown-segment') && target.textContent) ||
      ''
    ).trim()
  }

  function takeTitle() {
    const title = target.getAttribute('title')
    if (title !== null) {
      nativeTitle = title
      target.removeAttribute('title')
    }
    if (generatedName) target.setAttribute('aria-label', getText())
  }

  const observer = new MutationObserver(() => {
    if (!target.isConnected) {
      hide()
      return
    }
    takeTitle()
    if (tooltip?.classList.contains('is-visible')) show()
  })

  function hide() {
    clearTimeout(timer)
    observer.disconnect()
    tooltip?.classList.remove('is-visible')
    if (!target) return
    if (generatedName) target.removeAttribute('aria-label')
    if (nativeTitle !== null && !target.hasAttribute('title')) {
      target.setAttribute('title', nativeTitle)
    }
    target = null
    nativeTitle = null
    generatedName = false
  }

  function show() {
    if (!target.isConnected) {
      hide()
      return
    }
    const text = getText()
    if (!text) {
      tooltip?.classList.remove('is-visible')
      return
    }
    if (!tooltip) {
      tooltip = document.createElement('div')
      tooltip.id = 'omni-global-tooltip'
      tooltip.className = 'omni-tooltip'
      tooltip.setAttribute('aria-hidden', 'true')
      document.body.append(tooltip)
    }
    const container = target.closest('dialog[open]') || document.body
    if (tooltip.parentElement !== container) container.append(tooltip)
    if (tooltip.textContent !== text) tooltip.textContent = text

    const rect = target.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = tooltip
    const { clientWidth, clientHeight } = document.documentElement
    const margin = 8
    const gap = 8
    const prefersLeft = target.dataset.tooltipPlacement === 'left'
    const fitsLeft = rect.left >= width + gap + margin
    let placement = 'top'
    let left = rect.left + (rect.width - width) / 2
    let top = rect.top - height - gap

    if (prefersLeft && fitsLeft) {
      placement = 'left'
      left = rect.left - width - gap
      top = rect.top + (rect.height - height) / 2
    } else if (top < margin && clientHeight - rect.bottom > rect.top) {
      placement = 'bottom'
      top = rect.bottom + gap
    }

    tooltip.dataset.placement = placement
    tooltip.style.left = `${Math.round(Math.max(margin, Math.min(left, clientWidth - width - margin)))}px`
    tooltip.style.top = `${Math.round(Math.max(margin, Math.min(top, clientHeight - height - margin)))}px`
    tooltip.classList.add('is-visible')
  }

  function activate(element, delay) {
    if (!element || target === element) return
    hide()
    target = element
    generatedName = element.matches('button, a[href], [role="switch"]') &&
      !element.hasAttribute('aria-label') &&
      !element.hasAttribute('aria-labelledby') &&
      !element.textContent.trim() &&
      !element.querySelector('img[alt]')
    takeTitle()
    observer.observe(target, {
      attributes: true,
      attributeFilter: ['title', 'data-tooltip'],
    })
    observer.observe(document.body, { childList: true, subtree: true })
    timer = setTimeout(show, delay)
  }

  const passive = { passive: true }
  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch') return
    if (target?.contains(event.target)) return
    const element = findTarget(event.target)
    if (element) activate(element, 160)
    else if (!target?.matches(':focus-visible')) hide()
  }, passive)

  document.addEventListener('pointerout', event => {
    if (target?.contains(event.target) &&
        !target.contains(event.relatedTarget) &&
        !target.matches(':focus-visible')) hide()
  }, passive)

  document.addEventListener('focusin', event => {
    if (event.target instanceof Element && event.target.matches(':focus-visible')) {
      activate(findTarget(event.target), 0)
    }
  })
  document.addEventListener('focusout', event => {
    if (target?.contains(event.target)) hide()
  })

  document.addEventListener('click', event => {
    if (event.pointerType !== 'touch') return
    const element = findTarget(event.target)
    if (!element?.matches('[data-tooltip], .breakdown-segment') ||
        element.closest('button, a[href], input, select, label')) return
    if (target === element) {
      hide()
      return
    }
    activate(element, 0)
    setTimeout(() => {
      if (target === element) hide()
    }, 3000)
  }, passive)

  document.addEventListener('pointerdown', event => {
    if (!target?.contains(event.target)) hide()
  }, passive)
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hide()
  })
  window.addEventListener('scroll', hide, { capture: true, passive: true })
  window.addEventListener('resize', hide, passive)
  window.addEventListener('blur', hide)
}
