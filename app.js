// Console filter is now in index.html to catch warnings earlier
// This ensures all Salesforce-related warnings are suppressed from the start

// App State
let isConnected = false;
let accessToken = null;
let instanceUrl = null;
let orgName = null;

// Configuration State
let appConfig = {
  clientId: '',
  clientSecret: '',
  loginUrl: '',
  username: ''
};

// DOM Elements
const connectBtn = document.getElementById('connect-btn');
const authorizeBtn = document.getElementById('authorize-btn');
const disconnectBtn = document.getElementById('disconnect-btn');
const connectionStatus = document.getElementById('connection-status');
const orgInfo = document.getElementById('org-info');
const orgNameSpan = document.getElementById('org-name');
const executeBtn = document.getElementById('execute-btn');
const clearBtn = document.getElementById('clear-btn');
const queryEditor = document.getElementById('query-editor');
const resultsContainer = document.getElementById('results-container');
const recordCount = document.getElementById('record-count');
const executionTime = document.getElementById('execution-time');
const loadingOverlay = document.getElementById('loading-overlay');

// Configuration DOM Elements
const configForm = document.getElementById('config-form');
const configContent = document.getElementById('config-content');
const configResetBtn = document.getElementById('config-reset-btn');
const configClientId = document.getElementById('config-client-id');
const configClientSecret = document.getElementById('config-client-secret');
const configLoginUrl = document.getElementById('config-login-url');
const configUsername = document.getElementById('config-username');

// History DOM Elements
const historyToggle = document.getElementById('history-toggle');
const historyContent = document.getElementById('history-content');
const historyToggleIcon = document.getElementById('history-toggle-icon');
const historyList = document.getElementById('history-list');
const historyCount = document.getElementById('history-count');
const clearHistoryBtn = document.getElementById('clear-history-btn');

// Backups DOM Elements
const backupsToggle = document.getElementById('backups-toggle');
const backupsContent = document.getElementById('backups-content');
const backupsToggleIcon = document.getElementById('backups-toggle-icon');
const backupsList = document.getElementById('backups-list');
const backupsCount = document.getElementById('backups-count');
const refreshBackupsBtn = document.getElementById('refresh-backups-btn');
const backupFilterFrom = document.getElementById('backup-filter-from');
const backupFilterTo = document.getElementById('backup-filter-to');
const backupFilterApply = document.getElementById('backup-filter-apply');
const backupFilterClear = document.getElementById('backup-filter-clear');
const backupStatus = document.getElementById('backup-status');
const backupStatusIcon = document.getElementById('backup-status-icon');
const backupStatusContent = document.getElementById('backup-status-content');
const triggerBackupBtn = document.getElementById('trigger-backup-btn');
const triggerBackupTodayBtn = document.getElementById('trigger-backup-today-btn');
const backupDateSelector = document.getElementById('backup-date-selector');

// Tab Navigation
function initTabs() {
  const tabButtons = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetTab = btn.getAttribute('data-tab');

      // Remove active class from all buttons and contents
      tabButtons.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));

      // Add active class to clicked button and corresponding content
      btn.classList.add('active');
      const targetContent = document.getElementById(`tab-content-${targetTab}`);
      if (targetContent) {
        targetContent.classList.add('active');
      }
      
      // If Rules tab is opened, check for stored rules results from backup
      if (targetTab === 'rules') {
        checkAndUpdateRulesFromBackup();
      }
    });
  });
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  // Initialize tabs
  initTabs();
  // Check if already connected (from localStorage)
  const savedConnection = localStorage.getItem('sfConnection');
  if (savedConnection) {
    try {
      const connection = JSON.parse(savedConnection);
      if (connection.accessToken && connection.instanceUrl) {
        accessToken = connection.accessToken;
        instanceUrl = connection.instanceUrl;
        orgName = connection.orgName || 'Connected Org';
        updateConnectionUI(true);
      }
    } catch (e) {
      console.error('Error loading saved connection:', e);
    }
  }

  // Listen for messages from OAuth callback window
  window.addEventListener('message', (event) => {
    // In production, you should verify event.origin for security
    if (event.data && event.data.type === 'SALESFORCE_AUTH_SUCCESS') {
      const tokenData = event.data.data;
      accessToken = tokenData.accessToken;
      instanceUrl = tokenData.instanceUrl;
      orgName = tokenData.orgName || 'Connected Org';
      
      // Save to localStorage
      localStorage.setItem('sfConnection', JSON.stringify({
        accessToken,
        instanceUrl,
        orgName,
        refreshToken: tokenData.refreshToken // Store refresh token for token refresh
      }));
      
      updateConnectionUI(true);
      showNotification('Successfully connected to Salesforce via Authorization Code Flow!', 'success');
    } else if (event.data && event.data.type === 'SALESFORCE_AUTH_ERROR') {
      showNotification(event.data.error || 'Authorization failed', 'error');
    }
  });

  // Event Listeners
  connectBtn.addEventListener('click', handleConnect);
  authorizeBtn.addEventListener('click', handleAuthorize);
  disconnectBtn.addEventListener('click', handleDisconnect);
  executeBtn.addEventListener('click', handleExecuteQuery);
  clearBtn.addEventListener('click', handleClearQuery);
  
  // Keyboard shortcut: Ctrl+Enter to execute
  queryEditor.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!executeBtn.disabled) {
        handleExecuteQuery();
      }
    }
  });

  // Enable/disable execute button based on connection and query
  queryEditor.addEventListener('input', () => {
    updateExecuteButtonState();
  });

  // Configuration handlers
  loadConfiguration();
  
  configForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    await saveConfiguration();
  });

  configResetBtn.addEventListener('click', () => {
    configClientId.value = '';
    configClientSecret.value = '';
    configLoginUrl.value = '';
    configUsername.value = '';
    appConfig = { clientId: '', clientSecret: '', loginUrl: '', username: '' };
    localStorage.removeItem('sfConfig');
    sendConfigToServer(appConfig);
    showNotification('Configuration reset', 'info');
  });

  // Configuration is now in a tab, no toggle needed

  // History handlers
  historyToggle.addEventListener('click', () => {
    const isHidden = historyContent.classList.contains('hidden');
    historyContent.classList.toggle('hidden');
    historyToggleIcon.classList.toggle('rotated', !isHidden);
  });

  clearHistoryBtn.addEventListener('click', () => {
    if (confirm('Are you sure you want to clear all query history?')) {
      clearQueryHistory();
      loadQueryHistory();
      showNotification('Query history cleared', 'info');
    }
  });

  // Load history on page load
  loadQueryHistory();

  // Load backups and status on page load (backups tab is default)
  loadBackupStatus();
  loadBackups();

  refreshBackupsBtn.addEventListener('click', () => {
    loadBackupStatus();
    loadBackups();
  });

  // Manual backup trigger
  if (triggerBackupBtn) {
    triggerBackupBtn.addEventListener('click', () => {
      const selectedDate = backupDateSelector ? backupDateSelector.value : null;
      triggerManualBackup(selectedDate || null);
    });
  }

  // Today button
  if (triggerBackupTodayBtn) {
    triggerBackupTodayBtn.addEventListener('click', () => {
      const today = new Date().toISOString().split('T')[0];
      if (backupDateSelector) {
        backupDateSelector.value = today;
      }
      triggerManualBackup(today);
    });
  }

  // Set default date to today
  if (backupDateSelector) {
    const today = new Date().toISOString().split('T')[0];
    backupDateSelector.value = today;
  }

  // Rules handlers
  const rule1CheckBtn = document.getElementById('rule1-check-btn');
  const rule1Enabled = document.getElementById('rule1-enabled');
  const rule1Status = document.getElementById('rule1-status');
  const rule1StatusText = document.getElementById('rule1-status-text');
  const rule1Results = document.getElementById('rule1-results');
  const rule1ResultsContent = document.getElementById('rule1-results-content');
  
  // Check for stored rules results from backup on page load (if Rules tab is active)
  const rulesTabContent = document.getElementById('tab-content-rules');
  if (rulesTabContent && rulesTabContent.classList.contains('active')) {
    checkAndUpdateRulesFromBackup();
  }

  if (rule1CheckBtn) {
    rule1CheckBtn.addEventListener('click', () => {
      checkPermissionSetAssignments();
    });
  }

  if (rule1Enabled) {
    rule1Enabled.addEventListener('change', (e) => {
      const isEnabled = e.target.checked;
      if (rule1CheckBtn) {
        rule1CheckBtn.disabled = !isEnabled;
      }
      // Save rule state to localStorage
      localStorage.setItem('rule1-enabled', isEnabled);
    });

    // Load saved state
    const savedState = localStorage.getItem('rule1-enabled');
    if (savedState !== null) {
      rule1Enabled.checked = savedState === 'true';
      if (rule1CheckBtn) {
        rule1CheckBtn.disabled = !rule1Enabled.checked;
      }
    }
  }

  // Rule 2 handlers
  const rule2CheckBtn = document.getElementById('rule2-check-btn');
  const rule2Enabled = document.getElementById('rule2-enabled');
  const rule2Status = document.getElementById('rule2-status');
  const rule2StatusText = document.getElementById('rule2-status-text');
  const rule2Results = document.getElementById('rule2-results');
  const rule2ResultsContent = document.getElementById('rule2-results-content');

  if (rule2CheckBtn) {
    rule2CheckBtn.addEventListener('click', () => {
      checkProfileChanges();
    });
  }

  if (rule2Enabled) {
    rule2Enabled.addEventListener('change', (e) => {
      const isEnabled = e.target.checked;
      if (rule2CheckBtn) {
        rule2CheckBtn.disabled = !isEnabled;
      }
      // Save rule state to localStorage
      localStorage.setItem('rule2-enabled', isEnabled);
    });

    // Load saved state
    const savedState = localStorage.getItem('rule2-enabled');
    if (savedState !== null) {
      rule2Enabled.checked = savedState === 'true';
      if (rule2CheckBtn) {
        rule2CheckBtn.disabled = !rule2Enabled.checked;
      }
    }
  }

  // Backup filter handlers
  backupFilterApply.addEventListener('click', () => {
    loadBackups();
  });

  backupFilterClear.addEventListener('click', () => {
    backupFilterFrom.value = '';
    backupFilterTo.value = '';
    loadBackups();
  });

  // Allow Enter key to apply filter
  backupFilterFrom.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      loadBackups();
    }
  });

  backupFilterTo.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      loadBackups();
    }
  });

  // Load backups when switching to backups tab
  document.getElementById('tab-backups')?.addEventListener('click', () => {
    loadBackupStatus();
    loadBackups();
  });
});

