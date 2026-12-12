// Popup UI Controller - Chat Interface

const dom = {
  chatContainer: document.getElementById('chatContainer'),
  chatInput: document.getElementById('chatInput'),
  sendBtn: document.getElementById('sendBtn'),
  statusBadge: document.getElementById('statusBadge'),
  typingIndicator: document.getElementById('typingIndicator'),
  settingsToggle: document.getElementById('settingsToggle'),
  settingsPanel: document.getElementById('settingsPanel'),
  apiKeyInput: document.getElementById('apiKeyInput'),
  langSelect: document.getElementById('langSelect'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  themeToggle: document.getElementById('themeToggle'),
  themeIcon: document.getElementById('themeIcon')
};

let currentTab = null;
let pendingPlanIntent = null;
let renderedMsgCount = 0; // Track how many messages we've drawn

async function init() {
  // Get current tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;

  // Load behavior settings
  const { theme, groqApiKey, userMemory } = await chrome.storage.local.get(['theme', 'groqApiKey', 'userMemory']);

  if (theme === 'dark') {
    document.body.classList.add('dark-mode');
    updateThemeIcon(true);
  }

  if (groqApiKey) dom.apiKeyInput.value = groqApiKey;
  if (userMemory) dom.langSelect.value = userMemory.language || 'English';

  // Load conversation history
  refreshState();
  setInterval(refreshState, 1000);

  bindEvents();
}

function updateThemeIcon(isDark) {
  if (!dom.themeIcon) return;
  if (isDark) {
    dom.themeIcon.innerHTML = `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>`;
  } else {
    dom.themeIcon.innerHTML = `<circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="4.22" x2="19.78" y2="5.64"></line>`;
  }
}

function bindEvents() {
  // Send message
  dom.sendBtn.addEventListener('click', sendMessage);
  dom.chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendMessage();
  });

  // Open Side Panel
  document.getElementById('openSidePanelBtn').addEventListener('click', async () => {
    await chrome.sidePanel.open({ windowId: (await chrome.windows.getCurrent()).id });
    window.close(); // Close popup after opening side panel
  });

  // Settings
  dom.settingsToggle.addEventListener('click', () => {
    // Open options page instead of inline settings
    chrome.runtime.openOptionsPage();
  });

  dom.saveSettingsBtn.addEventListener('click', () => {
    const key = dom.apiKeyInput.value.trim();
    const mem = { language: dom.langSelect.value };
    chrome.storage.local.set({ groqApiKey: key, userMemory: mem });
    addSystemMessage('✅ Settings saved!');
    dom.settingsPanel.classList.remove('active');
  });

  // Theme Toggle
  if (dom.themeToggle) {
    dom.themeToggle.addEventListener('click', () => {
      const isDark = document.body.classList.toggle('dark-mode');
      updateThemeIcon(isDark);
      chrome.storage.local.set({ theme: isDark ? 'dark' : 'light' });
    });
  }
}

