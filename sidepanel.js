// Side Panel Controller - Same logic as popup but for side panel

const dom = {
    chatContainer: document.getElementById('chatContainer'),
    chatInput: document.getElementById('chatInput'),
    sendBtn: document.getElementById('sendBtn'),
    statusBadge: document.getElementById('statusBadge'),
    typingIndicator: document.getElementById('typingIndicator'),
    settingsBtn: document.getElementById('settingsBtn'),
    historyBtn: document.getElementById('historyBtn'),
    clearBtn: document.getElementById('clearBtn'),
    exportBtn: document.getElementById('exportBtn'),
    newChatBtn: document.getElementById('newChatBtn'),
    voiceBtn: document.getElementById('voiceBtn'),
    themeToggle: document.getElementById('themeToggle'),
    themeIcon: document.getElementById('themeIcon')
};

let recognition = null;
let isRecording = false;
let currentTab = null;
let pendingPlanIntent = null;
let renderedMsgCount = 0; // Track drawn messages

async function init() {
    // Get current tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;

    // Load behavior settings
    const { theme } = await chrome.storage.local.get(['theme']);
    if (theme === 'dark') {
        document.body.classList.add('dark-mode');
        updateThemeIcon(true);
    }

    // Load conversation history
    refreshState();
    setInterval(refreshState, 1000);

    bindEvents();
}

function updateThemeIcon(isDark) {
    if (!dom.themeIcon) return;
    if (isDark) {
        // Moon icon
        dom.themeIcon.innerHTML = `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>`;
    } else {
        // Sun icon
        dom.themeIcon.innerHTML = `<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="4.22" x2="19.78" y2="5.64"></line>`;
    }
}

function bindEvents() {
    // Send message
    dom.sendBtn.addEventListener('click', sendMessage);
    dom.chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') sendMessage();
    });

    // Settings button
    dom.settingsBtn.addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
    });

    // Theme Toggle
    if (dom.themeToggle) {
        dom.themeToggle.addEventListener('click', () => {
            const isDark = document.body.classList.toggle('dark-mode');
            updateThemeIcon(isDark);
            chrome.storage.local.set({ theme: isDark ? 'dark' : 'light' });
        });
    }

    // Clear chat
    dom.clearBtn.addEventListener('click', () => {
        if (confirm('Clear conversation history?')) {
            chrome.runtime.sendMessage({ type: 'RESET_CHAT' });
            dom.chatContainer.innerHTML = '<div class="message system">Chat cleared. Start a new conversation!</div>';
        }
    });

    // Export Data (New Feature)
    dom.exportBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
            if (state && state.allProducts && state.allProducts.length > 0) {
                exportToCSV(state.allProducts);
            } else {
                addSystemMessage('⚠️ No products found to export. Run a comparison or extraction task first!');
            }
        });
    });

    // History Button
    if (dom.historyBtn) {
        dom.historyBtn.addEventListener('click', () => {
            const optionsUrl = chrome.runtime.getURL('options.html?tab=history');
            chrome.tabs.create({ url: optionsUrl });
        });
    }

    // New Chat Button
    if (dom.newChatBtn) {
        dom.newChatBtn.addEventListener('click', () => {
            if (confirm('Start a new conversation? (This will clear the current chat)')) {
                chrome.runtime.sendMessage({ type: 'RESET_CHAT' });
                dom.chatContainer.innerHTML = '<div class="message system">🆕 New chat started! How can I help you?</div>';
                renderedMsgCount = 0;
            }
        });
    }

    // Voice Chat Button
    if (dom.voiceBtn) {
        // Initialize speech recognition
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

        if (SpeechRecognition) {
            recognition = new SpeechRecognition();
            recognition.continuous = false;
            recognition.interimResults = false;
            recognition.lang = 'en-US';

            recognition.onresult = (event) => {
                const transcript = event.results[0][0].transcript;
                dom.chatInput.value = transcript;
                updateMicIcon(false);
                isRecording = false;
                // Auto-send after speech
                setTimeout(() => sendMessage(), 500);
            };

            recognition.onerror = (event) => {
                console.error('Speech recognition error:', event.error);
                updateMicIcon(false);
                isRecording = false;
                if (event.error !== 'no-speech') {
                    addSystemMessage(`⚠️ Voice error: ${event.error}`);
                }
            };

            recognition.onend = () => {
                updateMicIcon(false);
                isRecording = false;
            };

            dom.voiceBtn.addEventListener('click', () => {
                if (isRecording) {
                    recognition.stop();
                    updateMicIcon(false);
                    isRecording = false;
                } else {
                    recognition.start();
                    updateMicIcon(true);
                    isRecording = true;
                }
            });
        } else {
            // Browser doesn't support speech recognition
            dom.voiceBtn.addEventListener('click', () => {
                addSystemMessage('⚠️ Voice chat is not supported in this browser. Please use Chrome or Edge.');
            });
            dom.voiceBtn.style.opacity = '0.5';
        }
    }
}

