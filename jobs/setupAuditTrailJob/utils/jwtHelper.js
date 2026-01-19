import fs from 'fs';
import jwt from 'jsonwebtoken';
import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

/**
 * Gets a JWT-based access token from Salesforce
 * Uses the same logic as the existing /api/salesforce/connect endpoint
 * but extracted as a reusable utility function
 * 
 * @returns {Promise<{accessToken: string, instanceUrl: string, orgId: string}>}
 */
export async function getJwtAccessToken() {
  const CLIENT_ID = process.env.SF_CLIENT_ID || "";
  const SF_LOGIN_URL = process.env.SF_LOGIN_URL || "https://login.salesforce.com";
  const USERNAME = process.env.SF_USERNAME || "";
  const PRIVATE_KEY_PATH = process.env.PRIVATE_KEY_PATH || "./server.key";

  if (!CLIENT_ID || !USERNAME || !SF_LOGIN_URL) {
    throw new Error('Missing required environment variables: SF_CLIENT_ID, SF_USERNAME, or SF_LOGIN_URL');
  }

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

  // Get organization ID from identity endpoint
  let orgId = null;
  try {
    const identityResponse = await axios.get(
      `${instance_url}/services/oauth2/userinfo`,
      {
        headers: {
          'Authorization': `Bearer ${access_token}`
        }
      }
    );
    
    orgId = identityResponse.data.organization_id || identityResponse.data.org_id || null;
  } catch (identityError) {
    console.warn('Could not fetch org ID:', identityError.message);
    // Continue without orgId - it's not critical for the job
  }

  return {
    accessToken: access_token,
    instanceUrl: instance_url,
    orgId: orgId
  };
}
