import express from 'express';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration - Load from environment variables
const CLIENT_ID = process.env.SF_CLIENT_ID || "";
const CLIENT_SECRET = process.env.SF_CLIENT_SECRET || "";
const SF_LOGIN_URL = process.env.SF_LOGIN_URL || "https://kavas-dev-ed.trailblaze.lightning.force.com";
const USERNAME = process.env.SF_USERNAME || "";
const PRIVATE_KEY_PATH = process.env.PRIVATE_KEY_PATH || "./server.key";
const PORT = process.env.PORT || 3000;
const REDIRECT_URI = process.env.REDIRECT_URI || `http://localhost:${PORT}/api/salesforce/callback`; // Callback URL for authorization

// In-memory configuration store (can be extended to use a database in production)
// UI configuration overrides environment variables when provided
let serverConfig = {
  clientId: process.env.SF_CLIENT_ID || "",
  clientSecret: process.env.SF_CLIENT_SECRET || "",
  loginUrl: process.env.SF_LOGIN_URL || "https://kavas-dev-ed.trailblaze.lightning.force.com",
  username: process.env.SF_USERNAME || ""
};

// Helper function to get current config values (UI config takes precedence over env)
function getClientId() {
  return serverConfig.clientId || CLIENT_ID;
}

function getClientSecret() {
  return serverConfig.clientSecret || CLIENT_SECRET;
}

function getLoginUrl() {
  return serverConfig.loginUrl || SF_LOGIN_URL;
}

function getUsername() {
  return serverConfig.username || USERNAME;
}

const app = express();

// Middleware
app.use(express.json());

// Security Headers
app.use((req, res, next) => {
  // Additional security headers
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  
  next();
});

// API Routes - Must be defined BEFORE static middleware
// Salesforce Connection Endpoint (JWT Bearer Flow)
app.post('/api/salesforce/connect', async (req, res) => {
  try {
    // Read private key
    const privateKey = fs.readFileSync(PRIVATE_KEY_PATH, 'utf8');

    // Create JWT payload
    const payload = {
      iss: getClientId(),
      sub: getUsername(),
      aud: getLoginUrl(),
      exp: Math.floor(Date.now() / 1000) + 300 // 5 minutes
    };

    // Sign JWT
    const token = jwt.sign(payload, privateKey, { algorithm: 'RS256' });

    // Request access token
    const params = new URLSearchParams();
    params.append('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
    params.append('assertion', token);

    const tokenResponse = await axios.post(
      `${getLoginUrl()}/services/oauth2/token`,
      params.toString(),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      }
    );

    const { access_token, instance_url } = tokenResponse.data;

    // Get organization information
    let orgName = 'Connected Org';
    try {
      // First try to get org info from identity endpoint
      const identityResponse = await axios.get(
        `${instance_url}/services/oauth2/userinfo`,
        {
          headers: {
            'Authorization': `Bearer ${access_token}`
          }
        }
      );
      
      // Try to get organization name from query
      if (identityResponse.data.organization_id) {
        try {
          const orgQuery = `SELECT Name FROM Organization WHERE Id = '${identityResponse.data.organization_id}' LIMIT 1`;
          const encodedQuery = encodeURIComponent(orgQuery);
          const orgResponse = await axios.get(
            `${instance_url}/services/data/v58.0/query/?q=${encodedQuery}`,
            {
              headers: {
                'Authorization': `Bearer ${access_token}`
              }
            }
          );
          
          if (orgResponse.data.records && orgResponse.data.records.length > 0) {
            orgName = orgResponse.data.records[0].Name;
          } else {
            orgName = identityResponse.data.organization_id;
          }
        } catch (queryError) {
          // Fallback to organization_id
          orgName = identityResponse.data.organization_id || identityResponse.data.org_id || 'Connected Org';
        }
      } else {
        orgName = identityResponse.data.org_id || 'Connected Org';
      }
    } catch (identityError) {
      console.warn('Could not fetch org name:', identityError.message);
      // Use instance URL hostname as fallback
      try {
        const url = new URL(instance_url);
        orgName = url.hostname.replace('.my.salesforce.com', '').replace('.lightning.force.com', '');
      } catch (urlError) {
        orgName = 'Connected Org';
      }
    }

    res.json({
      accessToken: access_token,
      instanceUrl: instance_url,
      orgName: orgName
    });
  } catch (error) {
    // Handle specific OAuth errors with helpful messages
    let errorMessage = error.response?.data?.error_description || error.message || 'Failed to connect to Salesforce';
    let errorCode = error.response?.data?.error;
    
    // Log detailed error information
    if (error.response?.data) {
      console.error('❌ Connection error:', {
        error: errorCode,
        error_description: errorMessage
      });
    } else {
      console.error('❌ Connection error:', error.message);
    }
    
    // Handle redirect_uri_mismatch error
    if (errorCode === 'redirect_uri_mismatch' || errorMessage.includes("redirect_uri must match")) {
      errorMessage = `Redirect URI Mismatch: The redirect URI must be configured in your Connected App.

SOLUTION:
1. Go to Setup → App Manager → [Your Connected App] → Manage → Edit Policies
2. Scroll to "OAuth Settings" section
3. Make sure this EXACT callback URL is in the list:
   ${REDIRECT_URI}
4. Click "Save"
5. Try connecting again

NOTE: Make sure the callback URL matches exactly (including http://, localhost, port number, and /api/salesforce/callback)`;
    }
    // Handle JWT authorization errors - catch various error message formats
    else if (errorCode === 'invalid_grant' || 
        errorMessage.includes("user hasn't approved this consumer") || 
        errorMessage.includes("authentication failure") ||
        errorMessage.includes("invalid_grant")) {
      console.error('\n⚠️  JWT Authorization Required!\n');
      console.error('The Connected App needs to be authorized first.\n');
      console.error('💡 Solution: Configure the Connected App in App Manager and authorize it.\n');
      
      // Use the out-of-band redirect URI for manual authorization
      const authUrl = `${getLoginUrl()}/services/oauth2/authorize?response_type=code&client_id=${getClientId()}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=api%20refresh_token%20offline_access`;
      
      errorMessage = `JWT Authorization Required: The Connected App needs to be authorized first.

QUICK FIX:
1. Make sure your Connected App has this callback URL configured:
   ${REDIRECT_URI}
2. Click the authorization button below to approve the app
3. After authorization, try connecting again with JWT Bearer flow

ALTERNATIVE - Via Salesforce Setup:
1. Go to Setup → My Personal Information → Connected Apps OAuth Usage
2. Find your Connected App and click "Enable"
3. Try connecting again`;
    }
    
    res.status(500).json({
      error: errorMessage,
      errorCode: errorCode,
      authUrl: errorCode === 'invalid_grant' || 
               errorMessage.includes("user hasn't approved this consumer") || 
               errorMessage.includes("authentication failure") ||
               errorMessage.includes("invalid_grant")
        ? `${getLoginUrl()}/services/oauth2/authorize?response_type=code&client_id=${getClientId()}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=api%20refresh_token%20offline_access`
        : null
    });
  }
});

