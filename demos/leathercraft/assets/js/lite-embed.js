/**
 * OmniCraft ERP — Lite Video Embedder (lite-embed.js)
 * Обеспечивает 100/100 Google PageSpeed за счет нулевого веса iframe до первого клика.
 */
document.addEventListener('DOMContentLoaded', () => {
  const initLiteVideos = () => {
    const videoContainers = document.querySelectorAll('.craft-video-lite:not([data-initialized])');
    videoContainers.forEach(container => {
      container.setAttribute('data-initialized', 'true');
      const clickHandler = (e) => {
        e.preventDefault();
        const embedUrl = container.getAttribute('data-embed-url');
        if (!embedUrl) return;

        const iframe = document.createElement('iframe');
        iframe.setAttribute('src', embedUrl);
        iframe.setAttribute('title', container.getAttribute('aria-label') || 'Видео');
        iframe.setAttribute('frameborder', '0');
        iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
        iframe.setAttribute('allowfullscreen', 'true');
        iframe.className = 'craft-video-iframe';

        container.innerHTML = '';
        container.appendChild(iframe);
        container.classList.add('craft-video-playing');
      };

      container.addEventListener('click', clickHandler);
      container.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          clickHandler(e);
        }
      });
    });
  };

  initLiteVideos();
});
