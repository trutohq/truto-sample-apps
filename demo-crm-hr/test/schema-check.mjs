// A small checker for the record schemas in src/openapi.mjs: every field is
// there, has its type, format and enum value, and nothing else is there.

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/
const EMAIL = /^[^@\s]+@[^@\s]+\.example$/

function typeOf(value) {
  if (value === null) return 'null'
  if (Number.isInteger(value)) return 'integer'
  return typeof value
}

export function schemaErrors(record, properties) {
  const errors = []
  for (const key of Object.keys(record)) {
    if (!(key in properties)) errors.push(`${key} is not in the schema`)
  }
  for (const [key, spec] of Object.entries(properties)) {
    if (!(key in record)) {
      errors.push(`${key} is missing`)
      continue
    }
    const value = record[key]
    const types = Array.isArray(spec.type) ? spec.type : [spec.type]
    if (!types.includes(typeOf(value))) {
      errors.push(`${key} is ${typeOf(value)}, not ${types.join(' or ')}`)
      continue
    }
    if (value === null) continue
    if (spec.enum && !spec.enum.includes(value)) errors.push(`${key} ${value} is not one of ${spec.enum}`)
    if (spec.format === 'date' && !DATE.test(value)) errors.push(`${key} ${value} is not a date`)
    if (spec.format === 'date-time' && !DATE_TIME.test(value)) errors.push(`${key} ${value} is not a date-time`)
    if (spec.format === 'email' && !EMAIL.test(value)) errors.push(`${key} ${value} is not an .example email`)
    if (spec.format === 'uri' && !URL.canParse(value)) errors.push(`${key} ${value} is not a URL`)
  }
  return errors
}
