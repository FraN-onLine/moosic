// Sound Mosaic - The Creative Mashup Edition (full)
// Utilities and mashup engine are implemented below.

// Float32 -> WAV helper
function floatToWav(float32Array, sampleRate, numOfChan = 1) {
    const buffer = new ArrayBuffer(float32Array.length * 2 + 44);
    const view = new DataView(buffer);
    function writeString(view, offset, string) {
        for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
    }
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + float32Array.length * 2, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numOfChan, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numOfChan * 2, true);
    view.setUint16(32, numOfChan * 2, true);
    view.setUint16(34, 16, true);
    writeString(view, 36, 'data');
    view.setUint32(40, float32Array.length * 2, true);
    let offset = 44;
    for (let i = 0; i < float32Array.length; i++, offset += 2) {
        let s = Math.max(-1, Math.min(1, float32Array[i]));
        view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buffer;
}

class SoundMosaic {
    constructor() {
        this.songs = [];
        this.presets = [];
        this.selectedVibes = new Set();
        this.currentTrackIndex = null;
        this.moodChart = null;
        this.adventures = [];
        this.latestMix = null;
        this.init();
    }

    async init() {
        this.setupEventListeners();
        this.loadFromStorage();
        // load user-provided presets from moosic/presets.json if present
        try { await this.loadExternalPresets(); } catch(e) { /* no external presets */ }
        await this.initPresets();
        this.updateUI();
    }

    async loadExternalPresets(){
        try{
            const resp = await fetch('moosic/presets.json');
            if (!resp.ok) throw new Error('no presets manifest');
            const list = await resp.json();
            if (!Array.isArray(list)) return;
            for (const fname of list){
                try{
                    const path = `moosic/${fname}`;
                    // avoid duplicates
                    if (this.songs.some(s => s.name === fname)) continue;
                    const r = await fetch(path);
                    if (!r.ok) continue;
                    const ab = await r.arrayBuffer();
                    const song = { id: Date.now()+Math.random(), name: fname.replace(/\.(mp3|wav|ogg)$/i,''), data: ab, mime: r.headers.get('Content-Type') || 'audio/mpeg', vibes: [], dateAdded: new Date(), preset: true };
                    this.songs.unshift(song);
                    this.presets.push(song);
                }catch(err){ console.warn('failed to load external preset', fname, err); }
            }
            this.saveToStorage();
        }catch(e){ /* ignore if no manifest */ }
    }

    setupEventListeners() {
        const uploadZone = document.getElementById('uploadZone');
        const fileInput = document.getElementById('fileInput');
        if (uploadZone && fileInput) {
            uploadZone.addEventListener('click', () => fileInput.click());
            uploadZone.addEventListener('dragover', (e) => { e.preventDefault(); uploadZone.classList.add('drag-over'); });
            uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
            uploadZone.addEventListener('drop', (e) => { e.preventDefault(); uploadZone.classList.remove('drag-over'); this.handleFiles(e.dataTransfer.files); });
            fileInput.addEventListener('change', (e) => this.handleFiles(e.target.files));
        }

        document.querySelectorAll('.vibe-btn').forEach(btn => btn.addEventListener('click', (e) => { e.target.classList.toggle('active'); const v = e.target.getAttribute('data-vibe'); if (e.target.classList.contains('active')) this.selectedVibes.add(v); else this.selectedVibes.delete(v); }));

        const advBtn = document.getElementById('generateAdventure'); if (advBtn) advBtn.addEventListener('click', () => this.generateRandomAdventure());
        const spBtn = document.getElementById('generatePlaylist'); if (spBtn) spBtn.addEventListener('click', () => this.generateSmartPlaylist());

        const audio = document.getElementById('audioPlayer'); if (audio) audio.addEventListener('ended', () => this.playNext());

        const snippetRange = document.getElementById('snippetLength'); const snippetLabel = document.getElementById('snippetLenLabel'); if (snippetRange && snippetLabel) snippetRange.addEventListener('input', () => snippetLabel.textContent = snippetRange.value);
        const quick = document.getElementById('quickMashup'); if (quick) quick.addEventListener('click', () => this.generateQuickMashup());
        const sampler = document.getElementById('snippetSampler'); if (sampler) sampler.addEventListener('click', () => this.generateSnippetSampler());
        const morph = document.getElementById('morphMosaic'); if (morph) morph.addEventListener('click', () => this.generateMorphMosaic());
        const download = document.getElementById('downloadMix'); if (download) download.addEventListener('click', () => this.downloadLatestMix());
    }

