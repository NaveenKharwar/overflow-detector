    const checkBtn = document.getElementById('checkBtn');
    const clearBtn = document.getElementById('clearBtn');
    const list = document.getElementById('overflowList');

    function clearList() {
      list.innerHTML = '';
    }

    function createTag(kind) {
      const span = document.createElement('span');
      span.className = `tag ${kind === 'element' ? 'element-tag' : 'pseudo-tag'}`;
      span.textContent = kind;
      return span.outerHTML;
    }

    function formatReasons(reasons) {
      return reasons.map(r => {
        // Format rect.left messages
        if (/rect\.left/.test(r)) {
          const val = r.match(/rect\.left\s(-?\d+)/)?.[1];
          if (val) {
            const pixels = Math.abs(parseInt(val));
            return `Extends ${pixels}px beyond left edge`;
          }
        }

        // Format rect.right messages
        if (/rect\.right/.test(r)) {
          const match = r.match(/rect\.right\s(\d+)\s>\s(\d+)/);
          if (match) {
            const overflow = parseInt(match[1]) - parseInt(match[2]);
            return `Extends ${overflow}px beyond right edge`;
          }

          const viewportMatch = r.match(/rect\.right\s(\d+)\s>\sviewport/);
          if (viewportMatch) {
            return `Extends ${viewportMatch[1]}px beyond right edge`;
          }
        }

        // Format rect.top messages
        if (/rect\.top/.test(r)) {
          const val = r.match(/rect\.top\s(-?\d+)/)?.[1];
          if (val) {
            const pixels = Math.abs(parseInt(val));
            return `Extends ${pixels}px above top edge`;
          }
        }

        // Format rect.bottom messages
        if (/rect\.bottom/.test(r)) {
          const match = r.match(/rect\.bottom\s(\d+)\s>\s(\d+)/);
          if (match) {
            const overflow = parseInt(match[1]) - parseInt(match[2]);
            return `Extends ${overflow}px below bottom edge`;
          }

          const viewportMatch = r.match(/rect\.bottom\s(\d+)\s>\sviewport/);
          if (viewportMatch) {
            return `Extends ${viewportMatch[1]}px below bottom edge`;
          }
        }

        return r; // fallback to original text
      });
    }

    function populateList(report) {
      clearList();
      const offenders = [...report.elements, ...report.pseudos];

      if (!offenders.length) {
        const div = document.createElement('div');
        div.className = 'no-results';
        div.textContent = 'No overflow elements detected';
        list.appendChild(div);
        return;
      }

      offenders.forEach(o => {
        const card = document.createElement('div');
        card.className = 'card';
        const reasons = formatReasons(o.reasons).join('; ');

        card.innerHTML = `
          <div class="card-header">
            <div class="selector">${o.selector}</div>
            ${createTag(o.kind)}
          </div>
          <div class="reason">${reasons}</div>
        `;

        card.addEventListener('click', () => {
          chrome.tabs.query({active: true, currentWindow: true}, tabs => {
            chrome.scripting.executeScript({
              target: {tabId: tabs[0].id},
              func: (sel) => {
                const el = document.querySelector(sel);
                if (!el) return;
                el.scrollIntoView({behavior:'smooth', block:'center'});

                // Enhanced highlight effect
                const highlight = document.createElement('div');
                const rect = el.getBoundingClientRect();
                Object.assign(highlight.style, {
                  position: 'absolute',
                  left: `${rect.left + window.scrollX}px`,
                  top: `${rect.top + window.scrollY}px`,
                  width: `${rect.width}px`,
                  height: `${rect.height}px`,
                  border: '2px solid #0070f3',
                  borderRadius: '6px',
                  boxShadow: '0 0 0 4px rgba(0, 112, 243, 0.2)',
                  pointerEvents: 'none',
                  zIndex: '2147483647',
                  transition: 'all 0.3s ease-out',
                  backgroundColor: 'rgba(0, 112, 243, 0.1)'
                });
                document.body.appendChild(highlight);

                // Animate out
                setTimeout(() => {
                  highlight.style.opacity = '0';
                  highlight.style.transform = 'scale(1.02)';
                  highlight.style.boxShadow = '0 0 0 8px rgba(0, 112, 243, 0)';
                }, 300);

                // Remove element
                setTimeout(() => {
                  if (highlight.parentNode) {
                    highlight.parentNode.removeChild(highlight);
                  }
                }, 1000);
              },
              args: [o.selector]
            });
          });
        });

        list.appendChild(card);
      });
    }

    // Button handlers
    checkBtn.addEventListener('click', () => {
      chrome.tabs.query({active: true, currentWindow: true}, tabs => {
        chrome.scripting.executeScript({
          target: {tabId: tabs[0].id},
          func: () => window.checkOverflow ? window.checkOverflow() : {elements:[], pseudos:[]},
        }, (results) => {
          if (results && results[0] && results[0].result) {
            populateList(results[0].result);
          }
        });
      });
    });

    clearBtn.addEventListener('click', () => {
      chrome.tabs.query({active: true, currentWindow: true}, tabs => {
        chrome.scripting.executeScript({
          target: {tabId: tabs[0].id},
          func: () => window.clearOverflowHighlights && window.clearOverflowHighlights()
        });
      });
      clearList();
      list.innerHTML = '<div class="no-results">Click "Check Overflow" to scan the page</div>';
    });