// Configuration Management Functions
function loadConfiguration() {
  const savedConfig = localStorage.getItem('sfConfig');
  if (savedConfig) {
    try {
      appConfig = JSON.parse(savedConfig);
      // Populate form fields
      configClientId.value = appConfig.clientId || '';
      configClientSecret.value = appConfig.clientSecret || '';
      configLoginUrl.value = appConfig.loginUrl || '';
      configUsername.value = appConfig.username || '';
      // Send config to server
      sendConfigToServer(appConfig);
    } catch (e) {
      console.error('Error loading configuration:', e);
    }
  } else {
    // Try to load from server config endpoint (for env variables)
    fetch('/api/config')
      .then(res => res.json())
      .then(config => {
        if (config.clientId) appConfig.clientId = config.clientId;
        if (config.loginUrl) appConfig.loginUrl = config.loginUrl;
        // Populate form with server values if available
        if (appConfig.clientId) configClientId.value = appConfig.clientId;
        if (appConfig.loginUrl) configLoginUrl.value = appConfig.loginUrl;
      })
      .catch(err => console.error('Error fetching server config:', err));
  }
}

async function saveConfiguration() {
  appConfig = {
    clientId: configClientId.value.trim(),
    clientSecret: configClientSecret.value.trim(),
    loginUrl: configLoginUrl.value.trim(),
    username: configUsername.value.trim()
  };
  
  localStorage.setItem('sfConfig', JSON.stringify(appConfig));
  await sendConfigToServer(appConfig);
  showNotification('Configuration saved successfully!', 'success');
}

async function sendConfigToServer(config) {
  try {
    await fetch('/api/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(config)
    });
  } catch (error) {
    console.error('Error sending config to server:', error);
  }
}

// Authorization Handler - Opens Salesforce authorization page (Authorization Code Flow)
async function handleAuthorize() {
  try {
    // Use UI config if available, otherwise fetch from server
    let CLIENT_ID = appConfig.clientId;
    let SF_LOGIN_URL = appConfig.loginUrl;
    
    if (!CLIENT_ID || !SF_LOGIN_URL) {
      const configResponse = await fetch('/api/config');
      const config = await configResponse.json();
      CLIENT_ID = CLIENT_ID || config.clientId;
      SF_LOGIN_URL = SF_LOGIN_URL || config.loginUrl;
    }
    
    if (!CLIENT_ID || !SF_LOGIN_URL) {
      showNotification('Please configure Client ID and Login URL first', 'error');
      // Switch to configuration tab
      const configTab = document.getElementById('tab-configuration');
      if (configTab) {
        configTab.click();
      }
      return;
    }
    
    const REDIRECT_URI = encodeURIComponent(`${window.location.origin}/api/salesforce/callback`);
    const SCOPE = encodeURIComponent("api refresh_token offline_access");
    
    const authUrl = `${SF_LOGIN_URL}/services/oauth2/authorize?response_type=code&client_id=${CLIENT_ID}&redirect_uri=${REDIRECT_URI}&scope=${SCOPE}`;
    
    // Open authorization URL in a new window
    const authWindow = window.open(
      authUrl,
      'Salesforce Authorization',
      'width=600,height=700,scrollbars=yes,resizable=yes'
    );
    
    if (!authWindow) {
      showNotification('Popup blocked. Please allow popups and try again.', 'error');
      return;
    }
    
    showNotification('Authorization window opened. Please approve the Connected App.', 'info');
    
    // Poll to check if window is closed (user might have closed it manually)
    const checkClosed = setInterval(() => {
      if (authWindow.closed) {
        clearInterval(checkClosed);
        // Don't show error here - user might have successfully authorized
      }
    }, 1000);
  } catch (error) {
    console.error('Authorization error:', error);
    showNotification(error.message || 'Failed to open authorization page', 'error');
  }
}

// Connection Handlers
// This now uses Authorization Code Flow (stored tokens) instead of JWT
async function handleConnect() {
  showLoading('Connecting to Salesforce...');
  
  try {
    // Check if we have stored tokens from authorization code flow
    const savedConnection = localStorage.getItem('sfConnection');
    if (!savedConnection) {
      throw new Error('No connection found. Please click "Authorize Connected Apps" first to connect using Authorization Code Flow.');
    }

    const connection = JSON.parse(savedConnection);
    if (!connection.accessToken || !connection.instanceUrl) {
      throw new Error('Invalid connection data. Please authorize the Connected App again.');
    }

    // Verify the token is still valid by making a test API call
    try {
      const testResponse = await fetch('/api/salesforce/query', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          query: 'SELECT Id FROM User LIMIT 1',
          accessToken: connection.accessToken,
          instanceUrl: connection.instanceUrl
        })
      });

      if (!testResponse.ok) {
        const errorData = await testResponse.json();
        // If token expired, try to refresh it
        if (errorData.error && (errorData.error.includes('expired') || errorData.error.includes('invalid'))) {
          if (connection.refreshToken) {
            // Try to refresh the token
            const refreshed = await refreshAccessToken(connection.refreshToken);
            if (refreshed) {
              accessToken = refreshed.accessToken;
              instanceUrl = refreshed.instanceUrl;
              orgName = refreshed.orgName || connection.orgName || 'Connected Org';
              
              localStorage.setItem('sfConnection', JSON.stringify({
                accessToken,
                instanceUrl,
                orgName,
                refreshToken: refreshed.refreshToken || connection.refreshToken
              }));
              
              updateConnectionUI(true);
              showNotification('Token refreshed and connected successfully!', 'success');
              return;
            }
          }
          throw new Error('Access token expired. Please authorize the Connected App again.');
        }
        throw new Error(errorData.error || 'Failed to verify connection');
      }
    } catch (verifyError) {
      // If verification fails, check if it's a token expiration
      if (verifyError.message.includes('expired') || verifyError.message.includes('invalid')) {
        if (connection.refreshToken) {
          const refreshed = await refreshAccessToken(connection.refreshToken);
          if (refreshed) {
            accessToken = refreshed.accessToken;
            instanceUrl = refreshed.instanceUrl;
            orgName = refreshed.orgName || connection.orgName || 'Connected Org';
            
            localStorage.setItem('sfConnection', JSON.stringify({
              accessToken,
              instanceUrl,
              orgName,
              refreshToken: refreshed.refreshToken || connection.refreshToken
            }));
            
            updateConnectionUI(true);
            showNotification('Token refreshed and connected successfully!', 'success');
            return;
          }
        }
        throw new Error('Access token expired. Please click "Authorize Connected Apps" to reconnect.');
      }
      throw verifyError;
    }

    // Token is valid, use stored connection
    accessToken = connection.accessToken;
    instanceUrl = connection.instanceUrl;
    orgName = connection.orgName || 'Connected Org';

    updateConnectionUI(true);
    showNotification('Successfully connected using Authorization Code Flow!', 'success');
  } catch (error) {
    console.error('Connection error:', error);
    
    let errorMessage = error.message || 'Failed to connect to Salesforce';
    showNotification(errorMessage, 'error');
    displayError(errorMessage, null);
    
  } finally {
    hideLoading();
  }
}

// Refresh access token using refresh token
async function refreshAccessToken(refreshToken) {
  try {
    const response = await fetch('/api/salesforce/refresh', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ refreshToken })
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Token refresh error:', error);
    return null;
  }
}

function handleDisconnect() {
  accessToken = null;
  instanceUrl = null;
  orgName = null;
  localStorage.removeItem('sfConnection');
  updateConnectionUI(false);
  clearResults();
  showNotification('Disconnected from Salesforce', 'info');
}

// Connection Handler using Authorization Code Flow (uses stored tokens from authorization)
async function handleConnectWithAuthCode() {
  showLoading('Connecting to Salesforce...');
  
  try {
    const savedConnection = localStorage.getItem('sfConnection');
    if (!savedConnection) {
      throw new Error('No connection found. Please authorize the Connected App first.');
    }

    const connection = JSON.parse(savedConnection);
    if (!connection.accessToken || !connection.instanceUrl) {
      throw new Error('Invalid connection data. Please authorize again.');
    }

    accessToken = connection.accessToken;
    instanceUrl = connection.instanceUrl;
    orgName = connection.orgName || 'Connected Org';

    updateConnectionUI(true);
    showNotification('Successfully connected using Authorization Code Flow!', 'success');
  } catch (error) {
    console.error('Connection error:', error);
    showNotification(error.message || 'Failed to connect to Salesforce', 'error');
    
    // If connection fails, suggest authorization
    if (error.message.includes('No connection') || error.message.includes('Invalid connection')) {
      displayError(error.message + '\n\nPlease click "Authorize Connected Apps" to connect.', null);
    }
  } finally {
    hideLoading();
  }
}