function updateMicIcon(isRecording) {
    const micIcon = document.getElementById('micIcon');
    if (!micIcon) return;

    if (isRecording) {
        micIcon.style.stroke = '#f44336'; // Red when recording
        // Change to stop icon
        micIcon.innerHTML = `<rect x="6" y="6" width="12" height="12" rx="2"></rect>`;
    } else {
        micIcon.style.stroke = 'currentColor';
        // Back to mic icon
        micIcon.innerHTML = `<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line><line x1="8" y1="23" x2="16" y2="23"></line>`;
    }
}

function exportToCSV(allProducts) {
    // Flatten products
    let rows = [['Source', 'Title', 'Price', 'Link']];

    allProducts.forEach(group => {
        group.products.forEach(p => {
            rows.push([
                `"${group.site || 'Unknown'}"`,
                `"${(p.title || '').replace(/"/g, '""')}"`, // Escape quotes
                `"${p.price || ''}"`,
                `"${p.link || ''}"`
            ]);
        });
    });

    const csvContent = "data:text/csv;charset=utf-8," + rows.map(e => e.join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);

    // Create download link
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "agent_products_export.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    addSystemMessage('✅ Exported products to CSV!');
}

async function sendMessage() {
    const message = dom.chatInput.value.trim();
    if (!message) return;

    // Clear input
    dom.chatInput.value = '';
    dom.sendBtn.disabled = true;

    // Add user message to UI
    addMessage('user', message);
    renderedMsgCount++;

    // Show typing indicator
    dom.typingIndicator.classList.add('active');
    scrollToBottom();

    // Check if user is confirming a plan
    if (pendingPlanIntent && (message.toLowerCase() === 'yes' || message.toLowerCase().includes('create plan'))) {
        dom.typingIndicator.classList.remove('active');
        chrome.runtime.sendMessage({
            type: 'CREATE_PLAN',
            intent: pendingPlanIntent,
            tabId: currentTab.id
        }, (response) => {
            if (response && response.success) {
                addSystemMessage('📋 Plan created! Review and confirm below.');
                pendingPlanIntent = null;
            }
        });
        dom.sendBtn.disabled = false;
        return;
    }

    // Send to background
    chrome.runtime.sendMessage({
        type: 'CHAT_MESSAGE',
        userMessage: message,
        tabId: currentTab.id
    }, (response) => {
        dom.typingIndicator.classList.remove('active');

        if (response && response.success) {
            if (response.needsPlan) {
                pendingPlanIntent = message;
            }
        } else {
            if (response?.error) {
                addMessage('assistant', response.error);
                renderedMsgCount++;
            }
        }

        dom.sendBtn.disabled = false;
        scrollToBottom();
    });
}

