// The HR systems the helpdesk can read, by Truto integration name. Each
// adapter answers listEmployees(), getEmployee(id) and getMyTimeOff(id, asOf).
// BambooHR is the first; another HR system is one more file and one more row.
import { createBambooHr } from './bamboohr.mjs'

export const HR_ADAPTERS = {
  bamboohr: { label: 'BambooHR', create: createBambooHr },
}
