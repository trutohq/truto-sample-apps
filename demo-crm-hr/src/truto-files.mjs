// Builds the Truto integration files and unified mapping files for this API
// from the same resource list the API serves (src/openapi.mjs), so the two
// cannot drift apart. `npm run truto-files` writes them to truto/.

import { RESOURCES, SCHEMAS } from './openapi.mjs'

const READ_ONLY = { readOnlyHint: true, destructiveHint: false }

// Each API (crm, hr) becomes one Truto integration.
export const INTEGRATIONS = {
  crm: {
    name: 'demo-crm',
    label: 'Demo CRM',
    category: 'crm',
    unifiedModel: 'crm',
    resourceNames: { companies: 'companies', contacts: 'contacts', deals: 'deals', notes: 'notes', users: 'users' },
    checkResource: 'users',
  },
  hr: {
    name: 'demo-hr',
    label: 'Demo HR',
    category: 'hris',
    unifiedModel: 'hris',
    resourceNames: { employees: 'employees', departments: 'departments', 'time-off': 'time_off_requests' },
    checkResource: 'departments',
  },
}

const NOUNS = {
  User: ['user', 'users'],
  Company: ['company', 'companies'],
  Contact: ['contact', 'contacts'],
  Deal: ['deal', 'deals'],
  Note: ['note', 'notes'],
  Department: ['department', 'departments'],
  Employee: ['employee', 'employees'],
  TimeOffRequest: ['time off request', 'time off requests'],
}

function responseSchema(schemaName) {
  const properties = {}
  for (const [key, spec] of Object.entries(SCHEMAS[schemaName])) {
    const type = Array.isArray(spec.type) ? spec.type.find((t) => t !== 'null') : spec.type
    properties[key] = { type, description: describeField(key, spec) }
    if (spec.enum) properties[key].enum = spec.enum
    if (spec.format) properties[key].format = spec.format
    if (Array.isArray(spec.type) && spec.type.includes('null')) properties[key].nullable = true
  }
  return { type: 'object', properties }
}

function describeField(key, spec) {
  const words = key.replace(/_id$/, '').replace(/_/g, ' ')
  let text = key === 'id' ? 'The unique id' : key.endsWith('_id') ? `The id of the ${words}` : `The ${words}`
  if (spec.enum) text += `. One of: ${spec.enum.join(', ')}`
  if (spec.format === 'date') text += ', as YYYY-MM-DD'
  if (spec.format === 'date-time') text += ', as an ISO 8601 UTC date-time'
  if (Array.isArray(spec.type) && spec.type.includes('null')) text += '. Can be null'
  return text
}

function querySchema(resource) {
  const properties = {}
  for (const [name, filter] of Object.entries(resource.filters)) {
    properties[name] = {
      type: 'string',
      ...(filter.values ? { enum: filter.values } : {}),
      description: filter.values
        ? `Only ${NOUNS[resource.schema][1]} whose ${filter.field} is this value. One of: ${filter.values.join(', ')}`
        : (filter.description ?? `Only ${NOUNS[resource.schema][1]} whose ${filter.field.replace(/_/g, ' ')} is this value`),
    }
  }
  return { type: 'object', properties }
}

export function integrationFile(api) {
  const meta = INTEGRATIONS[api]
  const resources = {}
  const documentation = []
  for (const resource of RESOURCES.filter((r) => r.api === api)) {
    const name = meta.resourceNames[resource.path]
    const [one, many] = NOUNS[resource.schema]
    const base = `/${api}/v1/${resource.path}`
    resources[name] = {
      list: { method: 'get', path: base, response_path: 'data', mcp_annotations: READ_ONLY },
      get: { method: 'get', path: `${base}/{{id}}`, response_path: 'data', mcp_annotations: READ_ONLY },
    }
    const filters = Object.keys(resource.filters)
    documentation.push(
      {
        type: 'description',
        resource: name,
        method: 'list',
        content:
          `List ${many}, oldest id first.` +
          (filters.length ? ` Filter by ${filters.join(', ')}.` : '') +
          ` Returns each ${one}'s ${Object.keys(SCHEMAS[resource.schema]).filter((k) => k !== 'id').slice(0, 4).join(', ')} and more.`,
      },
      { type: 'query_schema', resource: name, method: 'list', content: querySchema(resource) },
      { type: 'response_schema', resource: name, method: 'list', content: responseSchema(resource.schema) },
      {
        type: 'description',
        resource: name,
        method: 'get',
        content: `Get one ${one} by its id. Required: id. Returns the ${one}'s ${Object.keys(SCHEMAS[resource.schema]).filter((k) => k !== 'id').slice(0, 4).join(', ')} and more.`,
      },
      { type: 'response_schema', resource: name, method: 'get', content: responseSchema(resource.schema) },
    )
  }
  return {
    name: meta.name,
    label: meta.label,
    category: meta.category,
    config: {
      label: meta.label,
      base_url: '{{base_url}}',
      credentials: {
        api_key: {
          format: 'api_key',
          config: {
            fields: [
              {
                name: 'base_url',
                type: 'text',
                label: 'API address',
                help_text: 'The address where the Demo CRM and HR API runs, such as https://demo-crm-hr-api.example.workers.dev',
                required: true,
              },
              { name: 'api_key', type: 'password', label: 'API key', required: true },
            ],
          },
        },
      },
      authorization: { format: 'bearer', config: { value: '{{api_key}}' } },
      headers: { Accept: 'application/json' },
      pagination: {
        format: 'cursor',
        config: { cursor_path: 'next_cursor', cursor_key: 'cursor', limit_key: 'limit', max_limit: 100 },
      },
      actions: {
        post_install: {
          steps: [
            { type: 'request', config: { type: 'proxy', resource: meta.checkResource, method: 'list', config: { query: { limit: 1 } } } },
          ],
        },
      },
      resources,
    },
    documentation,
  }
}

