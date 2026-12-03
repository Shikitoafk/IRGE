"""Panorama, true-door navigation, keyboard, and fallback for the 118 m² demo."""
from playwright.sync_api import sync_playwright, expect
import os,sys
url = sys.argv[1].rstrip('/')
with sync_playwright() as p:
    args = {'executable_path':os.environ['CHROMIUM']} if 'CHROMIUM' in os.environ else {}
    if os.environ.get('QA_PROXY'):
        args.update(proxy={'server':os.environ['HTTPS_PROXY']},args=['--ignore-certificate-errors'])
    browser = p.chromium.launch(**args)
    for width in (320,390,1440):
        page = browser.new_page(viewport={'width':width,'height':860},has_touch=width<480,reduced_motion='reduce')
        page.on('dialog',lambda d:d.dismiss())
        errors = []
        page.on('pageerror',lambda e:errors.append(str(e)))
        api=[]
        page.on('request',lambda r:api.append(r.url) if '/api/plans/match' in r.url else None)
        page.goto(url+'/?demo=118&entry=inside')
        dlg = page.locator('#tourDialog')
        expect(dlg).to_be_visible()
        expect(page.locator('#filmDialog')).to_be_hidden()
        source=page.locator('#tourSceneSource')
        canvas=page.locator('#panoramaView')
        where=page.locator('#tourCurrentPoint')
        next=page.locator('#tourPointNext')
        expect(source).to_have_attribute('data-source','geometry-render',timeout=14000)
        expect(where).to_have_text('Сейчас: Прихожая')
        assert dlg.evaluate('e=>e.scrollWidth===e.clientWidth')
        assert page.evaluate('window.innerWidth===document.documentElement.scrollWidth')
        b = page.locator('#tourDoorTargets').get_by_role('button',name='Перейти: Распределительный холл')
        expect(b).to_be_visible()
        if os.environ.get('QA_SCREENSHOTS'):
            canvas.screenshot(path=f'/tmp/irge-pano-{width}-vestibule.png')
        # No direct jump through a wall from the entryway to the bedroom.
        expect(page.locator('#tourPointMap').get_by_role('button',name='Спальня 1')).to_have_attribute('aria-disabled','true')
        b.click()
        expect(where).to_have_text('Сейчас: Распределительный холл')
        expect(source).to_have_attribute('data-source','geometry-render')
        next.get_by_role('button',name='Спальня 1').click()
        expect(where).to_have_text('Сейчас: Спальня 1')
        expect(source).to_have_attribute('data-source','geometry-render')
        if os.environ.get('QA_SCREENSHOTS'):
            canvas.screenshot(path=f'/tmp/irge-pano-{width}-bedroom.png')
        a=canvas.screenshot()
        canvas.focus()
        page.keyboard.down('ArrowRight')
        page.wait_for_timeout(220)
        page.keyboard.up('ArrowRight')
        b=canvas.screenshot()
        assert a != b, 'camera stayed static'
        next.get_by_role('button',name='Распределительный холл').click()
        next.get_by_role('button',name='Прихожая').click()
        expect(source).to_have_attribute('data-source','geometry-render')
        next.get_by_role('button',name='Гостиная').click()
        expect(where).to_have_text('Сейчас: Гостиная')
        expect(source).to_have_attribute('data-source','geometry-render')
        if os.environ.get('QA_SCREENSHOTS'):
            canvas.screenshot(path=f'/tmp/irge-pano-{width}-living.png')
        next.get_by_role('button',name='Прихожая').click()
        expect(source).to_have_attribute('data-source','geometry-render')
        canvas.focus()
        page.keyboard.press('w')
        expect(where).to_have_text('Сейчас: Распределительный холл')
        expect(source).to_have_attribute('data-source','geometry-render')
        page.click('#tourWalk')
        expect(canvas).to_be_hidden()
        expect(page.locator('#tourView')).to_be_visible()
        assert not errors and not api,(errors,api)
        print(width,'auto-opened 360, door overlay and room traversal, keyboard look/step, model fallback')
        page.close()
    browser.close()