// Config Endpoint - Provides public configuration to frontend
app.get('/api/config', (req, res) => {
  res.json({
    clientId: getClientId(),
    redirectUri: REDIRECT_URI,
    loginUrl: getLoginUrl()
  });
});

// Config Update Endpoint - Accepts configuration from UI
app.post('/api/config', (req, res) => {
  const { clientId, clientSecret, loginUrl, username } = req.body;
  
  if (clientId) serverConfig.clientId = clientId;
  if (clientSecret) serverConfig.clientSecret = clientSecret;
  if (loginUrl) serverConfig.loginUrl = loginUrl;
  if (username) serverConfig.username = username;
  
  res.json({ success: true, message: 'Configuration updated' });
});

// OAuth Callback Endpoint - Exchanges authorization code for tokens
app.get('/api/salesforce/callback', async (req, res) => {
  const { code, error, error_description } = req.query;
  
  console.log('📥 OAuth Callback received:', { hasCode: !!code, error, error_description });
  
  if (error) {
    let troubleshooting = '';
    if (error_description && error_description.includes('code challenge')) {
      troubleshooting = `
        <div style="text-align: left; max-width: 600px; margin: 20px auto; padding: 20px; background: #FEF3C7; border-radius: 8px;">
          <h3 style="color: #92400E; margin-top: 0;">🔧 Solution:</h3>
          <p style="color: #78350F; margin-bottom: 15px;">Your Connected App requires PKCE (Proof Key for Code Exchange).</p>
          <p style="color: #78350F; margin-bottom: 15px;"><strong>Option 1 (Recommended):</strong> Disable PKCE requirement in Connected App settings:</p>
          <ol style="line-height: 1.8; color: #78350F;">
            <li>Go to Setup → App Manager → [Your Connected App] → Manage → Edit Policies</li>
            <li>Scroll to "OAuth Settings" section</li>
            <li>Uncheck "Require Proof Key for Code Exchange (PKCE) for Protocol" if it's checked</li>
            <li>Click "Save"</li>
            <li>Try authorizing again</li>
          </ol>
        </div>
      `;
    }
    
    return res.send(`
      <html>
        <head>
          <title>Authorization Failed</title>
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: Arial, sans-serif; padding: 40px; text-align: center; max-width: 800px; margin: 0 auto;">
          <h1 style="color: #EF4444;">❌ Authorization Failed</h1>
          <div style="background: #FEE2E2; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p style="margin: 0;"><strong>Error:</strong> ${error}</p>
            ${error_description ? `<p style="margin: 10px 0 0 0;"><strong>Description:</strong> ${error_description}</p>` : ''}
          </div>
          ${troubleshooting}
          <div style="margin-top: 30px;">
            <a href="/" style="display: inline-block; padding: 12px 24px; background: #3B82F6; color: white; text-decoration: none; border-radius: 6px; font-weight: 500;">← Return to App</a>
          </div>
        </body>
      </html>
    `);
  }
  
  // If we have a code, exchange it for tokens
  if (code) {
    try {
      // Exchange authorization code for access token
      const tokenParams = new URLSearchParams();
      tokenParams.append('grant_type', 'authorization_code');
      tokenParams.append('client_id', getClientId());
      tokenParams.append('client_secret', getClientSecret());
      tokenParams.append('redirect_uri', REDIRECT_URI);
      tokenParams.append('code', code);

      const tokenResponse = await axios.post(
        `${getLoginUrl()}/services/oauth2/token`,
        tokenParams.toString(),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        }
      );

      const { access_token, refresh_token, instance_url, id } = tokenResponse.data;

      // Get organization information
      let orgName = 'Connected Org';
      try {
        const identityResponse = await axios.get(
          `${instance_url}/services/oauth2/userinfo`,
          {
            headers: {
              'Authorization': `Bearer ${access_token}`
            }
          }
        );
        
        if (identityResponse.data.organization_id) {
          try {
            const orgQuery = `SELECT Name FROM Organization WHERE Id = '${identityResponse.data.organization_id}' LIMIT 1`;
            const encodedQuery = encodeURIComponent(orgQuery);
            const orgResponse = await axios.get(
              `${instance_url}/services/data/v58.0/query/?q=${encodedQuery}`,
              {
                headers: {
                  'Authorization': `Bearer ${access_token}`
                }
              }
            );
            
            if (orgResponse.data.records && orgResponse.data.records.length > 0) {
              orgName = orgResponse.data.records[0].Name;
            } else {
              orgName = identityResponse.data.organization_id;
            }
          } catch (queryError) {
            orgName = identityResponse.data.organization_id || identityResponse.data.org_id || 'Connected Org';
          }
        } else {
          orgName = identityResponse.data.org_id || 'Connected Org';
        }
      } catch (identityError) {
        console.warn('Could not fetch org name:', identityError.message);
        try {
          const url = new URL(instance_url);
          orgName = url.hostname.replace('.my.salesforce.com', '').replace('.lightning.force.com', '');
        } catch (urlError) {
          orgName = 'Connected Org';
        }
      }

      // Store tokens in session or return to frontend
      // For now, we'll pass tokens via URL params to the frontend
      // In production, you might want to use sessions or encrypt the tokens
      const tokenData = {
        accessToken: access_token,
        refreshToken: refresh_token,
        instanceUrl: instance_url,
        orgName: orgName
      };

      // Encode token data to pass to frontend
      const encodedData = encodeURIComponent(JSON.stringify(tokenData));

      res.send(`
        <html>
          <head>
            <title>Authorization Successful</title>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="font-family: Arial, sans-serif; padding: 40px; text-align: center; max-width: 600px; margin: 0 auto;">
            <h1 style="color: #10B981;">✓ Authorization Successful!</h1>
            <p style="font-size: 1.1em; margin: 20px 0;">Successfully connected to Salesforce!</p>
            <p style="color: #6B7280;">Organization: ${orgName}</p>
            <div style="margin-top: 30px;">
              <a href="/" style="display: inline-block; padding: 12px 24px; background: #3B82F6; color: white; text-decoration: none; border-radius: 6px; font-weight: 500;">← Return to App</a>
            </div>
            <script>
              // Store tokens in localStorage and notify parent window
              try {
                const tokenData = JSON.parse(decodeURIComponent('${encodedData}'));
                localStorage.setItem('sfConnection', JSON.stringify(tokenData));
                
                // Notify parent window if opened as popup
                if (window.opener) {
                  window.opener.postMessage({
                    type: 'SALESFORCE_AUTH_SUCCESS',
                    data: tokenData
                  }, '*');
                  setTimeout(() => {
                    window.close();
                  }, 1000);
                } else {
                  // If not popup, redirect after a moment
                  setTimeout(() => {
                    window.location.href = '/';
                  }, 2000);
                }
              } catch (e) {
                console.error('Error storing tokens:', e);
                if (window.opener) {
                  window.opener.postMessage({
                    type: 'SALESFORCE_AUTH_ERROR',
                    error: 'Failed to store connection data'
                  }, '*');
                }
              }
            </script>
          </body>
        </html>
      `);
    } catch (error) {
      console.error('Token exchange error:', error.response?.data || error.message);
      const errorMsg = error.response?.data?.error_description || error.message || 'Failed to exchange authorization code';
      
      res.send(`
        <html>
          <head>
            <title>Token Exchange Failed</title>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="font-family: Arial, sans-serif; padding: 40px; text-align: center; max-width: 600px; margin: 0 auto;">
            <h1 style="color: #EF4444;">❌ Token Exchange Failed</h1>
            <div style="background: #FEE2E2; padding: 15px; border-radius: 8px; margin: 20px 0;">
              <p style="margin: 0;"><strong>Error:</strong> ${errorMsg}</p>
            </div>
            <div style="margin-top: 30px;">
              <a href="/" style="display: inline-block; padding: 12px 24px; background: #3B82F6; color: white; text-decoration: none; border-radius: 6px; font-weight: 500;">← Return to App</a>
            </div>
            <script>
              if (window.opener) {
                window.opener.postMessage({
                  type: 'SALESFORCE_AUTH_ERROR',
                  error: errorMsg
                }, '*');
              }
            </script>
          </body>
        </html>
      `);
    }
  } else {
    res.send(`
      <html>
        <head><title>Authorization</title></head>
        <body style="font-family: Arial, sans-serif; padding: 40px; text-align: center;">
          <h1>Authorization</h1>
          <p>No authorization code received.</p>
          <p><a href="/">Return to App</a></p>
        </body>
      </html>
    `);
  }
});

