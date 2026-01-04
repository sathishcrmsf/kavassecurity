# Authorization Code Flow Implementation

## Overview

This application now uses **OAuth 2.0 Authorization Code Flow** to connect to Salesforce instead of JWT Bearer flow. This is the standard OAuth flow for web applications and provides better security and user control.

## How Authorization Code Flow Works

### Step-by-Step Flow:

1. **User Initiates Authorization** (`handleAuthorize()` in `app.js`)
   - User clicks "Authorize Connected Apps" button
   - Opens Salesforce login/authorization page in a popup window
   - User logs in and approves the Connected App

2. **Salesforce Redirects with Code** (`/api/salesforce/callback` in `server.js`)
   - After approval, Salesforce redirects to: `http://localhost:3000/api/salesforce/callback?code=AUTHORIZATION_CODE`
   - The callback endpoint receives the authorization code

3. **Exchange Code for Tokens** (`/api/salesforce/callback` in `server.js`)
   - Server exchanges the authorization code for:
     - **Access Token** - Used to make API calls
     - **Refresh Token** - Used to get new access tokens when they expire
     - **Instance URL** - Your Salesforce org URL
   - Tokens are stored in browser's localStorage

4. **Connection Established** (`handleConnect()` in `app.js`)
   - When user clicks "Connect", the app uses stored tokens
   - If token expired, it automatically refreshes using refresh token
   - Connection is verified and UI updates

## Key Components

### Frontend (`app.js`)

1. **`handleAuthorize()`** (lines 67-94)
   - Opens Salesforce authorization URL in popup
   - URL format: `https://test.salesforce.com/services/oauth2/authorize?response_type=code&client_id=...&redirect_uri=...&scope=api refresh_token offline_access`

2. **Message Listener** (lines 26-50)
   - Listens for `postMessage` from callback window
   - Receives tokens and stores them in localStorage
   - Updates UI when authorization succeeds

3. **`handleConnect()`** (lines 97-156)
   - Uses stored tokens from authorization code flow
   - Verifies token validity
   - Automatically refreshes expired tokens
   - No longer uses JWT Bearer flow

4. **`refreshAccessToken()`** (lines 158-175)
   - Refreshes expired access tokens using refresh token
   - Called automatically when token expires

### Backend (`server.js`)

1. **`/api/salesforce/callback`** (lines 194-283)
   - Receives authorization code from Salesforce
   - Exchanges code for tokens using:
     ```javascript
     grant_type: 'authorization_code'
     client_id: CLIENT_ID
     client_secret: CLIENT_SECRET
     redirect_uri: REDIRECT_URI
     code: authorization_code
     ```
   - Returns tokens to frontend via HTML page with JavaScript
   - Stores tokens in localStorage via postMessage

2. **`/api/salesforce/refresh`** (lines 285-360)
   - New endpoint for refreshing expired tokens
   - Uses refresh token to get new access token
   - Returns new tokens and org info

## Configuration Required

### 1. Connected App Setup in Salesforce

1. Go to **Setup → App Manager → [Your Connected App] → Manage → Edit Policies**
2. **OAuth Settings:**
   - Enable OAuth Settings
   - Callback URL: `http://localhost:3000/api/salesforce/callback` (must match exactly)
   - Selected OAuth Scopes:
     - `Access and manage your data (api)`
     - `Perform requests on your behalf at any time (refresh_token, offline_access)`
   - **Important:** Uncheck "Require Proof Key for Code Exchange (PKCE)" if you want to use standard flow

### 2. Client Secret

**⚠️ IMPORTANT:** You need to set the `CLIENT_SECRET` in `server.js` (line 13):

```javascript
const CLIENT_SECRET = "YOUR_CONNECTED_APP_CLIENT_SECRET";
```

To get your Client Secret:
1. Go to **Setup → App Manager → [Your Connected App] → Manage → Edit Policies**
2. Click **"Manage Consumer Details"**
3. Copy the **Consumer Secret** (this is your CLIENT_SECRET)

### 3. Redirect URI

The redirect URI must match exactly in:
- `server.js` line 18: `const REDIRECT_URI = 'http://localhost:3000/api/salesforce/callback'`
- Connected App OAuth Settings in Salesforce
- Authorization URL in `app.js` line 72

## Differences from JWT Flow

| Feature | JWT Bearer Flow | Authorization Code Flow |
|---------|----------------|------------------------|
| **User Interaction** | None (automatic) | User must approve app |
| **Token Storage** | Server-side | Browser localStorage |
| **Token Refresh** | Not needed (short-lived) | Uses refresh token |
| **Security** | Requires private key | Standard OAuth 2.0 |
| **User Control** | No user approval | User can revoke access |
| **Use Case** | Server-to-server | User-facing web apps |

## Security Considerations

1. **Client Secret**: Keep it secure. In production, use environment variables:
   ```javascript
   const CLIENT_SECRET = process.env.SF_CLIENT_SECRET;
   ```

2. **Token Storage**: Tokens are stored in localStorage (browser). For production:
   - Consider using httpOnly cookies
   - Implement token encryption
   - Add token expiration checks

3. **HTTPS**: In production, always use HTTPS for:
   - Callback URL
   - Token exchange
   - API calls

## Testing the Flow

1. **Start the server:**
   ```bash
   npm start
   ```

2. **Open the app:**
   - Navigate to `http://localhost:3000`

3. **Authorize:**
   - Click "Authorize Connected Apps"
   - Login to Salesforce
   - Approve the Connected App
   - Window will close automatically

4. **Connect:**
   - Click "Connect to Salesforce"
   - Should connect using stored tokens

5. **Use the app:**
   - Execute SOQL queries
   - Tokens will auto-refresh if expired

## Troubleshooting

### "Invalid client secret"
- Make sure `CLIENT_SECRET` is set correctly in `server.js`
- Verify the Consumer Secret in Salesforce Connected App

### "Redirect URI mismatch"
- Ensure callback URL matches exactly in:
  - `server.js` REDIRECT_URI constant
  - Connected App OAuth Settings
  - Authorization URL

### "Token expired"
- The app should auto-refresh using refresh token
- If refresh fails, user needs to re-authorize

### "Popup blocked"
- Allow popups for localhost:3000
- Or manually open the authorization URL

## Code Flow Diagram

```
User clicks "Authorize"
    ↓
Opens Salesforce login page (popup)
    ↓
User logs in and approves
    ↓
Salesforce redirects to /api/salesforce/callback?code=XXX
    ↓
Server exchanges code for tokens
    ↓
Tokens sent to frontend via postMessage
    ↓
Frontend stores tokens in localStorage
    ↓
User clicks "Connect"
    ↓
App uses stored tokens (or refreshes if expired)
    ↓
Connection established!
```

