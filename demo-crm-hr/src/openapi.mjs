// One description of every resource: its record schema and its filters.
// The Worker serves requests from it, /openapi.json is built from it, and the
// tests check every record against it.

const str = { type: 'string' }
const nullableStr = { type: ['string', 'null'] }
const dateTime = { type: 'string', format: 'date-time' }
const date = { type: 'string', format: 'date' }
const nullableDate = { type: ['string', 'null'], format: 'date' }
const timestamps = { created_at: dateTime, updated_at: dateTime }

const enumOf = (values) => ({ type: 'string', enum: values })

export const SCHEMAS = {
  User: {
    id: str,
    name: str,
    email: { type: 'string', format: 'email' },
    active: { type: 'boolean' },
    ...timestamps,
  },
  Company: {
    id: str,
    name: str,
    domain: str,
    website: { type: 'string', format: 'uri' },
    industry: str,
    employee_count: { type: 'integer' },
    phone: str,
    city: str,
    country: { type: 'string', description: 'ISO 3166-1 alpha-2 code' },
    description: str,
    owner_id: str,
    ...timestamps,
  },
  Contact: {
    id: str,
    first_name: str,
    last_name: str,
    email: { type: 'string', format: 'email' },
    phone: str,
    title: str,
    company_id: str,
    owner_id: str,
    ...timestamps,
  },
  Deal: {
    id: str,
    name: str,
    amount: { type: 'integer', description: 'In whole units of the currency' },
    currency: str,
    stage: enumOf(['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost']),
    status: enumOf(['open', 'won', 'lost']),
    close_date: date,
    company_id: str,
    contact_id: nullableStr,
    owner_id: str,
    ...timestamps,
  },
  Note: {
    id: str,
    title: str,
    body: str,
    company_id: str,
    contact_id: nullableStr,
    deal_id: nullableStr,
    owner_id: str,
    ...timestamps,
  },
  Department: {
    id: str,
    name: str,
    description: str,
    parent_id: nullableStr,
    ...timestamps,
  },
  Employee: {
    id: str,
    employee_number: str,
    first_name: str,
    last_name: str,
    work_email: { type: 'string', format: 'email' },
    phone: str,
    job_title: str,
    department_id: str,
    manager_id: nullableStr,
    employment_status: enumOf(['active', 'on_leave', 'terminated']),
    employment_type: enumOf(['full_time', 'part_time', 'contractor']),
    start_date: date,
    termination_date: nullableDate,
    work_location: str,
    ...timestamps,
  },
  TimeOffRequest: {
    id: str,
    employee_id: str,
    type: enumOf(['vacation', 'sick', 'personal', 'parental']),
    status: enumOf(['pending', 'approved', 'declined', 'cancelled']),
    start_date: date,
    end_date: date,
    days: { type: 'integer' },
    note: nullableStr,
    approver_id: nullableStr,
    ...timestamps,
  },
}

// A filter matches a record field exactly, unless it says how else.
// `values` limits what it takes; anything else answers 400.
export const RESOURCES = [
  { api: 'crm', path: 'users', schema: 'User', filters: { active: { field: 'active', values: ['true', 'false'] } } },
  {
    api: 'crm',
    path: 'companies',
    schema: 'Company',
    filters: {
      q: { search: ['name', 'domain'], description: 'Text in the name or domain' },
      industry: { field: 'industry' },
      owner_id: { field: 'owner_id' },
    },
  },
  {
    api: 'crm',
    path: 'contacts',
    schema: 'Contact',
    filters: {
      q: { search: ['first_name', 'last_name', 'email'], description: 'Text in the name or email' },
      company_id: { field: 'company_id' },
      email: { field: 'email' },
    },
  },
  {
    api: 'crm',
    path: 'deals',
    schema: 'Deal',
    filters: {
      company_id: { field: 'company_id' },
      stage: { field: 'stage', values: SCHEMAS.Deal.stage.enum },
      status: { field: 'status', values: SCHEMAS.Deal.status.enum },
    },
  },
  {
    api: 'crm',
    path: 'notes',
    schema: 'Note',
    filters: {
      company_id: { field: 'company_id' },
      contact_id: { field: 'contact_id' },
      deal_id: { field: 'deal_id' },
    },
  },
  { api: 'hr', path: 'departments', schema: 'Department', filters: {} },
  {
    api: 'hr',
    path: 'employees',
    schema: 'Employee',
    filters: {
      q: { search: ['first_name', 'last_name', 'work_email'], description: 'Text in the name or work email' },
      department_id: { field: 'department_id' },
      employment_status: { field: 'employment_status', values: SCHEMAS.Employee.employment_status.enum },
    },
  },
  {
    api: 'hr',
    path: 'time-off',
    schema: 'TimeOffRequest',
    filters: {
      employee_id: { field: 'employee_id' },
      status: { field: 'status', values: SCHEMAS.TimeOffRequest.status.enum },
    },
  },
]