// Token Refresh Endpoint (for Authorization Code Flow)
app.post('/api/salesforce/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({ error: 'Refresh token is required' });
    }

    // Exchange refresh token for new access token
    const params = new URLSearchParams();
    params.append('grant_type', 'refresh_token');
    params.append('client_id', getClientId());
    params.append('client_secret', getClientSecret());
    params.append('refresh_token', refreshToken);

    const tokenResponse = await axios.post(
      `${getLoginUrl()}/services/oauth2/token`,
      params.toString(),
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      }
    );

    const { access_token, instance_url, refresh_token: new_refresh_token } = tokenResponse.data;

    // Get organization information
    let orgName = 'Connected Org';
    try {
      const identityResponse = await axios.get(
        `${instance_url}/services/oauth2/userinfo`,
        {
          headers: {
            'Authorization': `Bearer ${access_token}`
          }
        }
      );
      
      if (identityResponse.data.organization_id) {
        try {
          const orgQuery = `SELECT Name FROM Organization WHERE Id = '${identityResponse.data.organization_id}' LIMIT 1`;
          const encodedQuery = encodeURIComponent(orgQuery);
          const orgResponse = await axios.get(
            `${instance_url}/services/data/v58.0/query/?q=${encodedQuery}`,
            {
              headers: {
                'Authorization': `Bearer ${access_token}`
              }
            }
          );
          
          if (orgResponse.data.records && orgResponse.data.records.length > 0) {
            orgName = orgResponse.data.records[0].Name;
          } else {
            orgName = identityResponse.data.organization_id;
          }
        } catch (queryError) {
          orgName = identityResponse.data.organization_id || identityResponse.data.org_id || 'Connected Org';
        }
      } else {
        orgName = identityResponse.data.org_id || 'Connected Org';
      }
    } catch (identityError) {
      console.warn('Could not fetch org name:', identityError.message);
      try {
        const url = new URL(instance_url);
        orgName = url.hostname.replace('.my.salesforce.com', '').replace('.lightning.force.com', '');
      } catch (urlError) {
        orgName = 'Connected Org';
      }
    }

    res.json({
      accessToken: access_token,
      instanceUrl: instance_url,
      orgName: orgName,
      refreshToken: new_refresh_token || refreshToken // Use new refresh token if provided, otherwise keep old one
    });
  } catch (error) {
    console.error('Token refresh error:', error.response?.data || error.message);
    
    let errorMessage = 'Failed to refresh token';
    if (error.response?.data) {
      if (error.response.data.error_description) {
        errorMessage = error.response.data.error_description;
      } else if (error.response.data.error) {
        errorMessage = error.response.data.error;
      }
    }

    res.status(error.response?.status || 500).json({
      error: errorMessage
    });
  }
});

