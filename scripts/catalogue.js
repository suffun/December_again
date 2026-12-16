import { readFile, writeFile, rename } from 'node:fs/promises'
import { stations } from '../frontend/stations.js'

const file = new URL('../frontend/catalogue.json',import.meta.url)
const catalogue = JSON.parse(await readFile(file,'utf8'))
const key = process.env.YOUTUBE_DATA_API_KEY
const publicCheck = process.argv.includes('--public')
const inputFile = process.argv.slice(2).find(arg => arg !== '--public')
const inputs = inputFile ? JSON.parse(await readFile(inputFile,'utf8')) : []
const accepted = new Map()
const recordings = new Set()
const slug = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')

for (const input of [...catalogue,...inputs]) {
  const {id,title,artist,station,genre,era,mood} = input
  if (typeof id !== 'string' || !/^[\w-]{11}$/.test(id) ||
      [title,artist,genre,era,mood].some(value => typeof value !== 'string' || !value.trim()) ||
      !stations.some(item => item.id === station && item.id !== 'all'))
    throw new Error(`Invalid catalogue entry: ${JSON.stringify(input)}`)
  const recording = `${slug(title)}/${slug(artist)}`
  if (accepted.has(id) || recordings.has(recording)) continue
  recordings.add(recording)
  accepted.set(id,{...input,id,title,artist,station,genre,era,mood,
    source:`https://www.youtube.com/watch?v=${id}`,
    thumbnail:`https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
    duration:input.duration ?? null,availability:input.availability ?? 'unverified'})
}

if (key) {
  const ids = [...accepted.keys()]
  for (let offset=0; offset<ids.length; offset+=50) {
    const batch = ids.slice(offset,offset+50)
    const params = new URLSearchParams({key,part:'snippet,status,contentDetails',id:batch.join(',')})
    const response = await fetch(`https://www.googleapis.com/youtube/v3/videos?${params}`,{signal:AbortSignal.timeout(15000)})
    if (!response.ok) throw new Error(`YouTube validation failed (HTTP ${response.status}).`)
    const payload = await response.json()
    const found = new Map(payload.items.map(item => [item.id,item]))
    for (const id of batch) {
      const entry = accepted.get(id)
      const item = found.get(id)
      if (!item) {entry.availability='unavailable';continue}
      entry.availability = item.status.embeddable && item.status.privacyStatus === 'public' ? 'embeddable' : 'unavailable'
      entry.youtubeTitle = item.snippet.title
      entry.youtubeChannel = item.snippet.channelTitle
      entry.regionRestriction = item.contentDetails.regionRestriction ?? null
      const match = item.contentDetails.duration?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/)
      entry.duration = match ? Number(match[1]||0)*3600+Number(match[2]||0)*60+Number(match[3]||0) : null
      entry.checkedAt = new Date().toISOString()
    }
  }
} else if (publicCheck) {
  const entries = [...accepted.values()]
  for (let offset=0; offset<entries.length; offset+=14) {
    await Promise.all(entries.slice(offset,offset+14).map(async entry => {
      const params = new URLSearchParams({format:'json',url:entry.source})
      const response = await fetch(`https://www.youtube.com/oembed?${params}`,{signal:AbortSignal.timeout(12000)})
      if ([401,403,404].includes(response.status)) {
        entry.availability = 'oembed-unavailable'
      } else {
        if (!response.ok) throw new Error(`YouTube oEmbed failed (HTTP ${response.status}).`)
        const video = await response.json()
        if (!video.title || !video.author_name || !video.html) throw new Error(`Incomplete YouTube response for ${entry.id}.`)
        entry.youtubeTitle = video.title
        entry.youtubeChannel = video.author_name
        if (entry.availability !== 'embeddable') entry.availability = 'oembed-confirmed'
      }
      entry.oembedCheckedAt = new Date().toISOString()
    }))
  }
} else if (inputFile) {
  throw new Error('Use --public or set YOUTUBE_DATA_API_KEY to verify imported recordings.')
}

const result = [...accepted.values()]
if (!inputFile && result.length !== catalogue.length) throw new Error('The catalogue contains duplicate recordings.')
if (key || publicCheck) {
  const temporary = new URL('./catalogue.tmp.json',file)
  await writeFile(temporary,JSON.stringify(result,null,2)+'\n')
  await rename(temporary,file)
}
const counts = Object.groupBy(result,entry => entry.availability)
console.log(`${result.length} unique recordings`,Object.fromEntries(Object.entries(counts).map(([status,entries]) => [status,entries.length])))
if (key || publicCheck) console.log('Review YouTube titles and channels before publishing catalogue additions.')
