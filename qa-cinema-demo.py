"""Test film → exact 3D → engineer export and preservation of the user's brief."""
import os
import sys
import json
import zipfile
from playwright.sync_api import expect, sync_playwright

url = sys.argv[1].rstrip('/')
launch = {"executable_path": os.environ["CHROMIUM"]} if "CHROMIUM" in os.environ else {}
with sync_playwright() as p:
    browser = p.chromium.launch(**launch)
    for width in (320, 390, 1440):
        page = browser.new_page(viewport={"width": width, "height": 840},
                                has_touch=width < 480, accept_downloads=True)
        errors, api_requests = [], []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', lambda r: api_requests.append(r.url) if '/api/plans/match' in r.url else None)
        personal = {'area': 143, 'bed': 4, 'bath': 2, 'utility': False, 'family': 4}
        page.add_init_script("""(() => {if(!localStorage.getItem('shanyraq-brief-v1'))localStorage.setItem('shanyraq-brief-v1', JSON.stringify(""" + json.dumps(personal) + """));})()""")
        page.goto(url + '/?demo=118')
        film = page.locator('#filmDialog')
        expect(film).to_be_visible()
        expect(page.locator('#welcome')).to_be_hidden()
        before = page.evaluate("localStorage.getItem('shanyraq-brief-v1')")
        page.wait_for_function("document.getElementById('film').readyState > 0")
        assert 25 < page.locator('#film').evaluate('e=>e.duration') < 26
        assert film.evaluate('e=>e.scrollWidth===e.clientWidth')
        if os.environ.get('QA_SCREENSHOTS'):
            film.screenshot(path=f'/tmp/irge-pin-film-{width}.png')
        page.get_by_role('button', name='Открыть этот дом в 3D').click()
        expect(film).to_be_hidden()
        expect(page.locator('#assistantTitle')).to_have_text('Дом из демо IRGE')
        expect(page.locator('#assistantTitle')).to_be_focused()
        expect(page.locator('#to3d')).to_have_attribute('aria-pressed','true')
        expect(page.locator('#compareSection')).to_be_hidden()
        assert page.evaluate('window.innerWidth===document.documentElement.scrollWidth')
        assert page.evaluate('async()=>await IRGEPanoramaPlan.hash(options[selected])===IRGECinema.hash')
        page.click('#to2d')
        expect(page.locator('#plan')).to_contain_text('Распределительный холл')
        page.click('#tourOpen')
        expect(page.locator('#tourCurrentPoint')).to_have_text('Сейчас: Прихожая')
        page.locator('#tourPointNext').get_by_role('button',name='Распределительный холл').click()
        page.locator('#tourPointNext').get_by_role('button',name='Спальня 1').click()
        expect(page.locator('#tourCurrentPoint')).to_have_text('Сейчас: Спальня 1')
        page.keyboard.press('Escape')
        page.click('#engineerPreview')
        expect(page.locator('#engineerVariant')).to_have_text('План из ролика')
        with page.expect_download() as dl:
            page.click('#engineerPack')
        with zipfile.ZipFile(dl.value.path()) as z:
            assert z.testzip() is None
            g = json.loads(z.read('04-concept.json'))
            assert g['geometry']['width']==11.548 and g['geometry']['depth']==10.218
            assert [x['name'] for x in g['rooms'][:3]]==['Прихожая','Распределительный холл','Гостиная']
        page.keyboard.press('Escape')
        assert before == page.evaluate("localStorage.getItem('shanyraq-brief-v1')")
        assert not api_requests,api_requests
        api_requests.clear()
        page.click('#resume')
        expect(page.locator('#assistantTitle')).to_have_text('План вашего дома')
        expect(page.locator('#briefStatus')).to_contain_text('143 м²')
        expect(page.locator('#planOrigin')).not_to_contain_text('Исходная 3D-модель')
        assert page.evaluate("JSON.parse(localStorage.getItem('shanyraq-brief-v1')).area")==143
        assert not errors,errors
        print(width, 'video plays, exact geometry, usable room tour, engineer ZIP, personal brief preserved')
        page.close()
    page = browser.new_page()
    page.goto(url + '/')
    page.click('#filmFromIntro')
    expect(page.locator('#filmDialog')).to_be_visible()
    page.click('#filmClose')
    expect(page.locator('#welcome')).to_be_visible()
    expect(page.locator('#filmFromIntro')).to_be_focused()
    page.click('#filmFromIntro')
    page.click('#filmHouse')
    expect(page.locator('#welcome')).to_be_hidden()
    expect(page.locator('#to3d')).to_have_attribute('aria-pressed','true')
    page.goto(url + '/?demo=118&view=3d')
    expect(page.locator('#filmDialog')).to_be_hidden()
    expect(page.locator('#assistantTitle')).to_have_text('Дом из демо IRGE')
    browser.close()
