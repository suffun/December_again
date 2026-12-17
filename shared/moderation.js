// Both backends call this after validating field types, lengths and the honeypot.
const contact = /[@＠]|https?:|www\.|(?:\p{N}[\s.()+-]*){7,}|\b\d{1,6}\s+[\p{L} ]{2,35}\s(?:st(?:reet)?|r(?:d|oad)|ave(?:nue)?|lane|drive|boulevard)\b/iu
const abuse = /\b(?:fuck\w*|bitch\w*|cunt|kike|nigg(?:er|a)|faggot|kill yourself|kys|asshole|idiot|loser|moron|stupid|bastard|shit\w*|slut|whore|porn|nudes?|sex(?:ual)?|rape|suicide|hate you|go die|kill you|hurt you|you should die)\b/iu
const solicitation = /\b(?:whatsapp|telegram|snapchat|instagram|discord|paypal|venmo|cashapp|crypto|bitcoin|casino|promo|giveaway|onlyfans|subscribe|discount|buy now|click here|free money|send money|earn money|act now|limited offer|double your|win a|prize|investment opportunity|make money|gift cards?|wire transfer|follow me|dm me|contact me|call me|text me|email me|my (?:name|address|phone|number|school) is|i live at)\b/iu
const suspicious = /\p{Cf}|\p{Sc}|\d{5}|(.)\1{6,}|\b(\w+)(?:\s+\2){3,}\b|[\p{L}\p{N}]\.[\p{L}]{2,}|\b(?:dot|at)\s+(?:com|net|gmail|yahoo|outlook)\b|\[dot\]|\(dot\)|\b(?:com|org|net)\s*\//iu

export function moderateLetter(body,country='') {
  const text = (body+'\n'+country).normalize('NFKC')
  if (contact.test(text) || /[<>]/.test(text)) return 'rejected'
  // Normalize punctuation for phrase matching while retaining the original for display.
  const words = text.replace(/[^\p{L}\p{N}]+/gu,' ').trim()
  if (abuse.test(words) || solicitation.test(words) || suspicious.test(text) ||
      /\b(?:f[\W_]*u[\W_]*c[\W_]*k|b[1i!]tch|sh[1!]t|f[\W_]+ck)\b/iu.test(text) ||
      !/\p{L}{3}/u.test(body) || /(?:\b\p{L}\s+){3}\p{L}\b/iu.test(words)) return 'pending'
  return 'approved'
}