    handleFiles(files) {
        if (this.selectedVibes.size === 0) { alert('Please select at least one vibe tag before uploading!'); return; }
        Array.from(files).forEach(file => {
            if (file.type.startsWith('audio/') || file.name.match(/\.(mp3|wav|ogg)$/i)) {
                const reader = new FileReader();
                reader.onload = (e) => { const song = { id: Date.now()+Math.random(), name: file.name.replace(/\.(mp3|wav|ogg)$/i,''), data: e.target.result, mime: file.type||'audio/mpeg', vibes: Array.from(this.selectedVibes), dateAdded: new Date(), preset:false }; this.songs.push(song); this.saveToStorage(); this.updateUI(); };
                reader.readAsArrayBuffer(file);
            }
        });
        const fi = document.getElementById('fileInput'); if (fi) fi.value = '';
    }

    updateUI() { this.updateMusicList(); this.updateStats(); this.updateMoodChart(); this.updateInsights(); this.populatePresetSelect(); }

    updateMusicList() {
        const musicList = document.getElementById('musicList'); if (!musicList) return;
        if (!this.songs.length) { musicList.innerHTML = `<div class="empty-state"><div class="empty-state-emoji">🎧</div><p>No songs yet. Upload some music to get started!</p></div>`; return; }
        musicList.innerHTML = this.songs.map((song, i)=>`<div class="music-item" data-index="${i}"><div class="music-item-info"><div class="music-item-title">🎵 ${song.name}${song.preset? ' (preset)':''}</div><div class="music-item-vibes">${(song.vibes||[]).map(v=>{const e={'energetic':'⚡','chill':'😎','melancholic':'💭','uplifting':'☀️','mysterious':'🌙','focus':'🎯'}; return `<span class="vibe-tag">${e[v]||''} ${v}</span>`;}).join('')}</div></div><div class="music-item-controls"><button class="btn btn-primary play-btn">Play</button><button class="btn btn-danger delete-btn">×</button></div></div>`).join('');
        document.querySelectorAll('.play-btn').forEach((b,idx)=>b.addEventListener('click',()=>this.playSong(idx)));
        document.querySelectorAll('.delete-btn').forEach((b,idx)=>b.addEventListener('click',()=>{ this.songs.splice(idx,1); this.saveToStorage(); this.updateUI(); }));
    }

    playSong(index) { const song=this.songs[index]; if (!song) return; const audio=document.getElementById('audioPlayer'); const blob=new Blob([song.data],{type:song.mime||'audio/wav'}); audio.src=URL.createObjectURL(blob); audio.play(); this.currentTrackIndex=index; this.updateCurrentTrack(); }

    updateCurrentTrack() { const ct=document.getElementById('currentTrack'); if (ct && this.currentTrackIndex!==null && this.songs[this.currentTrackIndex]) ct.textContent=this.songs[this.currentTrackIndex].name; }

    playNext(){ if (this.currentTrackIndex!==null && this.currentTrackIndex < this.songs.length-1) this.playSong(this.currentTrackIndex+1); }

    updateStats(){ const t=document.getElementById('totalSongs'); if (t) t.textContent=this.songs.length; const uv=new Set(); this.songs.forEach(s=>(s.vibes||[]).forEach(v=>uv.add(v))); const u=document.getElementById('uniqueVibes'); if (u) u.textContent=uv.size; }