function updateConnectionUI(connected) {
  isConnected = connected;
  
  if (connected) {
    connectionStatus.className = 'status-indicator connected';
    connectionStatus.querySelector('.status-text').textContent = 'Connected';
    orgInfo.classList.remove('hidden');
    orgNameSpan.textContent = orgName;
    connectBtn.classList.add('hidden');
    authorizeBtn.classList.add('hidden');
    disconnectBtn.classList.remove('hidden');
  } else {
    connectionStatus.className = 'status-indicator disconnected';
    connectionStatus.querySelector('.status-text').textContent = 'Not Connected';
    orgInfo.classList.add('hidden');
    connectBtn.classList.remove('hidden');
    authorizeBtn.classList.remove('hidden');
    disconnectBtn.classList.add('hidden');
  }
  
  updateExecuteButtonState();
}

// Query Handlers
async function handleExecuteQuery() {
  if (!isConnected || !accessToken) {
    showNotification('Please connect to Salesforce first', 'error');
    return;
  }

  const query = queryEditor.value.trim();
  if (!query) {
    showNotification('Please enter a query', 'error');
    return;
  }

  showLoading('Executing query...');
  const startTime = Date.now();

  try {
    const response = await fetch('/api/salesforce/query', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        query,
        accessToken,
        instanceUrl
      })
    });

    const data = await response.json();
    const endTime = Date.now();
    const duration = ((endTime - startTime) / 1000).toFixed(2);

    if (!response.ok) {
      throw new Error(data.error || 'Query execution failed');
    }

    displayResults(data.records, data.totalSize, duration);
    
    // Save to query history
    saveQueryToHistory(query, data.totalSize || data.records.length, duration);
    
    showNotification(`Query executed successfully (${duration}s)`, 'success');
  } catch (error) {
    console.error('Query error:', error);
    displayError(error.message || 'Failed to execute query');
    showNotification(error.message || 'Query execution failed', 'error');
  } finally {
    hideLoading();
  }
}

function handleClearQuery() {
  queryEditor.value = '';
  clearResults();
  queryEditor.focus();
}

function updateExecuteButtonState() {
  const hasQuery = queryEditor.value.trim().length > 0;
  executeBtn.disabled = !isConnected || !hasQuery;
}

// Results Display
function displayResults(records, totalSize, duration) {
  if (!records || records.length === 0) {
    resultsContainer.innerHTML = `
      <div class="empty-state">
        <svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="32" cy="32" r="30" stroke="#CBD5E1" stroke-width="2"/>
          <path d="M32 20V32L40 40" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <p>No records found</p>
      </div>
    `;
    recordCount.textContent = '0 records';
    executionTime.textContent = '';
    return;
  }

  // Get all unique field names from records
  const fields = new Set();
  records.forEach(record => {
    Object.keys(record).forEach(key => {
      if (key !== 'attributes') {
        fields.add(key);
      }
    });
  });
  const fieldArray = Array.from(fields);

  // Build table HTML
  let tableHTML = '<table class="results-table"><thead><tr>';
  fieldArray.forEach(field => {
    tableHTML += `<th>${escapeHtml(field)}</th>`;
  });
  tableHTML += '</tr></thead><tbody>';

  records.forEach(record => {
    tableHTML += '<tr>';
    fieldArray.forEach(field => {
      const value = record[field];
      let displayValue = '';
      
      if (value === null || value === undefined) {
        displayValue = '<span style="color: #94A3B8;">null</span>';
      } else if (typeof value === 'object') {
        displayValue = '<pre>' + escapeHtml(JSON.stringify(value, null, 2)) + '</pre>';
      } else {
        displayValue = escapeHtml(String(value));
      }
      
      tableHTML += `<td>${displayValue}</td>`;
    });
    tableHTML += '</tr>';
  });

  tableHTML += '</tbody></table>';
  resultsContainer.innerHTML = tableHTML;

  // Update metadata
  recordCount.textContent = `${totalSize || records.length} record${(totalSize || records.length) !== 1 ? 's' : ''}`;
  executionTime.textContent = `${duration}s`;
}

function displayError(errorMessage, authUrl = null) {
  // Format multi-line error messages
  const formattedMessage = errorMessage
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .map(line => {
      // Format URLs as clickable links
      if (line.startsWith('http://') || line.startsWith('https://')) {
        return `<a href="${escapeHtml(line)}" target="_blank" style="color: #3B82F6; text-decoration: underline;">${escapeHtml(line)}</a>`;
      }
      // Format numbered steps
      if (/^\d+\./.test(line)) {
        return `<div style="margin: 0.5rem 0; padding-left: 1rem;">${escapeHtml(line)}</div>`;
      }
      return escapeHtml(line);
    })
    .join('<br>');
  
  // Add authorization button if URL is provided
  let authButton = '';
  if (authUrl) {
    authButton = `
      <div style="margin-top: 20px; text-align: center;">
        <a href="${escapeHtml(authUrl)}" target="_blank" style="display: inline-block; padding: 12px 24px; background: #3B82F6; color: white; text-decoration: none; border-radius: 6px; font-weight: 600; font-size: 1rem;">
          🔗 Authorize Connected App
        </a>
        <p style="margin-top: 10px; color: #6B7280; font-size: 0.9em;">Click to open Salesforce authorization page in a new tab</p>
      </div>
    `;
  }
  
  resultsContainer.innerHTML = `
    <div class="error-state">
      <svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="32" cy="32" r="30" stroke="#EF4444" stroke-width="2"/>
        <path d="M32 20V44M32 44V52" stroke="#EF4444" stroke-width="2" stroke-linecap="round"/>
        <circle cx="32" cy="56" r="2" fill="#EF4444"/>
      </svg>
      <div class="error-message" style="text-align: left; max-width: 800px; white-space: normal;">
        <strong>Error:</strong><br>
        <div style="margin-top: 0.5rem; line-height: 1.6;">${formattedMessage}</div>
        ${authButton}
      </div>
    </div>
  `;
  recordCount.textContent = '0 records';
  executionTime.textContent = '';
}

function clearResults() {
  resultsContainer.innerHTML = `
    <div class="empty-state">
      <svg width="64" height="64" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
        <circle cx="32" cy="32" r="30" stroke="#CBD5E1" stroke-width="2"/>
        <path d="M32 20V32L40 40" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <p>Execute a query to see results here</p>
    </div>
  `;
  recordCount.textContent = '0 records';
  executionTime.textContent = '';
}

// Query History Functions
function saveQueryToHistory(query, recordCount, executionTime) {
  try {
    const history = getQueryHistory();
    const historyItem = {
      id: Date.now(),
      query: query,
      recordCount: recordCount,
      executionTime: executionTime,
      timestamp: new Date().toISOString(),
      date: new Date().toLocaleString()
    };
    
    // Add to beginning of array (most recent first)
    history.unshift(historyItem);
    
    // Keep only last 50 queries
    if (history.length > 50) {
      history.splice(50);
    }
    
    localStorage.setItem('queryHistory', JSON.stringify(history));
    loadQueryHistory(); // Refresh display
  } catch (error) {
    console.error('Error saving query to history:', error);
  }
}

function getQueryHistory() {
  try {
    const history = localStorage.getItem('queryHistory');
    return history ? JSON.parse(history) : [];
  } catch (error) {
    console.error('Error loading query history:', error);
    return [];
  }
}

function clearQueryHistory() {
  localStorage.removeItem('queryHistory');
}

