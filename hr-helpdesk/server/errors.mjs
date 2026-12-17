// A user-facing error: an HTTP status, one plain sentence, and a code the page can act on.
export class AppError extends Error {
  constructor(status, message, code, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

// The sentences the helpdesk answers with, in one place.
export const SAY = {
  hrNotConnected: 'Connect BambooHR first, on the Connections page.',
  handbookNotConnected: 'Connect Google Drive to ask about policies.',
  noPolicy: 'The handbook has no policy on that, so I sent your question to HR.',
  pay: 'I don\'t answer pay questions, so I sent yours to HR.',
  otherEmployee: 'I can only show your own HR details. Ask HR for anyone else\'s.',
  askedForHr: 'I sent your question to HR.',
  noKey: 'Set ANTHROPIC_API_KEY on the server to ask questions.',
  aiKey: 'The AI key is wrong. Check ANTHROPIC_API_KEY on the server.',
  aiBusy: 'The AI is busy. Try again in a minute.',
  aiFailed: 'The AI couldn\'t answer that. Try asking another way.',
  noHandbookFolder: 'Google Drive has no folder called Handbook. Make one and put the policy docs in it, or set HANDBOOK_FOLDER_ID on the server.',
  wrongHandbookFolder: 'The folder in HANDBOOK_FOLDER_ID isn\'t in Google Drive. Check the id on the server.',
  emptyHandbook: 'The Handbook folder in Google Drive has no Google Docs in it yet.',
  unknownEmployee: 'That person isn\'t in BambooHR any more. Choose someone else.',
}
