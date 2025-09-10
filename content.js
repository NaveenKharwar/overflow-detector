// content.js
// Overflow detection script for Chrome extension
// Exposes window.checkOverflow(), window.clearOverflowHighlights(), window.getOverflowReport()

(function() {
  const ID_PREFIX = 'overflow-hl-';
  const OVERLAY_CONTAINER_ID = ID_PREFIX + 'container';
  const TOLERANCE = 1; // px
  const MAX_SCAN = 5000;
  const HIGHLIGHT_Z = 2147483646;

  // Modern color scheme matching the popup UI
  const COLORS = {
    element: '#0070f3', // Blue primary color
    pseudo: '#fd7e14',  // Orange accent color
    badgeBg: '#0070f3',
    badgeText: '#ffffff'
  };

  let lastReport = { elements: [], pseudos: [], total: 0, scanned: 0, overflow: false };
  let highlightElements = [];
  let scrollHandler = null;

  function safeQueryAll() {
    try {
      // Use more efficient selector for elements that could potentially cause overflow
      return Array.from(document.querySelectorAll('body *:not(script):not(style):not(meta):not(link)'));
    } catch (e) {
      return [];
    }
  }

  function px(v) {
    if (v == null) return NaN;
    if (typeof v === 'number') return v;
    const m = String(v).match(/-?[\d.]+/);
    return m ? parseFloat(m[0]) : NaN;
  }

  function shortSelector(el) {
    try {
      if (!el || el.nodeType !== 1) return String(el);
      const tag = el.tagName.toLowerCase();
      if (el.id) return `${tag}#${el.id}`;

      // More robust class name handling
      const cls = (el.className && typeof el.className === 'string')
        ? el.className.trim().split(/\s+/).filter(c => c.length > 0).slice(0,2).join('.')
        : '';
      return cls ? `${tag}.${cls}` : tag;
    } catch (e) { return 'element'; }
  }

  function makeContainer() {
    let c = document.getElementById(OVERLAY_CONTAINER_ID);
    if (c) return c;
    c = document.createElement('div');
    c.id = OVERLAY_CONTAINER_ID;
    Object.assign(c.style, {
      position: 'fixed',
      top: '0px',
      left: '0px',
      width: '100vw',
      height: '100vh',
      pointerEvents: 'none',
      zIndex: HIGHLIGHT_Z
    });
    document.documentElement.appendChild(c);
    return c;
  }

  function clearHighlights() {
    try {
      const container = document.getElementById(OVERLAY_CONTAINER_ID);
      if (container) container.remove();
      lastReport = { elements: [], pseudos: [], total: 0, scanned: 0, overflow: false };
    } catch (e) {}
    try {
      Array.from(document.querySelectorAll(`[id^="${ID_PREFIX}"]`)).forEach(n => n.remove());
    } catch (e) {}

    // Remove scroll listener if it exists
    if (scrollHandler) {
      window.removeEventListener('scroll', scrollHandler);
      window.removeEventListener('resize', scrollHandler);
      scrollHandler = null;
    }

    highlightElements = [];
  }

  function updateHighlightPositions() {
    highlightElements.forEach(({element, highlight, badge}) => {
      if (element && document.body.contains(element)) {
        const rect = element.getBoundingClientRect();

        // Update highlight position
        Object.assign(highlight.style, {
          left: rect.left + 'px',
          top: rect.top + 'px',
          width: Math.max(0, rect.width) + 'px',
          height: Math.max(0, rect.height) + 'px'
        });

        // Update badge position
        if (badge) {
          Object.assign(badge.style, {
            top: Math.max(0, (rect.top - 24)) + 'px',
            left: rect.left + 'px'
          });
        }
      } else {
        // Remove highlights for elements that no longer exist
        if (highlight && highlight.parentNode) {
          highlight.parentNode.removeChild(highlight);
        }
        if (badge && badge.parentNode) {
          badge.parentNode.removeChild(badge);
        }
      }
    });

    // Clean up any removed elements
    highlightElements = highlightElements.filter(({element}) =>
      element && document.body.contains(element)
    );
  }

  function drawBox(element, rect, color, type) {
    const container = makeContainer();
    const overlay = document.createElement('div');
    const elementId = Math.random().toString(36).slice(2);

    overlay.id = ID_PREFIX + 'box-' + elementId;

    Object.assign(overlay.style, {
      position: 'fixed',
      left: rect.left + 'px',
      top: rect.top + 'px',
      width: Math.max(0, rect.width) + 'px',
      height: Math.max(0, rect.height) + 'px',
      boxSizing: 'border-box',
      border: `2px solid ${color}`,
      borderRadius: type === 'element' ? '4px' : '2px',
      background: `${color}10`, // 10% opacity fill
      pointerEvents: 'none',
      zIndex: HIGHLIGHT_Z,
      boxShadow: type === 'element' ? '0 0 0 4px rgba(0, 112, 243, 0.2)' : '0 0 0 2px rgba(253, 126, 20, 0.2)'
    });

    container.appendChild(overlay);
    return overlay;
  }

  function createBadge(element, text, rect, color) {
    const badge = document.createElement('div');
    const elementId = Math.random().toString(36).slice(2);

    badge.id = ID_PREFIX + 'badge-' + elementId;
    badge.textContent = text;

    Object.assign(badge.style, {
      position: 'fixed',
      top: Math.max(0, (rect.top - 24)) + 'px',
      left: rect.left + 'px',
      fontFamily: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: '11px',
      lineHeight: '16px',
      padding: '2px 6px',
      color: COLORS.badgeText,
      background: color,
      borderRadius: '4px',
      pointerEvents: 'none',
      zIndex: (HIGHLIGHT_Z + 1).toString(),
      boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
      fontWeight: '500',
      whiteSpace: 'nowrap'
    });

    document.documentElement.appendChild(badge);
    return badge;
  }

  function parseTranslate(transformStr, refWidth, refHeight) {
    if (!transformStr || transformStr === 'none') return { x: 0, y: 0 };

    // Handle translateX(value), translateY(value), and translate(x, y)
    let x = 0, y = 0;

    // Check for translateX
    const translateXMatch = String(transformStr).match(/translateX\(([^)]+)\)/);
    if (translateXMatch) {
      const value = translateXMatch[1].trim();
      if (value.endsWith('%')) {
        x = (refWidth || 0) * parseFloat(value) / 100;
      } else {
        x = parseFloat(value);
      }
    }

    // Check for translateY
    const translateYMatch = String(transformStr).match(/translateY\(([^)]+)\)/);
    if (translateYMatch) {
      const value = translateYMatch[1].trim();
      if (value.endsWith('%')) {
        y = (refHeight || 0) * parseFloat(value) / 100;
      } else {
        y = parseFloat(value);
      }
    }

    // Check for translate(x, y)
    const translateMatch = String(transformStr).match(/translate\(([^)]+)\)/);
    if (translateMatch) {
      const values = translateMatch[1].split(',').map(v => v.trim());
      if (values.length >= 1) {
        if (values[0].endsWith('%')) {
          x = (refWidth || 0) * parseFloat(values[0]) / 100;
        } else {
          x = parseFloat(values[0]);
        }
      }
      if (values.length >= 2) {
        if (values[1].endsWith('%')) {
          y = (refHeight || 0) * parseFloat(values[1]) / 100;
        } else {
          y = parseFloat(values[1]);
        }
      }
    }

    return { x: isNaN(x) ? 0 : x, y: isNaN(y) ? 0 : y };
  }

  function filterPrimaryOffenders(offenders) {
    const primary = [];
    offenders.forEach(o => {
      let skip = false;
      let ancestor = o.el.parentElement;
      while (ancestor) {
        if (offenders.some(of => of.el === ancestor)) {
          skip = true;
          break;
        }
        ancestor = ancestor.parentElement;
      }
      if (!skip) primary.push(o);
    });
    return primary;
  }

  function isElementVisible(el) {
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return false;
      }

      return true;
    } catch (e) {
      return false;
    }
  }

  function runDetection() {
    clearHighlights();

    const docEl = document.documentElement;
    const body = document.body;
    const scrollW = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
    const clientW = docEl.clientWidth;
    const viewportWidth = clientW;
    lastReport = { elements: [], pseudos: [], total: 0, scanned: 0, overflow: false };

    if (scrollW <= clientW + TOLERANCE) {
      console.log('No horizontal overflow detected.');
      return { overflow: false, scanned: 0, elements: 0, pseudos: 0 };
    }
    lastReport.overflow = true;

    let nodes = safeQueryAll();
    lastReport.scanned = nodes.length;

    // Filter for potentially visible elements first
    nodes = nodes.filter(el => isElementVisible(el));

    if (nodes.length > MAX_SCAN) {
      // Prioritize elements that are more likely to cause overflow
      nodes = nodes.filter(el => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      if (nodes.length > MAX_SCAN) {
        // Sort by size (larger elements more likely to cause issues)
        nodes.sort((a, b) => {
          const rectA = a.getBoundingClientRect();
          const rectB = b.getBoundingClientRect();
          return (rectB.width * rectB.height) - (rectA.width * rectA.height);
        });
        nodes = nodes.slice(0, MAX_SCAN);
      }
    }

    const offenders = [];
    const pseudoOffenders = [];

    nodes.forEach(el => {
      try {
        const cs = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();

        const transform = parseTranslate(cs.getPropertyValue('transform'), rect.width, rect.height);

        const reasons = [];
        if (rect.left + transform.x < -TOLERANCE) {
          reasons.push(`rect.left ${Math.round(rect.left)} < 0`);
        }
        if (rect.right + transform.x > viewportWidth + TOLERANCE) {
          reasons.push(`rect.right ${Math.round(rect.right)} > ${viewportWidth}`);
        }

        const widthPx = px(cs.getPropertyValue('width'));
        const minWidthPx = px(cs.getPropertyValue('min-width'));
        if (!Number.isNaN(widthPx) && widthPx > viewportWidth + TOLERANCE) {
          reasons.push(`width ${Math.round(widthPx)}px > viewport`);
        }
        if (!Number.isNaN(minWidthPx) && minWidthPx > viewportWidth + TOLERANCE) {
          reasons.push(`min-width ${Math.round(minWidthPx)}px > viewport`);
        }

        // Check for text overflow issues
        if (cs.getPropertyValue('white-space').includes('nowrap')) {
          reasons.push(`white-space: nowrap`);
        }

        // Check for flex/grid items that might overflow
        const display = cs.getPropertyValue('display');
        if (display.includes('flex') || display.includes('grid')) {
          const flexShrink = cs.getPropertyValue('flex-shrink');
          if (flexShrink === '0') {
            reasons.push(`flex-shrink: 0`);
          }
        }

        if (Math.abs(transform.x) > TOLERANCE) {
          reasons.push(`transform translateX(${Math.round(transform.x)}px)`);
        }

        if (reasons.length) {
          offenders.push({ el, rect, sel: shortSelector(el), reasons });
        }

        // Check pseudo-elements
        ['::before','::after'].forEach(pseudo => {
          try {
            const pcs = window.getComputedStyle(el, pseudo);
            const content = pcs.getPropertyValue('content');
            if (content === 'none' || content === 'normal' || pcs.getPropertyValue('display') === 'none') {
              return;
            }

            // Estimate pseudo-element position and size
            let pW = px(pcs.getPropertyValue('width')) ||
                     px(pcs.getPropertyValue('min-width')) ||
                     rect.width;
            let pH = px(pcs.getPropertyValue('height')) ||
                    px(pcs.getPropertyValue('min-height')) ||
                    rect.height;

            let pLeft = rect.left + (px(pcs.getPropertyValue('left')) || 0);
            let pTop = rect.top + (px(pcs.getPropertyValue('top')) || 0);

            const pTransform = parseTranslate(pcs.getPropertyValue('transform'), pW, pH);
            pLeft += pTransform.x;
            pTop += pTransform.y;

            const pRect = {
              left: pLeft,
              top: pTop,
              width: pW,
              height: pH,
              right: pLeft + pW,
              bottom: pTop + pH
            };

            const preasons = [];
            if (pRect.left < -TOLERANCE) {
              preasons.push(`pseudo.left ${Math.round(pRect.left)} < 0`);
            }
            if (pRect.right > viewportWidth + TOLERANCE) {
              preasons.push(`pseudo.right ${Math.round(pRect.right)} > ${viewportWidth}`);
            }

            if (preasons.length) {
              pseudoOffenders.push({
                el,
                pseudo,
                rect: pRect,
                sel: shortSelector(el) + pseudo,
                reasons: preasons
              });
            }
          } catch(e){
            // Silently ignore pseudo-element errors
          }
        });

      } catch(e){
        // Silently ignore element errors
      }
    });

    // Filter only primary offenders
    const primaryOffenders = filterPrimaryOffenders(offenders);

    // Draw overlays and badges
    primaryOffenders.forEach(o => {
      const highlight = drawBox(o.el, o.rect, COLORS.element, 'element');
      const badge = createBadge(o.el, `${o.sel}`, o.rect, COLORS.badgeBg);

      highlightElements.push({
        element: o.el,
        highlight: highlight,
        badge: badge
      });

      lastReport.elements.push({
        selector: o.sel,
        kind: 'element',
        reasons: o.reasons,
        rect: o.rect
      });
    });

    pseudoOffenders.forEach(p => {
      const highlight = drawBox(p.el, p.rect, COLORS.pseudo, 'pseudo');
      const badge = createBadge(p.el, `${p.sel}`, p.rect, COLORS.pseudo);

      highlightElements.push({
        element: p.el,
        highlight: highlight,
        badge: badge
      });

      lastReport.pseudos.push({
        selector: p.sel,
        kind: 'pseudo',
        reasons: p.reasons,
        rect: p.rect
      });
    });

    lastReport.total = lastReport.elements.length + lastReport.pseudos.length;

    // Add scroll and resize listeners to update positions
    scrollHandler = function() {
      updateHighlightPositions();
    };

    window.addEventListener('scroll', scrollHandler);
    window.addEventListener('resize', scrollHandler);

    // Single object log for easier inspection
    console.log({
      scanned: lastReport.scanned,
      elements: lastReport.elements,
      pseudos: lastReport.pseudos,
      totalOffenders: lastReport.total
    });

    return lastReport;
  }

  // Expose functions to global scope
  window.checkOverflow = window.checkOverflow || runDetection;
  window.clearOverflowHighlights = window.clearOverflowHighlights || clearHighlights;
  window.getOverflowReport = window.getOverflowReport || function() { return lastReport; };
})();