function loadQueryHistory() {
  const history = getQueryHistory();
  historyCount.textContent = `${history.length} quer${history.length !== 1 ? 'ies' : 'y'}`;
  
  if (history.length === 0) {
    historyList.innerHTML = `
      <div class="empty-state" style="padding: 2rem;">
        <p>No query history yet. Execute queries to see them here.</p>
      </div>
    `;
    return;
  }
  
  let historyHTML = '<div class="history-items">';
  history.forEach(item => {
    const queryPreview = item.query.length > 100 
      ? item.query.substring(0, 100) + '...' 
      : item.query;
    
    historyHTML += `
      <div class="history-item" data-query-id="${item.id}">
        <div class="history-item-header">
          <span class="history-item-time">${item.date}</span>
          <div class="history-item-meta">
            <span class="history-item-count">${item.recordCount} record${item.recordCount !== 1 ? 's' : ''}</span>
            <span class="history-item-duration">${item.executionTime}s</span>
          </div>
        </div>
        <div class="history-item-query">
          <code>${escapeHtml(queryPreview)}</code>
        </div>
        <div class="history-item-actions">
          <button class="btn-history-use" data-query="${escapeHtml(item.query)}">
            Use Query
          </button>
          <button class="btn-history-view" data-query="${escapeHtml(item.query)}">
            View Full
          </button>
        </div>
      </div>
    `;
  });
  historyHTML += '</div>';
  
  historyList.innerHTML = historyHTML;
  
  // Attach event listeners to history items
  document.querySelectorAll('.btn-history-use').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const query = e.target.getAttribute('data-query');
      queryEditor.value = query;
      queryEditor.focus();
      updateExecuteButtonState();
      showNotification('Query loaded into editor', 'info');
    });
  });
  
  document.querySelectorAll('.btn-history-view').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const query = e.target.getAttribute('data-query');
      // Show full query in a modal or alert
      const modal = document.createElement('div');
      modal.className = 'history-modal';
      modal.innerHTML = `
        <div class="history-modal-content">
          <div class="history-modal-header">
            <h3>Full Query</h3>
            <button class="history-modal-close">&times;</button>
          </div>
          <div class="history-modal-body">
            <pre>${escapeHtml(query)}</pre>
          </div>
          <div class="history-modal-footer">
            <button class="btn btn-primary history-modal-use" data-query="${escapeHtml(query)}">
              Use This Query
            </button>
            <button class="btn btn-secondary history-modal-close-btn">Close</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      
      // Close handlers
      const closeModal = () => {
        document.body.removeChild(modal);
      };
      
      modal.querySelector('.history-modal-close').addEventListener('click', closeModal);
      modal.querySelector('.history-modal-close-btn').addEventListener('click', closeModal);
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          closeModal();
        }
      });
      
      // Use handler
      modal.querySelector('.history-modal-use').addEventListener('click', (e) => {
        const query = e.target.getAttribute('data-query');
        queryEditor.value = query;
        queryEditor.focus();
        updateExecuteButtonState();
        closeModal();
        showNotification('Query loaded into editor', 'info');
      });
    });
  });
}

// Utility Functions
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showLoading(message = 'Loading...') {
  loadingOverlay.querySelector('p').textContent = message;
  loadingOverlay.classList.remove('hidden');
}

function hideLoading() {
  loadingOverlay.classList.add('hidden');
}

function showNotification(message, type = 'info') {
  // Create notification element
  const notification = document.createElement('div');
  notification.className = `notification notification-${type}`;
  notification.textContent = message;
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    padding: 1rem 1.5rem;
    background: ${type === 'success' ? '#10B981' : type === 'error' ? '#EF4444' : '#3B82F6'};
    color: white;
    border-radius: 8px;
    box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
    z-index: 1001;
    animation: slideIn 0.3s ease-out;
    font-weight: 500;
  `;

  document.body.appendChild(notification);

  setTimeout(() => {
    notification.style.animation = 'slideOut 0.3s ease-out';
    setTimeout(() => {
      document.body.removeChild(notification);
    }, 300);
  }, 3000);
}

// Backups Functions
async function loadBackupStatus() {
  // Safety check - elements might not exist if section is hidden
  if (!backupStatusContent || !backupStatusIcon) {
    return;
  }
  
  try {
    backupStatusContent.innerHTML = '<p style="margin: 0.5rem 0;">Loading status...</p>';
    backupStatusIcon.textContent = '⏳';

    const response = await fetch('/api/backups/status');
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to load backup status');
    }

    const status = data.status;
    let statusHTML = '';
    let icon = '✅';
    let statusColor = '#10B981'; // green

    if (status.isScheduled) {
      statusHTML += `
        <div style="margin-bottom: 0.75rem;">
          <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem;">
            <span style="color: ${statusColor};">●</span>
            <strong style="color: var(--text-primary);">Status:</strong>
            <span style="color: ${statusColor}; font-weight: 500;">Active</span>
          </div>
          <div style="padding-left: 1.5rem; font-size: 0.8125rem; color: var(--text-secondary);">
            Scheduled: ${status.schedule}
          </div>
        </div>
      `;

      if (status.lastBackupDate) {
        const lastBackupDate = new Date(status.lastBackupDate);
        const lastBackupTime = status.lastBackupTime ? new Date(status.lastBackupTime) : null;
        const formattedDate = lastBackupDate.toLocaleDateString('en-US', { 
          month: 'long', 
          day: 'numeric',
          year: 'numeric'
        });
        const timeAgo = getTimeAgo(lastBackupDate);
        
        statusHTML += `
          <div style="margin-bottom: 0.75rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem;">
              <span>📅</span>
              <strong style="color: var(--text-primary);">Last Backup:</strong>
              <span style="color: var(--text-primary);">${formattedDate}</span>
            </div>
            <div style="padding-left: 1.5rem; font-size: 0.8125rem; color: var(--text-secondary);">
              ${timeAgo}${lastBackupTime ? ` at ${lastBackupTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })}` : ''}
            </div>
          </div>
        `;
      } else {
        statusHTML += `
          <div style="margin-bottom: 0.75rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <span>📅</span>
              <strong style="color: var(--text-primary);">Last Backup:</strong>
              <span style="color: var(--text-secondary);">No backups yet</span>
            </div>
          </div>
        `;
      }

      const nextBackupTime = new Date(status.nextBackupTime);
      const now = new Date();
      const hoursUntilNext = Math.round((nextBackupTime - now) / (1000 * 60 * 60));
      const formattedNextDate = nextBackupTime.toLocaleDateString('en-US', { 
        month: 'long', 
        day: 'numeric',
        year: 'numeric'
      });
      const formattedNextTime = nextBackupTime.toLocaleTimeString('en-US', { 
        hour: '2-digit', 
        minute: '2-digit',
        timeZoneName: 'short'
      });

      statusHTML += `
        <div>
          <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem;">
            <span>⏰</span>
            <strong style="color: var(--text-primary);">Next Backup:</strong>
            <span style="color: var(--text-primary);">${formattedNextDate}</span>
          </div>
          <div style="padding-left: 1.5rem; font-size: 0.8125rem; color: var(--text-secondary);">
            ${formattedNextTime} (in ${hoursUntilNext} hour${hoursUntilNext !== 1 ? 's' : ''})
          </div>
        </div>
      `;
    } else {
      icon = '⚠️';
      statusColor = '#F59E0B'; // amber
      statusHTML = `
        <div style="margin-bottom: 0.75rem;">
          <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem;">
            <span style="color: ${statusColor};">●</span>
            <strong style="color: var(--text-primary);">Status:</strong>
            <span style="color: ${statusColor}; font-weight: 500;">Not Scheduled</span>
          </div>
          <div style="padding-left: 1.5rem; font-size: 0.8125rem; color: var(--text-secondary);">
            Automatic backups are not currently scheduled. Check server logs for details.
          </div>
        </div>
      `;
    }

    backupStatusIcon.textContent = icon;
    backupStatusContent.innerHTML = statusHTML;
  } catch (error) {
    console.error('Error loading backup status:', error);
    backupStatusIcon.textContent = '❌';
    backupStatusContent.innerHTML = `
      <p style="margin: 0.5rem 0; color: #EF4444;">
        Failed to load backup status: ${escapeHtml(error.message)}
      </p>
    `;
  }
}