// Salesforce Query Endpoint
app.post('/api/salesforce/query', async (req, res) => {
  try {
    const { query, accessToken, instanceUrl } = req.body;

    if (!query) {
      return res.status(400).json({ error: 'Query is required' });
    }

    if (!accessToken || !instanceUrl) {
      return res.status(400).json({ error: 'Access token and instance URL are required' });
    }

    // Execute SOQL query
    const encodedQuery = encodeURIComponent(query);
    const queryResponse = await axios.get(
      `${instanceUrl}/services/data/v58.0/query/?q=${encodedQuery}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    res.json({
      records: queryResponse.data.records,
      totalSize: queryResponse.data.totalSize,
      done: queryResponse.data.done
    });
  } catch (error) {
    console.error('Query error:', error.response?.data || error.message);
    
    let errorMessage = 'Failed to execute query';
    if (error.response?.data) {
      if (Array.isArray(error.response.data)) {
        errorMessage = error.response.data.map(e => e.message || e.errorCode).join(', ');
      } else if (error.response.data.error_description) {
        errorMessage = error.response.data.error_description;
      } else if (error.response.data.message) {
        errorMessage = error.response.data.message;
      }
    }

    res.status(error.response?.status || 500).json({
      error: errorMessage
    });
  }
});

// Setup Audit Trail Job - Schedule daily execution
// Initialize scheduler asynchronously (non-blocking)
(async () => {
  try {
    const { scheduleJob } = await import('./jobs/setupAuditTrailJob/index.js');
    // Schedule daily at 00:00 UTC
    scheduleJob('0 0 * * *');
    console.log('📅 Setup Audit Trail job scheduled (daily at 00:00 UTC)');
  } catch (error) {
    // Fail silently - job is optional and shouldn't break the app
    console.warn('⚠️  Could not schedule Setup Audit Trail job:', error.message);
  }
})();

/**
 * Helper function to execute rules after backup completion
 * Uses the shared utility function from the backup job
 * @param {Object} options - Options for rule execution
 * @param {number} options.days - Number of days to check (default: 7)
 * @returns {Promise<{success: boolean, results?: Object, errors?: Array}>}
 */
async function executeRulesAfterBackup(options = {}) {
  const { executeRulesAfterBackup: executeRules } = await import('./jobs/setupAuditTrailJob/rulesExecutor.js');
  return executeRules(options);
}

// Rules API - Check Permission Set Assignments from Audit Trail
app.post('/api/rules/check-permission-sets', async (req, res) => {
  try {
    const { accessToken, instanceUrl, days = 7 } = req.body;

    if (!accessToken || !instanceUrl) {
      return res.status(400).json({
        success: false,
        error: 'Access token and instance URL are required'
      });
    }

    // Use the shared rule function
    const { checkPermissionSetAssignments } = await import('./jobs/setupAuditTrailJob/rules/rule1PermissionSets.js');
    const result = await checkPermissionSetAssignments(accessToken, instanceUrl, days);

    if (result.success) {
      res.json(result);
    } else {
      res.status(500).json(result);
    }
  } catch (error) {
    console.error('Permission set check error:', error.response?.data || error.message);
    
    let errorMessage = 'Failed to check permission set assignments';
    let statusCode = error.response?.status || 500;
    
    if (error.response?.data) {
      if (Array.isArray(error.response.data)) {
        errorMessage = error.response.data.map(e => e.message || e.errorCode).join(', ');
      } else if (error.response.data.error_description) {
        errorMessage = error.response.data.error_description;
      } else if (error.response.data.message) {
        errorMessage = error.response.data.message;
      } else if (error.response.data[0]?.message) {
        errorMessage = error.response.data[0].message;
      } else if (error.response.data.error) {
        errorMessage = error.response.data.error;
      }
    }

    // Handle specific authentication errors
    if (errorMessage.includes('INVALID_JWT_FORMAT') || 
        errorMessage.includes('INVALID_SESSION_ID') ||
        errorMessage.includes('Session expired') ||
        statusCode === 401) {
      errorMessage = 'Authentication failed. Please reconnect to Salesforce in the Configuration tab.';
    }

    res.status(statusCode).json({
      success: false,
      error: errorMessage
    });
  }
});

// Rules API - Check User Profile Changes from Audit Trail
app.post('/api/rules/check-profile-changes', async (req, res) => {
  try {
    const { accessToken, instanceUrl, days = 7 } = req.body;

    if (!accessToken || !instanceUrl) {
      return res.status(400).json({
        success: false,
        error: 'Access token and instance URL are required'
      });
    }

    // Query SetupAuditTrail for user profile change events
    // Note: Display field cannot be filtered in WHERE clause, so we filter in memory
    const query = `SELECT Id, Action, Section, Display, CreatedDate, CreatedById, CreatedBy.Name, DelegateUser
                   FROM SetupAuditTrail 
                   WHERE CreatedDate = LAST_N_DAYS:${days}
                   ORDER BY CreatedDate DESC
                   LIMIT 500`;

    const encodedQuery = encodeURIComponent(query);
    const queryResponse = await axios.get(
      `${instanceUrl}/services/data/v58.0/query/?q=${encodedQuery}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    let allRecords = queryResponse.data.records || [];
    
    // Handle pagination
    let nextRecordsUrl = queryResponse.data.nextRecordsUrl;
    while (nextRecordsUrl && allRecords.length < 500) {
      const nextResponse = await axios.get(
        `${instanceUrl}${nextRecordsUrl}`,
        {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          }
        }
      );
      allRecords = allRecords.concat(nextResponse.data.records || []);
      nextRecordsUrl = nextResponse.data.nextRecordsUrl;
    }

    // Debug: Log total records retrieved
    console.log(`[Rule 2] Retrieved ${allRecords.length} records from SetupAuditTrail`);

    // Filter for user profile change related actions
    // Look for profile changes in Display, Action, or Section fields
    const profileChangeEvents = allRecords.filter(record => {
      const display = (record.Display || '').toLowerCase();
      const action = (record.Action || '').toLowerCase();
      const section = (record.Section || '').toLowerCase();
      
      // Check if this is profile related
      const hasProfile = 
        display.includes('profile') ||
        action.includes('profile') ||
        section.includes('profile') ||
        section === 'users'; // Profile changes are often in Users section
      
      // Check if this is a change/update action
      const isChange = 
        display.includes('change') ||
        display.includes('changed') ||
        display.includes('update') ||
        display.includes('updated') ||
        display.includes('modify') ||
        display.includes('modified') ||
        action.includes('change') ||
        action.includes('update') ||
        action.includes('modify') ||
        action === 'changed' ||
        action === 'updated' ||
        action === 'modified';
      
      // Check for common profile change patterns in Display field
      // Examples: "Profile changed from X to Y" or "User profile updated"
      const hasChangePattern = 
        /profile.*change/i.test(display) ||
        /change.*profile/i.test(display) ||
        /profile.*update/i.test(display) ||
        /update.*profile/i.test(display) ||
        /profile.*from.*to/i.test(display);
      
      // Return true if it's profile related AND (is change OR has change pattern)
      const isMatch = hasProfile && (isChange || hasChangePattern);
      
      // Debug: Log records that match profile but might not match change
      if (hasProfile && !isMatch) {
        console.log(`[Rule 2 Debug] Profile record not matched:`, {
          action: record.Action,
          section: record.Section,
          display: record.Display?.substring(0, 100)
        });
      }
      
      return isMatch;
    });

    // Debug: Log filtered results
    console.log(`[Rule 2] Filtered to ${profileChangeEvents.length} profile change events`);

    // Parse Display field to extract user and profile info
    // Handle various Display field formats:
    // - "Profile changed from 'X' to 'Y' for User: Z"
    // - "User Z profile updated from X to Y"
    // - "Profile 'X' changed to 'Y' for User Z"
    const changes = profileChangeEvents.map(event => {
      const display = event.Display || '';
      
      // Try multiple patterns to extract user name
      let userMatch = display.match(/User[:\s]+([^,\.\n]+)/i) ||
                     display.match(/for\s+User[:\s]+([^,\.\n]+)/i) ||
                     display.match(/User\s+([^,\.\n]+)\s+(?:profile|was)/i);
      
      // Try multiple patterns to extract old and new profile
      let oldProfileMatch = display.match(/from\s+['"]?([^'",\.\n]+)['"]?\s+to/i) ||
                           display.match(/Profile\s+['"]?([^'",\.\n]+)['"]?\s+changed/i) ||
                           display.match(/Profile\s+['"]?([^'",\.\n]+)['"]?\s+to/i);
      
      let newProfileMatch = display.match(/to\s+['"]?([^'",\.\n]+)['"]?(?:\s+for|\s+User|$)/i) ||
                           display.match(/changed\s+to\s+['"]?([^'",\.\n]+)['"]?/i) ||
                           display.match(/updated\s+to\s+['"]?([^'",\.\n]+)['"]?/i);
      
      // Extract user name, fallback to DelegateUser if available
      let userName = 'Unknown';
      if (userMatch && userMatch[1]) {
        userName = userMatch[1].trim();
      } else if (event.DelegateUser) {
        userName = event.DelegateUser;
      }
      
      // Extract old and new profile names
      let oldProfile = null;
      let newProfile = null;
      if (oldProfileMatch && oldProfileMatch[1]) {
        oldProfile = oldProfileMatch[1].trim();
      }
      if (newProfileMatch && newProfileMatch[1]) {
        newProfile = newProfileMatch[1].trim();
      }
      
      // Debug: Log parsing issues
      if (userName === 'Unknown' || (!oldProfile && !newProfile)) {
        console.log(`[Rule 2 Debug] Parsing issue for record:`, {
          display: display.substring(0, 150),
          extractedUser: userName,
          extractedOldProfile: oldProfile,
          extractedNewProfile: newProfile
        });
      }
      
      return {
        id: event.Id,
        action: event.Action,
        section: event.Section,
        display: display,
        createdDate: event.CreatedDate,
        createdBy: event.CreatedBy?.Name || 'Unknown',
        createdById: event.CreatedById,
        userName: userName,
        oldProfile: oldProfile,
        newProfile: newProfile
      };
    });

    // Group by user
    const changesByUser = {};
    changes.forEach(change => {
      const userName = change.userName;
      if (!changesByUser[userName]) {
        changesByUser[userName] = {
          user: {
            Name: userName,
            Username: userName
          },
          changes: []
        };
      }
      changesByUser[userName].changes.push({
        oldProfile: change.oldProfile,
        newProfile: change.newProfile,
        display: change.display,
        createdDate: change.createdDate,
        createdBy: change.createdBy,
        action: change.action,
        section: change.section
      });
    });

    // Calculate statistics for debugging
    const totalRecordsRetrieved = allRecords.length;
    const profileRelatedRecords = allRecords.filter(record => {
      const display = (record.Display || '').toLowerCase();
      const action = (record.Action || '').toLowerCase();
      const section = (record.Section || '').toLowerCase();
      return display.includes('profile') ||
             action.includes('profile') ||
             section.includes('profile') ||
             section === 'users';
    }).length;

    res.json({
      success: true,
      totalChanges: changes.length,
      uniqueUsers: Object.keys(changesByUser).length,
      daysChecked: days,
      changes: changes,
      changesByUser: Object.values(changesByUser),
      debug: {
        totalRecordsRetrieved: totalRecordsRetrieved,
        profileRelatedRecords: profileRelatedRecords,
        filteredChanges: profileChangeEvents.length
      }
    });
  } catch (error) {
    console.error('Profile change check error:', error.response?.data || error.message);
    
    let errorMessage = 'Failed to check profile changes';
    let statusCode = error.response?.status || 500;
    
    if (error.response?.data) {
      if (Array.isArray(error.response.data)) {
        errorMessage = error.response.data.map(e => e.message || e.errorCode).join(', ');
      } else if (error.response.data.error_description) {
        errorMessage = error.response.data.error_description;
      } else if (error.response.data.message) {
        errorMessage = error.response.data.message;
      } else if (error.response.data[0]?.message) {
        errorMessage = error.response.data[0].message;
      } else if (error.response.data.error) {
        errorMessage = error.response.data.error;
      }
    }

    // Handle specific authentication errors
    if (errorMessage.includes('INVALID_JWT_FORMAT') || 
        errorMessage.includes('INVALID_SESSION_ID') ||
        errorMessage.includes('Session expired') ||
        statusCode === 401) {
      errorMessage = 'Authentication failed. Please reconnect to Salesforce in the Configuration tab.';
    }

    res.status(statusCode).json({
      success: false,
      error: errorMessage
    });
  }
});

