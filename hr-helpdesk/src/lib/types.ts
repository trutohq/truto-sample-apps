// What the helpdesk's server answers. The browser never sees the Truto token,
// the AI key, or another person's records.

export interface AppStatus {
  key: 'hr' | 'handbook'
  integration: string
  label: string
  description: string
  account: { id: string; status: 'connected' | 'reconnect' } | null
}

export interface AccountsResponse {
  demo: boolean
  apps: AppStatus[]
}

export interface Employee {
  id: string
  name: string
  jobTitle: string | null
}

export interface EmployeesResponse {
  employees: Employee[]
}

export interface Answer {
  answer: string
  source: { title: string; url: string } | null
  sentToHr: boolean
}

export interface InboxItem {
  id: string
  at: string
  employeeName: string
  question: string
  reason: string
}

export interface InboxResponse {
  items: InboxItem[]
}

// One exchange on the Ask page: the question, then the answer or the error.
export interface Turn {
  id: number
  question: string
  answer: Answer | null
  error: unknown
}
