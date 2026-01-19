/**
 * JSDoc type definitions for SetupAuditTrail job
 * This file provides type documentation only (no actual TypeScript)
 */

/**
 * @typedef {Object} SetupAuditTrailRecord
 * @property {string} Id - Salesforce record ID
 * @property {string} Action - Action performed
 * @property {string} Section - Section where action occurred
 * @property {string} Display - Display text
 * @property {string} CreatedDate - ISO date string
 * @property {string} CreatedById - User ID who created the record
 * @property {Object} CreatedBy - CreatedBy relationship object
 * @property {string} CreatedBy.Name - Name of user who created the record
 * @property {string} [DelegateUser] - Delegate user if applicable
 */

/**
 * @typedef {Object} JobResult
 * @property {boolean} success - Whether the job succeeded
 * @property {number} [recordCount] - Number of records processed
 * @property {number} [insertedCount] - Number of records inserted/updated
 * @property {string} [csvPath] - Path to generated CSV file
 * @property {string} [error] - Error message if job failed
 */

/**
 * @typedef {Object} QueryFilters
 * @property {string} [dateFrom] - Start date (ISO string or YYYY-MM-DD)
 * @property {string} [dateTo] - End date (ISO string or YYYY-MM-DD)
 * @property {string} [action] - Exact match on action field
 * @property {string} [section] - Exact match on section field
 * @property {string} [createdBy] - ILIKE match on created_by_name
 * @property {string} [keyword] - ILIKE match on display field
 */