    updateMoodChart(){ const counts={'energetic':0,'chill':0,'melancholic':0,'uplifting':0,'mysterious':0,'focus':0}; this.songs.forEach(s=>(s.vibes||[]).forEach(v=>{ if (counts[v]!==undefined) counts[v]++; })); const ctx=document.getElementById('moodChart'); if (!ctx) return; if (this.moodChart) this.moodChart.destroy(); const colors={'energetic':'#FF6B6B','chill':'#4ECDC4','melancholic':'#95E1D3','uplifting':'#FFE66D','mysterious':'#9D84B7','focus':'#667EEA'}; this.moodChart=new Chart(ctx,{type:'doughnut',data:{labels:Object.keys(counts),datasets:[{data:Object.values(counts),backgroundColor:Object.values(colors),borderColor:'white',borderWidth:2}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom'}}}});
    }

    updateInsights(){ const c=document.getElementById('insightsContainer'); if (!c) return; if (!this.songs.length){ c.innerHTML=`<div class="empty-state"><p>Upload songs to discover your music taste patterns!</p></div>`; return; } const freq={}; this.songs.forEach(s=>(s.vibes||[]).forEach(v=>freq[v]=(freq[v]||0)+1)); const top=Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,3); const insights=[]; if (top.length){ const t=top[0][0]; const e={'energetic':'⚡','chill':'😎','melancholic':'💭','uplifting':'☀️','mysterious':'🌙','focus':'🎯'}; insights.push(`Your vibe is mainly <strong>${e[t]||''} ${t}</strong> 🎯`);} if (this.songs.length>10) insights.push(`You're a dedicated collector with <strong>${this.songs.length}</strong> tracks 🎸`); const avg=(this.songs.reduce((s,so)=>s+(so.vibes?so.vibes.length:0),0)/this.songs.length).toFixed(1); if (avg>2) insights.push(`Your music is <strong>emotionally complex</strong> with ${avg} vibes per track 🦄`); c.innerHTML=`<div style="padding:20px;">${insights.map(i=>`<p style="margin:12px 0;font-size:1.05em;">${i}</p>`).join('')}</div>`; }

    // ---------- Presets ----------
    async initPresets(){
        const templates=[
            {name:'Neon Pulse',duration:6,pattern:[[440,0.6],[660,0.6],[880,0.6],[660,0.6]],vibe:['energetic']},
            {name:'Moon Drift',duration:8,pattern:[[220,1.2],[196,1.2],[174,1.2]],vibe:['mysterious','melancholic']},
            {name:'Sunny Loop',duration:5,pattern:[[523.25,0.5],[659.25,0.5],[783.99,0.5]],vibe:['uplifting'] }
        ];
        for (const t of templates) {
            try {
                // avoid duplicating presets already in storage
                const presetName = `preset - ${t.name}`;
                if (this.songs.some(s => s.preset && s.name === presetName)) continue;
                const wav=this.createPresetWav(t);
                const song={id:Date.now()+Math.random(),name:presetName,vibes:t.vibe||[],dateAdded:new Date(),data:wav,mime:'audio/wav',preset:true};
                this.songs.unshift(song);
                this.presets.push(song);
            } catch(e) { console.warn('preset fail',e); }
        }
        this.saveToStorage();
    }

    createPresetWav(template){ const sr=44100; const duration=template.duration||4; const len=Math.floor(sr*duration); const data=new Float32Array(len); let pos=0; for (const seg of template.pattern){ const freq=seg[0]; const segDur=seg[1]||0.5; const segLen=Math.floor(segDur*sr); for (let i=0;i<segLen&&(pos+i)<len;i++){ const t=i/sr; const env=Math.sin((Math.PI/2)*Math.min(1,(i/(segLen*0.15))))*Math.sin((Math.PI/2)*Math.max(0,1-(i/(segLen*0.8)))); data[pos+i]+=0.18*Math.sin(2*Math.PI*freq*t)*env; } pos+=segLen; } for (let i=0;i<len;i++) if (!isFinite(data[i])) data[i]=0; return floatToWav(data,sr); }

    populatePresetSelect(){ const sel=document.getElementById('presetSelect'); if (!sel) return; const first=sel.querySelector('option'); sel.innerHTML=''; if (first) sel.appendChild(first); this.presets.forEach(p=>{ const o=document.createElement('option'); o.value=p.id; o.textContent=p.name.replace('preset - ',''); sel.appendChild(o); }); }

    // ---------- Audio helpers ----------
    async decodeSongToAudioBuffer(song){ const ac=new (window.AudioContext||window.webkitAudioContext)(); try{ const ab=await ac.decodeAudioData(song.data.slice(0)); ac.close(); return ab;}catch(e){ac.close(); throw e;} }

    sliceAudioBuffer(audioBuffer,startSec,durationSec){ const sr=audioBuffer.sampleRate; const startSample=Math.floor(startSec*sr); const len=Math.floor(durationSec*sr); const ch=audioBuffer.numberOfChannels; const out=new AudioBuffer({length:len,numberOfChannels:ch,sampleRate:sr}); for (let c=0;c<ch;c++){ const src=audioBuffer.getChannelData(c); const dst=out.getChannelData(c); for (let i=0;i<len;i++) dst[i]=src[startSample+i]||0; } return out; }

    concatAudioBuffers(buffers){ if (!buffers.length) return null; const sr=buffers[0].sampleRate; const ch=buffers[0].numberOfChannels; const total=buffers.reduce((s,b)=>s+b.length,0); const out=new AudioBuffer({length:total,numberOfChannels:ch,sampleRate:sr}); let off=0; for (const b of buffers){ for (let c=0;c<ch;c++) out.getChannelData(c).set(b.getChannelData(c),off); off+=b.length; } return out; }

    mixAudioBuffersLayered(buffers,overlap=0.5){ if (!buffers.length) return null; const sr=buffers[0].sampleRate; const ch=buffers[0].numberOfChannels; let total=buffers[0].length; for (let i=1;i<buffers.length;i++) total+=Math.floor(buffers[i].length*(1-overlap)); const out=new AudioBuffer({length:total,numberOfChannels:ch,sampleRate:sr}); let cursor=0; for (const b of buffers){ for (let c=0;c<ch;c++){ const outC=out.getChannelData(c); const bC=b.getChannelData(c); for (let i=0;i<b.length;i++) outC[cursor+i]=(outC[cursor+i]||0)+bC[i]; } cursor+=Math.floor(b.length*(1-overlap)); } for (let c=0;c<ch;c++){ const d=out.getChannelData(c); let m=0; for (let i=0;i<d.length;i++) m=Math.max(m,Math.abs(d[i])); if (m>1) for (let i=0;i<d.length;i++) d[i]/=m; } return out; }

    audioBufferToWav(audioBuffer){ const ch=audioBuffer.numberOfChannels; const inter=new Float32Array(audioBuffer.length*ch); let idx=0; for (let i=0;i<audioBuffer.length;i++) for (let c=0;c<ch;c++) inter[idx++]=audioBuffer.getChannelData(c)[i]; return floatToWav(inter,audioBuffer.sampleRate,ch); }
    // --- Helpers for smarter selection and crossfade concatenation ---
    songVibeScore(song, selectedVibes){ if (!selectedVibes || selectedVibes.size===0) return 0; const s = song.vibes||[]; let score=0; for (const v of s) if (selectedVibes.has(v)) score++; return score; }

    pickSongsByVibe(count, includePresetId){
        // prioritize songs that share vibes with selectedVibes
        const selected = this.selectedVibes;
        let pool = this.songs.slice();
        if (includePresetId && includePresetId!=='none'){
            const pidx = pool.findIndex(s=>String(s.id)===String(includePresetId));
            if (pidx!==-1){ const p = pool.splice(pidx,1)[0]; pool.unshift(p); }
        }
        pool = pool.map(s=>({s,score:this.songVibeScore(s,selected)})).sort((a,b)=>b.score-a.score);
        const chosen=[];
        let i=0;
        while(chosen.length<count && i<pool.length){ chosen.push(pool[i].s); i++; }
        return chosen;
    }

    concatWithCrossfade(buffers, crossfadeSec=0.6){
        if (!buffers || buffers.length===0) return null;
        const sr = buffers[0].sampleRate;
        const ch = buffers[0].numberOfChannels;
        const crossS = Math.floor(crossfadeSec * sr);
        // compute total length
        let total = buffers.reduce((sum,b)=>sum + b.length, 0) - crossS*(buffers.length-1);
        const out = new AudioBuffer({ length: total, numberOfChannels: ch, sampleRate: sr });
        let cursor = 0;
        for (let bi=0; bi<buffers.length; bi++){
            const b = buffers[bi];
            for (let c=0;c<ch;c++){
                const outC = out.getChannelData(c);
                const bC = b.getChannelData(c);
                for (let i=0;i<b.length;i++){
                    const pos = cursor + i;
                    if (bi>0 && i < crossS){ // overlap region at start of this buffer
                        const fadeIn = i / crossS;
                        outC[pos] = (outC[pos]||0) * (1 - fadeIn) + bC[i] * fadeIn;
                    } else {
                        outC[pos] = (outC[pos]||0) + bC[i];
                    }
                }
            }
            cursor += b.length - crossS;
        }
        // normalize
        for (let c=0;c<ch;c++){ const d = out.getChannelData(c); let m=0; for (let i=0;i<d.length;i++) m=Math.max(m, Math.abs(d[i])); if (m>1) for (let i=0;i<d.length;i++) d[i] /= m; }
        return out;
    }

    async generateSnippetSampler(){
        const snippet = Number(document.getElementById('snippetLength').value) || 3;
        const total = Math.max(8, Number(document.getElementById('mashupLength').value) || 24);
        const count = Math.max(3, Math.ceil(total / snippet));
        if (this.songs.length < 2) return alert('Upload at least 2 songs for snippet sampler');
        const includePreset = document.getElementById('presetSelect') ? document.getElementById('presetSelect').value : 'none';
        const picks = this.pickSongsByVibe(count, includePreset);
        const snippets = [];
        for (const s of picks){
            try{
                const ab = await this.decodeSongToAudioBuffer(s);
                const maxStart = Math.max(0, ab.duration - snippet);
                const start = Math.random() * maxStart;
                snippets.push(this.sliceAudioBuffer(ab, start, snippet));
            }catch(e){ console.warn('snippet decode failed', e); }
        }
        if (!snippets.length) return alert('Could not decode snippets');
        const final = this.concatWithCrossfade(snippets, Math.min(1, snippet*0.3));
        const wav = this.audioBufferToWav(final);
        this.latestMix = wav;
        this.registerMixAsSong(wav, 'Snippet Sampler Mix');
        document.getElementById('mashupStatus').textContent = `Generated ${snippets.length} snippets (${Math.round(final.duration)}s).`;
    }

    async generateQuickMashup(){
        const snippet = Number(document.getElementById('snippetLength').value) || 3;
        const total = Math.max(10, Number(document.getElementById('mashupLength').value) || 24);
        const count = Math.max(4, Math.ceil(total / snippet));
        if (this.songs.length < 2) return alert('Upload at least 2 songs for quick mashup');
        const includePreset = document.getElementById('presetSelect') ? document.getElementById('presetSelect').value : 'none';
        const picks = this.pickSongsByVibe(count, includePreset);
        const snippets = [];
        for (const s of picks){
            try{
                const ab = await this.decodeSongToAudioBuffer(s);
                const maxStart = Math.max(0, ab.duration - snippet);
                const start = Math.random() * maxStart;
                snippets.push(this.sliceAudioBuffer(ab, start, snippet));
            }catch(e){ console.warn('quick mashup decode failed', e); }
        }
        if (!snippets.length) return;
        const final = this.concatWithCrossfade(snippets, Math.min(1.2, snippet*0.4));
        const wav = this.audioBufferToWav(final);
        this.latestMix = wav;
        this.registerMixAsSong(wav, 'Quick Mashup');
        document.getElementById('mashupStatus').textContent = `Quick mashup created — ${Math.round(final.duration)}s (${snippets.length} parts).`;
    }

    async generateMorphMosaic(){
        const snippet = Number(document.getElementById('snippetLength').value) || 4;
        const total = Math.max(12, Number(document.getElementById('mashupLength').value) || 30);
        const layers = 3;
        if (this.songs.length < 3) return alert('Upload at least 3 songs for morph mosaic');
        const includePreset = document.getElementById('presetSelect') ? document.getElementById('presetSelect').value : 'none';
        const picks = this.pickSongsByVibe(layers, includePreset);
        const parts = [];
        for (const s of picks){
            try{
                const ab = await this.decodeSongToAudioBuffer(s);
                // take a longer excerpt
                const start = Math.max(0, (ab.duration - snippet) * Math.random());
                parts.push(this.sliceAudioBuffer(ab, start, snippet));
            }catch(e){ console.warn('morph decode failed', e); }
        }
        if (!parts.length) return;
        // layer them with overlap for a morph feel
        const layered = this.mixAudioBuffersLayered(parts, 0.55);
        const final = this.concatWithCrossfade([layered], 0.6) || layered;
        const wav = this.audioBufferToWav(final);
        this.latestMix = wav;
        this.registerMixAsSong(wav, 'Morph Mosaic');
        document.getElementById('mashupStatus').textContent = `Morph mosaic ready — ${Math.round(final.duration)}s.`;
    }

    registerMixAsSong(wav,title){ const song={id:Date.now()+Math.random(),name:title,data:wav,mime:'audio/wav',vibes:[],dateAdded:new Date(),preset:false}; this.songs.unshift(song); this.saveToStorage(); this.updateUI(); this.playSong(0); }

    downloadLatestMix(){ if (!this.latestMix) return alert('No mix generated yet'); const blob=new Blob([this.latestMix],{type:'audio/wav'}); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='moosic-mix.wav'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); }

    // ---------- Adventures (unchanged) ----------
    generateRandomAdventure(){ if (this.songs.length<2) return alert('Upload at least 2 songs to generate an adventure!'); const size=Math.min(5,this.songs.length); const playlist=[]; const used=new Set(); while (playlist.length<size){ const idx=Math.floor(Math.random()*this.songs.length); if (!used.has(idx)){ playlist.push(this.songs[idx]); used.add(idx); } } const titles=['Midnight Vibes Journey 🌙','Energy Burst Expedition ⚡','Melancholic Explorer 💭','Sonic Paradise Adventure 🎪','Random Shuffle Quest 🎲','Mystery Playlist ✨']; const adv={id:Date.now(),title:titles[Math.floor(Math.random()*titles.length)],playlist,createdAt:new Date()}; this.adventures.push(adv); this.renderAdventure(adv); }

    generateSmartPlaylist(){ if (this.songs.length<2) return alert('Upload at least 2 songs to create a playlist!'); const groups={}; this.songs.forEach(s=>{ if (s.vibes && s.vibes.length){ const p=s.vibes[0]; groups[p]=groups[p]||[]; groups[p].push(s); }}); const vibes=Object.keys(groups); if (!vibes.length) return; const playlist=[]; const maxPerVibe=Math.ceil(Math.min(8,this.songs.length)/vibes.length); vibes.forEach(v=>{ const arr=groups[v]; for (let i=0;i<Math.min(maxPerVibe,arr.length);i++) playlist.push(arr[i]); }); for (let i=playlist.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [playlist[i],playlist[j]]=[playlist[j],playlist[i]]; } const adv={id:Date.now(),title:'🎨 Curated Vibe Mix',playlist,createdAt:new Date()}; this.adventures.push(adv); this.renderAdventure(adv); }

    renderAdventure(adventure){ const container=document.getElementById('adventuresContainer'); if (container.querySelector('.empty-state')) container.innerHTML=''; const el=document.createElement('div'); el.className='adventure-item'; el.innerHTML=`<div class="adventure-title">${adventure.title}</div><div class="adventure-songs">🎵 ${adventure.playlist.length} songs</div>`; el.addEventListener('click',()=>this.playAdventure(adventure)); container.appendChild(el); }

    playAdventure(adventure){ if (adventure.playlist.length>0){ const start=this.songs.indexOf(adventure.playlist[0]); if (start!==-1) this.playSong(start); } }

    // ---------- Storage (localStorage primary, IndexedDB fallback) ----------
    async openIDB(){
        return new Promise((res,rej)=>{
            if (!window.indexedDB) return rej(new Error('IndexedDB not supported'));
            const r = indexedDB.open('soundMosaicDB', 1);
            r.onupgradeneeded = (ev) => {
                const db = ev.target.result;
                if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
            };
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
        });
    }

    async idbSaveAll(songs){
        try{
            const db = await this.openIDB();
            const tx = db.transaction('songs','readwrite');
            const store = tx.objectStore('songs');
            await new Promise((res,rej)=>{
                tx.oncomplete = res; tx.onerror = rej;
                for (const s of songs){
                    const copy = Object.assign({}, s);
                    if (copy.data && copy.data instanceof ArrayBuffer) {
                        copy.data = copy.data;
                    } else if (copy.data && copy.data.buffer) {
                        copy.data = copy.data.buffer;
                    } else if (copy.data && Array.isArray(copy.data)) {
                        copy.data = new Uint8Array(copy.data).buffer;
                    }
                    store.put(copy);
                }
            });
            db.close();
        }catch(e){ console.warn('idb save failed',e); throw e; }
    }

    async idbLoadAll(){
        try{
            const db = await this.openIDB();
            const tx = db.transaction('songs','readonly');
            const store = tx.objectStore('songs');
            const all = await new Promise((res,rej)=>{ const r = store.getAll(); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
            db.close();
            this.songs = all.map(item=>({ id:item.id, name:item.name, vibes:item.vibes||[], dateAdded: item.dateAdded? new Date(item.dateAdded) : new Date(), mime:item.mime||'audio/wav', data: item.data instanceof ArrayBuffer ? item.data : (item.data && item.data.buffer) || new Uint8Array(item.data||[]).buffer, preset:item.preset||false }));
            this.presets = this.songs.filter(x=>x.preset);
        }catch(e){ console.warn('idb load failed',e); }
    }

    saveToStorage(){
        try{
            const data=this.songs.map(s=>({id:s.id,name:s.name,vibes:s.vibes,dateAdded:s.dateAdded,mime:s.mime,data:Array.from(new Uint8Array(s.data)),preset:s.preset}));
            localStorage.setItem('soundMosaicSongs',JSON.stringify(data));
            localStorage.removeItem('soundMosaicUseIDB');
        }catch(e){
            console.warn('localStorage failed, switching to IndexedDB',e);
            try{ this.idbSaveAll(this.songs); localStorage.setItem('soundMosaicUseIDB','1'); }catch(ie){ console.error('both storage methods failed',ie); }
        }
    }

    loadFromStorage(){
        try{
            const useIDB = localStorage.getItem('soundMosaicUseIDB') === '1';
            if (useIDB){ this.idbLoadAll(); return; }
            const s=localStorage.getItem('soundMosaicSongs'); if (!s) return; const data=JSON.parse(s);
            this.songs=data.map(item=>({ id:item.id,name:item.name,vibes:item.vibes||[],dateAdded:new Date(item.dateAdded),mime:item.mime||'audio/wav',data:new Uint8Array(item.data).buffer,preset:item.preset||false }));
            this.presets=this.songs.filter(x=>x.preset);
        }catch(e){ console.warn('load failed',e); }
    }

    // ---------- Runtime self-test ----------
    async runSelfTest(){
        try{
            const status = document.getElementById('mashupStatus');
            if (!this.songs.length){ if (status) status.textContent = 'No songs yet — upload something to try mashups.'; return; }
            const song = this.songs[0];
            try{ await this.decodeSongToAudioBuffer(song); if (status) status.textContent = 'Ready — presets loaded and audio decode OK.'; }catch(e){ if (status) status.textContent = 'Loaded but failed to decode audio in this browser (check formats).'; console.warn('decode test failed', e); }
        }catch(e){ console.warn('selfTest error', e); }
    }
}

if (!window.__soundMosaicInitialized) {
    window.__soundMosaicInitialized = true;
    document.addEventListener('DOMContentLoaded',()=>new SoundMosaic());
}