export const API_VERSION = 'v1'
export const MAX_LIMIT = 100
export const DEFAULT_LIMIT = 25

function errorResponse(description) {
  return {
    description,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  }
}

export function buildOpenApi(serverUrl) {
  const paths = {}
  const schemas = {
    Error: {
      type: 'object',
      required: ['error'],
      properties: {
        error: {
          type: 'object',
          required: ['code', 'message'],
          properties: { code: str, message: str },
        },
      },
    },
  }
  for (const [name, properties] of Object.entries(SCHEMAS)) {
    schemas[name] = {
      type: 'object',
      additionalProperties: false,
      required: Object.keys(properties),
      properties,
    }
  }
  const errors = {
    400: errorResponse('A query parameter is unknown or has a value it does not take'),
    401: errorResponse('The API key is missing or wrong'),
  }
  for (const resource of RESOURCES) {
    const base = `/${resource.api}/${API_VERSION}/${resource.path}`
    const ref = { $ref: `#/components/schemas/${resource.schema}` }
    const tag = resource.api === 'crm' ? 'CRM' : 'HR'
    const filterParams = Object.entries(resource.filters).map(([name, filter]) => ({
      name,
      in: 'query',
      required: false,
      description: filter.description ?? `Only records whose ${filter.field} is this value`,
      schema: filter.values ? { type: 'string', enum: filter.values } : { type: 'string' },
    }))
    paths[base] = {
      get: {
        tags: [tag],
        operationId: `list_${resource.api}_${resource.path.replace('-', '_')}`,
        summary: `List ${resource.path.replace('-', ' ')}`,
        parameters: [
          {
            name: 'limit',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, default: DEFAULT_LIMIT },
          },
          {
            name: 'cursor',
            in: 'query',
            required: false,
            description: 'The next_cursor of the page before',
            schema: { type: 'string' },
          },
          ...filterParams,
        ],
        responses: {
          200: {
            description: 'One page of records, oldest id first',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['data', 'next_cursor'],
                  properties: {
                    data: { type: 'array', items: ref },
                    next_cursor: { type: ['string', 'null'], description: 'null on the last page' },
                  },
                },
              },
            },
          },
          ...errors,
        },
      },
    }
    paths[`${base}/{id}`] = {
      get: {
        tags: [tag],
        operationId: `get_${resource.api}_${resource.path.replace('-', '_')}`,
        summary: `Get one ${resource.schema}`,
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description: `The ${resource.schema}`,
            content: {
              'application/json': {
                schema: { type: 'object', required: ['data'], properties: { data: ref } },
              },
            },
          },
          ...errors,
          404: errorResponse('No record has this id'),
        },
      },
    }
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Demo CRM and HR API',
      version: '1.0.0',
      description:
        'A fake, read-only CRM and HR API with made-up records, for trying API and MCP tools. ' +
        'Every request except this document needs `Authorization: Bearer <key>`. Only GET is allowed.',
    },
    servers: [{ url: serverUrl }],
    security: [{ bearer: [] }],
    tags: [{ name: 'CRM' }, { name: 'HR' }],
    paths,
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
      schemas,
    },
  }
}
