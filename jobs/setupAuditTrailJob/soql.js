import { SalesforceClient } from './salesforceClient.js';

/**
 * SOQL query builder and executor for SetupAuditTrail
 */
export class SetupAuditTrailQuery {
  /**
   * Builds the SOQL query for SetupAuditTrail
   * @param {string|null} date - Date in YYYY-MM-DD format. If provided, queries for that specific date. If null, queries last 1 day.
   * @returns {string} SOQL query string
   */
  static buildQuery(date = null) {
    let whereClause = 'WHERE CreatedDate = LAST_N_DAYS:1';
    
    if (date) {
      // Parse date and create date range for the specific day
      const dateObj = new Date(date + 'T00:00:00Z');
      const nextDay = new Date(dateObj);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      
      // Format dates for SOQL (YYYY-MM-DDTHH:mm:ssZ)
      const startDate = dateObj.toISOString().replace(/\.\d{3}Z$/, 'Z');
      const endDate = nextDay.toISOString().replace(/\.\d{3}Z$/, 'Z');
      
      whereClause = `WHERE CreatedDate >= ${startDate} AND CreatedDate < ${endDate}`;
    }
    
    return `SELECT Id, Action, Section, Display, CreatedDate, CreatedById, CreatedBy.Name, DelegateUser
FROM SetupAuditTrail
${whereClause}
ORDER BY CreatedDate DESC`;
  }

  /**
   * Executes the SetupAuditTrail query with pagination support
   * Fetches all records across all pages
   * @param {SalesforceClient} client - Authenticated Salesforce client
   * @param {string|null} date - Date in YYYY-MM-DD format. If provided, queries for that specific date.
   * @returns {Promise<Array>} Array of all records from all pages
   */
  static async execute(client, date = null) {
    const query = this.buildQuery(date);
    const allRecords = [];
    let result = await client.query(query);

    // Add first page of results
    allRecords.push(...result.records);

    // Handle pagination - loop until all records are fetched
    while (!result.done && result.nextRecordsUrl) {
      result = await client.queryNext(result.nextRecordsUrl);
      allRecords.push(...result.records);
    }

    return allRecords;
  }
}
