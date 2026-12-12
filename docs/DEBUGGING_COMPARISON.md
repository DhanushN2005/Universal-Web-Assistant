# Debugging Comparison Table Issues

## Issue: Comparison shows "Please provide raw data" instead of table

### Root Causes

1. **LLM Not Following Instructions**
   - Some LLM providers (especially smaller models) may not follow complex instructions
   - Solution: Use a more capable model (GPT-4, Claude, or Gemini Pro)

2. **Empty Product Data**
   - Products not being extracted properly
   - Solution: Check browser console for extraction errors

3. **Prompt Too Long**
   - If product data is very large, it might exceed context window
   - Solution: Limit products to top 5 from each site

### Quick Fixes

#### Fix 1: Check Console Logs

Open browser DevTools (F12) and check console for:
```
📦 Extracted X items from Amazon
📦 Extracted Y items from Flipkart
📊 Analyzing Z products from 2 site(s)...
```

If you see `Extracted 0 items`, the extraction failed.

#### Fix 2: Try Different LLM Provider

In Settings, try switching to:
- **Groq** with `llama-3.3-70b-versatile` (best for following instructions)
- **OpenAI** with `gpt-4` (most reliable)
- **Gemini** with `gemini-pro` (good balance)

#### Fix 3: Reload Extension

1. Go to `chrome://extensions`
2. Click reload button on Universal Web Agent
3. Try comparison again

#### Fix 4: Check API Key

Make sure your API key is valid:
1. Click Settings ⚙️
2. Verify API key is entered
3. Test with a simple query first

### Manual Testing

To test if product extraction works:

1. Open browser console (F12)
2. Navigate to Amazon product page
3. Run:
```javascript
chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
  console.log('Products:', state.allProducts);
});
```

You should see an array with products from each site.

### Expected Flow

```
1. User: "Compare this on Flipkart"
   ↓
2. Plan created with steps:
   - READ_CONTENT (Amazon)
   - NAVIGATE (Flipkart)
   - SEARCH (product name)
   - READ_CONTENT (Flipkart)
   - ANALYZE_DATA
   ↓
3. Execution:
   - Extracts from Amazon → state.allProducts[0]
   - Navigates to Flipkart
   - Searches for product
   - Extracts from Flipkart → state.allProducts[1]
   - Analyzes → Generates table
   ↓
4. Result: Comparison table in chat
```

### If Still Not Working

The issue is likely with the LLM provider. Try this workaround:

1. Let the agent complete the extraction
2. Open browser console
3. Get the data manually:
```javascript
chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
  console.log(JSON.stringify(state.allProducts, null, 2));
});
```
4. Copy the data
5. Ask the agent: "Create a comparison table from this data: [paste data]"

This bypasses the automatic analysis and lets you manually trigger table generation.