async function loadBackups() {
  try {
    backupsList.innerHTML = `
      <div class="empty-state" style="padding: 2rem;">
        <p>Loading backups...</p>
      </div>
    `;

    const response = await fetch('/api/backups/list');
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to load backups');
    }

    let backups = data.backups || [];

    // Apply date filters if set
    const fromDate = backupFilterFrom.value;
    const toDate = backupFilterTo.value;
    
    if (fromDate || toDate) {
      backups = backups.filter(backup => {
        const backupDate = backup.date;
        if (fromDate && backupDate < fromDate) {
          return false;
        }
        if (toDate && backupDate > toDate) {
          return false;
        }
        return true;
      });
    }

    const totalBackups = data.backups?.length || 0;
    const filteredCount = backups.length;
    
    // Update count with filter info
    if (fromDate || toDate) {
      backupsCount.textContent = `${filteredCount} of ${totalBackups} backup${totalBackups !== 1 ? 's' : ''} (filtered)`;
    } else {
      backupsCount.textContent = `${totalBackups} backup${totalBackups !== 1 ? 's' : ''}`;
    }

    if (backups.length === 0) {
      if (fromDate || toDate) {
        backupsList.innerHTML = `
          <div class="empty-state" style="padding: 2rem;">
            <p>No backups found for the selected date range.</p>
            <button class="btn btn-secondary" onclick="document.getElementById('backup-filter-clear').click();" style="margin-top: 1rem;">
              Clear Filter
            </button>
          </div>
        `;
      } else {
        backupsList.innerHTML = `
          <div class="empty-state" style="padding: 2rem;">
            <p>No backups available yet. Backups are created daily.</p>
          </div>
        `;
      }
      return;
    }

    // Group backups by day (YYYY-MM-DD) for day-wise organization
    const groupedByDay = {};
    backups.forEach(backup => {
      const dayKey = backup.date; // Already in YYYY-MM-DD format
      if (!groupedByDay[dayKey]) {
        groupedByDay[dayKey] = backup;
      }
    });

    // Sort days (newest first)
    const sortedDays = Object.keys(groupedByDay).sort((a, b) => {
      return new Date(b) - new Date(a);
    });

    // Group by month for section headers
    const groupedByMonth = {};
    sortedDays.forEach(day => {
      const monthKey = day.substring(0, 7); // YYYY-MM
      if (!groupedByMonth[monthKey]) {
        groupedByMonth[monthKey] = [];
      }
      groupedByMonth[monthKey].push(groupedByDay[day]);
    });

    let backupsHTML = '';
    const sortedMonths = Object.keys(groupedByMonth).sort().reverse(); // Newest month first

    sortedMonths.forEach(month => {
      const monthBackups = groupedByMonth[month];
      const monthDate = new Date(month + '-01');
      const monthName = monthDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

      backupsHTML += `
        <div class="backups-month-group" style="margin-bottom: 2rem;">
          <h3 style="
            font-size: 0.875rem; 
            font-weight: 600; 
            color: var(--text-secondary); 
            margin-bottom: 1rem; 
            text-transform: uppercase; 
            letter-spacing: 0.05em;
            padding-bottom: 0.5rem;
            border-bottom: 2px solid var(--border);
          ">
            ${monthName}
          </h3>
          <div class="backups-days-list">
      `;

      // Sort backups within month (newest first)
      monthBackups.sort((a, b) => new Date(b.date) - new Date(a.date));

      monthBackups.forEach(backup => {
        const dateObj = new Date(backup.date);
        const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'long' });
        const dayNumber = dateObj.getDate();
        const formattedDate = dateObj.toLocaleDateString('en-US', { 
          month: 'long', 
          day: 'numeric',
          year: 'numeric'
        });
        const timeAgo = getTimeAgo(dateObj);

        backupsHTML += `
          <div class="backup-day-item" style="
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 1rem;
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 8px;
            margin-bottom: 0.75rem;
            transition: all 0.2s;
            box-shadow: var(--shadow-sm);
          " onmouseover="this.style.boxShadow='var(--shadow-md)'; this.style.transform='translateY(-2px)';" 
             onmouseout="this.style.boxShadow='var(--shadow-sm)'; this.style.transform='translateY(0)';">
            <div style="display: flex; align-items: center; gap: 1rem; flex: 1;">
              <div style="
                width: 56px;
                height: 56px;
                border-radius: 10px;
                background: linear-gradient(135deg, #3B82F6 0%, #1E40AF 100%);
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                color: white;
                font-weight: 600;
                font-size: 0.75rem;
                box-shadow: 0 2px 4px rgba(59, 130, 246, 0.3);
              ">
                <span style="font-size: 0.7rem; opacity: 0.9;">${dayName.substring(0, 3)}</span>
                <span style="font-size: 1.25rem; line-height: 1; font-weight: 700;">${dayNumber}</span>
              </div>
              <div style="flex: 1;">
                <div style="font-weight: 600; color: var(--text-primary); margin-bottom: 0.25rem; font-size: 0.95rem;">
                  ${formattedDate}
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); display: flex; gap: 1rem; align-items: center;">
                  <span>📦 ${backup.sizeFormatted}</span>
                  <span>•</span>
                  <span>${timeAgo}</span>
                </div>
              </div>
            </div>
            <div style="display: flex; gap: 0.5rem;">
              <button 
                class="btn btn-secondary backup-view-btn" 
                data-date="${backup.date}"
                style="font-size: 0.875rem; padding: 0.625rem 1.25rem; white-space: nowrap;"
              >
                👁️ View
              </button>
              <button 
                class="btn btn-primary backup-download-btn" 
                data-date="${backup.date}"
                style="font-size: 0.875rem; padding: 0.625rem 1.25rem; white-space: nowrap;"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" style="margin-right: 0.5rem; vertical-align: middle;">
                  <path d="M8 2V10M8 10L5 7M8 10L11 7M3 12H13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                Download
              </button>
            </div>
          </div>
        `;
      });

      backupsHTML += `
          </div>
        </div>
      `;
    });

    backupsList.innerHTML = backupsHTML;

    // Attach download event listeners
    document.querySelectorAll('.backup-download-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const date = e.target.closest('.backup-download-btn').getAttribute('data-date');
        downloadBackup(date);
      });
    });

    // Attach view event listeners
    document.querySelectorAll('.backup-view-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const date = e.target.closest('.backup-view-btn').getAttribute('data-date');
        viewBackup(date);
      });
    });

  } catch (error) {
    console.error('Error loading backups:', error);
    backupsList.innerHTML = `
      <div class="error-state" style="padding: 2rem;">
        <p style="color: #EF4444;">Failed to load backups: ${escapeHtml(error.message)}</p>
        <button class="btn btn-secondary" onclick="loadBackups()" style="margin-top: 1rem;">
          Try Again
        </button>
      </div>
    `;
  }
}

// Helper function to get time ago string
function getTimeAgo(date) {
  const now = new Date();
  const diffMs = now - date;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) {
    return 'Today';
  } else if (diffDays === 1) {
    return 'Yesterday';
  } else if (diffDays < 7) {
    return `${diffDays} days ago`;
  } else if (diffDays < 30) {
    const weeks = Math.floor(diffDays / 7);
    return `${weeks} week${weeks !== 1 ? 's' : ''} ago`;
  } else if (diffDays < 365) {
    const months = Math.floor(diffDays / 30);
    return `${months} month${months !== 1 ? 's' : ''} ago`;
  } else {
    const years = Math.floor(diffDays / 365);
    return `${years} year${years !== 1 ? 's' : ''} ago`;
  }
}

