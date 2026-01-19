import { SalesforceClient } from './salesforceClient.js';
import { SetupAuditTrailQuery } from './soql.js';
import { initializeDatabase, upsertRecords } from './repository.js';
import { exportToCsv } from './csvExporter.js';
import cron from 'node-cron';

/**
 * Main job function that orchestrates the SetupAuditTrail pipeline
 * @param {boolean} dryRun - If true, only fetches and counts records without writing to DB
 * @param {string|null} date - Date in YYYY-MM-DD format. If provided, backs up data for that specific date. If null, backs up last 1 day.
 * @returns {Promise<{success: boolean, recordCount?: number, error?: string}>}
 */
export async function runJob(dryRun = false, date = null) {
  try {
    const dateLabel = date || 'last 1 day';
    console.log(`[SetupAuditTrail Job] Starting ${dryRun ? 'DRY RUN' : 'job'} for ${dateLabel}...`);

    // Get Salesforce access token
    console.log('[SetupAuditTrail Job] Authenticating with Salesforce...');
    const client = await SalesforceClient.create();
    console.log('[SetupAuditTrail Job] Authentication successful');

    // Query SetupAuditTrail records
    console.log(`[SetupAuditTrail Job] Querying SetupAuditTrail for ${dateLabel}...`);
    const records = await SetupAuditTrailQuery.execute(client, date);
    console.log(`[SetupAuditTrail Job] Retrieved ${records.length} records`);

    // Dry run mode - just return count
    if (dryRun) {
      console.log(`[SetupAuditTrail Job] DRY RUN: Would process ${records.length} records`);
      return {
        success: true,
        recordCount: records.length
      };
    }

    let insertedCount = 0;
    const orgId = client.orgId || 'unknown';

    // Try to initialize database and upsert records (optional)
    try {
      const { initializeDatabase, upsertRecords } = await import('./repository.js');
      console.log('[SetupAuditTrail Job] Initializing database...');
      await initializeDatabase();
      console.log('[SetupAuditTrail Job] Upserting records to database...');
      insertedCount = await upsertRecords(records, orgId);
      console.log(`[SetupAuditTrail Job] Upserted ${insertedCount} records`);
    } catch (dbError) {
      console.warn('[SetupAuditTrail Job] Database not available, skipping database storage:', dbError.message);
      console.log('[SetupAuditTrail Job] Continuing with CSV export only...');
    }

    // Export to CSV (directly from Salesforce records)
    // Use provided date or today's date
    const exportDate = date || new Date().toISOString().split('T')[0];
    console.log(`[SetupAuditTrail Job] Exporting to CSV for date: ${exportDate}...`);
    const csvPath = await exportToCsv(records, exportDate);
    console.log(`[SetupAuditTrail Job] CSV exported to ${csvPath}`);

    // Execute rules after successful backup
    let rulesResult = null;
    try {
      const { executeRulesAfterBackup } = await import('./rulesExecutor.js');
      console.log('[SetupAuditTrail Job] Backup completed, executing rules...');
      rulesResult = await executeRulesAfterBackup({ days: 7 });
      
      console.log('[SetupAuditTrail Job] Rules execution result:', {
        success: rulesResult.success,
        hasResults: !!rulesResult.results,
        hasErrors: !!rulesResult.errors,
        rule1Result: rulesResult.results?.rule1
      });
      
      if (rulesResult.success) {
        console.log('[SetupAuditTrail Job] Rules executed successfully after backup');
      } else {
        console.warn('[SetupAuditTrail Job] Rules execution had errors:', rulesResult.errors);
      }
    } catch (rulesError) {
      // Don't fail the backup if rules execution fails
      console.error('[SetupAuditTrail Job] Failed to execute rules after backup:', rulesError.message);
      console.error('[SetupAuditTrail Job] Rules error stack:', rulesError.stack);
      rulesResult = {
        success: false,
        errors: [{ rule: 'All Rules', error: rulesError.message }]
      };
    }

    console.log('[SetupAuditTrail Job] Job completed successfully');
    return {
      success: true,
      recordCount: records.length,
      insertedCount: insertedCount,
      csvPath: csvPath,
      rulesExecuted: rulesResult?.success || false,
      rulesResults: rulesResult?.results,
      rulesErrors: rulesResult?.errors
    };
  } catch (error) {
    // Log error but don't throw - prevent app crash
    console.error('[SetupAuditTrail Job] Error:', error.message);
    console.error('[SetupAuditTrail Job] Stack:', error.stack);
    
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Schedules the job to run on a cron schedule
 * @param {string} cronExpression - Cron expression (e.g., '0 0 * * *' for daily at midnight UTC)
 * @returns {cron.ScheduledTask} The scheduled task
 */
export function scheduleJob(cronExpression = '0 0 * * *') {
  console.log(`[SetupAuditTrail Job] Scheduling job with cron: ${cronExpression}`);
  
  const task = cron.schedule(cronExpression, async () => {
    console.log(`[SetupAuditTrail Job] Scheduled execution started at ${new Date().toISOString()}`);
    const result = await runJob(false);
    
    if (result.success) {
      console.log(`[SetupAuditTrail Job] Scheduled execution completed: ${result.recordCount} records processed`);
      if (result.rulesExecuted) {
        console.log(`[SetupAuditTrail Job] Rules executed after scheduled backup`);
      } else if (result.rulesErrors) {
        console.warn(`[SetupAuditTrail Job] Rules execution had errors after scheduled backup:`, result.rulesErrors);
      }
    } else {
      console.error(`[SetupAuditTrail Job] Scheduled execution failed: ${result.error}`);
    }
  }, {
    scheduled: true,
    timezone: 'UTC'
  });

  return task;
}

// Allow manual execution if run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const dryRun = process.argv.includes('--dry-run');
  runJob(dryRun)
    .then(result => {
      if (result.success) {
        console.log('Job completed successfully');
        process.exit(0);
      } else {
        console.error('Job failed:', result.error);
        process.exit(1);
      }
    })
    .catch(error => {
      console.error('Unexpected error:', error);
      process.exit(1);
    });
}
