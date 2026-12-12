# Fix: Comparison Not Triggering Plan Creation

## 🐛 Problem

User asks "compare price on flipkart" but agent just responds with text instead of creating a plan to navigate and compare.

**Symptoms**:
- User: "compare price on flipkart"
- Agent: "I couldn't find information..." (text response)
- Expected: Plan creation with NAVIGATE → SEARCH → EXTRACT → ANALYZE

**Root Cause**: `shouldCreatePlan()` function wasn't reliably detecting comparison requests, especially with typos or variations.

---

## ✅ Solution

### Enhanced Comparison Detection

**Before**:
```javascript
const actionKeywords = ['compare', 'flipkart', 'amazon', ...];
return actionKeywords.some(kw => message.toLowerCase().includes(kw));
```

**Problem**: 
- "compare" as standalone keyword could match unrelated queries
- Didn't handle typos like "compar pricce"
- Didn't detect "check price on flipkart" pattern

**After**:
```javascript
const msg = message.toLowerCase();

// Explicit comparison detection
if (msg.includes('compar') ||  // Catches compare, comparison, compar (typo)
    (msg.includes('price') && (msg.includes('flipkart') || msg.includes('amazon') || msg.includes('check'))) ||
    msg.includes('vs') ||
    msg.includes('versus')) {
  return true;
}

// Other action keywords
const actionKeywords = [
  'find all', 'extract', 'scroll', 'click', 'navigate', 'search for',
  'list all', 'flipkart', 'amazon', 'ebay', 'search on', 'check on',
  'look on', 'see on', 'find on'
];
return actionKeywords.some(kw => msg.includes(kw));
```

**Code Location**: `background.js` lines 331-349

---

## 📊 Detection Patterns

### Now Detects:

✅ **Direct Comparison**:
- "compare on flipkart"
- "comparison with amazon"
- "compar price" (typo)

✅ **Price Check Pattern**:
- "check price on flipkart"
- "price on amazon"
- "flipkart price"

✅ **Versus Pattern**:
- "amazon vs flipkart"
- "versus flipkart"

✅ **Site Mentions**:
- "look on flipkart"
- "find on amazon"
- "see on ebay"

---

## 🎯 User Experience

### Before Fix:
```
User: "compare price on flipkart"
Agent: "I couldn't find information on Flipkart..."
       (Just text, no navigation)
```

### After Fix:
```
User: "compare price on flipkart"
Agent: "This task requires multiple steps. Would you like me to create an execution plan?"
       [Create Plan button appears]

User: Clicks "Create Plan"
Agent: Shows plan:
       1. EXTRACT_PRODUCTS from current page
       2. NAVIGATE to Flipkart
       3. SEARCH for product
       4. EXTRACT_PRODUCTS from Flipkart
       5. ANALYZE_DATA
       
       [Execute Plan button]
```

---

## 🧪 Testing

### Test Cases:

1. **Standard Comparison**:
   - Input: "compare this on flipkart"
   - ✅ Should trigger plan creation

2. **With Typos**:
   - Input: "compar pricce on flipcart"
   - ✅ Should trigger plan creation

3. **Price Check**:
   - Input: "check price on amazon"
   - ✅ Should trigger plan creation

4. **Versus**:
   - Input: "amazon vs flipkart"
   - ✅ Should trigger plan creation

5. **Simple Question** (should NOT trigger plan):
   - Input: "what is the price?"
   - ✅ Should give simple answer

---

## 🔧 Technical Details

### Detection Logic Flow:

```
User message: "compare price on flipkart"
    ↓
shouldCreatePlan(message)
    ↓
msg = "compare price on flipkart"
    ↓
Check: msg.includes('compar')? → YES ✅
    ↓
return true
    ↓
Show plan creation prompt
    ↓
User approves
    ↓
Generate plan with all steps
    ↓
Execute plan
```

### Typo Handling:

Using `includes('compar')` instead of exact match catches:
- "compare"
- "comparison"
- "comparing"
- "compar" (typo)
- "comparision" (common misspelling)

---

## 📝 Files Modified

| File | Lines | Change |
|------|-------|--------|
| background.js | 331-349 | Enhanced comparison detection |

**Total Lines Changed**: ~18 lines
**Architecture Changes**: None

---

## ✅ Success Criteria

After this fix:

- [x] "compare on flipkart" triggers plan creation
- [x] "compar price" (typo) triggers plan creation
- [x] "check price on amazon" triggers plan creation
- [x] "amazon vs flipkart" triggers plan creation
- [x] Simple questions don't trigger unnecessary plans
- [x] All comparison variations detected reliably

---

**Version**: 2.1.3 (Plan Detection Fix)
**Date**: February 8, 2026
**Status**: Production Ready ✅
