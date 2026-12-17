// BambooHR through Truto's Proxy API: the staff directory and one person's
// time-off balances. Read-only: every call is a GET.
//
// BambooHR's own shapes: the directory (GET /v1/employees/directory) lists
// id, displayName, firstName, lastName, jobTitle, department; the time-off
// calculator (GET /v1/employees/{id}/time_off/calculator?end=YYYY-MM-DD)
// answers one row per time-off type with name, units and balance
// (documentation.bamboohr.com/reference). Truto's Proxy API wraps lists in
// { result, next_cursor }.
//
// The Truto resource names below are not yet confirmed against a live
// BambooHR account: they are kept in this one table so the live check can
// correct them in one place (truto.one/integrations/detail/bamboohr).
export const RESOURCES = {
  employees: 'employees',
  timeOffBalances: 'time_off_balances',
}

// A directory row as the helpdesk uses it. Only id, name and job title reach the page.
export function toEmployee(row) {
  const firstName = String(row.firstName || '').trim()
  const lastName = String(row.lastName || '').trim()
  return {
    id: String(row.id),
    name: String(row.displayName || `${firstName} ${lastName}`).trim(),
    firstName,
    lastName,
    jobTitle: String(row.jobTitle || ''),
    department: String(row.department || ''),
  }
}

export function createBambooHr({ truto, accountId }) {
  const query = (extra = {}) => ({ integrated_account_id: accountId, ...extra })
  return {
    integration: 'bamboohr',
    async listEmployees() {
      const rows = await truto.listAll(`/proxy/${RESOURCES.employees}`, query())
      return rows.map(toEmployee)
    },
    async getEmployee(employeeId) {
      const row = await truto.get(`/proxy/${RESOURCES.employees}/${encodeURIComponent(employeeId)}`, query())
      return toEmployee(row)
    },
    // The balances as of `asOf` (YYYY-MM-DD), for this one employee only.
    async getMyTimeOff(employeeId, asOf) {
      const rows = await truto.listAll(`/proxy/${RESOURCES.timeOffBalances}`, query({ employee_id: employeeId, end: asOf }))
      return rows.map((r) => ({
        type: String(r.name || r.timeOffType || 'Time off'),
        balance: Number(r.balance),
        units: String(r.units || 'days'),
        usedThisYear: r.usedYearToDate === undefined ? null : Number(r.usedYearToDate),
      }))
    },
  }
}
