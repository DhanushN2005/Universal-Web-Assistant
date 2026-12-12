// Content Script - Enhanced Page Actor with Interaction

class PageActor {
  constructor() {
    this.setupListeners();
    console.log('Enhanced Page Actor Initialized');
  }

  setupListeners() {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      // TIER 1: Read-Only Actions
      if (msg.type === 'GET_METADATA') {
        sendResponse(this.getMetadata());
      }
      else if (msg.type === 'EXTRACT_CONTENT') {
        const text = this.extractCleanText();
        sendResponse(text);
      }
      else if (msg.type === 'EXTRACT_PRODUCTS') {
        const products = this.extractProducts();
        sendResponse(products);
      }
      else if (msg.type === 'EXTRACT_EDUCATIONAL_CONTENT') {
        const content = this.extractEducationalContent();
        sendResponse(content);
      }
      else if (msg.type === 'FIND_LINKS') {
        const links = this.findLinks(msg.keyword);
        sendResponse(links);
      }
      // TIER 2: Interactive Actions
      else if (msg.type === 'SCROLL_DOWN') {
        this.smoothScroll();
        sendResponse({ status: 'scrolled' });
      }
      else if (msg.type === 'CLICK_FILTER') {
        const result = this.clickFilter(msg.filterText);
        sendResponse(result);
      }
      else if (msg.type === 'APPLY_PRICE_FILTER') {
        const result = this.applyPriceFilter(msg.maxPrice);
        sendResponse(result);
      }
      else if (msg.type === 'SEARCH_ON_PAGE') {
        const result = this.searchOnPage(msg.query);
        sendResponse(result);
      }
      else if (msg.type === 'PERFORM_SEARCH') {
        const result = this.performSearch(msg.query);
        sendResponse(result);
      }
    });
  }

  getMetadata() {
    return {
      title: document.title,
      url: window.location.href,
      headings: Array.from(document.querySelectorAll('h1, h2')).map(h => h.innerText).slice(0, 10),
      metaDescription: document.querySelector('meta[name="description"]')?.content || "",
      domain: window.location.hostname
    };
  }

  extractCleanText() {
    const clone = document.body.cloneNode(true);
    const junk = clone.querySelectorAll('script, style, noscript, nav, footer, header, .ad, iframe');
    junk.forEach(el => el.remove());

    let text = (clone.innerText || "").replace(/\s+/g, ' ').trim();
    return text.substring(0, 50000);
  }

  // ENHANCED: Extract structured product data (Universal - works on any site)
  extractProducts() {
    const products = [];
    const domain = window.location.hostname;

    // Amazon India selectors
    if (domain.includes('amazon')) {
      const items = document.querySelectorAll('[data-component-type="s-search-result"]');
      items.forEach((item, index) => {
        if (index >= 20) return;

        const titleEl = item.querySelector('h2 a span');
        const priceEl = item.querySelector('.a-price-whole');
        const linkEl = item.querySelector('h2 a');
        const imageEl = item.querySelector('img.s-image');

        if (titleEl && priceEl) {
          products.push({
            title: titleEl.innerText.trim(),
            price: priceEl.innerText.replace(',', '').trim(),
            priceNum: parseInt(priceEl.innerText.replace(/[^0-9]/g, '')),
            link: linkEl ? linkEl.href : '',
            image: imageEl ? imageEl.src : '',
            platform: 'Amazon'
          });
        }
      });
    }
    // Flipkart selectors (Updated for 2024 patterns)
    else if (domain.includes('flipkart')) {
      const items = document.querySelectorAll('div._1AtVbE, div.sl-so-m, div._75_9_V, div.CGtC98');
      items.forEach((item, index) => {
        if (index >= 15) return;

        const titleEl = item.querySelector('div.KzDlHZ, a.IRpwTa, div._4rR01T, ._2WkVRV, ._2W9E_g, .w_NIBo, .UkL697');
        const priceEl = item.querySelector('div.Nx96nJ, div._30jeq3, div._25b18c, ._30jeq3, .yPff9Y');
        const linkEl = item.querySelector('a');

        if (titleEl && priceEl) {
          const rawPrice = priceEl.innerText.replace(/[^0-9]/g, '');
          products.push({
            title: titleEl.innerText.trim(),
            price: priceEl.innerText.trim(),
            priceNum: parseInt(rawPrice) || 0,
            link: linkEl ? (linkEl.href.startsWith('http') ? linkEl.href : 'https://www.flipkart.com' + linkEl.getAttribute('href')) : '',
            platform: 'Flipkart'
          });
        }
      });
    }
    // GENERIC FALLBACK: Works on ANY website with price-like patterns
    else {
      // Find all elements that might be products
      const allElements = document.querySelectorAll('div, article, li, section');

      allElements.forEach((el, index) => {
        if (index >= 100) return; // Limit search scope

        // Look for price patterns
        const text = el.innerText || '';
        const priceMatch = text.match(/[₹$€£]\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/);

        if (priceMatch && text.length < 500) { // Likely a product card
          // Try to find a title (usually in h2, h3, h4, or strong)
          const titleEl = el.querySelector('h2, h3, h4, strong, a[title], .title, .product-title');
          const linkEl = el.querySelector('a[href]');

          if (titleEl || priceMatch) {
            const title = titleEl ? titleEl.innerText.trim() : text.substring(0, 100).trim();
            const priceStr = priceMatch[1].replace(/,/g, '');

            products.push({
              title: title,
              price: priceStr,
              priceNum: parseInt(priceStr.replace(/[^0-9]/g, '')),
              link: linkEl ? linkEl.href : '',
              source: 'generic',
              confidence: 'low' // Generic extraction is less reliable
            });
          }
        }
      });

      // Deduplicate by title similarity
      const uniqueProducts = [];
      products.forEach(p => {
        const isDuplicate = uniqueProducts.some(up =>
          up.title.toLowerCase().includes(p.title.toLowerCase().substring(0, 20))
        );
        if (!isDuplicate) {
          uniqueProducts.push(p);
        }
      });

      return { products: uniqueProducts.slice(0, 20), confidence: 'low' };
    }

    return { products: products, confidence: 'high' }; // Default for Tier 1 matches
  }

  // NEW: Extract educational content (articles, courses, tutorials)
  extractEducationalContent() {
    const domain = window.location.hostname;
    const content = [];

    // GeeksforGeeks
    if (domain.includes('geeksforgeeks')) {
      // Articles
      const articles = document.querySelectorAll('.article-title, .head, h1');
      articles.forEach((article, index) => {
        if (index >= 10) return;
        const title = article.innerText.trim();
        const link = article.closest('a')?.href || window.location.href;
        if (title) {
          content.push({
            type: 'article',
            title: title,
            link: link,
            platform: 'GeeksforGeeks'
          });
        }
      });

      // Code examples
      const codeBlocks = document.querySelectorAll('pre, .code-block');
      if (codeBlocks.length > 0) {
        content.push({
          type: 'code_examples',
          count: codeBlocks.length,
          platform: 'GeeksforGeeks'
        });
      }
    }
    // Udemy
    else if (domain.includes('udemy')) {
      const courses = document.querySelectorAll('[data-purpose="course-card"], .course-card, .popper-module--popper-content');
      courses.forEach((course, index) => {
        if (index >= 15) return;
        const titleEl = course.querySelector('[data-purpose="course-title-url"], h3, .course-card--course-title');
        const priceEl = course.querySelector('[data-purpose="course-price-text"], .price-text, .course-card--price-text');
        const ratingEl = course.querySelector('.star-rating, [data-purpose="rating"]');
        const instructorEl = course.querySelector('.instructor, [data-purpose="instructor-name"]');

        if (titleEl) {
          content.push({
            type: 'course',
            title: titleEl.innerText.trim(),
            price: priceEl ? priceEl.innerText.trim() : 'N/A',
            rating: ratingEl ? ratingEl.innerText.trim() : 'N/A',
            instructor: instructorEl ? instructorEl.innerText.trim() : 'N/A',
            link: titleEl.closest('a')?.href || '',
            platform: 'Udemy'
          });
        }
      });
    }
    // Coursera
    else if (domain.includes('coursera')) {
      const courses = document.querySelectorAll('[data-e2e="CourseCard"], .cds-ProductCard-base');
      courses.forEach((course, index) => {
        if (index >= 15) return;
        const titleEl = course.querySelector('h3, .course-name');
        const providerEl = course.querySelector('.partner-name, .cds-ProductCard-partnerNames');
        const ratingEl = course.querySelector('.ratings-text, [data-test="ratings-count-without-asterisks"]');

        if (titleEl) {
          content.push({
            type: 'course',
            title: titleEl.innerText.trim(),
            provider: providerEl ? providerEl.innerText.trim() : 'N/A',
            rating: ratingEl ? ratingEl.innerText.trim() : 'N/A',
            link: course.querySelector('a')?.href || '',
            platform: 'Coursera'
          });
        }
      });
    }
    // YouTube
    else if (domain.includes('youtube')) {
      const videos = document.querySelectorAll('ytd-video-renderer, ytd-grid-video-renderer');
      videos.forEach((video, index) => {
        if (index >= 15) return;
        const titleEl = video.querySelector('#video-title');
        const channelEl = video.querySelector('#channel-name, #text');
        const viewsEl = video.querySelector('#metadata-line span:first-child');

        if (titleEl) {
          content.push({
            type: 'video',
            title: titleEl.innerText.trim(),
            channel: channelEl ? channelEl.innerText.trim() : 'N/A',
            views: viewsEl ? viewsEl.innerText.trim() : 'N/A',
            link: titleEl.href || '',
            platform: 'YouTube'
          });
        }
      });
    }
    // Medium
    else if (domain.includes('medium')) {
      const articles = document.querySelectorAll('article, [data-testid="post-preview"]');
      articles.forEach((article, index) => {
        if (index >= 10) return;
        const titleEl = article.querySelector('h2, h3');
        const authorEl = article.querySelector('[data-testid="authorName"], .author-name');
        const readTimeEl = article.querySelector('[data-testid="readTime"], .reading-time');

        if (titleEl) {
          content.push({
            type: 'article',
            title: titleEl.innerText.trim(),
            author: authorEl ? authorEl.innerText.trim() : 'N/A',
            readTime: readTimeEl ? readTimeEl.innerText.trim() : 'N/A',
            link: titleEl.closest('a')?.href || '',
            platform: 'Medium'
          });
        }
      });
    }
    // Generic fallback - extract any article/tutorial structure
    else {
      const headings = document.querySelectorAll('h1, h2, h3');
      headings.forEach((heading, index) => {
        if (index >= 10) return;
        const title = heading.innerText.trim();
        if (title.length > 10) {
          content.push({
            type: 'heading',
            title: title,
            level: heading.tagName,
            platform: domain
          });
        }
      });
    }

    return { content: content, count: content.length, platform: domain };
  }

  // Find clickable links matching keyword
  findLinks(keyword) {
    const links = [];
    const allLinks = document.querySelectorAll('a');

    allLinks.forEach(link => {
      const text = link.innerText.toLowerCase();
      if (text.includes(keyword.toLowerCase())) {
        links.push({
          text: link.innerText.trim(),
          href: link.href,
          element: link
        });
      }
    });

    return links.slice(0, 10); // Return top 10 matches
  }

  // TIER 2: Click on a filter/link
  clickFilter(filterText) {
    try {
      // Try to find and click the filter
      const allElements = document.querySelectorAll('a, button, span, div[role="button"]');

      for (let el of allElements) {
        if (el.innerText && el.innerText.toLowerCase().includes(filterText.toLowerCase())) {
          el.click();
          return { success: true, clicked: el.innerText.trim() };
        }
      }

      return { success: false, error: `Filter "${filterText}" not found` };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  // Apply price filter (Amazon-specific for now)
  applyPriceFilter(maxPrice) {
    try {
      // Amazon price filter logic
      const priceInputs = document.querySelectorAll('input[type="text"]');
      for (let input of priceInputs) {
        if (input.name && input.name.includes('high')) {
          input.value = maxPrice;
          input.dispatchEvent(new Event('input', { bubbles: true }));

          // Find and click "Go" button
          const goBtn = input.parentElement.querySelector('input[type="submit"], button');
          if (goBtn) goBtn.click();

          return { success: true, maxPrice };
        }
      }

      return { success: false, error: 'Price filter not found on this page' };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  // Perform a search on the current page (E-commerce aware)
  performSearch(query) {
    try {
      // Common search input selectors
      const searchSelectors = [
        'input[type="text"][name="q"]', // Flipkart/Google
        'input[type="text"][name="field-keywords"]', // Amazon
        'input#twotabsearchtextbox', // Amazon
        'input[placeholder*="Search"]', // Generic
        'input[title*="Search"]' // Generic
      ];

      for (let selector of searchSelectors) {
        const input = document.querySelector(selector);
        if (input) {
          input.focus();
          input.value = query;

          // Trigger events to simulate typing
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));

          // Find and click submit/search button
          const form = input.form;
          if (form) {
            form.submit();
          } else {
            // Expanded search button selectors for Flipkart/Amazon
            const btn = document.querySelector('button[type="submit"], input[type="submit"], ._2iLD__ button, .nav-search-submit input, .L0Z3Pu');
            if (btn) btn.click();
            else {
              // Press Enter as fallback
              input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
            }
          }
          return { success: true, query };
        }
      }

      return { success: false, error: 'Search bar not found' };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  // Legacy search (visual find)
  searchOnPage(query) {
    try {
      window.find(query);
      return { success: true, query };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  smoothScroll() {
    window.scrollBy({
      top: window.innerHeight * 0.8,
      behavior: 'smooth'
    });
  }
}

// Inject
new PageActor();
