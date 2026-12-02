/**
 * Image ALT quality analyzer for accessibility audit.
 * Does not invent ALT text — only recommends when page context provides a name.
 */

const GENERIC_ALT = new Set([
  'image',
  'img',
  'photo',
  'photograph',
  'picture',
  'pic',
  'banner',
  'product',
  'products',
  'icon',
  'logo',
  'graphic',
  'artwork',
  'placeholder',
  'untitled',
  'null',
  'undefined',
  'spacer',
  'blank',
  'default',
  'thumbnail',
  'thumb',
  'slider',
  'carousel',
  'hero',
  'bg',
  'background',
]);

const DECORATIVE_HINTS = /(spacer|separator|divider|decorative|ornament|bg-|background|icon-close|bullet)/i;

/**
 * @param {string|null} alt
 */
function isGenericAlt(alt) {
  if (!alt) return false;
  const normalized = alt.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (GENERIC_ALT.has(normalized)) return true;
  if (/^(image|photo|picture|banner|product|icon|logo|img)[\s#_\-\d]*$/i.test(normalized)) return true;
  if (/^img[\s_\-]?\d+$/i.test(normalized)) return true;
  return false;
}

/**
 * Heuristic: empty alt may be correct for decorative images.
 */
function looksDecorative(img) {
  if (img.ariaHidden === 'true' || img.role === 'presentation' || img.role === 'none') {
    return true;
  }
  if (img.inButton || img.inLink) return false;

  const src = (img.src || '').toLowerCase();
  const cls = (img.className || '').toLowerCase();
  if (DECORATIVE_HINTS.test(src) || DECORATIVE_HINTS.test(cls)) return true;

  // Tiny likely icons/spacers without interaction
  if (img.displayWidth > 0 && img.displayHeight > 0 && img.displayWidth <= 24 && img.displayHeight <= 24) {
    return true;
  }

  // Explicit CSS decorative markers
  if (/\b(decorative|sr-only-img|visually-hidden)\b/i.test(cls)) return true;

  return false;
}

/**
 * Build recommendation only from available context — never invent content.
 */
function recommendAlt(img) {
  const contextName = (img.nearbyText || img.linkText || img.figcaption || img.titleAttr || img.ariaLabel || '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!img.hasAlt || img.alt === null) {
    if (contextName && contextName.length >= 3 && contextName.length <= 140) {
      return contextName;
    }
    return '';
  }

  if (img.alt === '' && !looksDecorative(img) && contextName) {
    return contextName;
  }

  if (isGenericAlt(img.alt) && contextName && !isGenericAlt(contextName)) {
    return contextName;
  }

  return '';
}

/**
 * Classify a single image record collected from the page.
 * @returns {{altStatus: string, severity: string, issueDescription: string, recommendedAlt: string, isIssue: boolean}}
 */
function classifyImage(img, duplicateAltCounts) {
  const recommendedAlt = recommendAlt(img);
  const decorative = looksDecorative(img);

  // Broken image
  if (img.loadedSuccessfully === false) {
    return {
      altStatus: 'BROKEN_IMAGE',
      severity: 'High',
      issueDescription: 'Image failed to load (broken URL or network error). ALT cannot be meaningfully verified for end users.',
      recommendedAlt,
      isIssue: true,
    };
  }

  // Missing attribute
  if (!img.hasAlt) {
    const linked = img.inLink || img.inButton;
    return {
      altStatus: 'MISSING_ALT',
      severity: linked ? 'Critical' : 'High',
      issueDescription: linked
        ? 'Informative/linked image is missing the ALT attribute; screen readers may announce the filename or ignore accessible naming.'
        : 'Image is missing the ALT attribute. Informative images require a meaningful text alternative.',
      recommendedAlt,
      isIssue: true,
    };
  }

  const alt = img.alt === null ? '' : String(img.alt);

  // Empty alt
  if (alt.trim() === '') {
    if (decorative) {
      return {
        altStatus: 'DECORATIVE_OK',
        severity: 'Info',
        issueDescription: 'Empty ALT appears appropriate for a decorative/non-informative image.',
        recommendedAlt: '',
        isIssue: false,
      };
    }
    if (img.inLink || img.inButton) {
      // Linked image with empty alt — check if link has other accessible name
      if (img.linkAccessibleName && img.linkAccessibleName.trim().length >= 2) {
        return {
          altStatus: 'EMPTY_ALT_LINK_HAS_NAME',
          severity: 'Low',
          issueDescription:
            'Linked image has empty ALT, but the parent link already has an accessible name from surrounding text. Prefer clarifying whether the image is decorative within the link.',
          recommendedAlt: recommendedAlt || '',
          isIssue: true,
        };
      }
      return {
        altStatus: 'EMPTY_ALT_ON_INFORMATIVE',
        severity: 'Critical',
        issueDescription: 'Linked or interactive image has empty ALT and no sufficient accessible name from surrounding content.',
        recommendedAlt,
        isIssue: true,
      };
    }
    return {
      altStatus: 'EMPTY_ALT_ON_INFORMATIVE',
      severity: 'High',
      issueDescription:
        'Empty ALT on an image that does not appear decorative (size/role/context). Likely informative content without a text alternative.',
      recommendedAlt,
      isIssue: true,
    };
  }

  // Generic
  if (isGenericAlt(alt)) {
    return {
      altStatus: 'GENERIC_ALT',
      severity: 'Medium',
      issueDescription: `ALT text "${alt}" is generic/non-descriptive and does not convey image meaning.`,
      recommendedAlt,
      isIssue: true,
    };
  }

  // Filename-like alt
  if (/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(alt.trim()) || /^[a-f0-9]{8,}$/i.test(alt.trim())) {
    return {
      altStatus: 'INCORRECT_ALT',
      severity: 'Medium',
      issueDescription: 'ALT appears to be a filename or opaque token rather than a human-readable description.',
      recommendedAlt,
      isIssue: true,
    };
  }

  // Duplicate meaningful alts for different image URLs on same page
  const key = alt.trim().toLowerCase();
  const dupCount = duplicateAltCounts.get(key) || 0;
  if (dupCount > 1 && alt.trim().length > 0 && !isGenericAlt(alt)) {
    // Same sticker reused (e.g. New Launch Badge) with same src is OK — only flag different srcs
    return {
      altStatus: 'DUPLICATE_ALT',
      severity: 'Low',
      issueDescription: `ALT text "${alt}" is reused for multiple distinct images on this page; verify each description is accurate and unique where images differ.`,
      recommendedAlt: recommendedAlt || '',
      isIssue: true,
    };
  }

  // Surrounding text redundancy (soft signal)
  if (img.nearbyText && alt.trim().toLowerCase() === img.nearbyText.trim().toLowerCase() && img.inLink) {
    return {
      altStatus: 'VALID_ALT',
      severity: 'Info',
      issueDescription: 'Meaningful ALT present. Note: nearby link text matches ALT (acceptable; ensure no doubled verbosity in SR output).',
      recommendedAlt: '',
      isIssue: false,
    };
  }

  return {
    altStatus: 'VALID_ALT',
    severity: 'Info',
    issueDescription: 'Meaningful ALT text present.',
    recommendedAlt: '',
    isIssue: false,
  };
}

/**
 * After collecting images for a page, annotate duplicates across different srcs.
 */
function analyzePageImages(images) {
  /** @type {Map<string, Set<string>>} */
  const altToSrcs = new Map();
  for (const img of images) {
    if (!img.hasAlt || img.alt == null) continue;
    const alt = String(img.alt).trim().toLowerCase();
    if (!alt) continue;
    const src = (img.src || '').split('?')[0];
    if (!altToSrcs.has(alt)) altToSrcs.set(alt, new Set());
    altToSrcs.get(alt).add(src);
  }

  const duplicateAltCounts = new Map();
  for (const [alt, srcs] of altToSrcs) {
    duplicateAltCounts.set(alt, srcs.size);
  }

  return images.map((img) => {
    const result = classifyImage(img, duplicateAltCounts);
    return {
      ...img,
      ...result,
    };
  });
}

module.exports = {
  analyzePageImages,
  isGenericAlt,
  looksDecorative,
  classifyImage,
};