// Unified mappings. Each response mapping reads one record of this API.
const CRM_CELLS = {
  accounts: {
    resource: 'companies',
    response: `{
  "id": id,
  "name": name,
  "description": description,
  "industry": industry,
  "website": website,
  "number_of_employees": employee_count,
  "owner": { "id": owner_id },
  "addresses": [{ "city": city, "country": country, "type": "work" }],
  "phone_numbers": [{ "number": phone, "type": "work" }],
  "created_at": created_at,
  "updated_at": updated_at
}`,
    query: `{ "q": query.search_term, "owner_id": (query.owner_id ? query.owner_id : query.owner.id) }`,
  },
  contacts: {
    resource: 'contacts',
    response: `{
  "id": id,
  "first_name": first_name,
  "last_name": last_name,
  "name": first_name & " " & last_name,
  "title": title,
  "account": { "id": company_id },
  "email_addresses": [{ "email": email, "type": "work" }],
  "phone_numbers": [{ "number": phone, "type": "work" }],
  "owner": { "id": owner_id },
  "created_at": created_at,
  "updated_at": updated_at
}`,
    query: `{ "q": query.search_term, "company_id": (query.account_id ? query.account_id : query.account.id), "email": query.email }`,
  },
  opportunities: {
    resource: 'deals',
    response: `{
  "id": id,
  "name": name,
  "amount": amount,
  "currency": currency,
  "stage": { "id": stage, "name": stage },
  "status": status,
  "close_date": close_date,
  "account": { "id": company_id },
  "contact": contact_id ? [{ "id": contact_id }] : [],
  "owner": { "id": owner_id },
  "created_at": created_at,
  "updated_at": updated_at
}`,
    query: `{ "company_id": (query.account_id ? query.account_id : query.account.id), "status": query.status, "stage": (query.stage_id ? query.stage_id : query.stage.id) }`,
  },
  notes: {
    resource: 'notes',
    response: `{
  "id": id,
  "title": title,
  "content": body,
  "account": { "id": company_id },
  "contact": contact_id ? [{ "id": contact_id }] : [],
  "opportunity": deal_id ? [{ "id": deal_id }] : [],
  "owner": { "id": owner_id },
  "created_at": created_at,
  "updated_at": updated_at
}`,
    query: `{ "company_id": (query.account_id ? query.account_id : query.account.id), "contact_id": (query.contact_id ? query.contact_id : query.contact.id), "deal_id": (query.opportunity_id ? query.opportunity_id : query.opportunity.id) }`,
  },
  users: {
    resource: 'users',
    response: `{
  "id": id,
  "name": name,
  "email": email,
  "is_active": active,
  "created_at": created_at,
  "updated_at": updated_at
}`,
    query: `{ "active": $exists(query.is_active) ? $string(query.is_active) }`,
  },
}

const HRIS_CELLS = {
  employees: {
    resource: 'employees',
    response: `{
  "id": id,
  "employee_number": employee_number,
  "first_name": first_name,
  "last_name": last_name,
  "name": first_name & " " & last_name,
  "job_title": job_title,
  "emails": [{ "email": work_email, "type": "work", "is_primary": true }],
  "phones": [{ "number": phone, "type": "work" }],
  "groups": [{ "id": department_id, "type": "department" }],
  "manager": manager_id ? { "id": manager_id },
  "employments": [{
    "employee": { "id": id },
    "job_title": job_title,
    "employment_type": employment_type = "contractor" ? "contract" : employment_type,
    "effective_date": start_date,
    "end_date": termination_date
  }],
  "work_location": { "name": work_location },
  "employment_status": employment_status = "terminated" ? "inactive" : "active",
  "start_date": start_date,
  "termination_date": termination_date,
  "created_at": created_at,
  "updated_at": updated_at
}`,
    query: `{ "q": query.search_term, "department_id": (query.group_id ? query.group_id : query.groups.id), "employment_status": query.employment_status = "inactive" ? "terminated" : query.employment_status }`,
  },
  groups: {
    resource: 'departments',
    response: `{
  "id": id,
  "name": name,
  "description": description,
  "type": "department",
  "parent_group": parent_id,
  "created_at": created_at,
  "updated_at": updated_at
}`,
  },
  timeoff_requests: {
    resource: 'time_off_requests',
    response: `{
  "id": id,
  "employee": { "id": employee_id },
  "approver": approver_id,
  "status": status,
  "employee_note": note,
  "timeoff_type": type,
  "units": "days",
  "amount": days,
  "start_time": start_date,
  "end_time": end_date,
  "created_at": created_at,
  "updated_at": updated_at
}`,
    query: `{ "employee_id": (query.employee_id ? query.employee_id : query.employee.id), "status": query.status }`,
  },
}

export function mappingFile(api) {
  const meta = INTEGRATIONS[api]
  const cellsByResource = api === 'crm' ? CRM_CELLS : HRIS_CELLS
  const cells = []
  for (const [unifiedResource, cell] of Object.entries(cellsByResource)) {
    for (const method of ['list', 'get']) {
      const config = {
        mapping_version: 2,
        resource: cell.resource,
        method,
        response_mapping: `response.${cell.response}`,
      }
      if (method === 'list' && cell.query) config.query_mapping = cell.query
      cells.push({ unified_resource_name: unifiedResource, unified_method_name: method, config })
    }
  }
  return {
    schema_version: 1,
    integration_name: meta.name,
    unified_model_name: meta.unifiedModel,
    write_target: 'env',
    cells,
  }
}
