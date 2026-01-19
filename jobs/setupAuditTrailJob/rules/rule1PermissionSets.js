import axios from 'axios';

/**
 * Rule 1: Permission Set Assignment Monitor
 * Checks for permission set assignments in the last N days
 * @param {string} accessToken - Salesforce access token
 * @param {string} instanceUrl - Salesforce instance URL
 * @param {number} days - Number of days to check (default: 7)
 * @returns {Promise<{success: boolean, totalAssignments?: number, uniqueUsers?: number, daysChecked?: number, assignments?: Array, assignmentsByUser?: Array, error?: string}>}
 */
export async function checkPermissionSetAssignments(accessToken, instanceUrl, days = 7) {
  try {
    // Query SetupAuditTrail for permission set assignment events
    const query = `SELECT Id, Action, Section, Display, CreatedDate, CreatedById, CreatedBy.Name, DelegateUser
                   FROM SetupAuditTrail 
                   WHERE CreatedDate = LAST_N_DAYS:${days}
                   ORDER BY CreatedDate DESC
                   LIMIT 500`;

    const encodedQuery = encodeURIComponent(query);
    const queryResponse = await axios.get(
      `${instanceUrl}/services/data/v58.0/query/?q=${encodedQuery}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    let allRecords = queryResponse.data.records || [];
    
    // Handle pagination
    let nextRecordsUrl = queryResponse.data.nextRecordsUrl;
    while (nextRecordsUrl && allRecords.length < 500) {
      const nextResponse = await axios.get(
        `${instanceUrl}${nextRecordsUrl}`,
        {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          }
        }
      );
      allRecords = allRecords.concat(nextResponse.data.records || []);
      nextRecordsUrl = nextResponse.data.nextRecordsUrl;
    }

    console.log(`[Rule 1] Retrieved ${allRecords.length} records from SetupAuditTrail`);

    // Filter for permission set assignment related actions
    const permissionSetEvents = allRecords.filter(record => {
      const display = (record.Display || '').toLowerCase();
      const action = (record.Action || '').toLowerCase();
      const section = (record.Section || '').toLowerCase();
      
      const hasPermissionSet = 
        display.includes('permission set') || 
        display.includes('permissionset') ||
        action.includes('permissionset') ||
        action.includes('permission set') ||
        section.includes('permissionset') ||
        section.includes('permission set') ||
        section === 'permission sets';
      
      const isAssignment = 
        display.includes('assign') || 
        display.includes('assigned') ||
        display.includes('added') || 
        display.includes('granted') ||
        display.includes('grant') ||
        action.includes('assign') ||
        action.includes('added') ||
        action === 'assigned' ||
        action === 'added';
      
      const hasAssignmentPattern = 
        /permission\s+set.*assign/i.test(display) ||
        /assign.*permission\s+set/i.test(display) ||
        /permission\s+set.*added/i.test(display) ||
        /added.*permission\s+set/i.test(display);
      
      return hasPermissionSet && (isAssignment || hasAssignmentPattern);
    });

    console.log(`[Rule 1] Filtered to ${permissionSetEvents.length} permission set assignment events`);

    // Parse Display field to extract user and permission set info
    const assignments = permissionSetEvents.map(event => {
      const display = event.Display || '';
      
      let userMatch = display.match(/User[:\s]+([^,\.\n]+)/i) ||
                     display.match(/to\s+User[:\s]+([^,\.\n]+)/i) ||
                     display.match(/User\s+([^,\.\n]+)\s+(?:was|is)/i) ||
                     display.match(/assigned\s+to\s+([^,\.\n]+)/i);
      
      let psMatch = display.match(/Permission Set[:\s'"]+([^'",\.\n]+)/i) ||
                   display.match(/'([^']+Permission[^']*)'/i) ||
                   display.match(/"([^"]+Permission[^"]*)"/i) ||
                   display.match(/Permission Set\s+([^,\.\n]+)/i) ||
                   display.match(/PermissionSet[:\s'"]+([^'",\.\n]+)/i);
      
      if (!psMatch) {
        const quotedMatch = display.match(/'([^']+)'/);
        if (quotedMatch) {
          psMatch = quotedMatch;
        }
      }
      
      let userName = 'Unknown';
      if (userMatch && userMatch[1]) {
        userName = userMatch[1].trim();
      } else if (event.DelegateUser) {
        userName = event.DelegateUser;
      }
      
      let permissionSetName = 'Unknown';
      if (psMatch && psMatch[1]) {
        permissionSetName = psMatch[1].trim();
      }
      
      return {
        id: event.Id,
        action: event.Action,
        section: event.Section,
        display: display,
        createdDate: event.CreatedDate,
        createdBy: event.CreatedBy?.Name || 'Unknown',
        createdById: event.CreatedById,
        userName: userName,
        permissionSetName: permissionSetName
      };
    });

    // Group by user
    const assignmentsByUser = {};
    assignments.forEach(assignment => {
      const userName = assignment.userName;
      if (!assignmentsByUser[userName]) {
        assignmentsByUser[userName] = {
          user: {
            Name: userName,
            Username: userName
          },
          assignments: []
        };
      }
      assignmentsByUser[userName].assignments.push({
        permissionSetName: assignment.permissionSetName,
        display: assignment.display,
        createdDate: assignment.createdDate,
        createdBy: assignment.createdBy,
        action: assignment.action,
        section: assignment.section
      });
    });

    return {
      success: true,
      totalAssignments: assignments.length,
      uniqueUsers: Object.keys(assignmentsByUser).length,
      daysChecked: days,
      assignments: assignments,
      assignmentsByUser: Object.values(assignmentsByUser)
    };
  } catch (error) {
    console.error('[Rule 1] Error:', error.response?.data || error.message);
    
    let errorMessage = 'Failed to check permission set assignments';
    if (error.response?.data) {
      if (Array.isArray(error.response.data)) {
        errorMessage = error.response.data.map(e => e.message || e.errorCode).join(', ');
      } else if (error.response.data.error_description) {
        errorMessage = error.response.data.error_description;
      } else if (error.response.data.message) {
        errorMessage = error.response.data.message;
      } else if (error.response.data[0]?.message) {
        errorMessage = error.response.data[0].message;
      } else if (error.response.data.error) {
        errorMessage = error.response.data.error;
      }
    }
    
    return {
      success: false,
      error: errorMessage
    };
  }
}
