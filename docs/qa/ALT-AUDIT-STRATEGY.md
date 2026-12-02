# ClassMonitor ALT Attribute Audit — Crawl Strategy

## Scope
- Public marketing site: `https://classmonitor.com/`
- Seed priority: homepage, `/products`, category hubs, sitemap.xml, then discovered internal links

## Robots.txt compliance
- Honor `User-agent: *` Allow/Disallow
- Skip: `/admin/`, `/api/`, `/auth/`, `/login`, `/register/`, `/dashboard/`, `/user/`, etc.
- Skip blocked query patterns: `?search=`, `?filter=`, `?sort=`, `?page=`, `?utm_`, etc.
- Do not submit forms or mutate account state

## URL handling
- Normalize: strip hash, drop tracking params, dedupe
- Prefer sitemap (442 URLs) filtered by robots (~360 after filter)
- Discover additional in-page links during crawl

## Image inspection
- Scroll to force lazy-load; promote `data-src` / `loading=lazy`
- Collect `<img>` and `[role=img]`
- Capture ALT presence/value, load success, link/button context, nearby headings

## Classification rules
| Status | Meaning |
|---|---|
| VALID_ALT | Meaningful non-generic ALT |
| DECORATIVE_OK | Empty ALT appropriate (aria-hidden / presentation / tiny non-interactive) |
| MISSING_ALT | No `alt` attribute |
| EMPTY_ALT_ON_INFORMATIVE | Empty ALT but image appears informative |
| EMPTY_ALT_LINK_HAS_NAME | Empty ALT on linked image; parent link has other name |
| GENERIC_ALT | e.g. image, photo, banner, logo, product |
| INCORRECT_ALT | Filename-like / opaque token |
| DUPLICATE_ALT | Same ALT on distinct image URLs on one page |
| BROKEN_IMAGE | Failed to load |

Empty ALT is **not** always a defect. Recommended ALT is filled only from page context (never invented).

## Automation
```bash
npm run audit:alt:smoke   # 20 pages
npm run audit:alt         # full crawl
```

Outputs under `reports/alt-audit/`: CSV, JSON, markdown report, screenshots.
