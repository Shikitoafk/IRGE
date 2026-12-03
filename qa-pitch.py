"""Run the fixed pitch route from online URL and/or a file URI."""
import os
import sys
import zipfile
import json
from playwright.sync_api import sync_playwright, expect

launch = {'executable_path': os.environ['CHROMIUM']} if 'CHROMIUM' in os.environ else {}
if os.environ.get('QA_PROXY'):
    launch.update(proxy={'server':os.environ['HTTPS_PROXY']},args=['--ignore-certificate-errors'])
with sync_playwright() as p:
    b=p.chromium.launch(**launch)
    for url in sys.argv[1:]:
        for width in (320,390,1440):
            page=b.new_page(viewport={'width':width,'height':840},has_touch=width<480,accept_downloads=True,ignore_https_errors=True)
            external=[]; errors=[]; unexpected=[]
            def no_network(r):
                if r.request.url.startswith(('http:', 'https:')):
                    external.append(r.request.url); r.abort()
                else:
                    r.continue_()
            if url.startswith('file:'):
                page.route('**/*',no_network)
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('request',lambda req:unexpected.append(req.url) if '/api/plans/match' in req.url or '.bin' in req.url else None)
            page.goto(url,wait_until='domcontentloaded',timeout=20000)
            d=page.locator('#tourDialog')
            src=page.locator('#tourSceneSource')
            now=page.locator('#tourCurrentPoint')
            walk=page.locator('#panoramaView')
            expect(d).to_have_attribute('data-pitch','true')
            expect(now).to_have_text('Сейчас: Перед домом')
            expect(src).to_have_attribute('data-source','geometry-render',timeout=15000)
            expect(page.locator('#tourWalk')).to_be_hidden()
            expect(page.locator('#tourView')).to_be_hidden()
            expect(walk).to_be_visible()
            assert d.evaluate('e=>e.scrollWidth===e.clientWidth')
            assert walk.bounding_box()['height']>=420
            if os.environ.get('QA_SCREENSHOTS'):
                d.screenshot(path=f'/tmp/irge-pitch-{width}-outside.png')
            d.get_by_role('button',name='Зайти внутрь').click()
            expect(now).to_have_text('Сейчас: Прихожая')
            expect(src).to_have_attribute('data-source','geometry-render')
            d.get_by_role('button',name='В гостиную').click()
            expect(now).to_have_text('Сейчас: Гостиная')
            expect(src).to_have_attribute('data-source','geometry-render')
            assert d.get_attribute('data-moving') is None
            before=walk.screenshot()
            walk.focus()
            page.keyboard.down('ArrowLeft')
            page.wait_for_timeout(140)
            page.keyboard.up('ArrowLeft')
            assert walk.screenshot()!=before
            if os.environ.get('QA_SCREENSHOTS'):
                d.screenshot(path=f'/tmp/irge-pitch-{width}-inside.png')
            d.get_by_role('button',name='Открыть 2D-план').click()
            expect(d).to_be_hidden()
            expect(page.locator('#to2d')).to_have_attribute('aria-pressed','true')
            expect(page.locator('#summary')).to_contain_text('118 м²')
            expect(page.locator('#plan svg')).to_contain_text('Гостиная')
            page.get_by_role('button',name='Пакет инженеру').click()
            with page.expect_download() as got:
                page.get_by_role('button',name='Скачать ZIP').click()
            with zipfile.ZipFile(got.value.path()) as z:
                assert z.testzip() is None
                g=json.loads(z.read('04-concept.json'))
                assert g['geometry']['conceptFootprintSqM']==118
            assert not unexpected and not external and not errors,(unexpected,external,errors)
            print(width, 'offline' if url.startswith('file:') else 'served', 'three camera points, real manual look, exact plan, ZIP, no depth warping')
            page.close()
    b.close()
