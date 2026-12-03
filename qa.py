import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

path=Path('IRGE - 3D лаборатория.html').resolve()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',args=['--enable-unsafe-swiftshader','--use-angle=swiftshader'])
 for w in (390,1280):
  x=b.new_page(viewport={'width':w,'height':720},has_touch=w<480)
  errs=[];net=[]
  x.on('pageerror',lambda e:errs.append(str(e)))
  def refuse(r):
   if r.request.url.startswith(('https:','http:')):
    net.append(r.request.url);r.abort()
   else:r.continue_()
  x.route('**/*',refuse)
  x.goto(path.as_uri(),wait_until='domcontentloaded')
  expect(x.locator('body')).to_have_attribute('data-ready','true',timeout=18000)
  x.wait_for_timeout(260)
  scene=x.locator('#stage');can=x.locator('#screen')
  assert x.evaluate('document.documentElement.scrollWidth===innerWidth')
  assert x.evaluate('__irgeView().source')=='1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406'
  assert x.evaluate('__irgeView().position[1]')<0
  if w>500:scene.screenshot(path='check-exterior.png')
  if w>500:
   can.focus();before=x.evaluate('__irgeView().position[1]')
   x.keyboard.down('w');x.wait_for_timeout(800);x.keyboard.up('w')
   assert x.evaluate('__irgeView().position[1]')>before+.18
   x.click('#reset')
   x.click('#go')
   x.wait_for_function('__irgeView().room===2',timeout=22000)
  for name,file in [('Гостиная','living'),('Кухня','kitchen'),('Спальня 1','bedroom'),('Семейный санузел','bathroom')]:
   x.locator('#map').get_by_role('button',name=name,exact=True).click()
   expect(x.locator('#place')).to_have_text(name)
   if w>500:
    x.wait_for_timeout(120);scene.screenshot(path='check-'+file+'.png')
  x.get_by_role('button',name='Облёт').click()
  x.wait_for_function("__irgeView().mode==='aerial' && __irgeView().roofVisible")
  if w>500:scene.screenshot(path='check-orbit.png')
  x.get_by_role('button',name='Снять крышу').click()
  x.wait_for_function("!__irgeView().roofVisible")
  if w>500:scene.screenshot(path='check-cutaway.png')
  x.get_by_role('button',name='Сверху').click()
  x.wait_for_function("__irgeView().mode==='plan' && !__irgeView().roofVisible")
  if w>500:scene.screenshot(path='check-top.png')
  x.locator('#reset').click()
  assert x.evaluate('__irgeView().room')==-1
  assert not errs and not net,(errs,net)
  print(w,'offline WebGL scene, same plan, walk/hotspots, real roof and cutaway')
  x.close()
 b.close()
