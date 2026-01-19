# Setup Audit Trail Job

This module implements a daily pipeline that pulls Salesforce SetupAuditTrail data, stores it locally in PostgreSQL, and exposes it via a read-only API endpoint.

## Overview

The job runs automatically once per day (00:00 UTC) and:
1. Authenticates with Salesforce using JWT Bearer flow
2. Queries SetupAuditTrail records from the last 1 day
3. Stores records in PostgreSQL database (UPSERT by record ID to prevent duplicates)
4. Exports data to CSV file in `/exports/setup-audit/`
5. Exposes filtered data via `GET /api/setup-audit` endpoint

## Architecture

```
/jobs/setupAuditTrailJob/
  ├── index.js              # Main job orchestrator & scheduler
  ├── salesforceClient.js   # Salesforce REST API client
  ├── soql.js               # SOQL query builder & pagination
  ├── repository.js         # PostgreSQL database operations
  ├── csvExporter.js        # CSV file generation
  ├── types.js              # JSDoc type definitions
  └── utils/
      └── jwtHelper.js      # JWT token acquisition utility
```

## Flow

1. **Scheduler** (node-cron) triggers job daily at 00:00 UTC
2. **Authentication**: `jwtHelper.js` creates JWT and exchanges for access token
3. **Query**: `soql.js` executes SOQL query with pagination support
4. **Storage**: `repository.js` UPSERTs records to PostgreSQL
5. **Export**: `csvExporter.js` generates CSV from database
6. **API**: `GET /api/setup-audit` provides read-only access with filters

## Database Schema

Table: `setup_audit_trail`

- `sf_id` (VARCHAR PRIMARY KEY) - Salesforce record ID
- `action` (VARCHAR) - Action performed
- `section` (VARCHAR) - Section where action occurred
- `display` (TEXT) - Display text
- `created_by_id` (VARCHAR) - User ID
- `created_by_name` (VARCHAR) - User name
- `delegate_user` (VARCHAR) - Delegate user if applicable
- `created_date` (TIMESTAMP) - When record was created in Salesforce
- `org_id` (VARCHAR) - Organization ID
- `inserted_at` (TIMESTAMP) - When record was inserted locally

Indexes:
- Primary key on `sf_id` (automatic)
- Index on `created_date` for date range queries
- Index on `org_id` for multi-org support

## Environment Variables

Required:
- `DATABASE_URL` - PostgreSQL connection string (e.g., `postgresql://user:pass@localhost:5432/kavas`)
- `SF_CLIENT_ID` - Salesforce Connected App Consumer Key
- `SF_USERNAME` - Salesforce username
- `SF_LOGIN_URL` - Salesforce login URL (e.g., `https://login.salesforce.com`)
- `PRIVATE_KEY_PATH` - Path to private key file for JWT signing

Optional:
- `DATABASE_SSL` - Set to `'true'` to enable SSL for database connection

## Usage

### Automatic Execution

The job runs automatically via cron scheduler when the server starts. No manual intervention needed.

### Manual Execution

Run the job manually:

```bash
# Normal execution
node jobs/setupAuditTrailJob/index.js

# Dry-run (fetches records but doesn't write to DB)
node jobs/setupAuditTrailJob/index.js --dry-run
```

### API Endpoint

Query stored audit trail data:

```
GET /api/setup-audit?dateFrom=2024-01-01&dateTo=2024-01-31&action=Login&keyword=admin
```

Query Parameters:
- `dateFrom` - Start date (YYYY-MM-DD or ISO string)
- `dateTo` - End date (YYYY-MM-DD or ISO string)
- `action` - Exact match on action field
- `section` - Exact match on section field
- `createdBy` - Case-insensitive partial match on created_by_name
- `keyword` - Case-insensitive partial match on display field

Response:
```json
{
  "success": true,
  "count": 42,
  "records": [
    {
      "sf_id": "...",
      "action": "Login",
      "section": "Login",
      "display": "...",
      "created_by_id": "...",
      "created_by_name": "John Doe",
      "delegate_user": null,
      "created_date": "2024-01-15T10:30:00.000Z",
      "org_id": "...",
      "inserted_at": "2024-01-15T00:05:00.000Z"
    }
  ]
}
```

## CSV Export

CSV files are generated daily and saved to:
```
/exports/setup-audit/setup_audit_trail_YYYY-MM-DD.csv
```

Files contain all records from the database for that date (not just newly fetched records).

## Error Handling

- Job failures are caught and logged but do not crash the application
- Database connection errors are handled gracefully
- Salesforce API errors are logged with details
- API endpoint returns 500 status with error message on failure

## Security

- No secrets (tokens, credentials) are logged
- API endpoint is read-only (no mutations)
- Database credentials from environment variables only
- No Salesforce tokens returned in API responses

## Isolation

This module is completely isolated from existing code:
- Does not modify existing auth/OAuth endpoints
- Does not touch CometD or streaming code
- Uses its own database table
- All code in separate `/jobs/` directory

## Testing

1. **Dry-run mode**: Test without database writes
   ```bash
   node jobs/setupAuditTrailJob/index.js --dry-run
   ```

2. **Manual execution**: Run job manually to test full pipeline
   ```bash
   node jobs/setupAuditTrailJob/index.js
   ```

3. **API testing**: Test filters via API endpoint
   ```bash
   curl "http://localhost:3000/api/setup-audit?dateFrom=2024-01-01"
   ```

## Troubleshooting

- **Job not running**: Check server logs for scheduler initialization
- **Database errors**: Verify `DATABASE_URL` is set correctly
- **Authentication errors**: Verify Salesforce credentials in `.env`
- **No records**: Check if SetupAuditTrail has data for the queried date range
- **CSV not generated**: Check `/exports/setup-audit/` directory permissions