// Markdown Formatter
function formatMarkdown(text) {
    if (text.includes('|')) {
        const lines = text.trim().split('\n');
        let tableHtml = '<table>';
        let inTable = false;

        lines.forEach((line) => {
            if (line.includes('|')) {
                const cells = line.split('|').map(c => c.trim()).filter(c => c !== '');
                if (line.includes('---')) return;

                if (!inTable) {
                    tableHtml += '<thead><tr>' + cells.map(c => `<th>${formatText(c)}</th>`).join('') + '</tr></thead><tbody>';
                    inTable = true;
                } else {
                    tableHtml += '<tr>' + cells.map(c => `<td>${formatText(c)}</td>`).join('') + '</tr>';
                }
            } else if (inTable) {
                tableHtml += '</tbody></table>';
                inTable = false;
                tableHtml += `<p>${formatText(line)}</p>`;
            } else {
                tableHtml += `<p>${formatText(line)}</p>`;
            }
        });

        if (inTable) tableHtml += '</tbody></table>';
        return tableHtml;
    }
    return formatText(text).replace(/\n/g, '<br>');
}

function formatText(text) {
    return text
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank">$1</a>')
        .replace(/^-\s(.*)/gm, '• $1')
        .replace(/^(\d+)\.\s(.*)/gm, '<strong>$1.</strong> $2');
}

