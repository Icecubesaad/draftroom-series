"""Install playwright, then run python verify_workflow.py. Add --live for the published preview."""
import os,sys,threading,http.server,json,tempfile
from functools import partial
from pathlib import Path as P
from playwright.sync_api import sync_playwright,expect
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(P(__file__).resolve().parent)))
threading.Thread(target=server.serve_forever,daemon=True).start()
n='Draftroom'
with tempfile.TemporaryDirectory() as temp:
 url='http://127.0.0.1:'+str(server.server_port)+'/'
 if '--live' in sys.argv:
  url='https://icecubesaad.github.io/draftroom-series/'
 with sync_playwright() as pl:
  b=pl.chromium.launch(channel=os.getenv('PW_CHANNEL') or None,headless=True)
  for w in [1440,390]:
   p=b.new_page(viewport={'width':w,'height':920},device_scale_factor=1)
   errors=[]
   p.on('pageerror',lambda ex:errors.append(str(ex)[:140]))
   p.on('response',lambda r: print('asset',r.status,r.url[:120]) if r.status>=400 and '/api/' not in r.url else None)
   p.set_default_timeout(20000)
   p.goto(url)
   def snap(l):
    p.wait_for_timeout(300)
    p.screenshot(path=str(P(os.getenv('PROOF_DIR',temp),f'{n}-{l}-{w}.png')),animations='disabled')
    assert p.evaluate('document.documentElement.scrollWidth')<=w+1
   try:
    p.click('#final-ban')
    expect(p.locator('#both-sides')).to_be_visible(timeout=40000)
    expect(p.locator('body')).to_contain_text('Game 5')
    print(p.locator('#both-sides').inner_text(),flush=True)
    p.wait_for_timeout(500)
    expect(p.locator('#both-sides')).to_contain_text('Milio')
    snap('proof')
    with p.expect_download() as dl:p.click('#coach-notes')
    assert 'Game 5' in P(dl.value.path()).read_text(encoding='utf8')
    p.select_option('#path-b',p.locator('#path-a').input_value())
    expect(p.locator('#both-sides')).to_be_hidden()
    p.reload()
    expect(p.locator('#final-ban')).to_be_hidden()
    expect(p.locator('body')).to_contain_text('Game 5')

    assert not errors,errors
    print(n,w,'verified',flush=True)
   except:
    print(errors,p.locator('body').inner_text()[:1300],flush=True)
    raise
   p.close()
  b.close()
 server.shutdown()
