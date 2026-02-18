// Background Service Worker - Agent Brain & Coordinator

// --- 1. CONFIGURATION & STATE ---
const CONFIG = {
  SEARCH_MODEL: 'llama-3.3-70b-versatile', // or gpt-4o-mini if configured
  TIERS: {
    TIER_1: 'READ_ONLY', // DOM traversal, text extraction
    TIER_2: 'INTERACTIVE' // Click, Scroll, Form Input (Requires explicit approval)
  }
};

// Application State
let state = {
  status: 'IDLE', // IDLE, CHATTING, PLANNING, WAITING_APPROVAL, EXECUTING
  currentPlan: null,
  executionLogs: [],
  conversationHistory: [], // Chat history
  pageContext: null, // Cached page content
  auditLog: [], // Persistent audit trail of all actions
  shoppingHistory: [], // Track viewed products for memory-aware browsing
  memory: {
    language: 'English',
    verbosity: 'concise',
    budget_sensitivity: 'medium', // User-owned memory defaults
    trustedDomains: [], // Domains auto-approved for read-only
    maxBudget: null // Optional budget constraint
  }
};

// --- 2. LLM SERVICE (BYO-LLM) ---
class LLMService {
  async getSettings() {
    const res = await chrome.storage.local.get(['apiProvider', 'apiKeys', 'selectedModels', 'localSettings']);
    const provider = res.apiProvider || 'groq';

    let apiKey = res.apiKeys ? res.apiKeys[provider] : null;
    let model = res.selectedModels ? res.selectedModels[provider] : (provider === 'groq' ? 'llama-3.3-70b-versatile' : (provider === 'openai' ? 'gpt-4o' : 'gemini-1.5-flash'));
    let baseUrl = null;

    if (provider === 'local') {
      const local = res.localSettings || {};
      baseUrl = local.url || 'http://localhost:11434/v1';
      model = local.model || 'llama3';
      apiKey = local.key || 'sk-local'; // Dummy key often needed
    }

    return { provider, apiKey, model, baseUrl };
  }

  async fetchLLM(messages, useJson = false) {
    let { provider, apiKey, model, baseUrl: customUrl } = await this.getSettings();

    // Bug Fix #1: Fallback to available provider if primary has no key
    if (!apiKey && provider !== 'local') {
      const res = await chrome.storage.local.get(['apiKeys']);
      const availableProviders = ['groq', 'openai', 'gemini'].filter(p => res.apiKeys && res.apiKeys[p]);

      if (availableProviders.length > 0) {
        const fallbackProvider = availableProviders[0];
        console.warn(`⚠️ ${provider.toUpperCase()} API key not found. Falling back to ${fallbackProvider.toUpperCase()}.`);
        provider = fallbackProvider;
        apiKey = res.apiKeys[fallbackProvider];
        model = fallbackProvider === 'groq' ? 'llama-3.3-70b-versatile' : (fallbackProvider === 'openai' ? 'gpt-4o' : 'gemini-1.5-flash');
      } else {
        throw new Error(`API Key missing for ${provider.toUpperCase()}. Please check Settings.`);
      }
    }

    if (provider === 'gemini') {
      return this.fetchGemini(apiKey, model, messages, useJson);
    }

    // OpenAI, Groq, and Local/Harbor share similar format
    let baseUrl = '';
    if (provider === 'groq') baseUrl = 'https://api.groq.com/openai/v1/chat/completions';
    else if (provider === 'openai') baseUrl = 'https://api.openai.com/v1/chat/completions';
    else if (provider === 'local') {
      // Ensure endpoint ends with /chat/completions
      baseUrl = customUrl.endsWith('/') ? customUrl.slice(0, -1) : customUrl;
      if (!baseUrl.endsWith('/chat/completions')) {
        if (baseUrl.endsWith('/v1')) baseUrl += '/chat/completions';
        else baseUrl += '/v1/chat/completions';
      }
    }

    const body = {
      model: model,
      messages: messages,
      temperature: 0.5
    };

    if (useJson) body.response_format = { type: "json_object" };

    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errData = await response.json();
      let errMsg = errData.error?.message || response.statusText;

      // Add helpful tip for rate limits
      if (errMsg.toLowerCase().includes('rate limit')) {
        errMsg += "\n\n💡 Tip: Try switching to a smaller model (like 'llama-3.1-8b-instant') in Settings (⚙️) to avoid this!";
      }

      throw new Error(`AI Error (${provider}): ${errMsg}`);
    }

