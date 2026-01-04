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
      iss: CLIENT_ID,
      sub: USERNAME,
      aud: SF_LOGIN_URL,
      exp: Math.floor(Date.now() / 1000) + 300 // 5 minutes
    };

    // Sign JWT
    const token = jwt.sign(payload, privateKey, { algorithm: 'RS256' });

    // Request access token
    const params = new URLSearchParams();
    params.append('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
    params.append('assertion', token);

    const tokenResponse = await axios.post(
      `${SF_LOGIN_URL}/services/oauth2/token`,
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
      const authUrl = `${SF_LOGIN_URL}/services/oauth2/authorize?response_type=code&client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=api%20refresh_token%20offline_access`;
      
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
        ? `${SF_LOGIN_URL}/services/oauth2/authorize?response_type=code&client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=api%20refresh_token%20offline_access`
        : null
    });
  }
});

// Config Endpoint - Provides public configuration to frontend
app.get('/api/config', (req, res) => {
  res.json({
    clientId: CLIENT_ID,
    redirectUri: REDIRECT_URI,
    loginUrl: SF_LOGIN_URL
  });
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
      tokenParams.append('client_id', CLIENT_ID);
      tokenParams.append('client_secret', CLIENT_SECRET);
      tokenParams.append('redirect_uri', REDIRECT_URI);
      tokenParams.append('code', code);

      const tokenResponse = await axios.post(
        `${SF_LOGIN_URL}/services/oauth2/token`,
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
    params.append('client_id', CLIENT_ID);
    params.append('client_secret', CLIENT_SECRET);
    params.append('refresh_token', refreshToken);

    const tokenResponse = await axios.post(
      `${SF_LOGIN_URL}/services/oauth2/token`,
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
