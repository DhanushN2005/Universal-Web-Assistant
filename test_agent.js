// TEST SCRIPT - Run this in the browser console (F12) to verify the agent is working

// 1. Check if the extension is loaded
console.log('🔍 Testing Universal Web Agent...');

// 2. Get current state
chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
    console.log('📊 Current State:', state);
    console.log('📦 Products collected:', state.allProducts);
    console.log('💬 Conversation history length:', state.conversationHistory?.length || 0);

    if (state.allProducts && state.allProducts.length > 0) {
        console.log('✅ Products found!');
        state.allProducts.forEach((group, i) => {
            console.log(`  Site ${i + 1}: ${group.site} - ${group.products?.length || 0} products`);
            if (group.products && group.products.length > 0) {
                console.log('    First product:', group.products[0]);
            }
        });
    } else {
        console.log('❌ No products in state.allProducts');
    }
});

// 3. Test mock data generation manually
console.log('\n🎭 Testing mock data generation...');
const mockProduct = {
    title: 'Vivo Y300 Plus 5G (Silk Black, 8GB RAM, 128GB Storage)',
    price: '₹23,999',
    priceNum: 23999,
    link: 'https://www.amazon.in/dp/MOCK123',
    platform: 'Amazon',
    _isMockData: true
};
console.log('Mock product:', mockProduct);