async function sendMessage() {
  const message = dom.chatInput.value.trim();
  if (!message) return;

  // Clear input
  dom.chatInput.value = '';
  dom.sendBtn.disabled = true;

  // Add user message to UI
  addMessage('user', message);
  renderedMsgCount++; // Increment so refreshState skips it

  // Show typing indicator
  if (dom.typingIndicator) dom.typingIndicator.classList.add('active');
  scrollToBottom();

  if (!currentTab) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;
  }

  // Check if user is confirming a plan
  const msgLower = message.toLowerCase();
  if (pendingPlanIntent && (msgLower === 'yes' || msgLower.includes('create plan') || msgLower.includes('approve'))) {
    if (dom.typingIndicator) dom.typingIndicator.classList.remove('active');
    chrome.runtime.sendMessage({
      type: 'CREATE_PLAN',
      intent: pendingPlanIntent,
      tabId: currentTab?.id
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
    tabId: currentTab?.id
  }, (response) => {
    if (dom.typingIndicator) dom.typingIndicator.classList.remove('active');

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

function formatMarkdown(text) {
  // 1. Handle Tables
  if (text.includes('|')) {
    const lines = text.trim().split('\n');
    let tableHtml = '<table>';
    let inTable = false;

    lines.forEach((line, i) => {
      if (line.includes('|')) {
        const cells = line.split('|').map(c => c.trim()).filter(c => c !== '');
        if (line.includes('---')) return; // Skip separator line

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

  if (extra.needsPlan) {
    msgDiv.innerHTML = `${formattedContent}<div class="plan-suggestion">💡 Tip: Type "yes" or click the button when plan appears</div>`;
  } else if (extra.type === 'VISIT_PROMPT') {
    msgDiv.innerHTML = `
      ${formattedContent}
      <button id="visitTabBtn" style="margin-top: 10px; width: 100%; padding: 8px; background: #667eea; color: white; border: none; border-radius: 4px; cursor: pointer;">🌐 Go to Research Tab</button>
    `;
    setTimeout(() => {
      document.getElementById('visitTabBtn')?.addEventListener('click', () => {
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
    else dom.statusBadge.style.background = 'rgba(255, 255, 255, 0.3)';

    // Render conversation history
    if (state.conversationHistory && state.conversationHistory.length > renderedMsgCount) {
      // Render only new messages
      for (let i = renderedMsgCount; i < state.conversationHistory.length; i++) {
        const msg = state.conversationHistory[i];
        addMessage(msg.role, msg.content, msg); // Pass full msg object as 'extra'
      }
      renderedMsgCount = state.conversationHistory.length;
    }

    // If plan is ready, show it
    if (state.status === 'WAITING_APPROVAL' && state.currentPlan) {
      showPlanApproval(state.currentPlan);
    }

    // If executing, show progress
    if (state.status === 'EXECUTING' || state.status === 'FINISHED') {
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
  planCard.innerHTML = `
    <div style="font-weight: 600; margin-bottom: 8px;">📋 Execution Plan</div>
    <div style="font-size: 11px; color: ${plan.tier === 'TIER_2' ? '#d93025' : '#00701a'}; margin-bottom: 8px;">
      ${plan.tier === 'TIER_2' ? '⚠️ TIER 2 (Interactive)' : '✅ TIER 1 (Read-Only)'}
    </div>
    <div style="font-size: 12px; margin-bottom: 8px; font-style: italic;">${plan.reasoning}</div>
    <ol style="margin: 8px 0; padding-left: 20px; font-size: 12px;">
      ${plan.steps.map(s => `<li>${s.description}</li>`).join('')}
    </ol>
    <div style="display: flex; gap: 8px; margin-top: 12px;">
      <button id="confirmPlanBtn" style="flex: 1; padding: 8px; background: #4caf50; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 12px;">✓ Confirm</button>
      <button id="cancelPlanBtn" style="flex: 1; padding: 8px; background: #f44336; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 12px;">✗ Cancel</button>
    </div>
  `;

  dom.chatContainer.appendChild(planCard);
  scrollToBottom();

  // Bind buttons
  document.getElementById('confirmPlanBtn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'CONFIRM_PLAN', tabId: currentTab.id });
    planCard.querySelector('div:last-child').innerHTML = '<div style="text-align: center; color: #4caf50; font-weight: 600;">✓ Executing...</div>';
  });

  document.getElementById('cancelPlanBtn').addEventListener('click', () => {
    planCard.remove();
    addSystemMessage('❌ Plan cancelled');
  });
}

function updateExecutionProgress(state) {
  // Check if progress card exists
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
    <div style="font-weight: 600; margin-bottom: 8px;">⚙️ Execution Progress</div>
    <div style="font-size: 11px;">
      ${steps.map(s => {
    let icon = '○';
    if (s.status === 'running') icon = '▶️';
    if (s.status === 'completed') icon = '✅';
    return `<div style="margin: 4px 0;">${icon} ${s.description}</div>`;
  }).join('')}
    </div>
    ${state.status === 'FINISHED' ? '<div style="margin-top: 8px; color: #4caf50; font-weight: 600;">✓ Complete!</div>' : ''}
  `;

  scrollToBottom();
}

function scrollToBottom() {
  setTimeout(() => {
    dom.chatContainer.scrollTop = dom.chatContainer.scrollHeight;
  }, 100);
}

init();
