import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Exports SetupAuditTrail records to CSV file
 * Can export directly from Salesforce records or from database
 * @param {Array} records - Array of Salesforce SetupAuditTrail records (optional, if not provided, queries from DB)
 * @param {string} date - Date in YYYY-MM-DD format (defaults to today)
 * @returns {Promise<string>} Path to the generated CSV file
 */
export async function exportToCsv(records = null, date = null) {
  // Use today's date if not specified
  const exportDate = date || new Date().toISOString().split('T')[0];
  
  let recordsToExport = records;
  
  // If records not provided, try to query from database
  if (!recordsToExport) {
    try {
      const { queryRecords } = await import('./repository.js');
      const filters = {
        dateFrom: exportDate,
        dateTo: exportDate
      };
      recordsToExport = await queryRecords(filters);
    } catch (error) {
      // If database is not available, records must be provided
      throw new Error('No records provided and database is not available. Please provide records to export.');
    }
  }

  // Create exports directory if it doesn't exist
  const exportsDir = path.join(__dirname, '../../exports/setup-audit');
  if (!fs.existsSync(exportsDir)) {
    fs.mkdirSync(exportsDir, { recursive: true });
  }

  // Generate CSV content
  // Headers match Salesforce field names for direct export, or DB column names for DB export
  const headers = [
    'Id',
    'Action',
    'Section',
    'Display',
    'CreatedById',
    'CreatedBy.Name',
    'DelegateUser',
    'CreatedDate',
    'OrgId'
  ];

  // Escape CSV values (handle commas, quotes, newlines)
  function escapeCsvValue(value) {
    if (value === null || value === undefined) {
      return '';
    }
    const stringValue = String(value);
    // If value contains comma, quote, or newline, wrap in quotes and escape quotes
    if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
      return `"${stringValue.replace(/"/g, '""')}"`;
    }
    return stringValue;
  }

  // Helper to get nested field value (e.g., CreatedBy.Name)
  function getFieldValue(record, fieldPath) {
    const parts = fieldPath.split('.');
    let value = record;
    for (const part of parts) {
      if (value && typeof value === 'object') {
        value = value[part];
      } else {
        return null;
      }
    }
    return value;
  }

  // Build CSV rows
  const csvRows = [headers.join(',')];
  
  for (const record of recordsToExport) {
    const row = headers.map(header => {
      // Handle nested fields (e.g., CreatedBy.Name)
      if (header.includes('.')) {
        return escapeCsvValue(getFieldValue(record, header));
      }
      // Handle DB column names (snake_case) vs Salesforce field names (PascalCase)
      // Try both formats
      const value = record[header] || 
                   record[header.toLowerCase()] || 
                   record[header.replace(/([A-Z])/g, '_$1').toLowerCase()];
      return escapeCsvValue(value);
    });
    csvRows.push(row.join(','));
  }

  const csvContent = csvRows.join('\n');

  // Write to file
  const filename = `setup_audit_trail_${exportDate}.csv`;
  const filepath = path.join(exportsDir, filename);
  
  fs.writeFileSync(filepath, csvContent, 'utf8');

  console.log(`CSV exported: ${filepath} (${recordsToExport.length} records)`);
  return filepath;
}