function downloadBackup(date) {
  try {
    const url = `/api/backups/download/${date}`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `setup_audit_trail_${date}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification(`Downloading backup for ${date}...`, 'info');
  } catch (error) {
    console.error('Error downloading backup:', error);
    showNotification('Failed to download backup', 'error');
  }
}

// Trigger manual backup
async function triggerManualBackup(date = null) {
  if (!triggerBackupBtn) {
    return;
  }

  // Disable buttons and show loading state
  const originalText = triggerBackupBtn.innerHTML;
  const originalTodayText = triggerBackupTodayBtn ? triggerBackupTodayBtn.innerHTML : '';
  triggerBackupBtn.disabled = true;
  if (triggerBackupTodayBtn) triggerBackupTodayBtn.disabled = true;
  if (backupDateSelector) backupDateSelector.disabled = true;
  triggerBackupBtn.innerHTML = '⏳ Creating Backup...';
  triggerBackupBtn.style.opacity = '0.6';
  triggerBackupBtn.style.cursor = 'not-allowed';

  try {
    const dateLabel = date || 'today';
    showNotification(`Starting backup for ${dateLabel}...`, 'info');
    
    const response = await fetch('/api/backups/trigger', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ date: date })
    });

    // Check if response is OK before parsing JSON
    if (!response.ok) {
      let errorMessage = `Server error: ${response.status} ${response.statusText}`;
      try {
        const errorData = await response.json();
        errorMessage = errorData.error || errorMessage;
      } catch (e) {
        if (response.status === 404) {
          errorMessage = 'Backup endpoint not found. Please restart the server to load the new route.';
        }
      }
      throw new Error(errorMessage);
    }

    const data = await response.json();

    if (data.success) {
      let notificationMessage = `Backup completed successfully! ${data.recordCount} records processed for ${dateLabel}.`;
      
      // Debug: Log the backup response to see if rules data is included
      console.log('[Backup] Backup response:', {
        success: data.success,
        rulesExecuted: data.rulesExecuted,
        rulesResults: data.rulesResults,
        rulesErrors: data.rulesErrors
      });
      
      // ALWAYS trigger rules check immediately after backup completes (if connected)
      // This is the most reliable way to ensure UI updates
      console.log('[Backup] Checking if we can auto-check rules...', {
        hasAccessToken: !!accessToken,
        hasInstanceUrl: !!instanceUrl,
        accessToken: accessToken ? 'present' : 'missing',
        instanceUrl: instanceUrl ? 'present' : 'missing'
      });
      
      if (accessToken && instanceUrl) {
        console.log('[Backup] ✅ Connection available, automatically checking ALL rules NOW...');
        showNotification('Backup completed! Automatically checking all rules...', 'info');
        
        // Call immediately (small delay just to let backup UI update first)
        setTimeout(() => {
          console.log('[Backup] 🔍 Triggering automatic check for all enabled rules...');
          try {
            checkAllRules();
          } catch (error) {
            console.error('[Backup] ❌ Error calling checkAllRules:', error);
            showNotification('Failed to automatically check rules. Please click "Check Now" manually.', 'error');
          }
        }, 500);
      } else {
        console.warn('[Backup] ⚠️ No connection available, cannot check rules automatically');
        console.warn('[Backup] AccessToken:', accessToken ? 'present' : 'MISSING');
        console.warn('[Backup] InstanceUrl:', instanceUrl ? 'present' : 'MISSING');
        showNotification('Backup completed, but cannot check rules (not connected to Salesforce)', 'warning');
      }
      
      // If rules were executed, update the UI and add to notification
      if (data.rulesExecuted && data.rulesResults) {
        console.log('[Backup] Rules were executed, updating UI...', data.rulesResults);
        
        // Store rules results in localStorage so they can be loaded when Rules tab is opened
        try {
          localStorage.setItem('lastBackupRulesResults', JSON.stringify(data.rulesResults));
          localStorage.setItem('lastBackupRulesTimestamp', new Date().toISOString());
          console.log('[Backup] Stored rules results in localStorage');
        } catch (storageError) {
          console.warn('[Backup] Failed to store rules results:', storageError);
        }
        
        // Update Rule 1 UI if we have results
        if (data.rulesResults.rule1) {
          const rule1Result = data.rulesResults.rule1;
          console.log('[Backup] Updating Rule 1 UI with:', rule1Result);
          
          // Try to update UI immediately (will work if Rules tab is visible)
          updateRule1UIFromResults(rule1Result);
          
          // Also try again after a short delay in case DOM wasn't ready
          setTimeout(() => {
            console.log('[Backup] Retrying Rule 1 UI update...');
            updateRule1UIFromResults(rule1Result);
          }, 500);
          
          if (rule1Result.totalAssignments > 0) {
            notificationMessage += ` ⚠️ Rule 1: Found ${rule1Result.totalAssignments} permission set assignment(s). Check Rules tab for details.`;
            // Automatically trigger full check to show detailed results if Rules tab is visible
            setTimeout(() => {
              const rulesTab = document.getElementById('tab-content-rules');
              if (rulesTab && rulesTab.classList.contains('active')) {
                console.log('[Backup] Rules tab is visible, auto-checking for detailed results...');
                checkPermissionSetAssignments();
              } else {
                console.log('[Backup] Rules tab not visible, will update when opened');
              }
            }, 2000);
          } else {
            notificationMessage += ` ✅ Rule 1: No new assignments found.`;
          }
        } else {
          console.log('[Backup] No Rule 1 results in rulesResults');
        }
      } else if (data.rulesErrors && data.rulesErrors.length > 0) {
        console.warn('[Backup] Rules execution had errors:', data.rulesErrors);
        notificationMessage += ` ⚠️ Rules execution had errors (check console).`;
        
        // Update UI to show error
        const rule1StatusText = document.getElementById('rule1-status-text');
        if (rule1StatusText) {
          rule1StatusText.textContent = '❌ Rules execution failed';
          rule1StatusText.style.color = 'var(--error)';
        }
      } else {
        console.log('[Backup] No rules data in response - rules may not have executed');
        console.log('[Backup] Full response data:', JSON.stringify(data, null, 2));
      }
      
      showNotification(notificationMessage, 'success');
      
      // Refresh status and backups list after a short delay
      setTimeout(() => {
        loadBackupStatus();
        loadBackups();
      }, 1000);
    } else {
      throw new Error(data.error || 'Backup failed');
    }
  } catch (error) {
    console.error('Error triggering manual backup:', error);
    showNotification(
      `Failed to create backup: ${error.message}`,
      'error'
    );
  } finally {
    // Re-enable buttons
    triggerBackupBtn.disabled = false;
    if (triggerBackupTodayBtn) triggerBackupTodayBtn.disabled = false;
    if (backupDateSelector) backupDateSelector.disabled = false;
    triggerBackupBtn.innerHTML = originalText;
    if (triggerBackupTodayBtn) triggerBackupTodayBtn.innerHTML = originalTodayText;
    triggerBackupBtn.style.opacity = '1';
    triggerBackupBtn.style.cursor = 'pointer';
  }
}

// View backup data
let currentBackupView = {
  date: null,
  offset: 0,
  limit: 100,
  totalRecords: 0
};

async function viewBackup(date) {
  currentBackupView.date = date;
  currentBackupView.offset = 0;
  
  const modal = document.getElementById('backup-view-modal');
  const dateSpan = document.getElementById('backup-view-date');
  const content = document.getElementById('backup-view-content');
  
  modal.style.display = 'flex';
  dateSpan.textContent = date;
  content.innerHTML = '<div style="text-align: center; padding: 2rem;"><p>Loading backup data...</p></div>';
  
  await loadBackupData(date, 0);
}

async function loadBackupData(date, offset = 0) {
  try {
    const limit = 100;
    const response = await fetch(`/api/backups/view/${date}?limit=${limit}&offset=${offset}`);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to load backup data');
    }

    currentBackupView.offset = offset;
    currentBackupView.totalRecords = data.totalRecords;
    currentBackupView.limit = limit;

    displayBackupData(data.records, data);
    updatePaginationControls(data);
  } catch (error) {
    console.error('Error loading backup data:', error);
    const content = document.getElementById('backup-view-content');
    content.innerHTML = `
      <div style="text-align: center; padding: 2rem; color: #EF4444;">
        <p>Failed to load backup data: ${escapeHtml(error.message)}</p>
        <button class="btn btn-secondary" onclick="loadBackupData('${date}', ${offset})" style="margin-top: 1rem;">
          Retry
        </button>
      </div>
    `;
  }
}

function displayBackupData(records, data) {
  const content = document.getElementById('backup-view-content');
  
  if (!records || records.length === 0) {
    content.innerHTML = '<div style="text-align: center; padding: 2rem;"><p>No records found in this backup.</p></div>';
    return;
  }

  // Get headers from first record
  const headers = Object.keys(records[0]);
  
  // Build table HTML
  let tableHTML = `
    <div style="overflow-x: auto;">
      <table style="width: 100%; border-collapse: collapse; font-size: 0.875rem;">
        <thead>
          <tr style="background: var(--background); border-bottom: 2px solid var(--border);">
  `;
  
  headers.forEach(header => {
    tableHTML += `<th style="padding: 0.75rem; text-align: left; font-weight: 600; color: var(--text-primary); white-space: nowrap;">${escapeHtml(header)}</th>`;
  });
  
  tableHTML += `
          </tr>
        </thead>
        <tbody>
  `;
  
  records.forEach((record, index) => {
    const rowClass = index % 2 === 0 ? 'background: var(--surface);' : 'background: var(--background);';
    tableHTML += `<tr style="${rowClass}">`;
    headers.forEach(header => {
      const value = record[header] || '';
      // Truncate very long values
      const displayValue = value.length > 100 ? value.substring(0, 100) + '...' : value;
      tableHTML += `<td style="padding: 0.75rem; border-bottom: 1px solid var(--border); color: var(--text-primary);" title="${escapeHtml(String(value))}">${escapeHtml(displayValue)}</td>`;
    });
    tableHTML += `</tr>`;
  });
  
  tableHTML += `
        </tbody>
      </table>
    </div>
  `;
  
  content.innerHTML = tableHTML;
}

function updatePaginationControls(data) {
  const info = document.getElementById('backup-view-info');
  const prevBtn = document.getElementById('backup-view-prev');
  const nextBtn = document.getElementById('backup-view-next');
  
  const start = data.offset + 1;
  const end = Math.min(data.offset + data.limit, data.totalRecords);
  
  info.textContent = `Showing ${start}-${end} of ${data.totalRecords} records`;
  
  prevBtn.disabled = data.offset === 0;
  nextBtn.disabled = !data.hasMore;
  
  // Update event listeners
  prevBtn.onclick = () => {
    if (currentBackupView.offset > 0) {
      const newOffset = Math.max(0, currentBackupView.offset - currentBackupView.limit);
      loadBackupData(currentBackupView.date, newOffset);
    }
  };
  
  nextBtn.onclick = () => {
    if (data.hasMore) {
      loadBackupData(currentBackupView.date, currentBackupView.offset + currentBackupView.limit);
    }
  };
}

// Modal close handlers
document.addEventListener('DOMContentLoaded', () => {
  const modal = document.getElementById('backup-view-modal');
  const closeBtn = document.getElementById('backup-view-close');
  
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      modal.style.display = 'none';
    });
  }
  
  // Close on outside click
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.style.display = 'none';
      }
    });
  }
  
  // Close on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && modal.style.display !== 'none') {
      modal.style.display = 'none';
    }
  });
});

// Rules Functions
/**
 * Checks all enabled rules automatically
 * This is called after backup completion to check all rules
 */
async function checkAllRules() {
  console.log('[checkAllRules] Starting automatic check for all enabled rules...');
  
  if (!accessToken || !instanceUrl) {
    console.warn('[checkAllRules] No connection available, cannot check rules');
    showNotification('Cannot check rules: Not connected to Salesforce', 'error');
    return;
  }

  const rulesToCheck = [];
  
  // Check Rule 1 (Permission Set Assignment Monitor)
  const rule1Enabled = document.getElementById('rule1-enabled');
  if (rule1Enabled && rule1Enabled.checked) {
    console.log('[checkAllRules] Rule 1 is enabled, will check');
    rulesToCheck.push({ name: 'Rule 1', func: checkPermissionSetAssignments });
  } else {
    console.log('[checkAllRules] Rule 1 is disabled, skipping');
  }
  
  // Check Rule 2 (Profile Changes)
  const rule2Enabled = document.getElementById('rule2-enabled');
  if (rule2Enabled && rule2Enabled.checked) {
    console.log('[checkAllRules] Rule 2 is enabled, will check');
    rulesToCheck.push({ name: 'Rule 2', func: checkProfileChanges });
  } else {
    console.log('[checkAllRules] Rule 2 is disabled, skipping');
  }
  
  // Add more rules here as they are implemented
  // Example:
  // const rule3Enabled = document.getElementById('rule3-enabled');
  // if (rule3Enabled && rule3Enabled.checked) {
  //   rulesToCheck.push({ name: 'Rule 3', func: checkRule3 });
  // }
  
  if (rulesToCheck.length === 0) {
    console.log('[checkAllRules] No rules are enabled, skipping check');
    showNotification('No rules are enabled. Enable rules in the Rules tab to check them automatically.', 'info');
    return;
  }
  
  console.log(`[checkAllRules] Will check ${rulesToCheck.length} rule(s):`, rulesToCheck.map(r => r.name));
  
  // Check all enabled rules sequentially (with small delays between them)
  for (let i = 0; i < rulesToCheck.length; i++) {
    const rule = rulesToCheck[i];
    const delay = i * 1000; // 1 second delay between each rule check
    
    setTimeout(async () => {
      console.log(`[checkAllRules] Checking ${rule.name}...`);
      try {
        await rule.func();
        console.log(`[checkAllRules] ✅ ${rule.name} check completed`);
      } catch (error) {
        console.error(`[checkAllRules] ❌ Error checking ${rule.name}:`, error);
      }
    }, delay);
  }
  
  console.log(`[checkAllRules] Scheduled ${rulesToCheck.length} rule check(s)`);
}

/**
 * Checks localStorage for rules results from backup and updates UI
 */
function checkAndUpdateRulesFromBackup() {
  try {
    const storedRules = localStorage.getItem('lastBackupRulesResults');
    if (storedRules) {
      const rulesData = JSON.parse(storedRules);
      console.log('[Rules Tab] Found stored rules results from backup:', rulesData);
      
      if (rulesData.rule1) {
        updateRule1UIFromResults(rulesData.rule1);
      }
      
      // Clear the stored data after updating (optional - you might want to keep it)
      // localStorage.removeItem('lastBackupRulesResults');
    }
  } catch (error) {
    console.error('[Rules Tab] Error checking stored rules:', error);
  }
}

/**
 * Updates Rule 1 UI with results (can be called from backup completion or manual check)
 * @param {Object} rule1Data - Rule 1 result data from API
 */
function updateRule1UIFromResults(rule1Data) {
  console.log('[updateRule1UIFromResults] Called with data:', rule1Data);
  
  // Try multiple times with delays to ensure DOM is ready
  let attempts = 0;
  const maxAttempts = 5;
  
  const tryUpdate = () => {
    attempts++;
    console.log(`[updateRule1UIFromResults] Attempt ${attempts} to find DOM elements...`);
    
    const rule1Status = document.getElementById('rule1-status');
    const rule1StatusText = document.getElementById('rule1-status-text');
    const rule1Results = document.getElementById('rule1-results');
    const rule1ResultsContent = document.getElementById('rule1-results-content');

    console.log('[updateRule1UIFromResults] DOM elements found:', {
      rule1Status: !!rule1Status,
      rule1StatusText: !!rule1StatusText,
      rule1Results: !!rule1Results,
      rule1ResultsContent: !!rule1ResultsContent
    });

    if (!rule1Status || !rule1StatusText) {
      if (attempts < maxAttempts) {
        console.log(`[updateRule1UIFromResults] DOM elements not found, retrying in 200ms...`);
        setTimeout(tryUpdate, 200);
        return;
      } else {
        console.warn('[updateRule1UIFromResults] Required DOM elements not found after all attempts!');
        return;
      }
    }
    
    // If we get here, elements are found - proceed with update
    performUIUpdate(rule1Status, rule1StatusText, rule1Results, rule1ResultsContent, rule1Data);
  };
  
  tryUpdate();
}

function performUIUpdate(rule1Status, rule1StatusText, rule1Results, rule1ResultsContent, rule1Data) {
  console.log('[performUIUpdate] Updating UI with data:', rule1Data);

  if (!rule1Data || !rule1Data.success) {
    console.log('[updateRule1UIFromResults] Rule data is invalid or failed:', rule1Data);
    rule1Status.style.borderLeftColor = 'var(--error)';
    rule1StatusText.textContent = '❌ Rule check failed';
    rule1StatusText.style.color = 'var(--error)';
    if (rule1Results) rule1Results.style.display = 'none';
    return;
  }

  const hasAssignments = rule1Data.totalAssignments > 0;
  
  console.log('[updateRule1UIFromResults] Updating UI with:', {
    hasAssignments,
    totalAssignments: rule1Data.totalAssignments,
    daysChecked: rule1Data.daysChecked
  });
  
  // Update status
  rule1Status.style.borderLeftColor = hasAssignments ? 'var(--error)' : 'var(--success)';
  rule1StatusText.textContent = hasAssignments 
    ? `⚠️ Found ${rule1Data.totalAssignments} assignment(s) in last ${rule1Data.daysChecked} days`
    : `✅ No new assignments in last ${rule1Data.daysChecked} days`;
  rule1StatusText.style.color = hasAssignments ? 'var(--error)' : 'var(--success)';
  
  console.log('[performUIUpdate] UI updated successfully');
  console.log('[performUIUpdate] Status text is now:', rule1StatusText.textContent);

  // Display results if we have assignments data
  // Note: We need to fetch full results to display details
  if (hasAssignments && rule1Results) {
    rule1Results.style.display = 'block';
    if (rule1ResultsContent) {
      rule1ResultsContent.innerHTML = '<p style="padding: 1rem; color: var(--text-secondary);">Click "Check Now" to see detailed results.</p>';
    }
  } else if (rule1Results) {
    rule1Results.style.display = 'none';
  }
}

async function checkPermissionSetAssignments() {
  console.log('[checkPermissionSetAssignments] Function called');
  
  const rule1CheckBtn = document.getElementById('rule1-check-btn');
  const rule1Status = document.getElementById('rule1-status');
  const rule1StatusText = document.getElementById('rule1-status-text');
  const rule1Results = document.getElementById('rule1-results');
  const rule1ResultsContent = document.getElementById('rule1-results-content');

  console.log('[checkPermissionSetAssignments] DOM elements:', {
    rule1CheckBtn: !!rule1CheckBtn,
    rule1Status: !!rule1Status,
    rule1StatusText: !!rule1StatusText
  });

  // Don't require button to exist - function can be called automatically from backup
  // Just log a warning if button is missing
  if (!rule1CheckBtn) {
    console.warn('[checkPermissionSetAssignments] Check button not found, but continuing anyway (auto-check from backup)...');
  }

  if (!accessToken || !instanceUrl) {
    showNotification('Please connect to Salesforce first. Go to Configuration tab and connect.', 'error');
    if (rule1Status) rule1Status.style.borderLeftColor = 'var(--error)';
    if (rule1StatusText) {
      rule1StatusText.textContent = '❌ Not connected to Salesforce';
      rule1StatusText.style.color = 'var(--error)';
    }
    return;
  }

  // Disable button and show loading (if button exists)
  const originalText = rule1CheckBtn ? rule1CheckBtn.innerHTML : '';
  if (rule1CheckBtn) {
    rule1CheckBtn.disabled = true;
    rule1CheckBtn.innerHTML = '⏳ Checking...';
  }
  if (rule1Status) rule1Status.style.borderLeftColor = 'var(--warning)';
  if (rule1StatusText) rule1StatusText.textContent = 'Checking...';
  if (rule1Results) rule1Results.style.display = 'none';

  try {
    // Ensure we have a valid token (try to refresh if needed)
    let currentToken = accessToken;
    let currentInstanceUrl = instanceUrl;
    
    // Try to refresh token if we have a refresh token stored
    const savedConnection = localStorage.getItem('sfConnection');
    if (savedConnection) {
      try {
        const connection = JSON.parse(savedConnection);
        if (connection.refreshToken) {
          // Token might be expired, try to refresh it first
          try {
            const refreshResponse = await fetch('/api/salesforce/refresh', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({ refreshToken: connection.refreshToken })
            });
            
            if (refreshResponse.ok) {
              const refreshed = await refreshResponse.json();
              currentToken = refreshed.accessToken;
              currentInstanceUrl = refreshed.instanceUrl || instanceUrl;
              accessToken = currentToken;
              instanceUrl = currentInstanceUrl;
              
              // Update localStorage
              localStorage.setItem('sfConnection', JSON.stringify({
                ...connection,
                accessToken: currentToken,
                instanceUrl: currentInstanceUrl,
                refreshToken: refreshed.refreshToken || connection.refreshToken
              }));
            }
          } catch (refreshError) {
            console.warn('Token refresh failed, using existing token:', refreshError);
          }
        }
      } catch (e) {
        console.warn('Error parsing saved connection:', e);
      }
    }

    const response = await fetch('/api/rules/check-permission-sets', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        accessToken: currentToken,
        instanceUrl: currentInstanceUrl,
        days: 7 // Check last 7 days
      })
    });

    const data = await response.json();

    if (data.success) {
      // Use the shared function to update UI
      updateRule1UIFromResults({
        success: true,
        totalAssignments: data.totalAssignments,
        uniqueUsers: data.uniqueUsers,
        daysChecked: data.daysChecked
      });
      
      const hasAssignments = data.totalAssignments > 0;

      // Display results
      if (hasAssignments) {
        let resultsHTML = '<div style="padding: 1rem;">';
        
        // Group by user
        data.assignmentsByUser.forEach(userGroup => {
          resultsHTML += `
            <div style="margin-bottom: 1.5rem; padding: 1rem; background: var(--background); border-radius: 6px; border-left: 3px solid var(--error);">
              <div style="margin-bottom: 0.75rem;">
                <strong style="color: var(--text-primary); font-size: 0.95rem;">👤 ${escapeHtml(userGroup.user.Name)}</strong>
                <span style="margin-left: 0.5rem; font-size: 0.8125rem; color: var(--text-secondary);">
                  (${escapeHtml(userGroup.user.Username)})
                </span>
              </div>
              <div style="padding-left: 1rem;">
                <div style="font-size: 0.875rem; color: var(--text-secondary); margin-bottom: 0.5rem;">
                  Assigned Permission Sets:
                </div>
          `;
          
          userGroup.assignments.forEach(assignment => {
            const createdDate = new Date(assignment.createdDate);
            const formattedDate = createdDate.toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            });
            
            resultsHTML += `
              <div style="
                padding: 0.75rem;
                margin-bottom: 0.5rem;
                background: var(--surface);
                border-radius: 4px;
                border: 1px solid var(--border);
              ">
                <div style="font-weight: 600; color: var(--text-primary); margin-bottom: 0.25rem;">
                  🔐 ${escapeHtml(assignment.permissionSetName || 'Permission Set')}
                </div>
                <div style="font-size: 0.8125rem; color: var(--text-secondary); margin-bottom: 0.25rem;">
                  Assigned: ${formattedDate} by ${escapeHtml(assignment.createdBy)}
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); font-style: italic;">
                  ${escapeHtml(assignment.display || assignment.action || '')}
                </div>
              </div>
            `;
          });
          
          resultsHTML += `
              </div>
            </div>
          `;
        });
        
        resultsHTML += '</div>';
        rule1ResultsContent.innerHTML = resultsHTML;
        rule1Results.style.display = 'block';
      } else {
        rule1Results.style.display = 'none';
      }

      showNotification(
        `Permission set check completed: ${data.totalAssignments} assignment(s) found`,
        hasAssignments ? 'warning' : 'success'
      );
    } else {
      throw new Error(data.error || 'Failed to check permission sets');
    }
  } catch (error) {
    console.error('Error checking permission sets:', error);
    rule1Status.style.borderLeftColor = 'var(--error)';
    
    let errorMsg = error.message;
    // If it's an authentication error, suggest reconnecting
    if (errorMsg.includes('INVALID_JWT_FORMAT') || 
        errorMsg.includes('INVALID_SESSION_ID') ||
        errorMsg.includes('Authentication failed')) {
      errorMsg = 'Authentication failed. Please reconnect to Salesforce in the Configuration tab.';
    }
    
    rule1StatusText.textContent = `❌ Error: ${errorMsg}`;
    rule1StatusText.style.color = 'var(--error)';
    showNotification(`Failed to check permission sets: ${errorMsg}`, 'error');
  } finally {
    // Re-enable button if it exists
    if (rule1CheckBtn) {
      rule1CheckBtn.disabled = false;
      rule1CheckBtn.innerHTML = originalText;
    }
  }
}

// Rule 2: Check Profile Changes
async function checkProfileChanges() {
  console.log('[checkProfileChanges] Function called');
  
  const rule2CheckBtn = document.getElementById('rule2-check-btn');
  const rule2Status = document.getElementById('rule2-status');
  const rule2StatusText = document.getElementById('rule2-status-text');
  const rule2Results = document.getElementById('rule2-results');
  const rule2ResultsContent = document.getElementById('rule2-results-content');

  console.log('[checkProfileChanges] DOM elements:', {
    rule2CheckBtn: !!rule2CheckBtn,
    rule2Status: !!rule2Status,
    rule2StatusText: !!rule2StatusText
  });

  // Don't require button to exist - function can be called automatically from backup
  if (!rule2CheckBtn) {
    console.warn('[checkProfileChanges] Check button not found, but continuing anyway (auto-check from backup)...');
  }

  if (!accessToken || !instanceUrl) {
    showNotification('Please connect to Salesforce first. Go to Configuration tab and connect.', 'error');
    if (rule2Status) rule2Status.style.borderLeftColor = 'var(--error)';
    if (rule2StatusText) {
      rule2StatusText.textContent = '❌ Not connected to Salesforce';
      rule2StatusText.style.color = 'var(--error)';
    }
    return;
  }

  // Disable button and show loading (if button exists)
  const originalText = rule2CheckBtn ? rule2CheckBtn.innerHTML : '';
  if (rule2CheckBtn) {
    rule2CheckBtn.disabled = true;
    rule2CheckBtn.innerHTML = '⏳ Checking...';
  }
  if (rule2Status) rule2Status.style.borderLeftColor = 'var(--warning)';
  if (rule2StatusText) rule2StatusText.textContent = 'Checking...';
  if (rule2Results) rule2Results.style.display = 'none';

  try {
    // Ensure we have a valid token (try to refresh if needed)
    let currentToken = accessToken;
    let currentInstanceUrl = instanceUrl;
    
    // Try to refresh token if we have a refresh token stored
    const savedConnection = localStorage.getItem('sfConnection');
    if (savedConnection) {
      try {
        const connection = JSON.parse(savedConnection);
        if (connection.refreshToken) {
          // Token might be expired, try to refresh it first
          try {
            const refreshResponse = await fetch('/api/salesforce/refresh', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({ refreshToken: connection.refreshToken })
            });
            
            if (refreshResponse.ok) {
              const refreshed = await refreshResponse.json();
              currentToken = refreshed.accessToken;
              currentInstanceUrl = refreshed.instanceUrl || instanceUrl;
              accessToken = currentToken;
              instanceUrl = currentInstanceUrl;
              
              // Update localStorage
              localStorage.setItem('sfConnection', JSON.stringify({
                ...connection,
                accessToken: currentToken,
                instanceUrl: currentInstanceUrl,
                refreshToken: refreshed.refreshToken || connection.refreshToken
              }));
            }
          } catch (refreshError) {
            console.warn('Token refresh failed, using existing token:', refreshError);
          }
        }
      } catch (e) {
        console.warn('Error parsing saved connection:', e);
      }
    }

    const response = await fetch('/api/rules/check-profile-changes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        accessToken: currentToken,
        instanceUrl: currentInstanceUrl,
        days: 7 // Check last 7 days
      })
    });

    const data = await response.json();

    if (data.success) {
      const hasChanges = data.totalChanges > 0;
      
      // Update status
      rule2Status.style.borderLeftColor = hasChanges ? 'var(--error)' : 'var(--success)';
      rule2StatusText.textContent = hasChanges 
        ? `⚠️ Found ${data.totalChanges} profile change(s) in last ${data.daysChecked} days`
        : `✅ No profile changes in last ${data.daysChecked} days`;
      rule2StatusText.style.color = hasChanges ? 'var(--error)' : 'var(--success)';

      // Display results
      if (hasChanges) {
        let resultsHTML = '<div style="padding: 1rem;">';
        
        // Group by user
        data.changesByUser.forEach(userGroup => {
          resultsHTML += `
            <div style="margin-bottom: 1.5rem; padding: 1rem; background: var(--background); border-radius: 6px; border-left: 3px solid var(--error);">
              <div style="margin-bottom: 0.75rem;">
                <strong style="color: var(--text-primary); font-size: 0.95rem;">👤 ${escapeHtml(userGroup.user.Name)}</strong>
                <span style="margin-left: 0.5rem; font-size: 0.8125rem; color: var(--text-secondary);">
                  (${escapeHtml(userGroup.user.Username)})
                </span>
              </div>
              <div style="padding-left: 1rem;">
                <div style="font-size: 0.875rem; color: var(--text-secondary); margin-bottom: 0.5rem;">
                  Profile Changes:
                </div>
          `;
          
          userGroup.changes.forEach(change => {
            const createdDate = new Date(change.createdDate);
            const formattedDate = createdDate.toLocaleString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            });
            
            resultsHTML += `
              <div style="
                padding: 0.75rem;
                margin-bottom: 0.5rem;
                background: var(--surface);
                border-radius: 4px;
                border: 1px solid var(--border);
              ">
                <div style="font-weight: 600; color: var(--text-primary); margin-bottom: 0.25rem;">
                  👤 Profile Changed: ${escapeHtml(change.oldProfile || 'Unknown')} → ${escapeHtml(change.newProfile || 'Unknown')}
                </div>
                <div style="font-size: 0.8125rem; color: var(--text-secondary); margin-bottom: 0.25rem;">
                  Changed: ${formattedDate} by ${escapeHtml(change.createdBy)}
                </div>
                <div style="font-size: 0.75rem; color: var(--text-secondary); font-style: italic;">
                  ${escapeHtml(change.display || change.action || '')}
                </div>
              </div>
            `;
          });
          
          resultsHTML += `
              </div>
            </div>
          `;
        });
        
        resultsHTML += '</div>';
        rule2ResultsContent.innerHTML = resultsHTML;
        rule2Results.style.display = 'block';
      } else {
        rule2Results.style.display = 'none';
      }

      showNotification(
        `Profile change check completed: ${data.totalChanges} change(s) found`,
        hasChanges ? 'warning' : 'success'
      );
    } else {
      throw new Error(data.error || 'Failed to check profile changes');
    }
  } catch (error) {
    console.error('Error checking profile changes:', error);
    rule2Status.style.borderLeftColor = 'var(--error)';
    
    let errorMsg = error.message;
    // If it's an authentication error, suggest reconnecting
    if (errorMsg.includes('INVALID_JWT_FORMAT') || 
        errorMsg.includes('INVALID_SESSION_ID') ||
        errorMsg.includes('Authentication failed')) {
      errorMsg = 'Authentication failed. Please reconnect to Salesforce in the Configuration tab.';
    }
    
    rule2StatusText.textContent = `❌ Error: ${errorMsg}`;
    rule2StatusText.style.color = 'var(--error)';
    showNotification(`Failed to check profile changes: ${errorMsg}`, 'error');
  } finally {
    // Re-enable button if it exists
    if (rule2CheckBtn) {
      rule2CheckBtn.disabled = false;
      rule2CheckBtn.innerHTML = originalText;
    }
  }
}

// Make loadBackups available globally for retry button
window.loadBackups = loadBackups;

// Add notification animations
const style = document.createElement('style');
style.textContent = `
  @keyframes slideIn {
    from {
      transform: translateX(100%);
      opacity: 0;
    }
    to {
      transform: translateX(0);
      opacity: 1;
    }
  }
  @keyframes slideOut {
    from {
      transform: translateX(0);
      opacity: 1;
    }
    to {
      transform: translateX(100%);
      opacity: 0;
    }
  }
`;
document.head.appendChild(style);

