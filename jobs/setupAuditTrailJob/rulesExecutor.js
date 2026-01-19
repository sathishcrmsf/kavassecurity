import { getJwtAccessToken } from './utils/jwtHelper.js';
import { checkPermissionSetAssignments } from './rules/rule1PermissionSets.js';

/**
 * Executes rules after backup completion
 * This function is called automatically after each backup
 * @param {Object} options - Options for rule execution
 * @param {number} options.days - Number of days to check (default: 7)
 * @returns {Promise<{success: boolean, results?: Object, errors?: Array}>}
 */
export async function executeRulesAfterBackup(options = {}) {
  const { days = 7 } = options;
  const results = {};
  const errors = [];

  try {
    console.log('[Rules Execution] Starting rule execution after backup...');
    
    // Get access token using JWT (same method as backup job)
    const { accessToken, instanceUrl } = await getJwtAccessToken();
    
    console.log('[Rules Execution] Authentication successful, executing rules...');

    // Execute Rule 1: Permission Set Assignment Monitor
    try {
      console.log('[Rules Execution] Executing Rule 1: Permission Set Assignment Monitor...');
      const rule1Result = await checkPermissionSetAssignments(accessToken, instanceUrl, days);

      if (rule1Result.success) {
        results.rule1 = {
          success: true,
          totalAssignments: rule1Result.totalAssignments,
          uniqueUsers: rule1Result.uniqueUsers,
          daysChecked: rule1Result.daysChecked
        };
        console.log(`[Rules Execution] Rule 1 completed: Found ${rule1Result.totalAssignments} assignments`);
      } else {
        errors.push({
          rule: 'Rule 1',
          error: rule1Result.error || 'Unknown error'
        });
        console.error('[Rules Execution] Rule 1 failed:', rule1Result.error);
      }
    } catch (rule1Error) {
      errors.push({
        rule: 'Rule 1',
        error: rule1Error.message || 'Unknown error'
      });
      console.error('[Rules Execution] Rule 1 error:', rule1Error.message);
    }

    // Add more rules here as they are implemented
    // Example:
    // try {
    //   const rule2Response = await axios.post(...);
    //   results.rule2 = { ... };
    // } catch (rule2Error) {
    //   errors.push({ rule: 'Rule 2', error: rule2Error.message });
    // }

    const hasErrors = errors.length > 0;
    const hasResults = Object.keys(results).length > 0;

    if (hasResults && !hasErrors) {
      console.log('[Rules Execution] All rules executed successfully');
      return {
        success: true,
        results
      };
    } else if (hasResults && hasErrors) {
      console.warn('[Rules Execution] Some rules completed, but some failed');
      return {
        success: true,
        results,
        errors
      };
    } else {
      console.error('[Rules Execution] All rules failed');
      return {
        success: false,
        errors
      };
    }
  } catch (error) {
    console.error('[Rules Execution] Failed to execute rules:', error.message);
    return {
      success: false,
      errors: [{
        rule: 'All Rules',
        error: error.message || 'Failed to authenticate or execute rules'
      }]
    };
  }
}
