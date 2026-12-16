export const stations = [
  { id:'classics', fm:'88.1', name:'Christmas Classics', note:'The songs that bring it all back.' },
  { id:'vintage', fm:'92.4', name:'Vintage December', note:'Crooner voices and old records.' },
  { id:'jazz', fm:'96.7', name:'Christmas Jazz', note:'Swing, jazz and a quiet corner table.' },
  { id:'modern', fm:'101.2', name:'Modern Christmas', note:'Holiday favorites from this century.' },
  { id:'silent', fm:'104.5', name:'Silent Night', note:'Carols and softer arrangements.' },
  { id:'lofi', fm:'108.0', name:'Christmas Lo-fi', note:'A softer soundtrack for a winter evening.' },
  { id:'all', fm:null, name:'Everything Christmas', note:'The entire collection.' },
]
export const stationTracks = (tracks, id) => id === 'all' ? tracks : tracks.filter(track => track.station === id)