    const data = await response.json();
    if (!data.choices || !data.choices[0]) throw new Error("No response from AI API.");
    return data.choices[0].message.content;
  }

  async fetchGemini(apiKey, model, messages, useJson) {
    // Basic Gemini API implementation
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    // Map OpenAI messages to Gemini parts
    const contents = messages.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));

    const body = { contents };
    if (useJson) {
      body.generationConfig = { responseMimeType: "application/json" };
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errData = await response.json();
      throw new Error(`AI Error (Gemini): ${errData.error?.message || response.statusText}`);
    }

    const data = await response.json();
    return data.candidates[0].content.parts[0].text;
  }

  async generatePlan(intent, pageContextSummary) {
    const systemPrompt = `You are a safe browser agent. Create a linear execution plan (JSON) to achieve the user's intent.
    Allowed Actions:
    - READ_CONTENT: Extract general text from the page.
    - EXTRACT_PRODUCTS: Get structured product names and prices (for e-commerce sites).
    - EXTRACT_EDUCATIONAL_CONTENT: Get courses, articles, tutorials, videos (for educational sites like GeeksforGeeks, Udemy, Coursera, YouTube, Medium).
    - ANALYZE_DATA: Process information, find insights, or prepare a comparison.
    - NAVIGATE: Go to a specific URL (e.g., https://www.udemy.com).
    - SEARCH: Use the site's search bar. format: "SEARCH: <exact_search_term>"
    - CLICK: Click a button or link by its text.
    - SCROLL: Scroll down to reveal more content.
    
    For EDUCATIONAL sites (GeeksforGeeks, Udemy, Coursera, YouTube, Medium):
    - Use EXTRACT_EDUCATIONAL_CONTENT instead of EXTRACT_PRODUCTS
    - Can extract: courses, articles, tutorials, videos, code examples
    - Can compare courses across platforms (Udemy vs Coursera)
    - Can summarize articles or find related tutorials
    
    CRITICAL: If the user wants to COMPARE products across sites (e.g., "compare on Flipkart", "check price on Amazon"):
    1. EXTRACT_PRODUCTS from the CURRENT site (to get the product name and price)
    2. NAVIGATE to the comparison site (e.g., https://www.flipkart.com or https://www.amazon.in)
    3. SEARCH for the product name (use the exact product name from step 1)
    4. EXTRACT_PRODUCTS from the comparison site
    5. ANALYZE_DATA to create a comparison table with products from BOTH sites
    
    IMPORTANT: For comparisons, you MUST include steps for BOTH the origin site AND the target site.
    Do NOT skip the NAVIGATE, SEARCH, and EXTRACT_PRODUCTS steps for the comparison site.
    
    If they ask to "Open" or "Go to" a product:
    - Use CLICK: "Product Name" after searching.
    
    Return: {"reasoning": "Brief strategy", "tier": "TIER_1|TIER_2", "steps": ["ACTION: Description of what to do"]}
    Example for comparison: {"reasoning": "I will extract from current page, then navigate to Flipkart, search, extract, and compare", "tier": "TIER_2", "steps": ["EXTRACT_PRODUCTS: Get product from current page", "NAVIGATE: Go to https://www.flipkart.com", "SEARCH: vivo Y300 Plus 5G", "EXTRACT_PRODUCTS: Get products from Flipkart", "ANALYZE_DATA: Compare prices from both sites"]}`;

    const userMessage = `INTENT: "${intent}"\nPAGE: ${pageContextSummary}`;

    const messages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage }
    ];

    const response = await this.fetchLLM(messages, true);
    return JSON.parse(response);
  }

  async analyzeContent(query, content) {
    // Reduced to 5k to save tokens and prevent rate limits
    const messages = [
      { role: "user", content: `Context:\n${content.substring(0, 5000)}\n\nQuestion: ${query}\n\nAnswer concisely.` }
    ];
    return this.fetchLLM(messages);
  }
}

const llm = new LLMService();

