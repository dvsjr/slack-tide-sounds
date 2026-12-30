(() => {
  'use strict';
  const {shows, songs} = window.ARCHIVE;
  const $ = id => document.getElementById(id);
  const number = value => value.toLocaleString('en-US');
  const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const normalized = text => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const icon = name => `<i data-lucide="${name}"></i>`;
  const refreshIcons = () => window.lucide?.createIcons();
  let saved = new Set();
  try { const stored = JSON.parse(localStorage.getItem('slack-tide-saved') || '[]'); if (Array.isArray(stored)) saved = new Set(stored.filter(id => Number.isInteger(id) && songs[id])); } catch {}
  let view = 'songs', page = 1, currentRows = [], currentShows = [], detailStack = [], toastTimer;
  const pageSize = 40;
  const songSearch = songs.map(s => normalized(s.artist + ' ' + s.title));
  const showSearch = shows.map(s => normalized(s.date + ' ' + s.host + ' ' + s.tracks.map(id => songSearch[id]).join(' ')));
  const tag = song => song.role === 'possible-theme' ? '<span class="role-tag">Possible theme</span>' : song.role === 'advertisement' ? '<span class="role-tag ad">Advertisement</span>' : '';
  const saveButton = song => `<button class="icon-button ${saved.has(song.id) ? 'is-saved' : ''}" data-save="${song.id}" aria-pressed="${saved.has(song.id)}" aria-label="${saved.has(song.id) ? 'Unsave' : 'Save'} ${escape(song.title)}" title="${saved.has(song.id) ? 'Remove from saved songs' : 'Save song'}">${icon('heart')}</button>`;
  const listen = song => `<a class="listen-link ${song.apple ? '' : 'search-link'}" href="${escape(song.apple || 'https://music.apple.com/us/search?term=' + encodeURIComponent(song.artist + ' ' + song.title))}" target="_blank" rel="noopener" title="${song.apple ? 'Open the Apple Music catalog link' : 'Search Apple Music for this song'}">${icon(song.apple ? 'headphones' : 'search')}<span>${song.apple ? 'Apple Music' : 'Search Apple'}</span></a>`;
  const selectedShows = () => shows.filter(show => (!$('year').value || String(show.year) === $('year').value) && (!$('host').value || show.host === $('host').value));
  const tokens = () => normalized($('search').value.trim()).split(/\s+/).filter(Boolean);
  const matches = (text, terms) => terms.every(term => text.includes(term));
  const allowed = song => ($('include-ads').checked || song.role !== 'advertisement') && (!$('exclude-themes').checked || view !== 'popular' || song.role !== 'possible-theme');
  const shortDate = show => new Date(show.iso + 'T12:00:00Z').toLocaleDateString('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  const settings = {
    songs: ['THE COLLECTION','Have a browse through the playlists.',''],
    shows: ['WEEK BY WEEK','Inside every show.','The original lineups, in their original order.'],
    popular: ['ON REPEAT','Check on faves','Play counts across the archived shows.'],
    saved: ['YOUR COLLECTION','Worth another listen.','A few favorites to come back to.'],
  };
  function toast(message) { $('toast').textContent = message; $('toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 2800); }
  function setView() {
    const candidate = location.hash.slice(1).split('?')[0];
    view = settings[candidate] ? candidate : 'songs';
    page = 1;
    const [kicker,title,description] = settings[view];
    $('view-kicker').textContent = kicker; $('view-title').textContent = title; $('view-description').textContent = description;
    $('view-description').hidden = !description;
    document.querySelectorAll('[data-view]').forEach(link => { const active = link.dataset.view === view; link.classList.toggle('active', active); if (active) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current'); });
    $('sort').innerHTML = view === 'shows' ? '<option value="recent">Newest first</option><option value="oldest">Oldest first</option>' : '<option value="recent">Recently played</option><option value="plays">Most played</option><option value="title">Song A–Z</option><option value="artist">Artist A–Z</option>';
    $('sort').value = view === 'popular' ? 'plays' : 'recent';
    $('sort').disabled = view === 'popular';
    $('theme-control').hidden = view !== 'popular'; $('ranking-note').hidden = view !== 'popular';
    $('search').placeholder = view === 'shows' ? 'Search shows, songs or artists…' : 'Search songs or artists…';
    render();
  }
  function render() {
    const filteredShows = selectedShows(), ids = new Set(filteredShows.map(s => s.id)), terms = tokens();
    $('saved-count').textContent = saved.size || '';
    $('ranking-note').innerHTML = icon('info') + ($('include-ads').checked ? ' Advertisement included and labeled. ' : ' Confirmed advertisement excluded. ') + 'Possible themes are labeled using their opening or closing placement.';
    $('reset').hidden = !($('year').value || $('host').value || $('search').value || $('include-ads').checked || (view === 'popular' && $('exclude-themes').checked));
    if (view === 'shows') {
      currentShows = filteredShows.filter(show => matches(showSearch[show.id], terms));
      currentShows.sort((a,b) => $('sort').value === 'oldest' ? a.iso.localeCompare(b.iso) : b.iso.localeCompare(a.iso));
      currentRows = [];
      $('result-count').textContent = `${number(currentShows.length)} ${currentShows.length === 1 ? 'show' : 'shows'}`;
      clampPage(currentShows.length);
      const visible = currentShows.slice((page-1)*pageSize, page*pageSize);
      $('results').innerHTML = visible.length ? visible.map(show => {
        const d = new Date(show.iso+'T12:00:00Z');
        const tracks = show.tracks.filter(id => allowed(songs[id]));
        return `<article class="show-row"><div class="date-block"><b>${d.getUTCDate()}</b><span>${d.toLocaleDateString('en-US',{month:'short',timeZone:'UTC'})} ${show.year}</span></div><div><button class="show-title" data-show="${show.id}">${escape(show.host)}</button><p class="show-description">${escape(tracks.slice(0,4).map(id => songs[id].artist).join(' · '))}</p></div><span class="show-total">${tracks.length} songs</span><button class="icon-button show-open" data-show="${show.id}" title="Open the ${escape(show.date)} lineup" aria-label="Open the ${escape(show.date)} lineup">${icon('list-music')}</button></article>`;
      }).join('') : empty('No shows found.','Try another artist, date, host or year.');
      paginate(currentShows.length);
    } else {
      currentRows = songs.filter(song => allowed(song) && (view !== 'saved' || saved.has(song.id)) && matches(songSearch[song.id], terms)).map(song => ({song, plays: song.plays.filter(play => ids.has(play.show))})).filter(row => row.plays.length);
      const sort = $('sort').value;
      currentRows.sort((a,b) => {
        if (sort === 'plays') return b.plays.length-a.plays.length || a.song.artist.localeCompare(b.song.artist) || a.song.title.localeCompare(b.song.title);
        if (sort === 'title') return a.song.title.localeCompare(b.song.title) || a.song.artist.localeCompare(b.song.artist);
        if (sort === 'artist') return a.song.artist.localeCompare(b.song.artist) || a.song.title.localeCompare(b.song.title);
        const first = a.plays[0], second = b.plays[0];
        return shows[second.show].iso.localeCompare(shows[first.show].iso)
          || first.show - second.show || first.position - second.position;
      });
      const playCount = currentRows.reduce((n,row) => n + row.plays.length,0);
      $('result-count').textContent = `${number(currentRows.length)} ${currentRows.length === 1 ? 'song' : 'songs'} · ${number(playCount)} logged ${playCount === 1 ? 'play' : 'plays'}`;
      clampPage(currentRows.length);
      const visible = currentRows.slice((page-1)*pageSize,page*pageSize);
      $('results').innerHTML = visible.length ? `<table class="songs-table"><thead><tr><th class="col-number" scope="col">${view === 'popular' ? '#' : ''}</th><th class="col-song" scope="col">SONG / ARTIST</th><th class="col-count" scope="col">PLAYS</th><th class="col-date" scope="col">LAST PLAYED</th><th class="col-listen" scope="col">LISTEN</th><th class="col-save" scope="col"><span class="sr-only">Save</span></th></tr></thead><tbody>${visible.map((row,i) => {
        const {song,plays} = row;
        const rank = view === 'popular' ? 1 + currentRows.findIndex(r => r.plays.length === plays.length) : (page-1)*pageSize+i+1;
        return `<tr><td class="col-number">${rank}</td><td class="col-song"><button class="song-title" data-song="${song.id}">${escape(song.title)}</button><span class="artist">${escape(song.artist)}</span>${tag(song)}</td><td class="col-count"><span class="count-badge">${plays.length}</span></td><td class="col-date"><span class="last-date">${shortDate(shows[plays[0].show])}</span></td><td class="col-listen">${listen(song)}</td><td class="col-save">${saveButton(song)}</td></tr>`;
      }).join('')}</tbody></table>` : empty(view === 'saved' && !saved.size ? 'Your collection starts here.' : 'No songs found.', view === 'saved' && !saved.size ? 'Save a song with the heart beside its name.' : 'Try another search or reset the filters.');
      paginate(currentRows.length);
    }
    $('export').disabled = view === 'shows' ? !currentShows.length : !currentRows.length;
    refreshIcons();
  }
  function clampPage(total) { page = Math.max(1, Math.min(page, Math.ceil(total/pageSize) || 1)); }
  function empty(title,text) { return `<div class="empty-state">${icon(view === 'saved' ? 'heart' : 'search')}<h3>${title}</h3><p>${text}</p></div>`; }
  function paginate(total) {
    const pages = Math.ceil(total/pageSize);
    $('pagination').innerHTML = pages > 1 ? `<span>${number((page-1)*pageSize+1)}–${number(Math.min(page*pageSize,total))} of ${number(total)}</span><div class="pagination-controls"><button data-page="${page-1}" ${page===1?'disabled':''}>Previous</button><button data-page="${page+1}" ${page===pages?'disabled':''}>Next</button></div>` : '';
  }
  function showDetail(type,id) {
    detailStack.push({type,id}); renderDetail();
    if (!$('detail').open) $('detail').showModal();
    else $('detail').scrollTop = 0;
  }
  function renderDetail() {
    const item = detailStack.at(-1); if (!item) return;
    const back = detailStack.length > 1 ? `<button class="text-button" data-detail-back>Back</button>` : '';
    if (item.type === 'song') {
      const song = songs[item.id], plays = song.plays;
      const opening = plays.filter(p => p.position === 1).length;
      const closing = plays.filter(p => shows[p.show].tracks.length - p.position < 3).length;
      const roleNote = song.role === 'advertisement' ? '<p class="detail-note ad">Confirmed advertisement. Excluded from music rankings by default.</p>' : song.role === 'possible-theme' ? `<p class="detail-note">Possible theme music: ${opening ? `${opening} of ${plays.length} entries are first in the lineup.` : `${closing} of ${plays.length} entries are among the final three tracks.`} Placement suggests a recurring role; it does not confirm one.</p>` : '';
      $('detail-body').innerHTML = `${back}<p class="eyebrow">SONG HISTORY</p><h2 class="detail-title">${escape(song.title)}</h2><p class="detail-artist">${escape(song.artist)}</p>${roleNote}<div class="detail-actions">${listen(song)}${saveButton(song)}</div>${song.apple ? '<p class="detail-note neutral">This Apple Music link comes from the Spinitron catalog lookup. The destination recording has not been independently verified.</p>' : ''}<div class="detail-summary"><div><strong>${plays.length}</strong><span>Logged plays</span></div><div><strong>${new Set(plays.map(p=>p.show)).size}</strong><span>Shows</span></div><div><strong>${new Set(plays.map(p=>shows[p.show].year)).size}</strong><span>Years</span></div></div><h3 class="history-title">Every appearance</h3><p class="artist">Lineup position, from opening to closing.</p>${plays.map(p => {
        const show=shows[p.show], percent = show.tracks.length > 1 ? (p.position-1)/(show.tracks.length-1)*100 : 0;
        return `<div class="history-row"><div><button data-show="${show.id}">${escape(show.date)}</button><span class="history-host">${escape(show.host)}</span></div><div class="position-bar" style="--position:${percent}%" role="img" aria-label="Position ${p.position} of ${show.tracks.length}"></div><span class="position-label">${p.position} of ${show.tracks.length}</span></div>`;
      }).join('')}`;
    } else {
      const show = shows[item.id];
      const ads = show.tracks.filter(id => songs[id].role === 'advertisement').length;
      const shown = show.tracks.map((id,index)=>({id,position:index+1})).filter(({id}) => $('include-ads').checked || songs[id].role !== 'advertisement');
      $('detail-body').innerHTML = `${back}<p class="eyebrow">THE SHOW LINEUP</p><h2 class="detail-title">${escape(show.date)}</h2><p class="detail-artist">${escape(show.host)} · ${shown.length} entries</p>${ads && !$('include-ads').checked ? '<p class="detail-note neutral">One confirmed advertisement is hidden. Positions retain the original lineup numbering.</p>' : ''}<button class="export-button" data-export-show="${show.id}">${icon('download')} Export this show</button><ol class="lineup">${shown.map(({id,position}) => {
        const song = songs[id];
        return `<li class="${song.role === 'advertisement' ? 'ad-row' : ''}"><span class="lineup-pos">${position}</span><div><button class="song-title" data-song="${id}">${escape(song.title)}</button><span class="artist">${escape(song.artist)}</span>${tag(song)}</div>${saveButton(song)}</li>`;
      }).join('')}</ol>`;
    }
    refreshIcons();
  }
  function toggleSaved(id) {
    const next = new Set(saved);
    if (next.has(id)) next.delete(id); else next.add(id);
    try { localStorage.setItem('slack-tide-saved',JSON.stringify([...next])); } catch { toast('Browser storage is unavailable. This save lasts for this visit.'); saved=next; render(); renderDetail(); return; }
    saved=next; toast(saved.has(id) ? 'Added to saved songs' : 'Removed from saved songs'); render(); if ($('detail').open) renderDetail();
  }
  function download(lines,name) {
    const link=document.createElement('a'), url=URL.createObjectURL(new Blob([lines.join('\n')+'\n'],{type:'text/plain;charset=utf-8'}));
    link.href=url; link.download=name; document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Song list exported');
  }
  document.addEventListener('click',event => {
    const target=event.target.closest('button'); if (!target || target.disabled) return;
    if (target.hasAttribute('data-save')) toggleSaved(Number(target.dataset.save));
    else if (target.hasAttribute('data-song')) showDetail('song',Number(target.dataset.song));
    else if (target.hasAttribute('data-show')) showDetail('show',Number(target.dataset.show));
    else if (target.hasAttribute('data-page')) { page=Number(target.dataset.page); render(); $('archive').scrollIntoView({behavior:'smooth'}); }
    else if (target.hasAttribute('data-detail-back')) { detailStack.pop(); renderDetail(); $('detail').scrollTop=0; }
    else if (target.hasAttribute('data-export-show')) {
      const show=shows[Number(target.dataset.exportShow)];
      download(show.tracks.filter(id => $('include-ads').checked || songs[id].role !== 'advertisement').map(id=>songs[id].artist+' - '+songs[id].title),`slack-tide-${show.iso}.txt`);
    }
  });
  $('export').addEventListener('click', () => {
    const list=view === 'shows' ? currentShows.flatMap(show=>show.tracks.filter(id=>allowed(songs[id])).map(id=>songs[id])) : currentRows.map(row=>row.song);
    download(list.map(song=>song.artist+' - '+song.title),`slack-tide-${view}${$('year').value ? '-'+$('year').value : ''}.txt`);
  });
  $('close-detail').addEventListener('click', ()=>$('detail').close());
  $('detail').addEventListener('close',()=>{detailStack=[];});
  $('detail').addEventListener('click',event=>{if(event.target===$('detail')) { const rect=$('detail').getBoundingClientRect(); if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom) $('detail').close(); }});
  for (const id of ['search','year','host','sort','exclude-themes','include-ads']) $(id).addEventListener(id==='search'?'input':'change',()=>{page=1;render();});
  $('reset').addEventListener('click',()=>{for(const id of ['search','year','host']) $(id).value=''; $('include-ads').checked=false; $('exclude-themes').checked=false; page=1;render();});
  $('year').insertAdjacentHTML('beforeend',[...new Set(shows.map(s=>s.year))].sort((a,b)=>b-a).map(year=>`<option>${year}</option>`).join(''));
  $('host').insertAdjacentHTML('beforeend',[...new Set(shows.map(s=>s.host))].sort().map(host=>`<option value="${escape(host)}">${escape(host)}</option>`).join(''));
  const music = songs.filter(s=>s.role!=='advertisement');
  const stats=[[number(shows.length),'shows'],[number(music.length),'songs'],[number(new Set(music.map(s=>normalized(s.artist))).size),'artists'],[number(music.reduce((n,s)=>n+s.plays.length,0)),'music entries']];
  $('stats').innerHTML=stats.map(([value,label])=>`<div class="stat"><strong>${value}</strong><span>${label}</span></div>`).join('');
  window.addEventListener('hashchange',setView);
  setView();
})();