// Setup Audit Trail API Endpoint - Read-only access to stored audit trail data
app.get('/api/setup-audit', async (req, res) => {
  try {
    const { queryRecords } = await import('./jobs/setupAuditTrailJob/repository.js');
    
    // Extract query parameters
    const filters = {
      dateFrom: req.query.dateFrom || null,
      dateTo: req.query.dateTo || null,
      action: req.query.action || null,
      section: req.query.section || null,
      createdBy: req.query.createdBy || null,
      keyword: req.query.keyword || null
    };

    // Remove null/undefined filters
    Object.keys(filters).forEach(key => {
      if (filters[key] === null || filters[key] === undefined || filters[key] === '') {
        delete filters[key];
      }
    });

    // Query records from database
    const records = await queryRecords(filters);

    // Return JSON response (no tokens/secrets)
    res.json({
      success: true,
      count: records.length,
      records: records
    });
  } catch (error) {
    console.error('Setup Audit Trail API error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to query setup audit trail'
    });
  }
});

// Trigger manual backup
app.post('/api/backups/trigger', async (req, res) => {
  try {
    const { date } = req.body; // Optional date in YYYY-MM-DD format
    
    // Validate date format if provided
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid date format. Use YYYY-MM-DD'
      });
    }
    
    const dateLabel = date || 'last 1 day';
    console.log(`[Manual Backup] Manual backup triggered via API for ${dateLabel}`);
    const { runJob } = await import('./jobs/setupAuditTrailJob/index.js');
    
    // Run the job (not a dry run) with optional date
    // Note: Rules are automatically executed by runJob after successful backup
    const result = await runJob(false, date);
    
    if (result.success) {
      console.log('[Manual Backup] Backup completed, returning response with rules data:', {
        rulesExecuted: result.rulesExecuted,
        hasRulesResults: !!result.rulesResults,
        hasRulesErrors: !!result.rulesErrors,
        rule1Result: result.rulesResults?.rule1
      });
      
      res.json({
        success: true,
        message: `Backup completed successfully for ${dateLabel}`,
        recordCount: result.recordCount,
        insertedCount: result.insertedCount,
        csvPath: result.csvPath,
        date: date || new Date().toISOString().split('T')[0],
        rulesExecuted: result.rulesExecuted || false,
        rulesResults: result.rulesResults,
        rulesErrors: result.rulesErrors
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error || 'Backup failed'
      });
    }
  } catch (error) {
    console.error('Manual backup error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to trigger backup'
    });
  }
});

