// index.js
import fs from "fs";
import axios from "axios";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";

dotenv.config();

// Load private key (matches the uploaded .crt certificate)
const privateKey = fs.readFileSync("./server.key", "utf8");

// JWT payload
const payload = {
  iss: process.env.SF_CLIENT_ID,      // Connected App Consumer Key
  sub: process.env.SF_USERNAME,       // Salesforce username
  aud: process.env.SF_LOGIN_URL,      // https://login.salesforce.com or https://test.salesforce.com
  exp: Math.floor(Date.now() / 1000) + 300 // 5 minutes expiration
};

// Sign JWT
const token = jwt.sign(payload, privateKey, { algorithm: "RS256" });

async function getAccessToken() {
  try {
    const res = await axios.post(
      `${process.env.SF_LOGIN_URL}/services/oauth2/token`,
      new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: token
      }).toString(),
      {
        headers: { "Content-Type": "application/x-www-form-urlencoded" }
      }
    );

    console.log("Access Token:", res.data.access_token);
  } catch (err) {
    console.error(err.response?.data || err.message);
  }
}

console.log("Requesting token from:", `${process.env.SF_LOGIN_URL}/services/oauth2/token`);
getAccessToken();