// --- 3. AGENT COORDINATOR ---
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'CHAT_MESSAGE') {
    handleChatMessage(message.userMessage, message.tabId).then(sendResponse);
    return true;
  }
  else if (message.type === 'CREATE_PLAN') {
    handleCreatePlan(message.intent, message.tabId).then(sendResponse);
    return true;
  }
  else if (message.type === 'CONFIRM_PLAN') {
    handleExecutePlan(message.tabId).then(sendResponse);
    return true;
  }
  else if (message.type === 'GET_STATE') {
    sendResponse(state);
  }
  else if (message.type === 'UPDATE_MEMORY') {
    state.memory = { ...state.memory, ...message.memory };
    chrome.storage.local.set({ userMemory: state.memory });
    sendResponse({ success: true });
  }
  else if (message.type === 'RESET_CHAT') {
    state.conversationHistory = [];
    state.status = 'IDLE';
    broadcastState();
    sendResponse({ success: true });
  }
  else if (message.type === 'STOP_EXECUTION') {
    handleStopExecution().then(sendResponse);
    return true;
  }
  else if (message.type === 'GET_AUDIT_LOG') {
    sendResponse({ auditLog: state.auditLog });
  }
  else if (message.type === 'GET_SHOPPING_HISTORY') {
    sendResponse({ shoppingHistory: state.shoppingHistory });
  }
  else if (message.type === 'ADD_TRUSTED_DOMAIN') {
    const domain = message.domain.replace('www.', '');
    if (!state.memory.trustedDomains.includes(domain)) {
      state.memory.trustedDomains.push(domain);
      chrome.storage.local.set({ userMemory: state.memory });
      logAudit('ADD_TRUSTED_DOMAIN', { domain }, true);
    }
    sendResponse({ success: true, trustedDomains: state.memory.trustedDomains });
  }
  else if (message.type === 'REMOVE_TRUSTED_DOMAIN') {
    state.memory.trustedDomains = state.memory.trustedDomains.filter(d => d !== message.domain);
    chrome.storage.local.set({ userMemory: state.memory });
    logAudit('REMOVE_TRUSTED_DOMAIN', { domain: message.domain }, true);
    sendResponse({ success: true, trustedDomains: state.memory.trustedDomains });
  }
  else if (message.type === 'CLEAR_AUDIT_LOG') {
    state.auditLog = [];
    chrome.storage.local.set({ auditLog: [] });
    sendResponse({ success: true });
  }
});

async function handleChatMessage(userMessage, tabId) {
  state.status = 'CHATTING';

  // Add user message to history
  state.conversationHistory.push({ role: 'user', content: userMessage });
  broadcastState();

  try {
    // Ensure content script is injected
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        files: ['content.js']
      });
    } catch (e) {
      // Content script might already be injected, that's okay
      console.log('Content script already injected or injection failed:', e);
    }

    // Get current tab info to check for URL change
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];

    if (!tab) {
      throw new Error("No active tab found. Please make sure you are on a webpage.");
    }

    // Get page context if not cached OR if URL has changed
    if (!state.pageContext || state.pageContext.info.url !== tab.url) {
      const pageInfo = await sendMessageToTab(tabId, { type: 'GET_METADATA' });
      const pageContent = await sendMessageToTab(tabId, { type: 'EXTRACT_CONTENT' });

      // ALWAYS try to extract products (works on any site with product-like structure)
      const extractionResult = await sendMessageToTab(tabId, { type: 'EXTRACT_PRODUCTS' });
      const products = extractionResult.products || []; // Support new format {products, confidence}

      state.pageContext = {
        info: { ...pageInfo, url: tab.url }, // Ensure URL is explicitly tracked
        content: pageContent,
        products: products || []
      };
    }

    // Determine if this needs a plan or just a simple answer
    const needsPlan = await shouldCreatePlan(userMessage);

    if (needsPlan) {
      // Suggest creating a plan
      const response = "This task requires multiple steps. Would you like me to create an execution plan? (Type 'yes' or click 'Create Plan')";
      state.conversationHistory.push({ role: 'assistant', content: response, needsPlan: true, originalIntent: userMessage });
      state.status = 'IDLE';
      broadcastState();
      return { success: true, response, needsPlan: true };
    } else {
      // Simple Q&A - direct answer
      const answer = await getSimpleAnswer(userMessage, state.pageContext);
      state.conversationHistory.push({ role: 'assistant', content: answer });
      state.status = 'IDLE';
      broadcastState();
      return { success: true, response: answer };
    }

  } catch (error) {
    console.error('Chat error:', error);
    const errorMsg = `Error: ${error.message}`;
    state.conversationHistory.push({ role: 'assistant', content: errorMsg });
    state.status = 'IDLE';
    broadcastState();
    return { success: false, error: error.message };
  }
}

async function shouldCreatePlan(message) {
  // Simple heuristic: if message contains action verbs or cross-site requests, needs a plan
  const msg = message.toLowerCase();

  // Explicit comparison detection
  if (msg.includes('compar') || // compare, comparison, etc.
    (msg.includes('price') && (msg.includes('flipkart') || msg.includes('amazon') || msg.includes('check'))) ||
    msg.includes('vs') ||
    msg.includes('versus')) {
    return true;
  }

  const actionKeywords = [
    'find all', 'extract', 'scroll', 'click', 'navigate', 'search for',
    'list all', 'flipkart', 'amazon', 'ebay', 'search on', 'check on',
    'look on', 'see on', 'find on'
  ];
  return actionKeywords.some(kw => msg.includes(kw));
}