// Get backup job status
app.get('/api/backups/status', async (req, res) => {
  try {
    const exportsDir = path.join(__dirname, 'exports/setup-audit');
    
    // Check if directory exists and get most recent backup
    let lastBackupDate = null;
    let lastBackupTime = null;
    
    if (fs.existsSync(exportsDir)) {
      const files = fs.readdirSync(exportsDir);
      const backups = files
        .filter(file => file.startsWith('setup_audit_trail_') && file.endsWith('.csv'))
        .map(file => {
          const dateMatch = file.match(/setup_audit_trail_(\d{4}-\d{2}-\d{2})\.csv/);
          if (dateMatch) {
            return dateMatch[1];
          }
          return null;
        })
        .filter(date => date !== null)
        .sort((a, b) => new Date(b) - new Date(a)); // Sort by date, newest first
      
      if (backups.length > 0) {
        lastBackupDate = backups[0];
        const filePath = path.join(exportsDir, `setup_audit_trail_${lastBackupDate}.csv`);
        if (fs.existsSync(filePath)) {
          const stats = fs.statSync(filePath);
          lastBackupTime = stats.mtime;
        }
      }
    }

    // Calculate next scheduled backup time (daily at 00:00 UTC)
    const now = new Date();
    const nowUTC = new Date(now.toISOString());
    const nextBackup = new Date(nowUTC);
    nextBackup.setUTCHours(0, 0, 0, 0);
    
    // If today's backup time has passed, schedule for tomorrow
    if (nextBackup <= nowUTC) {
      nextBackup.setUTCDate(nextBackup.getUTCDate() + 1);
    }

    // Check if job is scheduled (assume it is if server is running and job module exists)
    let isScheduled = false;
    try {
      // Try to import the job module to verify it exists
      await import('./jobs/setupAuditTrailJob/index.js');
      isScheduled = true; // If we can import it, assume it's scheduled (set at server startup)
    } catch (error) {
      isScheduled = false;
    }

    res.json({
      success: true,
      status: {
        isScheduled: isScheduled,
        schedule: 'Daily at 00:00 UTC',
        cronExpression: '0 0 * * *',
        lastBackupDate: lastBackupDate,
        lastBackupTime: lastBackupTime ? lastBackupTime.toISOString() : null,
        nextBackupTime: nextBackup.toISOString(),
        nextBackupDate: nextBackup.toISOString().split('T')[0]
      }
    });
  } catch (error) {
    console.error('Backup status error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to get backup status'
    });
  }
});

