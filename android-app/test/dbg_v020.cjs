const { chromium } = require('C:/Users/ccchf/AppData/Local/Doubao/User Data/Profile 2/.doubao/agent_mode/workspace/ui_test_runner/node_modules/playwright-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/app/src/main/assets/www';
const MOCK_INIT = 'C:/Users/ccchf/Doubao/chats/2026-12-24/new-chat/A7C-LUT-App/test/mock_camera_init.js';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const mime = { '.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.raw':'application/octet-stream','.bin':'application/octet-stream','.json':'application/json','.png':'image/png','.jpg':'image/jpeg' };
const server = http.createServer((req,res)=>{const p=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]));if(!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream','Cache-Control':'no-store'});fs.createReadStream(p).pipe(res);});
(async()=>{
  await new Promise(r=>server.listen(8771,'127.0.0.1',r));
  const browser = await chromium.launch({executablePath:EDGE, headless:true, args:['--no-sandbox','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});
  const ctx = await browser.newContext({viewport:{width:1280,height:1000}});
  const page = await ctx.newPage();
  page.on('pageerror', e=>console.log('PAGEERROR:', e.message));
  page.on('console', m=>{ if(m.type()==='error'||m.type()==='warning') console.log('CONSOLE',m.type(),m.text()); });
  await page.addInitScript({path: MOCK_INIT});
  await page.goto('http://127.0.0.1:8771/index.html', {waitUntil:'load'});
  await page.waitForFunction(()=>document.documentElement.dataset.ready==='1');
  await page.click('[data-page="transfer"] [data-open="transfer-connect"]');
  await page.waitForSelector('lut-transfer-connect');
  await page.click('lut-transfer-connect [data-role="connect"]');
  await page.waitForTimeout(3500);
  const out = await page.evaluate(()=>({
    logs: window.LutLog.getLogs().map(e=>`${e.level} [${e.component}] ${e.action} :: ${e.detail}`),
    gallery: (()=>{const g=document.querySelector('lut-transfer-gallery'); return g?{hidden:g.hidden, cards:g.querySelectorAll('.lut-photo-card').length, empty:g.querySelector('[data-role="empty"]')?.textContent}:null;})(),
    connect: document.querySelector('lut-transfer-connect')?.textContent.replace(/\s+/g,' ').trim().slice(0,400),
    mockLog: window.__mockLog.slice(-20),
  }));
  console.log(JSON.stringify(out, null, 2));
  await browser.close(); server.close();
})();