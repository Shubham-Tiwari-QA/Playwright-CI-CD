/**
 * Page-level image collection with lazy-load scrolling.
 */

/**
 * Scroll the page to trigger lazy-loaded images.
 * @param {import('playwright').Page} page
 */
async function forceLazyLoad(page) {
  await page.evaluate(async () => {
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));
    const height = Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight
    );
    const step = Math.max(400, Math.floor(window.innerHeight * 0.8));
    for (let y = 0; y < height; y += step) {
      window.scrollTo(0, y);
      await delay(120);
    }
    window.scrollTo(0, height);
    await delay(250);
    window.scrollTo(0, 0);
    await delay(150);
  });

  // Nudge common lazy attributes into loading
  await page.evaluate(() => {
    document.querySelectorAll('img[data-src], img[data-lazy], img[data-original], img[loading="lazy"]').forEach((img) => {
      const el = /** @type {HTMLImageElement} */ (img);
      const ds = el.getAttribute('data-src') || el.getAttribute('data-lazy') || el.getAttribute('data-original');
      if (ds && (!el.getAttribute('src') || el.getAttribute('src').startsWith('data:'))) {
        el.setAttribute('src', ds);
      }
      if ('loading' in el) el.loading = 'eager';
    });
  });

  await page.waitForTimeout(400);
}

/**
 * Collect img / picture imagery and accessibility context from the DOM.
 * @param {import('playwright').Page} page
 */
async function collectImages(page) {
  return page.evaluate(() => {
    function visibleText(el) {
      if (!el) return '';
      return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function linkAccessibleName(anchor) {
      if (!anchor) return '';
      const labelled = anchor.getAttribute('aria-label');
      if (labelled) return labelled.trim();
      const clone = anchor.cloneNode(true);
      clone.querySelectorAll('img, svg, script, style').forEach((n) => n.remove());
      return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function nearbyProductOrHeading(img) {
      const card =
        img.closest('.product, .card, .package, .item, article, .col, li, figure, .slick-slide, .swiper-slide') ||
        img.parentElement;
      if (!card) return '';
      const heading = card.querySelector('h1,h2,h3,h4,h5,h6,.title,.product-title,.name');
      if (heading) return visibleText(heading).slice(0, 160);
      // Sibling text after image
      let sib = img.nextElementSibling;
      let hops = 0;
      while (sib && hops < 4) {
        const t = visibleText(sib);
        if (t && t.length > 2) return t.slice(0, 160);
        sib = sib.nextElementSibling;
        hops += 1;
      }
      return '';
    }

    /** @type {any[]} */
    const results = [];
    const imgs = Array.from(document.querySelectorAll('img'));

    imgs.forEach((img, index) => {
      const el = /** @type {HTMLImageElement} */ (img);
      const anchor = el.closest('a');
      const button = el.closest('button, [role="button"]');
      const figure = el.closest('figure');
      const figcaption = figure ? figure.querySelector('figcaption') : null;

      const src =
        el.currentSrc ||
        el.src ||
        el.getAttribute('data-src') ||
        el.getAttribute('data-lazy') ||
        el.getAttribute('data-original') ||
        '';

      const naturalOk = el.complete && el.naturalWidth > 0;
      let loadedSuccessfully = false;
      if (!src) {
        loadedSuccessfully = false;
      } else if (src.startsWith('data:')) {
        loadedSuccessfully = el.complete;
      } else {
        loadedSuccessfully = naturalOk;
      }

      const linkText = linkAccessibleName(anchor);
      const nearby = nearbyProductOrHeading(el);

      results.push({
        index,
        tagName: 'IMG',
        src,
        alt: el.hasAttribute('alt') ? el.getAttribute('alt') : null,
        hasAlt: el.hasAttribute('alt'),
        titleAttr: el.getAttribute('title') || '',
        ariaLabel: el.getAttribute('aria-label') || '',
        ariaHidden: el.getAttribute('aria-hidden'),
        role: el.getAttribute('role'),
        className: (el.className || '').toString(),
        inLink: Boolean(anchor),
        inButton: Boolean(button),
        linkHref: anchor ? anchor.href : '',
        linkText,
        linkAccessibleName: linkText,
        figcaption: figcaption ? visibleText(figcaption).slice(0, 160) : '',
        nearbyText: nearby,
        displayWidth: el.clientWidth || el.width || 0,
        displayHeight: el.clientHeight || el.height || 0,
        naturalWidth: el.naturalWidth || 0,
        naturalHeight: el.naturalHeight || 0,
        loadedSuccessfully,
        pictureParent: Boolean(el.closest('picture')),
      });
    });

    // CSS background images that are clearly content are hard to detect reliably —
    // capture elements with role=img lacking accessible name as secondary findings.
    document.querySelectorAll('[role="img"]').forEach((node, i) => {
      if (node.tagName === 'IMG') return;
      const name =
        node.getAttribute('aria-label') ||
        node.getAttribute('aria-labelledby') ||
        node.getAttribute('title') ||
        '';
      results.push({
        index: 100000 + i,
        tagName: node.tagName,
        src: '(role=img element / possible CSS image)',
        alt: name || null,
        hasAlt: Boolean(name),
        titleAttr: node.getAttribute('title') || '',
        ariaLabel: node.getAttribute('aria-label') || '',
        ariaHidden: node.getAttribute('aria-hidden'),
        role: 'img',
        className: (node.className || '').toString(),
        inLink: Boolean(node.closest('a')),
        inButton: Boolean(node.closest('button, [role="button"]')),
        linkHref: '',
        linkText: '',
        linkAccessibleName: '',
        figcaption: '',
        nearbyText: nearbyProductOrHeading(node),
        displayWidth: node.clientWidth || 0,
        displayHeight: node.clientHeight || 0,
        naturalWidth: 0,
        naturalHeight: 0,
        loadedSuccessfully: true,
        pictureParent: false,
      });
    });

    return results;
  });
}

/**
 * Extract same-origin internal links for crawl discovery.
 * @param {import('playwright').Page} page
 * @param {string} origin
 */
async function collectInternalLinks(page, origin) {
  return page.evaluate((originUrl) => {
    const out = [];
    document.querySelectorAll('a[href]').forEach((a) => {
      try {
        const u = new URL(a.href, originUrl);
        if (u.origin === new URL(originUrl).origin) {
          u.hash = '';
          out.push(u.toString());
        }
      } catch (_) {
        /* ignore */
      }
    });
    return out;
  }, origin);
}

module.exports = {
  forceLazyLoad,
  collectImages,
  collectInternalLinks,
};