// List available backup files organized by day
app.get('/api/backups/list', async (req, res) => {
  try {
    const exportsDir = path.join(__dirname, 'exports/setup-audit');
    
    // Check if directory exists
    if (!fs.existsSync(exportsDir)) {
      return res.json({
        success: true,
        backups: []
      });
    }

    // Read all files in the directory
    const files = fs.readdirSync(exportsDir);
    
    // Filter CSV files and extract dates
    const backups = files
      .filter(file => file.startsWith('setup_audit_trail_') && file.endsWith('.csv'))
      .map(file => {
        // Extract date from filename: setup_audit_trail_YYYY-MM-DD.csv
        const dateMatch = file.match(/setup_audit_trail_(\d{4}-\d{2}-\d{2})\.csv/);
        if (dateMatch) {
          const dateStr = dateMatch[1];
          const filePath = path.join(exportsDir, file);
          const stats = fs.statSync(filePath);
          
          return {
            date: dateStr,
            filename: file,
            size: stats.size,
            sizeFormatted: formatFileSize(stats.size),
            created: stats.birthtime,
            modified: stats.mtime
          };
        }
        return null;
      })
      .filter(backup => backup !== null)
      .sort((a, b) => new Date(b.date) - new Date(a.date)); // Sort by date, newest first

    res.json({
      success: true,
      backups: backups
    });
  } catch (error) {
    console.error('List backups error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to list backups'
    });
  }
});