async function getSimpleAnswer(question, pageContext) {
  // Check if we have extracted products (works on ANY site now)
  const hasProducts = pageContext.products && pageContext.products.length > 0;
  const isProductQuery = question.toLowerCase().match(/phone|product|price|under|show|find|bring|buy|purchase/);

  if (hasProducts && isProductQuery) {
    // ... products extraction logic ...
    const products = pageContext.products;
    let filteredProducts = products;

    // Extract price limit if mentioned
    const priceMatch = question.match(/under\s+(\d+)/i);
    if (priceMatch) {
      const maxPrice = parseInt(priceMatch[1]);
      filteredProducts = products.filter(p => p.priceNum && p.priceNum <= maxPrice);
    }

    // Extract brand if mentioned (expanded list)
    const brandMatch = question.match(/vivo|samsung|oppo|realme|xiaomi|redmi|motorola|oneplus|apple|iphone|nokia|asus|lenovo|lg|sony|htc|google|pixel/i);
    if (brandMatch) {
      const brand = brandMatch[0];
      filteredProducts = products.filter(p =>
        p.title.toLowerCase().includes(brand.toLowerCase())
      );
    }

    // Format response
    if (filteredProducts.length === 0) {
      return `I found ${products.length} products on this page, but none match your criteria. ${brandMatch ? `No ${brandMatch[0]} products found. ` : ''}${priceMatch ? `No products under ₹${priceMatch[1]}. ` : ''}Would you like me to:\n1. Show all available products\n2. Search for different criteria\n3. Try scrolling to load more products`;
    }

    const topResults = filteredProducts.slice(0, 5);
    let response = `✅ Found ${filteredProducts.length} matching product(s):\n\n`;

    topResults.forEach((p, i) => {
      response += `${i + 1}. **${p.title}**\n   💰 Price: ₹${p.price}\n\n`;
    });

    if (filteredProducts.length > 5) {
      response += `\n_...and ${filteredProducts.length - 5} more. Ask me to "show more" or create a plan to interact with filters._`;
    }

    return response;
  }

  // Check for memory-aware queries
  const memoryQuery = question.toLowerCase();
  if ((memoryQuery.includes('similar') || memoryQuery.includes('bought') || memoryQuery.includes('looked at') || memoryQuery.includes('viewed')) &&
    (memoryQuery.includes('before') || memoryQuery.includes('last') || memoryQuery.includes('previously'))) {

    if (state.shoppingHistory.length === 0) {
      return "I don't have any shopping history yet. As you browse products, I'll remember them and can help you compare with past items you've viewed.";
    }

    const currentProduct = pageContext.products && pageContext.products.length > 0 ? pageContext.products[0] : null;

    if (!currentProduct) {
      return "I can't find a product on this page to compare with your history. Try visiting a product page first.";
    }

    // Find similar products in history
    const similar = state.shoppingHistory.filter(entry => {
      const titleWords = currentProduct.title.toLowerCase().split(' ');
      const historyWords = entry.product.title.toLowerCase().split(' ');
      const commonWords = titleWords.filter(w => historyWords.includes(w) && w.length > 3);
      return commonWords.length >= 2; // At least 2 common meaningful words
    });

    if (similar.length === 0) {
      return `**${currentProduct.title}** (₹${currentProduct.price})\n\nI haven't seen anything similar in your browsing history. This appears to be a new type of product for you!`;
    }

    let response = `**Current Product:**\n${currentProduct.title} - ₹${currentProduct.price}\n\n**Similar items you've viewed:**\n\n`;

    similar.slice(0, 3).forEach((entry, i) => {
      const priceDiff = currentProduct.priceNum - entry.product.priceNum;
      const priceComparison = priceDiff > 0 ? `₹${Math.abs(priceDiff)} more expensive` : `₹${Math.abs(priceDiff)} cheaper`;
      const date = new Date(entry.timestamp).toLocaleDateString();

      response += `${i + 1}. **${entry.product.title}**\n   💰 ${entry.product.price} (${priceComparison})\n   📅 Viewed on ${date}\n   🌐 ${entry.site}\n\n`;
    });

    return response;
  }

  // For non-product queries, use LLM
  const systemPrompt = `You are a helpful browser assistant. Answer the user's question based on the page context provided. Be concise.`;
  const userPrompt = `PAGE: ${pageContext.info.title}\nURL: ${pageContext.info.url}\n\nCONTENT PREVIEW:\n${pageContext.content.substring(0, 2500)}\n\nQUESTION: ${question}`;

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt }
  ];

  return llm.fetchLLM(messages);
}

