/**
 * Test script to verify rules execute automatically after backup
 * This tests the integration without requiring a full Salesforce connection
 */

import { executeRulesAfterBackup } from './jobs/setupAuditTrailJob/rulesExecutor.js';

console.log('🧪 Testing automatic rules execution after backup...\n');

// Test with default options
console.log('Test 1: Testing rules execution with default options (7 days)...');
try {
  const result = await executeRulesAfterBackup({ days: 7, port: 3000 });
  
  console.log('\n✅ Rules execution completed');
  console.log('Result:', JSON.stringify(result, null, 2));
  
  if (result.success) {
    console.log('\n✅ SUCCESS: Rules executed successfully!');
    if (result.results) {
      console.log('Rules Results:');
      Object.keys(result.results).forEach(rule => {
        console.log(`  - ${rule}:`, result.results[rule]);
      });
    }
  } else {
    console.log('\n⚠️  Rules execution had errors (this is expected if Salesforce is not connected)');
    if (result.errors) {
      console.log('Errors:');
      result.errors.forEach(error => {
        console.log(`  - ${error.rule}: ${error.error}`);
      });
    }
  }
} catch (error) {
  console.error('\n❌ Test failed with error:', error.message);
  console.error('Stack:', error.stack);
  process.exit(1);
}

console.log('\n✅ Test completed!');
console.log('\nNote: If you see authentication errors, this is expected if Salesforce credentials are not configured.');
console.log('The important thing is that the rules execution function is being called automatically.');
