import test from 'node:test'
import assert from 'node:assert/strict'
import { moderateLetter } from '../shared/moderation.js'

for (const [status,examples] of Object.entries({
  approved:['Merry Christmas. May your days be warm and bright.', 'I miss the snow and the lights of December.','Wishing you peace in 2027!'],
  pending:['You are a stupid loser.', 'Click here for a free giveaway!', 'Meet me at example.com for more.', 'f.u.c.k this whole thing', 'My phone is hidden in this letter.', 'sale sale sale sale'],
  rejected:['My number is 123-456-7890', 'Email me at hello@example.com', 'Join https://example.com now', 'Here is <b>markup</b>']
})) {
  test(status,()=>{for (const body of examples) assert.equal(moderateLetter(body,'India'),status,body)})
}
test('country is screened too',()=>assert.equal(moderateLetter('May you have a wonderful winter.','Click here'),'pending'))
