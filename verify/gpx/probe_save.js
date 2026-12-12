// Probe: does sys.save persist across reload on file:// if we wait
// for the Emscripten IDBFS sync before reloading?
const { chromium } = require('/home/hatch/workspace/tools/pw-shot/node_modules/playwright-core');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = process.argv[2], title = process.argv[3], engine = process.argv[4];
const OUT = `/home/hatch/workspace/defold/projects/${slug}/verify/gpx`;
const url = `file:///home/hatch/workspace/defold/projects/${slug}/dist/html5/${title.replace(/ /g,'%20')}/index.html`;
async function state(page){ const t=await page.title(); const m={}; t.split('|').forEach(p=>{const kv=p.split('='); if(kv.length===2)m[kv[0]]=kv[1];}); return m; }
async function boot(page){
  await page.goto(url,{waitUntil:'load'}); await sleep(2000);
  await page.evaluate((eng)=>{ const w=document.getElementById('running-from-file-warning'); if(w)w.style.display='none'; EngineLoader.load('canvas',eng); }, engine);
  await sleep(9000);
  for(let i=0;i<300;i++){ const s=await state(page); if(s.screen==='title') return s; await sleep(100); }
  return await state(page);
}
(async()=>{
  const browser=await chromium.launch({executablePath:'/opt/meta-chromium/chrome',args:['--no-sandbox','--disable-dev-shm-usage','--allow-file-access-from-files','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--hatch-webgl-allowed-domains-file='+path.join(OUT,'webgl-policy-all.txt'),'--hatch-webgl-allowed-domains-sha256=8097045f0459c96c4cdc76e3a1af4e0f43f640b4b59c43d6db35e3641c0264c6','--autoplay-policy=no-user-gesture-required','--proxy-server=http://127.0.0.1:3129','--proxy-bypass-list=localhost,127.0.0.1','--ignore-certificate-errors']});
  const page=await browser.newPage({viewport:{width:1136,height:640}});
  page.on('pageerror',e=>console.log('PAGEERROR',e.message.slice(0,200)));
  let s=await boot(page); console.log('boot1',JSON.stringify(s));
  // mute on (m key, held)
  for(let a=0;a<4 && s.muted!=='1';a++){
    await page.keyboard.down('m'); await sleep(2500); await page.keyboard.up('m'); await sleep(1000);
    s=await state(page); console.log('after m attempt',a,'muted',s.muted);
  }
  console.log('waiting 20s for IDBFS sync...');
  await sleep(20000);
  const idb = await page.evaluate(async () => {
    try {
      const dbs = await indexedDB.databases();
      let out = dbs.map(d=>d.name+':'+d.version).join(',');
      for (const d of dbs) {
        out += await new Promise((res)=>{
          const rq = indexedDB.open(d.name);
          rq.onsuccess = () => {
            const db = rq.result; const stores=[...db.objectStoreNames];
            let s=' stores='+stores.join('/');
            let pending=stores.length; if(!pending) return res(s);
            for(const st of stores){
              const tx=db.transaction(st,'readonly'); const os=tx.objectStore(st);
              const kr=os.getAllKeys();
              kr.onsuccess=()=>{ s+=' '+st+' keys='+JSON.stringify(kr.result).slice(0,300); if(--pending===0)res(s); };
              kr.onerror=()=>{ if(--pending===0)res(s); };
            }
          };
          rq.onerror=()=>res(' open-err');
        });
      }
      return out;
    } catch(e){ return 'err '+e.message; }
  });
  console.log('indexedDB databases:', idb);
  s=await boot(page); console.log('boot2 after reload muted=',s.muted, JSON.stringify(s));
  await browser.close();
  console.log(s.muted==='1' ? 'PROBE PASS save persisted' : 'PROBE FAIL save did not persist');
})().catch(e=>{console.error(e);process.exit(2);});