function addMessage(role, content, extra = {}) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${role}`;

    const formattedContent = formatMarkdown(content);

    if (extra.type === 'VISIT_PROMPT') {
        msgDiv.innerHTML = `
            ${formattedContent}
            <button id="visitTabBtnSide" style="margin-top: 10px; width: 100%; padding: 8px; background: #667eea; color: white; border: none; border-radius: 4px; cursor: pointer;">🌐 Go to Research Tab</button>
        `;
        setTimeout(() => {
            document.getElementById('visitTabBtnSide')?.addEventListener('click', () => {
                chrome.tabs.update(extra.workerTabId, { active: true });
                chrome.windows.update(null, { focused: true });
            });
        }, 0);
    } else {
        msgDiv.innerHTML = formattedContent;
    }

    dom.chatContainer.appendChild(msgDiv);
    scrollToBottom();
}

function addSystemMessage(content) {
    const msgDiv = document.createElement('div');
    msgDiv.className = 'message system';
    msgDiv.textContent = content;
    dom.chatContainer.appendChild(msgDiv);
    scrollToBottom();
}

function refreshState() {
    chrome.runtime.sendMessage({ type: 'GET_STATE' }, (state) => {
        if (!state) return;

        // Update status badge
        dom.statusBadge.textContent = state.status;

        // Update badge color
        if (state.status === 'CHATTING') dom.statusBadge.style.background = 'rgba(76, 175, 80, 0.8)';
        else if (state.status === 'EXECUTING') dom.statusBadge.style.background = 'rgba(255, 152, 0, 0.8)';
        else if (state.status === 'WAITING_APPROVAL') dom.statusBadge.style.background = 'rgba(244, 67, 54, 0.8)';
        else if (state.status === 'STOPPED') dom.statusBadge.style.background = 'rgba(244, 67, 54, 0.8)';
        else dom.statusBadge.style.background = 'rgba(255, 255, 255, 0.25)';

        // Render conversation history
        if (state.conversationHistory && state.conversationHistory.length > renderedMsgCount) {
            for (let i = renderedMsgCount; i < state.conversationHistory.length; i++) {
                const msg = state.conversationHistory[i];
                addMessage(msg.role, msg.content, msg);
            }
            renderedMsgCount = state.conversationHistory.length;
        }

        // If plan is ready, show it
        if (state.status === 'WAITING_APPROVAL' && state.currentPlan) {
            showPlanApproval(state.currentPlan);
        }

        // If executing, show progress
        if (state.status === 'EXECUTING' || state.status === 'FINISHED' || state.status === 'STOPPED') {
            updateExecutionProgress(state);
        }
    });
}

function showPlanApproval(plan) {
    // Check if already shown
    if (document.getElementById('plan-approval-card')) return;

    const planCard = document.createElement('div');
    planCard.id = 'plan-approval-card';
    planCard.className = 'message assistant';

    // Permission Analysis
    const canNav = plan.steps.some(s => s.description.toUpperCase().includes('NAVIGATE'));
    const canClick = plan.steps.some(s => s.description.toUpperCase().includes('CLICK') || s.description.toUpperCase().includes('SEARCH'));
    const canRead = true; // Always true

    planCard.innerHTML = `
    <div class="plan-card">
      <h3>
        ${plan.tier === 'TIER_2' ? '✋ Act Mode Request' : '👁 Read-Only Request'}
      </h3>
      
      <div style="background: #e8f0fe; padding: 10px; border-radius: 6px; margin: 10px 0; font-size: 12px;">
        <strong>🔐 Permissions Requested:</strong>
        <ul style="margin: 5px 0 0 15px;">
           <li>${canRead ? '✅ Read page content' : ''}</li>
           <li>${canNav ? '✅ Open background tabs' : '🚫 No navigation'}</li>
           <li>${canClick ? '✅ Click & Search' : '🚫 No clicks/forms'}</li>
           <li>⏱ Valid only for this task</li>
        </ul>
      </div>

      <p style="font-size: 12px; color: #666; font-style: italic; margin: 8px 0;">Strategy: ${plan.reasoning}</p>
      <ol>
        ${plan.steps.map(s => `<li>${s.description}</li>`).join('')}
      </ol>
      <div class="plan-actions">
        <button class="btn-confirm" id="confirmPlanBtn">✓ Approve & Execute</button>
        <button class="btn-cancel" id="cancelPlanBtn">✗ Deny</button>
      </div>
    </div>
  `;

    dom.chatContainer.appendChild(planCard);
    scrollToBottom();

    // Bind buttons
    document.getElementById('confirmPlanBtn').addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'CONFIRM_PLAN', tabId: currentTab.id });
        planCard.querySelector('.plan-actions').innerHTML = '<div style="text-align: center; color: #4caf50; font-weight: 600;">⚙️ Executing...</div>';
    });

    document.getElementById('cancelPlanBtn').addEventListener('click', () => {
        planCard.remove();
        addSystemMessage('❌ Plan cancelled');
    });
}

function updateExecutionProgress(state) {
    let progressCard = document.getElementById('execution-progress-card');

    if (!progressCard) {
        progressCard = document.createElement('div');
        progressCard.id = 'execution-progress-card';
        progressCard.className = 'message assistant';
        dom.chatContainer.appendChild(progressCard);
    }

    const steps = state.currentPlan?.steps || [];
    const logs = state.executionLogs || [];

    progressCard.innerHTML = `
    <div style="font-weight: 600; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center;">
        <span>⚙️ Execution Progress</span>
        ${state.status === 'EXECUTING' ? '<button id="stopExecBtn" style="background: #f44336; color: white; border: none; padding: 4px 8px; border-radius: 4px; font-size: 10px; cursor: pointer;">🛑 STOP</button>' : ''}
    </div>
    <div style="font-size: 13px;">
      ${steps.map(s => {
        let icon = '○';
        if (s.status === 'running') icon = '🟢'; // Active indicator
        if (s.status === 'completed') icon = '✅';
        return `<div style="margin: 6px 0;">${icon} ${s.description}</div>`;
    }).join('')}
    </div>
    ${state.status === 'FINISHED' ? '<div style="margin-top: 12px; color: #4caf50; font-weight: 600;">✓ Task Completed. Permissions revoked.</div>' : ''}
    ${state.status === 'STOPPED' ? '<div style="margin-top: 12px; color: #f44336; font-weight: 600;">🛑 Stopped. Permissions revoked.</div>' : ''}
  `;

    // Bind stop button
    const stopBtn = document.getElementById('stopExecBtn');
    if (stopBtn) {
        stopBtn.onclick = () => {
            chrome.runtime.sendMessage({ type: 'STOP_EXECUTION' });
            stopBtn.textContent = 'Stopping...';
            stopBtn.disabled = true;
        };
    }

    scrollToBottom();
}

function scrollToBottom() {
    setTimeout(() => {
        dom.chatContainer.scrollTop = dom.chatContainer.scrollHeight;
    }, 100);
}

init();
