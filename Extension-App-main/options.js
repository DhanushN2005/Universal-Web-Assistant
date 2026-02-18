// Enhanced Options Controller

// Load saved settings
document.addEventListener('DOMContentLoaded', async () => {
    const settings = await chrome.storage.local.get([
        'apiProvider',
        'apiKeys',
        'selectedModels',
        'userMemory'
    ]);

    // 1. Restore API Keys
    if (settings.apiKeys) {
        if (settings.apiKeys.groq) document.getElementById('key-groq').value = settings.apiKeys.groq;
        if (settings.apiKeys.openai) document.getElementById('key-openai').value = settings.apiKeys.openai;
        if (settings.apiKeys.gemini) document.getElementById('key-gemini').value = settings.apiKeys.gemini;
        if (settings.apiKeys.local) document.getElementById('key-local').value = settings.apiKeys.local;
    }

    // 2. Restore Selected Models & Local Settings
    if (settings.selectedModels) {
        if (settings.selectedModels.groq) document.getElementById('model-groq').value = settings.selectedModels.groq;
        if (settings.selectedModels.openai) document.getElementById('model-openai').value = settings.selectedModels.openai;
        if (settings.selectedModels.gemini) document.getElementById('model-gemini').value = settings.selectedModels.gemini;
    }

    if (settings.localSettings) {
        if (settings.localSettings.url) document.getElementById('url-local').value = settings.localSettings.url;
        if (settings.localSettings.model) document.getElementById('model-local').value = settings.localSettings.model;
    }

    // 3. Restore Selected Provider
    const provider = settings.apiProvider || 'groq';
    document.querySelector(`input[value="${provider}"]`).checked = true;
    updateUIVisibility(provider);

    // 4. Restore Preferences
    if (settings.userMemory) {
        document.getElementById('language').value = settings.userMemory.language || 'English';
    }

    // 5. Initialize Tabs
    bindTabEvents();

    // 6. Check URL params for direct navigation
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'history') {
        switchTab('history');
    }

    // 7. Load History
    loadHistory();
});

// --- TABS & NAVIGATION ---
function bindTabEvents() {
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => {
            switchTab(item.dataset.tab);
        });
    });

    document.getElementById('clearHistoryBtn').addEventListener('click', () => {
        if (confirm('Are you sure you want to delete all chat history? This cannot be undone.')) {
            chrome.runtime.sendMessage({ type: 'RESET_CHAT' });
            chrome.storage.local.remove(['savedState', 'conversation_archives'], () => {
                loadHistory();
                showStatus('History cleared.', 'success');
            });
        }
    });
}

function switchTab(tabName) {
    // remote active class from nav
    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
    document.querySelector(`.nav-item[data-tab="${tabName}"]`).classList.add('active');

    // show content
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    document.getElementById(`tab-${tabName}`).classList.add('active');
}

// --- HISTORY MANAGEMENT ---
async function loadHistory() {
    const data = await chrome.storage.local.get(['savedState', 'conversation_archives']);
    const listContainer = document.getElementById('historyList');
    listContainer.innerHTML = '';

    const historyItems = [];

    // Current Session
    if (data.savedState && data.savedState.conversationHistory && data.savedState.conversationHistory.length > 0) {
        historyItems.push({
            id: 'current',
            date: new Date().toISOString(), // Approximation
            title: 'Current Session',
            preview: data.savedState.conversationHistory[data.savedState.conversationHistory.length - 1].content
        });
    }

    // Archived Sessions (Future Feature Placeholder)
    // if (data.conversation_archives) { ... }

    if (historyItems.length === 0) {
        listContainer.innerHTML = '<div class="empty-history">No conversation history found.</div>';
        return;
    }

    historyItems.forEach(item => {
        const el = document.createElement('div');
        el.className = 'history-item';
        el.innerHTML = `
            <div class="history-header">
                <span class="history-title">${item.title}</span>
                <span class="history-date">${new Date(item.date).toLocaleDateString()} ${new Date(item.date).toLocaleTimeString()}</span>
            </div>
            <div class="history-preview">${item.preview}</div>
        `;
        listContainer.appendChild(el);
    });
}

// Update UI when radio button changes
document.querySelectorAll('input[name="provider"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
        updateUIVisibility(e.target.value);
    });
});

function updateUIVisibility(provider) {
    document.querySelectorAll('.api-config-row').forEach(row => row.classList.remove('active'));
    document.getElementById(`row-${provider}`).classList.add('active');
}

// Save settings
document.getElementById('saveBtn').addEventListener('click', async () => {
    const activeProvider = document.querySelector('input[name="provider"]:checked').value;

    const apiKeys = {
        groq: document.getElementById('key-groq').value.trim(),
        openai: document.getElementById('key-openai').value.trim(),
        gemini: document.getElementById('key-gemini').value.trim()
    };

    const selectedModels = {
        groq: document.getElementById('model-groq').value,
        openai: document.getElementById('model-openai').value,
        gemini: document.getElementById('model-gemini').value
    };

    const localSettings = {
        url: document.getElementById('url-local').value.trim(),
        model: document.getElementById('model-local').value.trim(),
        key: document.getElementById('key-local').value.trim() // Optional API Key
    };

    const language = document.getElementById('language').value;

    // Validation: Check if the ACTIVE provider has a key
    // Validation: Check if the ACTIVE provider has a key
    if (activeProvider !== 'local' && !apiKeys[activeProvider]) {
        showStatus(`Please enter an API key for the active provider (${activeProvider.toUpperCase()})`, 'error');
        return;
    }

    // Validation for Local
    if (activeProvider === 'local') {
        if (!localSettings.url) {
            showStatus(`Base URL is required for Local provider.`, 'error');
            return;
        }
        if (!localSettings.model) {
            showStatus(`Model Name is required for Local provider.`, 'error');
            return;
        }
    }

    try {
        // Save to chrome.storage
        await chrome.storage.local.set({
            apiProvider: activeProvider,
            apiKeys: apiKeys,
            selectedModels: selectedModels,
            // Compatibility with old version
            groqApiKey: apiKeys.groq,
            userMemory: {
                language: language
            },
            localSettings: localSettings
        });

        showStatus('✅ All settings saved successfully!', 'success');

        // Notify background script
        chrome.runtime.sendMessage({ type: 'SETTINGS_UPDATED' });

    } catch (error) {
        showStatus('❌ Failed to save settings', 'error');
        console.error(error);
    }
});

function showStatus(message, type) {
    const status = document.getElementById('status');
    status.textContent = message;
    status.className = `status ${type}`;
    status.style.display = 'block';

    setTimeout(() => {
        status.style.display = 'none';
    }, 3000);
}