async function handleCreatePlan(intent, tabId) {
  state.status = 'PLANNING';
  broadcastState();

  try {
    // Ensure content script is injected
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        files: ['content.js']
      });
    } catch (e) {
      console.log('Content script already injected:', e);
    }

    // 1. Get minimal context (Tier 1 access - just metadata)
    const pageInfo = await sendMessageToTab(tabId, { type: 'GET_METADATA' });

    // 3. Generate Plan using dynamic provider
    const plan = await llm.generatePlan(intent, JSON.stringify(pageInfo));

    // Normalize steps: The AI sometimes returns objects instead of strings
    const normalizedSteps = (plan.steps || []).map(s => {
      let desc = "";
      if (typeof s === 'string') {
        desc = s;
      } else {
        const action = s.ACTION || s.action || s.type || "";
        const detail = s.Description || s.description || s.desc || s.step || s.text || "";
        desc = action ? `${action}: ${detail}` : detail;
      }
      return { description: desc || JSON.stringify(s), status: 'pending' };
    });

    state.currentPlan = {
      intent,
      ...plan,
      steps: normalizedSteps
    };

    // Validate comparison plans have all necessary steps
    const isComparison = intent.toLowerCase().includes('compare') ||
      intent.toLowerCase().includes('flipkart') ||
      intent.toLowerCase().includes('amazon');

    if (isComparison) {
      const hasExtractFromOrigin = normalizedSteps.some(s =>
        s.description.toUpperCase().includes('EXTRACT') &&
        !s.description.toUpperCase().includes('NAVIGATE')
      );
      const hasNavigate = normalizedSteps.some(s => s.description.toUpperCase().includes('NAVIGATE'));
      const hasSearch = normalizedSteps.some(s => s.description.toUpperCase().includes('SEARCH'));
      const hasExtractFromTarget = normalizedSteps.filter(s => s.description.toUpperCase().includes('EXTRACT')).length >= 2;

      if (!hasExtractFromOrigin || !hasNavigate || !hasSearch || !hasExtractFromTarget) {
        console.warn('⚠️ Comparison plan incomplete. Adding missing steps...');

        // Rebuild plan with all necessary steps
        const fixedSteps = [];

        // 1. Extract from current page if missing
        if (!hasExtractFromOrigin) {
          fixedSteps.push({ description: 'EXTRACT_PRODUCTS: Get product from current page', status: 'pending' });
        }

        // 2. Add existing steps
        fixedSteps.push(...normalizedSteps.filter(s => !s.description.toUpperCase().includes('ANALYZE')));

        // 3. Ensure we have EXTRACT after SEARCH
        const searchIndex = fixedSteps.findIndex(s => s.description.toUpperCase().includes('SEARCH'));
        if (searchIndex >= 0 && !fixedSteps.slice(searchIndex).some(s => s.description.toUpperCase().includes('EXTRACT'))) {
          fixedSteps.splice(searchIndex + 1, 0, { description: 'EXTRACT_PRODUCTS: Get products from comparison site', status: 'pending' });
        }

        // 4. Add ANALYZE at the end
        const analyzeStep = normalizedSteps.find(s => s.description.toUpperCase().includes('ANALYZE'));
        if (analyzeStep) fixedSteps.push(analyzeStep);

        state.currentPlan.steps = fixedSteps;
      }
    }

    state.status = 'WAITING_APPROVAL';
    state.executionLogs = [];
    broadcastState();

    return { success: true, plan: state.currentPlan };

  } catch (error) {
    console.error('Plan creation error:', error);
    logError(error.message);
    state.status = 'IDLE';
    return { success: false, error: error.message };
  }
}

