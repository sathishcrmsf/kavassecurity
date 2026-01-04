// Console filter is now in index.html to catch warnings earlier
// This ensures all Salesforce-related warnings are suppressed from the start

// App State
let isConnected = false;
let accessToken = null;
let instanceUrl = null;
let orgName = null;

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

// Initialize
document.addEventListener('DOMContentLoaded', () => {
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
});

// Authorization Handler - Opens Salesforce authorization page (Authorization Code Flow)
async function handleAuthorize() {
  try {
    // Fetch configuration from server
    const configResponse = await fetch('/api/config');
    const config = await configResponse.json();
    
    // Generate authorization URL for Authorization Code Flow
    const CLIENT_ID = config.clientId;
    const SF_LOGIN_URL = config.loginUrl; // Use login URL, not instance URL
    const REDIRECT_URI = encodeURIComponent(config.redirectUri);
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

