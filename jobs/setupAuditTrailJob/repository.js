import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

let pool = null;

/**
 * Initialize PostgreSQL connection pool
 * @returns {pg.Pool}
 */
function getPool() {
  if (!pool) {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error('DATABASE_URL environment variable is required');
    }
    pool = new Pool({
      connectionString: databaseUrl,
      ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false
    });
  }
  return pool;
}

/**
 * Initialize database schema - creates table and index if they don't exist
 * @returns {Promise<void>}
 */
export async function initializeDatabase() {
  const client = await getPool().connect();
  try {
    // Create table if not exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS setup_audit_trail (
        sf_id VARCHAR(255) PRIMARY KEY,
        action VARCHAR(255),
        section VARCHAR(255),
        display TEXT,
        created_by_id VARCHAR(255),
        created_by_name VARCHAR(255),
        delegate_user VARCHAR(255),
        created_date TIMESTAMP,
        org_id VARCHAR(255),
        inserted_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Create index on sf_id (already indexed as PRIMARY KEY, but explicit for clarity)
    // Also create index on created_date for faster date range queries
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_setup_audit_trail_created_date 
      ON setup_audit_trail(created_date)
    `);

    // Create index on org_id for multi-org support
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_setup_audit_trail_org_id 
      ON setup_audit_trail(org_id)
    `);

    console.log('Database schema initialized successfully');
  } finally {
    client.release();
  }
}

/**
 * Upserts records into the database
 * Uses ON CONFLICT to update existing records by sf_id
 * @param {Array} records - Array of Salesforce SetupAuditTrail records
 * @param {string} orgId - Organization ID
 * @returns {Promise<number>} Number of records inserted/updated
 */
export async function upsertRecords(records, orgId) {
  if (!records || records.length === 0) {
    return 0;
  }

  const client = await getPool().connect();
  try {
    let insertedCount = 0;

    // Use a transaction for better performance with multiple records
    await client.query('BEGIN');

    try {
      for (const record of records) {
        // Extract CreatedBy.Name from nested object if present
        const createdByName = record.CreatedBy?.Name || null;
        const createdById = record.CreatedById || null;

        const result = await client.query(`
          INSERT INTO setup_audit_trail (
            sf_id, action, section, display, created_by_id, 
            created_by_name, delegate_user, created_date, org_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (sf_id) 
          DO UPDATE SET
            action = EXCLUDED.action,
            section = EXCLUDED.section,
            display = EXCLUDED.display,
            created_by_id = EXCLUDED.created_by_id,
            created_by_name = EXCLUDED.created_by_name,
            delegate_user = EXCLUDED.delegate_user,
            created_date = EXCLUDED.created_date,
            org_id = EXCLUDED.org_id
        `, [
          record.Id,
          record.Action || null,
          record.Section || null,
          record.Display || null,
          createdById,
          createdByName,
          record.DelegateUser || null,
          record.CreatedDate ? new Date(record.CreatedDate) : null,
          orgId
        ]);

        insertedCount++;
      }

      await client.query('COMMIT');
      return insertedCount;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    client.release();
  }
}

/**
 * Query records from database with filters
 * @param {Object} filters - Filter options
 * @param {string} filters.dateFrom - Start date (ISO string or YYYY-MM-DD)
 * @param {string} filters.dateTo - End date (ISO string or YYYY-MM-DD)
 * @param {string} filters.action - Exact match on action
 * @param {string} filters.section - Exact match on section
 * @param {string} filters.createdBy - ILIKE match on created_by_name
 * @param {string} filters.keyword - ILIKE match on display field
 * @returns {Promise<Array>} Array of matching records
 */
export async function queryRecords(filters = {}) {
  const client = await getPool().connect();
  try {
    const conditions = [];
    const params = [];
    let paramIndex = 1;

    // Date range filters
    if (filters.dateFrom) {
      conditions.push(`created_date >= $${paramIndex}`);
      params.push(new Date(filters.dateFrom));
      paramIndex++;
    }

    if (filters.dateTo) {
      conditions.push(`created_date <= $${paramIndex}`);
      // Add time to end of day for inclusive end date
      const endDate = new Date(filters.dateTo);
      endDate.setHours(23, 59, 59, 999);
      params.push(endDate);
      paramIndex++;
    }

    // Exact match filters
    if (filters.action) {
      conditions.push(`action = $${paramIndex}`);
      params.push(filters.action);
      paramIndex++;
    }

    if (filters.section) {
      conditions.push(`section = $${paramIndex}`);
      params.push(filters.section);
      paramIndex++;
    }

    // ILIKE filters (case-insensitive)
    if (filters.createdBy) {
      conditions.push(`created_by_name ILIKE $${paramIndex}`);
      params.push(`%${filters.createdBy}%`);
      paramIndex++;
    }

    if (filters.keyword) {
      conditions.push(`display ILIKE $${paramIndex}`);
      params.push(`%${filters.keyword}%`);
      paramIndex++;
    }

    const whereClause = conditions.length > 0 
      ? `WHERE ${conditions.join(' AND ')}`
      : '';

    const query = `
      SELECT 
        sf_id, action, section, display, created_by_id,
        created_by_name, delegate_user, created_date, org_id, inserted_at
      FROM setup_audit_trail
      ${whereClause}
      ORDER BY created_date DESC
      LIMIT 1000
    `;

    const result = await client.query(query, params);
    return result.rows;
  } finally {
    client.release();
  }
}

/**
 * Close database connection pool
 * @returns {Promise<void>}
 */
export async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