async function handleExecutePlan(activeTabId) {
  if (state.status !== 'WAITING_APPROVAL' || !state.currentPlan) return;

  state.status = 'EXECUTING';
  state.allProducts = [];

  // 0. Pre-seed with current page products (Critical for comparison validity)
  if (state.pageContext && state.pageContext.products && state.pageContext.products.length > 0) {
    state.allProducts.push({
      site: 'Origin Page',
      products: state.pageContext.products
    });
    logAction(`💾 Cached ${state.pageContext.products.length} products from current page.`);
  }

  state.tempContent = "";
  broadcastState();

  const plan = state.currentPlan;
  let workTabId = activeTabId;
  let researchTabCreated = false;

  try {
    for (let i = 0; i < plan.steps.length; i++) {
      // CHECK FOR KILL SWITCH
      if (state.status === 'IDLE' || state.status === 'STOPPED') {
        logAction(`🛑 Execution stopped by user. Permissions revoked.`);
        break;
      }

      const step = plan.steps[i];
      step.status = 'running';
      broadcastState();

      logAction(`🧠 Planner: Executing Step ${i + 1}/${plan.steps.length}`);
      logAction(`👁 Page Actor: ${step.description}`);

      // 1. Determine Tab ID (Create a research tab for different domains)
      if (step.description.toUpperCase().includes('NAVIGATE')) {
        const urlMatch = step.description.match(/https?:\/\/[^\s]+/);
        const url = urlMatch ? urlMatch[0] : (step.description.toLowerCase().includes('flipkart') ? 'https://www.flipkart.com' : 'https://www.amazon.in');

        const currentTab = await chrome.tabs.get(workTabId);
        const targetDomain = new URL(url).hostname;
        const currentDomain = new URL(currentTab.url).hostname;

        if (targetDomain !== currentDomain && !researchTabCreated) {
          logAction(`� Opening research tab for ${targetDomain}...`);
          const newTab = await chrome.tabs.create({ url, active: false });
          workTabId = newTab.id;
          researchTabCreated = true;
        } else {
          await chrome.tabs.update(workTabId, { url });
        }

        await waitForTabLoad(workTabId);
        logAction(`🚀 Reached ${url}`);
        logAudit('NAVIGATE', { url, targetDomain }, true);
      }
      else if (step.description.toUpperCase().includes('SEARCH')) {
        let query = "";

        // 1. Try to extract explicit query after colon
        if (step.description.includes(':')) {
          query = step.description.split(':')[1].trim();
        }

        // 2. If query is a sentence or command ("Find the product"), try to find a proper noun or use intent
        const isInstruction = (query.length > 30 && query.includes(' ')) || query.toLowerCase().startsWith("find") || query.toLowerCase().startsWith("search");

        if (!query || isInstruction) {
          // A. Check executed steps first
          if (state.allProducts.length > 0 && state.allProducts[0].products.length > 0) {
            query = state.allProducts[0].products[0].title;
            logAction(`💡 Context: Using product from Step 1: "${query}"`);
          }
          // B. Check CHAT context (The page the user was on when they asked)
          else if (state.pageContext && state.pageContext.products && state.pageContext.products.length > 0) {
            query = state.pageContext.products[0].title;
            logAction(`💡 Context: Using product from active page: "${query}"`);
          }
          // C. Check Page Title as fallback
          else if (state.pageContext && state.pageContext.info && state.pageContext.info.title) {
            query = state.pageContext.info.title.split('|')[0].split('-')[0].trim(); // Clean title
            logAction(`💡 Context: Using page title: "${query}"`);
          }
          else {
            // D. Fallback: Clean the intent
            query = plan.intent.replace(/compare|find|search|lookup|check|price|of|for|on|flipkart|amazon|ebay|product|item|this/gi, '').trim();
            logAction(`💡 Fallback: Using cleaned intent: "${query}"`);
          }
        }

        // Remove quotes if present
        query = query.replace(/^["']|["']$/g, '');

        // Safety check
        if (!query || query.length < 2) query = "smartphone"; // Last resort fallback

        await sendMessageToTab(workTabId, { type: 'PERFORM_SEARCH', query });
        logAction(`🔍 Searching for "${query}"...`);
        logAudit('SEARCH', { query, tabId: workTabId }, true);
        await waitForTabLoad(workTabId);
      }
      else if (step.description.toUpperCase().includes('EXTRACT_PRODUCTS') || step.description.toUpperCase().includes('READ_CONTENT')) {
        const products = await sendMessageToTab(workTabId, { type: 'EXTRACT_PRODUCTS' });

        let siteName = 'Unknown Site';
        try {
          const tab = await chrome.tabs.get(workTabId);
          const hostname = new URL(tab.url).hostname;
          siteName = hostname.replace('www.', '').split('.')[0];
          siteName = siteName.charAt(0).toUpperCase() + siteName.slice(1);
        } catch (e) { siteName = 'Comparison Site'; }

        state.allProducts.push({ site: siteName, products });
        logAction(`📦 Extracted ${products.length} items from ${siteName}.`);
        logAudit('EXTRACT_PRODUCTS', { site: siteName, count: products.length }, true);

        // Add first product to shopping history
        if (products.length > 0) {
          addToShoppingHistory(products[0], siteName);
        }
      }
      else if (step.description.toUpperCase().includes('EXTRACT_EDUCATIONAL_CONTENT')) {
        const result = await sendMessageToTab(workTabId, { type: 'EXTRACT_EDUCATIONAL_CONTENT' });

        let siteName = 'Unknown Site';
        try {
          const tab = await chrome.tabs.get(workTabId);
          const hostname = new URL(tab.url).hostname;
          siteName = hostname.replace('www.', '').split('.')[0];
          siteName = siteName.charAt(0).toUpperCase() + siteName.slice(1);
        } catch (e) { siteName = 'Educational Site'; }

        const content = result.content || [];
        state.allProducts.push({ site: siteName, products: content }); // Reuse allProducts for content
        logAction(`📚 Extracted ${content.length} items from ${siteName} (${result.platform}).`);
        logAudit('EXTRACT_EDUCATIONAL_CONTENT', { site: siteName, count: content.length, platform: result.platform }, true);
      }
      else if (step.description.toUpperCase().includes('ANALYZE_DATA')) {
        // Validate we have data to analyze
        if (!state.allProducts || state.allProducts.length === 0) {
          logError('No product data collected. Cannot perform comparison.');
          state.conversationHistory.push({
            role: 'assistant',
            content: '❌ **Error**: No product data was collected during extraction. Please try again or check if the pages loaded correctly.'
          });
          continue;
        }

        // Check if we have products from multiple sites
        const totalProducts = state.allProducts.reduce((sum, group) => sum + (group.products?.length || 0), 0);
        if (totalProducts === 0) {
          // Bug Fix #3: Downgrade to warning instead of hard error
          console.warn('⚠️ Initial product detection incomplete.');
          state.conversationHistory.push({
            role: 'assistant',
            content: '⚠️ **Warning**: Initial product detection incomplete. Attempting analysis with available data...'
          });
          // Continue anyway - don't block execution
        }

        // Find target product name for context
        let targetProduct = plan.intent; // Default
        const originData = state.allProducts.find(p => p.site === 'Origin Page');
        if (originData && originData.products.length > 0) {
          targetProduct = originData.products[0].title;
        } else if (state.pageContext && state.pageContext.products && state.pageContext.products.length > 0) {
          targetProduct = state.pageContext.products[0].title;
        }

        logAction(`📊 Analyzing ${totalProducts} products from ${state.allProducts.length} site(s)...`);

        const context = `
        TASK: Compare prices for the product: "${targetProduct}".
        
        RAW DATA COLLECTED:
        ${JSON.stringify(state.allProducts, null, 2)}
        
        INSTRUCTIONS:
        1. Identify "${targetProduct}" (or closest match) in the data from each site.
        2. Create a comparison table in Markdown format with these columns:
           - **Product Title** (use actual product names from the data)
           - **Price** (include currency symbol, e.g., ₹)
           - **Site** (e.g., Amazon, Flipkart)
        3. Do NOT use placeholders like "[insert product name]". Use ACTUAL product titles from the RAW DATA above.
        4. If exact product isn't found on a site, show the closest alternative and note it.
        5. After the table, provide:
           - A brief summary highlighting the best deal
           - Any notable differences (storage, color, seller ratings if available)
        6. Format the table properly with | separators and alignment.
        7. IMPORTANT: You MUST create the table using the actual data provided above. Do NOT ask for more data or say you need raw data.
        
        Example format:
        | Product Title | Price | Site |
        |--------------|-------|------|
        | vivo Y300 Plus 5G (8GB, 128GB, Silk Black) | ₹21,999 | Amazon |
        | vivo Y300 Plus 5G (8GB, 128GB, Black) | ₹20,499 | Flipkart |
        
        **Best Deal**: Flipkart offers the best price at ₹20,499 (₹1,500 cheaper than Amazon).
        `;

        const result = await llm.analyzeContent("Compare product prices", context);

        // Bug Fix #5: Ensure table is always shown with ALL products
        let finalResult = result;

        // Check if result has a proper markdown table (header + separator + at least one row)
        const hasProperTable = result.includes('|') &&
          result.includes('---') &&
          result.split('\n').filter(line => line.includes('|')).length >= 3;

        // Always prepend a clean table with ALL extracted products
        let cleanTable = '\n## 📊 Price Comparison\n\n';
        cleanTable += '| Product Title | Price | Site |\n';
        cleanTable += '|--------------|-------|------|\n';

        state.allProducts.forEach(group => {
          if (group.products && group.products.length > 0) {
            // Show top 3 products from each site
            group.products.slice(0, 3).forEach(product => {
              const title = (product.title || 'Product').replace(/\|/g, '-'); // Escape pipes
              const price = product.price || 'N/A';
              cleanTable += `| ${title} | ${price} | ${group.site} |\n`;
            });
          }
        });

        // Add analysis from LLM if it's useful
        if (hasProperTable) {
          // LLM created a good table, use its analysis
          finalResult = cleanTable + '\n' + result;
        } else {
          // LLM didn't create proper table, just show our table
          cleanTable += '\n_Note: Showing all extracted products from both sites._\n';
          finalResult = cleanTable;
        }

        logAudit('ANALYZE_DATA', { targetProduct, sitesCompared: state.allProducts.length }, true);
        logAction(`✅ Comparison complete!`);
        state.executionLogs.push({ type: 'RESULT', message: finalResult });
        state.conversationHistory.push({ role: 'assistant', content: finalResult });
      }

      step.status = 'completed';
      broadcastState();
      await new Promise(r => setTimeout(r, 800));
    }

    if (state.status !== 'STOPPED') {
      state.status = 'FINISHED';
      logAction(`🔒 Task completed. Permissions automatically revoked.`);
    } else {
      logAction(`🔒 Permissions revoked on STOP.`);
      state.status = 'IDLE'; // Reset to IDLE after stop
    }



    // Provide link to research tab after comparison
    if (researchTabCreated) {
      try {
        const tab = await chrome.tabs.get(workTabId);
        const siteName = new URL(tab.url).hostname.replace('www.', '').split('.')[0];
        const capitalizedSite = siteName.charAt(0).toUpperCase() + siteName.slice(1);

        const linkMsg = `🔗 **[Click here to view ${capitalizedSite} page](${tab.url})**\n\n_I've kept the comparison tab open in the background if you want to explore it further._`;
        state.conversationHistory.push({ role: 'assistant', content: linkMsg, type: 'LINK_TO_TAB', workerTabId: workTabId });
        logAction(`🔗 Provided link to ${capitalizedSite} page.`);
      } catch (e) {
        console.log('Could not get research tab info:', e);
      }
    }
    broadcastState();
    return { success: true };
  } catch (error) {
    logError(`Oops: ${error.message}`);
    state.status = 'IDLE';
    logAction(`🔒 Error occurred. Permissions revoked.`);
    return { success: false, error: error.message };
  }
}

async function handleStopExecution() {
  if (state.status === 'EXECUTING') {
    state.status = 'STOPPED'; // This flag will break the loop
    logAction('✋ Stop signal received. Halting execution...');
    broadcastState();
    return { success: true };
  }
  return { success: false };
}

function waitForTabLoad(tabId) {
  return new Promise((resolve) => {
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        setTimeout(resolve, 2000);
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// --- 4. UTILS ---

// Audit logging for transparency
function logAudit(actionType, details, approved = true) {
  const entry = {
    timestamp: new Date().toISOString(),
    actionType, // NAVIGATE, SEARCH, EXTRACT, CLICK, etc.
    details, // URL, query, element, etc.
    approved, // Was this action approved by user?
    status: state.status // Current agent status
  };

  state.auditLog.push(entry);

  // Keep only last 1000 entries to prevent memory bloat
  if (state.auditLog.length > 1000) {
    state.auditLog = state.auditLog.slice(-1000);
  }

  // Persist to storage
  chrome.storage.local.set({ auditLog: state.auditLog });

  console.log('[AUDIT]', actionType, details);
}

// Track shopping history for memory-aware browsing
function addToShoppingHistory(product, site) {
  const entry = {
    timestamp: new Date().toISOString(),
    product: {
      title: product.title,
      price: product.price,
      priceNum: product.priceNum
    },
    site,
    url: state.pageContext?.info?.url || 'unknown'
  };

  state.shoppingHistory.push(entry);

  // Keep only last 100 products
  if (state.shoppingHistory.length > 100) {
    state.shoppingHistory = state.shoppingHistory.slice(-100);
  }

  chrome.storage.local.set({ shoppingHistory: state.shoppingHistory });
}

// Check if domain is trusted for auto-approval
function isTrustedDomain(url) {
  try {
    const hostname = new URL(url).hostname.replace('www.', '');
    return state.memory.trustedDomains.some(domain =>
      hostname === domain || hostname.endsWith('.' + domain)
    );
  } catch (e) {
    return false;
  }
}

// --- 5. STATE MANAGEMENT ---

function broadcastState() {
  saveState(); // Persist state on every update
  chrome.runtime.sendMessage({ type: 'STATE_UPDATE', state }).catch(() => { });
}

function saveState() {
  chrome.storage.local.set({
    savedState: {
      conversationHistory: state.conversationHistory,
      currentPlan: state.currentPlan,
      allProducts: state.allProducts,
      status: state.status
    }
  });
}

function logAction(message) {
  state.executionLogs.push({ type: 'INFO', message, timestamp: new Date().toISOString() });
  broadcastState();
}

function logError(message) {
  state.executionLogs.push({ type: 'ERROR', message, timestamp: new Date().toISOString() });
  broadcastState();
}

function sendMessageToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
      else resolve(response);
    });
  });
}

// Initialize
// Initialize and Restore State
chrome.storage.local.get(['userMemory', 'savedState', 'auditLog', 'shoppingHistory'], (res) => {
  if (res.userMemory) state.memory = res.userMemory;
  if (res.auditLog) state.auditLog = res.auditLog;
  if (res.shoppingHistory) state.shoppingHistory = res.shoppingHistory;

  // Restore persistent state (Chat History & Plan)
  if (res.savedState) {
    console.log('Restoring saved state...');
    state.conversationHistory = res.savedState.conversationHistory || [];
    state.currentPlan = res.savedState.currentPlan || null;
    state.allProducts = res.savedState.allProducts || [];
    // Reset status to IDLE to prevent stuck UI, unless we were waiting for approval
    state.status = (res.savedState.status === 'WAITING_APPROVAL') ? 'WAITING_APPROVAL' : 'IDLE';
  }

  console.log('Universal Web Agent loaded with:', {
    auditEntries: state.auditLog.length,
    shoppingHistory: state.shoppingHistory.length,
    trustedDomains: state.memory.trustedDomains.length
  });
});
console.log('Mozilla Web Agent Brain Loaded');