// View backup data (read CSV and return as JSON)
app.get('/api/backups/view/:date', async (req, res) => {
  try {
    const date = req.params.date;
    const limit = parseInt(req.query.limit) || 1000; // Default limit
    const offset = parseInt(req.query.offset) || 0;
    
    // Validate date format (YYYY-MM-DD)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid date format. Use YYYY-MM-DD'
      });
    }

    const filename = `setup_audit_trail_${date}.csv`;
    const filePath = path.join(__dirname, 'exports/setup-audit', filename);

    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        error: `Backup file for ${date} not found`
      });
    }

    // Read and parse CSV file
    const csvContent = fs.readFileSync(filePath, 'utf8');
    const lines = csvContent.split('\n').filter(line => line.trim());
    
    if (lines.length === 0) {
      return res.json({
        success: true,
        date: date,
        totalRecords: 0,
        records: [],
        limit: limit,
        offset: offset
      });
    }

    // Parse headers
    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    
    // Parse data rows
    const allRecords = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      
      // Simple CSV parsing (handles quoted values)
      const values = [];
      let currentValue = '';
      let inQuotes = false;
      
      for (let j = 0; j < line.length; j++) {
        const char = line[j];
        if (char === '"') {
          if (inQuotes && line[j + 1] === '"') {
            // Escaped quote
            currentValue += '"';
            j++;
          } else {
            // Toggle quote state
            inQuotes = !inQuotes;
          }
        } else if (char === ',' && !inQuotes) {
          values.push(currentValue.trim());
          currentValue = '';
        } else {
          currentValue += char;
        }
      }
      values.push(currentValue.trim()); // Add last value
      
      // Create record object
      const record = {};
      headers.forEach((header, index) => {
        record[header] = values[index] || '';
      });
      allRecords.push(record);
    }

    // Apply pagination
    const paginatedRecords = allRecords.slice(offset, offset + limit);

    res.json({
      success: true,
      date: date,
      totalRecords: allRecords.length,
      records: paginatedRecords,
      limit: limit,
      offset: offset,
      hasMore: offset + limit < allRecords.length
    });
  } catch (error) {
    console.error('View backup error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to read backup file'
    });
  }
});

// Download a specific backup file
app.get('/api/backups/download/:date', (req, res) => {
  try {
    const date = req.params.date;
    
    // Validate date format (YYYY-MM-DD)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid date format. Use YYYY-MM-DD'
      });
    }

    const filename = `setup_audit_trail_${date}.csv`;
    const filePath = path.join(__dirname, 'exports/setup-audit', filename);

    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        error: `Backup file for ${date} not found`
      });
    }

    // Send file
    res.download(filePath, filename, (err) => {
      if (err) {
        console.error('Download error:', err);
        if (!res.headersSent) {
          res.status(500).json({
            success: false,
            error: 'Failed to download file'
          });
        }
      }
    });
  } catch (error) {
    console.error('Download backup error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to download backup'
    });
  }
});

// Helper function to format file size
function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

// Static file serving and root route - Must be AFTER all API routes
app.use(express.static(__dirname));

// Serve index.html for root route
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Kavas Server running on http://localhost:${PORT}`);
  console.log(`📊 Salesforce Query Tool ready`);
});
