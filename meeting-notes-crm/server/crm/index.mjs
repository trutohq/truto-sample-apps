// One shape for every CRM the app can write to:
// { app, label, contactsOnDeal, needsLastName,
//   readDeals(), readContacts(), readStages(), readDeal(id),
//   updateDeal(id, fields, key), createContact(deal, person, key) }.
// To add a CRM, add a file next to these with the same shape and a line below.
import { createHubspot } from './hubspot.mjs'
import { createSalesforce } from './salesforce.mjs'

export const CRM_APPS = {
  hubspot: createHubspot,
  salesforce: createSalesforce,
}

export const isCrm = (integration) => Object.hasOwn(CRM_APPS, integration)

export function createCrm(truto, integration, accountId) {
  if (!isCrm(integration)) throw new Error(`No CRM adapter for ${integration}`)
  return CRM_APPS[integration](truto, accountId)
}
