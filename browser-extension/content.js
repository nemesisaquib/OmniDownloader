// OmniDownloader Page Helper & Media Bar
(() => {
  // Holding Alt while clicking a download link bypasses OmniDownloader interception
  document.addEventListener('click', (e) => {
    if (e.altKey) {
      try {
        chrome.runtime.sendMessage({ type: 'BYPASS_NEXT' });
      } catch (err) {}
    }
  }, true);

  function setupMediaSniffer() {
    const videos = document.querySelectorAll('video, audio');
    videos.forEach((media) => {
      if (media._omniAttached) return;
      media._omniAttached = true;

      const mediaSrc = media.currentSrc || media.src;
      if (!mediaSrc || mediaSrc.startsWith('blob:') || mediaSrc.startsWith('data:')) return;

      const btn = document.createElement('div');
      btn.className = 'omni-video-sniff-btn';
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" style="margin-right:5px;vertical-align:middle;">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        <span>Download with OmniDownloader</span>
      `;
      btn.style.cssText = `
        position: absolute;
        top: 10px;
        right: 10px;
        background: #ffffff;
        color: #111827;
        border: 1px solid #d1d5db;
        border-radius: 4px;
        padding: 5px 10px;
        font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        z-index: 2147483647;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
        display: none;
        align-items: center;
      `;

      btn.addEventListener('mouseenter', () => {
        btn.style.background = '#0067c0';
        btn.style.color = '#ffffff';
        btn.style.borderColor = '#0067c0';
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.background = '#ffffff';
        btn.style.color = '#111827';
        btn.style.borderColor = '#d1d5db';
      });

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const src = media.currentSrc || media.src;
        if (src) {
          chrome.runtime.sendMessage({
            type: 'DOWNLOAD_MEDIA',
            url: src,
            referrer: window.location.href,
            category: 'video'
          });
        }
      });

      const parent = media.parentElement;
      if (parent) {
        const computed = window.getComputedStyle(parent);
        if (computed.position === 'static') {
          parent.style.position = 'relative';
        }
        parent.appendChild(btn);

        parent.addEventListener('mouseenter', () => {
          const current = media.currentSrc || media.src;
          if (current && !current.startsWith('blob:')) {
            btn.style.display = 'flex';
          }
        });
        parent.addEventListener('mouseleave', () => {
          btn.style.display = 'none';
        });
      }
    });
  }

  setInterval(setupMediaSniffer, 3000);
})();
