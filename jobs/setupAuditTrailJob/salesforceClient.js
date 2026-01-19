import axios from 'axios';
import { getJwtAccessToken } from './utils/jwtHelper.js';

/**
 * Salesforce REST API client for the Setup Audit Trail job
 * Handles authentication and API calls
 */
export class SalesforceClient {
  constructor(accessToken, instanceUrl) {
    this.accessToken = accessToken;
    this.instanceUrl = instanceUrl;
  }

  /**
   * Creates a new Salesforce client with JWT authentication
   * @returns {Promise<SalesforceClient>}
   */
  static async create() {
    const { accessToken, instanceUrl } = await getJwtAccessToken();
    return new SalesforceClient(accessToken, instanceUrl);
  }

  /**
   * Executes a SOQL query against Salesforce REST API
   * @param {string} query - SOQL query string
   * @returns {Promise<{records: Array, done: boolean, nextRecordsUrl?: string}>}
   */
  async query(query) {
    const encodedQuery = encodeURIComponent(query);
    const response = await axios.get(
      `${this.instanceUrl}/services/data/v58.0/query/?q=${encodedQuery}`,
      {
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return {
      records: response.data.records || [],
      done: response.data.done,
      nextRecordsUrl: response.data.nextRecordsUrl
    };
  }

  /**
   * Fetches next page of results using nextRecordsUrl
   * @param {string} nextRecordsUrl - URL from previous query response
   * @returns {Promise<{records: Array, done: boolean, nextRecordsUrl?: string}>}
   */
  async queryNext(nextRecordsUrl) {
    const response = await axios.get(
      `${this.instanceUrl}${nextRecordsUrl}`,
      {
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return {
      records: response.data.records || [],
      done: response.data.done,
      nextRecordsUrl: response.data.nextRecordsUrl
    };
  }
}
