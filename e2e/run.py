"""Tests navigateur. Lancer : python3 e2e/run.py (Playwright + Chromium requis).
Google est simulé : aucune donnée ne sort de la machine."""
import json, re, sys, threading, functools, pathlib
from datetime import datetime
from urllib.parse import unquote, urlparse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/'

SPEECH = """window.SpeechRecognition = window.webkitSpeechRecognition = class {
  start() { setTimeout(() => {
    if (window.__micBlocked) this.onerror({ error: 'not-allowed' });
    else this.onresult({ results: [[{ transcript: window.__said }]] });
    this.onend(); }, 20); } };"""

def confirme(page):
    """Une heure dite sans matin ni soir : on touche le premier choix proposé."""
    page.locator('.ask button').first.click()

def shot(page, name):
    if SHOTS: page.screenshot(path=str(SHOTS / f'{name}.png'))

def new_page(browser, errors, dark=False, workers='block', lang='fr-CA', ua=None):
    # Le service worker est bloqué sauf pour son propre test : il contournerait le faux Google.
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, color_scheme='dark' if dark else 'light', locale=lang, service_workers=workers, user_agent=ua)
    ctx.add_init_script(SPEECH)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    return page

def card(page, section, text):
    return page.locator(f'[data-section="{section}"] .card', has_text=text)

def swipe(page, locator, dx):
    locator.locator('.front').evaluate("el => el.scrollIntoView({block: 'center'})")   # hors de la barre du bas
    box = locator.locator('.front').bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + dx / 2, y, steps=4); page.mouse.move(x + dx, y, steps=4); page.mouse.up()

def demo(browser, errors):
    page = new_page(browser, errors)
    page.goto(URL + '?demo')
    expect(card(page, 'overdue', 'bibliothèque')).to_be_visible()
    expect(card(page, 'unassigned', 'bacs')).to_be_visible()
    shot(page, 'accueil')

    swipe(page, card(page, 'mine', 'Glisse-moi'), -160)
    expect(card(page, 'mine', 'Glisse-moi')).to_have_count(0)
    page.locator('#toast button').click()                      # Annuler
    expect(card(page, 'mine', 'Glisse-moi')).to_have_count(1)

    swipe(page, card(page, 'unassigned', 'bacs'), -160)        # Je m'en occupe
    expect(card(page, 'mine', 'bacs')).to_have_count(1)
    swipe(page, card(page, 'overdue', 'bibliothèque'), 160)    # Demain
    expect(card(page, 'overdue', 'bibliothèque')).to_have_count(0)
    expect(card(page, 'mine', 'bibliothèque')).to_have_count(1)
    card(page, 'mine', 'bacs').locator('.check').click()
    expect(card(page, 'mine', 'bacs')).to_have_count(0)
    expect(card(page, 'done', 'bacs')).to_have_count(1)        # cochée : reste visible

    page.locator('#add').click()                               # dictée : confirmation obligatoire
    page.evaluate("window.__said = 'appeler le garage demain à 10h'")
    page.locator('.mic').click()
    expect(page.locator('input[name="Tâche"]')).to_have_value('appeler le garage')
    expect(page.locator('input[name="time"]')).to_have_value('10:00')
    expect(page.locator('.chips')).to_contain_text("Voici ce que j'ai compris")
    expect(page.locator('.card', has_text='garage')).to_have_count(0)
    shot(page, 'dictee')
    confirme(page)
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(card(page, 'mine', 'appeler le garage')).to_have_count(1)

    front = card(page, 'mine', 'garage').locator('.front')     # appui long = détail
    front.evaluate("el => el.scrollIntoView({block: 'center'})")
    box = front.bounding_box()
    page.mouse.move(box['x'] + 100, box['y'] + 20); page.mouse.down(); page.wait_for_timeout(700); page.mouse.up()
    expect(page.locator('dialog dt')).to_have_count(21)
    page.get_by_role('button', name='Modifier').click()
    page.locator('select[name="Priorité"]').select_option('Haute')
    page.get_by_role('button', name='Enregistrer').click()
    expect(card(page, 'mine', 'garage')).to_contain_text('Haute')

    page.locator('#add').click()                               # rendez-vous toujours assigné
    page.locator('select[name="Type"]').select_option('Rendez-vous')
    assert 'Non assigné' not in page.locator('select[name="Assigné à"] option').all_inner_texts()
    for i in range(1):
        page.get_by_role('button', name='Fermer').click()

    for i in range(11):
        page.locator('#add').click()
        page.locator('input[name="Tâche"]').fill(f'série {i:02d}')
        page.get_by_role('button', name='Ajouter', exact=True).click()
    page.locator('[data-tab="all"]').click()
    expect(page.locator('[data-section="allTasks"] .pager')).to_contain_text('Page 1 sur 2')
    expect(page.locator('[data-section="allTasks"] .card')).to_have_count(10)
    page.locator('[data-tab="search"]').click()
    page.locator('#query').fill('clinique')
    expect(page.locator('[data-section="search"] .card')).to_have_count(1)

    page.locator('[data-tab="home"]').click()
    css = lambda name: page.evaluate(f"getComputedStyle(document.documentElement).getPropertyValue('--{name}').trim()")
    assert css('bg') == '#141518'                              # sombre par défaut, même si l'appareil est en clair
    page.locator('#settings').click()
    page.locator('#mode').select_option('light')
    assert css('bg') == '#f4f4f5'
    page.get_by_role('button', name='Framboise').click()
    expect(page.get_by_role('button', name='Framboise')).to_have_attribute('aria-pressed', 'true')
    assert css('accent') == '#be185d', css('accent')
    page.locator('#mode').select_option('auto')
    assert css('bg') == '#f4f4f5'
    page.locator('#dialog').get_by_role('button', name='Fermer').click()

    page.locator('#add').click()                               # membres : ajout, renommage, suppression
    page.locator('input[name="Tâche"]').fill('brouillon gardé')
    page.locator('#dialog').get_by_role('button', name='Membres').click()
    page.locator('#newperson').fill('Robin')
    page.get_by_role('button', name='Ajouter un membre').click()
    expect(page.locator('.people tr[data-name="Robin"]')).to_be_visible()
    expect(page.locator('select[name="Assigné à"] option[value="Robin"]')).to_have_count(1)
    page.locator('#newperson').fill('robin')
    page.get_by_role('button', name='Ajouter un membre').click()
    expect(page.locator('#people .error')).to_contain_text('déjà')
    page.get_by_role('button', name='Renommer Sam').click()
    page.get_by_label('Nouveau nom de Sam').fill('Samuel')
    page.get_by_role('button', name='OK').click()
    expect(page.locator('.people tr[data-name="Samuel"]')).to_be_visible()
    shot(page, 'membres')
    page.get_by_role('button', name='Supprimer Robin').click()
    page.locator('.people').get_by_role('button', name='Supprimer', exact=True).click()
    expect(page.locator('select[name="Assigné à"] option[value="Robin"]')).to_have_count(0)
    page.get_by_role('button', name='Terminé').click()
    expect(page.locator('input[name="Tâche"]')).to_have_value('brouillon gardé')
    page.locator('#dialog').get_by_role('button', name='Fermer').click()

    plantes = card(page, 'mine', 'Arroser les plantes')        # récurrente : la suivante apparaît
    plantes.locator('.check').click()
    expect(page.locator('#toast')).to_contain_text('Prochaine :')
    page.locator('[data-tab="all"]').click()
    page.locator('[data-tab="search"]').click()
    page.locator('#query').fill('plantes')
    expect(page.locator('[data-section="search"] .card')).to_have_count(2)
    page.locator('[data-tab="home"]').click()

    dark = new_page(browser, errors, dark=True)
    dark.goto(URL + '?demo')
    expect(dark.locator('.card').first).to_be_visible()
    shot(dark, 'sombre')
    print('OK  mode démo : gestes, annulation, dictée, détail, modification, pages, recherche, thèmes')

class FakeGoogle:
    """Feuilles en mémoire, avec les droits de partage appliqués comme le ferait Google."""
    def __init__(self):
        self.sheets, self.gemini_calls, self.user, self.down, self.denied = {}, [], ('alex@exemple.test', 'Alex'), False, False
        self.calendars, self.events, self.serial, self.revoked = [], {}, 0, False
        self.prefix, self.shares, self.share_denied = 'feuille', [], False
        # strict : comme drive.file, le partage ne suffit pas, il faut avoir créé ou confirmé le tableau.
        self.strict, self.grants = False, set()

    def agenda(self, req, reply):
        if self.revoked: return reply({'error': {'message': 'insufficient scopes'}}, 403)
        path = urlparse(req.url).path
        if path.endswith('/calendarList'): return reply({'items': self.calendars})
        if path.endswith('/calendars'):
            self.calendars.append({**req.post_data_json, 'id': 'agenda1'})
            return reply(self.calendars[-1])
        eid = path.split('/events/')[1] if '/events/' in path else None
        if req.method == 'GET':                                  # comme Google : seulement les événements du tableau demandé
            board = re.search(r'privateExtendedProperty=board=([^&]+)', unquote(req.url)).group(1)
            return reply({'items': [e for e in self.events.values() if e['extendedProperties']['private']['board'] == board]})
        if req.method == 'DELETE':
            del self.events[eid]
            return reply({})
        # Comme le vrai Google : une heure sans décalage exige son fuseau.
        start = req.post_data_json['start']
        if 'dateTime' in start and not start.get('timeZone'):
            return reply({'error': {'message': 'Missing time zone definition for start time.'}}, 400)
        if not eid:
            self.serial += 1
            eid = f'ev{self.serial}'
        self.events[eid] = {**req.post_data_json, 'id': eid}
        return reply(self.events[eid])

    def rights(self, sid):
        sheet = self.sheets.get(sid)
        if self.strict and (self.user[0], sid) not in self.grants: return None
        return sheet and sheet['access'].get(self.user[0])

    def handle(self, route):
        req, url = route.request, unquote(route.request.url)
        if self.down: return route.abort('internetdisconnected')
        def reply(body, status=200):
            route.fulfill(status=status, content_type='application/json', body=json.dumps(body), headers={'access-control-allow-origin': '*'})
        if self.denied: return reply({'error': {'message': 'Invalid Credentials'}}, 401)
        if 'calendar/v3' in url: return self.agenda(req, reply)
        if 'fake/grant' in url:                                  # la fenêtre de Google : elle ne montre que ce qu'on peut voir
            sid = url.split('id=')[1]
            ok = self.user[0] in self.sheets.get(sid, {}).get('access', {})
            if ok: self.grants.add((self.user[0], sid))
            return reply({'ok': ok})
        if 'userinfo' in url: return reply({'email': self.user[0], 'given_name': self.user[1]})
        if 'generativelanguage' in url:
            self.gemini_calls.append(req.headers.get('x-goog-api-key'))
            out = {'Tâche': 'Acheter du lait', 'Catégorie': 'Courses', 'Priorité': 'Haute'}
            return reply({'candidates': [{'content': {'parts': [{'text': json.dumps(out)}]}}]})
        if 'drive/v3/files?' in url:
            return reply({'files': [{'id': k, 'name': v['title']} for k, v in self.sheets.items() if self.user[0] in v['access']]})
        if '/permissions' in url:
            if self.share_denied: return reply({'error': {'message': 'sharing blocked'}}, 403)
            sid, body = re.search(r'files/([^/?]+)', url).group(1), req.post_data_json
            self.shares.append((sid, body, url))
            self.sheets[sid]['access'][body['emailAddress']] = body['role']
            return reply({'id': 'permission'})
        if 'drive/v3' in url:
            sid = re.search(r'files/([^?]+)', url).group(1)
            return reply({'capabilities': {'canEdit': self.rights(sid) == 'writer'}})
        assert req.headers.get('authorization') == 'Bearer jeton'
        path = urlparse(req.url).path
        if req.method == 'POST' and path.endswith('/spreadsheets'):
            body = req.post_data_json
            sid = f'{self.prefix}{len(self.sheets) + 1}'
            self.sheets[sid] = {'title': body['properties']['title'], 'access': {self.user[0]: 'writer'},
                                'tabs': {s['properties']['title']: [] for s in body['sheets']}}
            self.grants.add((self.user[0], sid))
            return reply({'spreadsheetId': sid})
        sid = path.split('/spreadsheets/')[1].split('/')[0].split(':')[0]
        if not self.rights(sid): return reply({'error': {'message': 'The caller does not have permission'}}, 403)
        sheet = self.sheets[sid]
        if req.method == 'GET' and '/values/' not in path:
            return reply({'properties': {'title': sheet['title']}, 'sheets': [{'properties': {'sheetId': i, 'title': t}} for i, t in enumerate(sheet['tabs'])],
                          'developerMetadata': sheet.get('meta', [])})
        if req.method == 'POST' and self.rights(sid) != 'writer': return reply({'error': {'message': 'read only'}}, 403)
        if path.endswith(f'{sid}:batchUpdate') and 'updateSpreadsheetProperties' in req.post_data_json['requests'][0]:
            sheet['title'] = req.post_data_json['requests'][0]['updateSpreadsheetProperties']['properties']['title']
            return reply({})
        if path.endswith(f'{sid}:batchUpdate') and 'createDeveloperMetadata' in req.post_data_json['requests'][0]:
            entries = sheet.setdefault('meta', [])
            entry = req.post_data_json['requests'][0]['createDeveloperMetadata']['developerMetadata']
            entries.append({**entry, 'metadataId': len(entries) + 1})
            return reply({})
        if path.endswith(f'{sid}:batchUpdate') and 'updateDeveloperMetadata' in req.post_data_json['requests'][0]:
            change = req.post_data_json['requests'][0]['updateDeveloperMetadata']
            wanted = change['dataFilters'][0]['developerMetadataLookup']['metadataId']
            next(m for m in sheet['meta'] if m['metadataId'] == wanted).update(change['developerMetadata'])
            return reply({})
        if path.endswith(f'{sid}:batchUpdate'):                        # insertion d'une ligne
            insert, write = req.post_data_json['requests']
            rows = list(sheet['tabs'].values())[write['updateCells']['start']['sheetId']]
            index = insert['insertDimension']['range']['startIndex']
            rows.insert(index, [c.get('userEnteredValue', {}).get('stringValue', '') for c in write['updateCells']['rows'][0]['values']])
            return reply({})
        def cells(a1):
            tab, ref = re.match(r"'?(.*?)'?!(.*)", a1).groups()
            m = re.match(r'([A-Z])(\d*)(?::([A-Z])(\d*))?', ref)
            return sheet['tabs'].get(tab), ord(m[1]) - 65, int(m[2] or 1) - 1, ord(m[3] or m[1]) - 65, int(m[4]) - 1 if m[4] else None
        if url.endswith('values:batchUpdate'):
            assert req.post_data_json['valueInputOption'] == 'RAW'
            for item in req.post_data_json['data']:
                rows, c, r, _, _ = cells(item['range'])
                for i, line in enumerate(item['values']):
                    while len(rows) <= r + i: rows.append([])
                    row = rows[r + i]
                    row.extend([''] * (c + len(line) - len(row)))
                    row[c:c + len(line)] = line
            return reply({})
        a1 = url.split('/values/')[1]
        rows, c, r, c2, r2 = cells(a1)
        if rows is None: return reply({'error': {'message': 'Unable to parse range'}}, 400)
        return reply({'values': [row[c:c2 + 1] for row in rows[r:(r2 + 1) if r2 is not None else None]]})

GSI = """window.google = window.google || {}; google.accounts = { oauth2: {
  initTokenClient: (o) => ({ requestAccessToken: (more) => { window.__scope = o.scope; window.__prompt = more?.prompt; o.callback({ access_token: 'jeton', expires_in: 3600 }); } }),
  hasGrantedAllScopes: () => true } };"""
PICKER = """window.google = window.google || {}; window.gapi = { load: (n, cb) => cb() };
google.picker = { ViewId: { SPREADSHEETS: 's' }, Action: { PICKED: 'picked', CANCEL: 'cancel' },
  DocsView: class { setOwnedByMe() { return this; } setLabel() { return this; } setFileIds(ids) { window.__ids = ids; return this; } },
  PickerBuilder: class { constructor() { for (const m of ['setDeveloperKey','setAppId','setOAuthToken','setLocale','addView']) this[m] = () => this; }
    setCallback(cb) { this.cb = cb; return this; }
    build() { return { setVisible: async () => {
      const ok = window.__pick && (await (await fetch(`https://www.googleapis.com/fake/grant?id=${window.__pick}`)).json()).ok;
      this.cb(ok || (window.__pick && !window.__ids) ? { action: 'picked', docs: [{ id: window.__pick, name: 'partagée' }] } : { action: 'cancel' }); } }; } } };"""
SITE = 'https://app.considertaskdone.com/'
CONFIG = f"export default {{ clientId: 'x.apps.googleusercontent.com', apiKey: 'cle-picker', appId: '123', site: '{SITE}' }};"

def visitor(browser, errors, fake, lang='fr-CA', query='', dark=False, ua=None):
    page = new_page(browser, errors, lang=lang, dark=dark, ua=ua)
    page.route(re.compile(r'/js/config\.js$'), lambda r: r.fulfill(content_type='text/javascript', body=CONFIG))
    page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(content_type='text/javascript', body=GSI))
    page.route('https://apis.google.com/js/api.js', lambda r: r.fulfill(content_type='text/javascript', body=PICKER))
    page.route(re.compile(r'https://[a-z]+\.googleapis\.com/.*'), fake.handle)
    page.goto(URL + query)
    return page

def opened(page):
    # « ConsiderTaskDone » est aussi le titre d'attente : c'est la section qui prouve que le tableau est chargé.
    expect(page.locator('[data-section="mine"]')).to_be_visible()
    expect(page.locator('#boardname')).to_have_text('ConsiderTaskDone')

def add(page, title, expected):
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill(title)
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text(f'Ajoutée : {expected}')

def comptes(fake, sid):
    return next((r[5] for r in fake.sheets[sid]['tabs']['Schéma'] if r[1] == 'Comptes'), '')

def overdue_recurrence(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    tasks = fake.sheets['feuille1']['tabs']['Tâches']
    row = [''] * 21
    for i, v in {0: 'T-001', 1: 'Sortir les bacs', 4: '2020-01-06 09:00', 5: 'À faire', 6: 'Oui', 7: 'Hebdomadaire', 3: 'Alex', 9: 'Alex'}.items(): row[i] = v
    tasks.append(row)                                                   # pas cochée, échéance passée
    page.reload()
    expect(page.locator('[data-section="overdue"] .card', has_text='bacs')).to_be_visible()
    expect(page.locator('[data-section="mine"] .card', has_text='bacs')).to_have_count(1)
    assert len(tasks) == 3 and tasks[2][23] == 'T-001' and tasks[1][5] == 'À faire', tasks
    page.reload()
    expect(page.locator('[data-section="mine"] .card', has_text='bacs')).to_have_count(1)
    assert len(tasks) == 3, tasks
    print('OK  récurrence sans cocher : la suivante apparaît une seule fois')

def google(browser, errors):
    fake = FakeGoogle()
    alex = visitor(browser, errors, fake)
    alex.locator('#signin').click()
    alex.locator('#create').click()
    opened(alex)
    assert alex.evaluate('window.__scope').split() == ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/drive.file']

    alex.evaluate("localStorage.setItem('tp.key.alex@exemple.test', JSON.stringify('ancienne-cle'))")
    alex.reload()                                              # une clé d'avant est effacée au démarrage
    opened(alex)
    assert alex.evaluate("localStorage.getItem('tp.key.alex@exemple.test')") is None
    alex.evaluate("localStorage.setItem('tpessai.key.alex@exemple.test', JSON.stringify('cle-de-l-essai'))")
    alex.goto(URL + 'trial/')                                  # l'ancienne page d'essai renvoie à l'appli
    alex.wait_for_url(URL)
    opened(alex)
    assert alex.evaluate("localStorage.getItem('tpessai.key.alex@exemple.test')") is None
    alex.locator('#settings').click()
    expect(alex.locator('#dialog')).to_contain_text('Réglages')
    expect(alex.locator('#key')).to_have_count(0)              # plus de clé à fournir
    expect(alex.locator('#dialog')).not_to_contain_text('Gemini')
    alex.locator('#dialog').get_by_role('button', name='Fermer').click()
    alex.locator('#add').click()
    alex.locator('input[name="Tâche"]').fill('acheter du lait demain')
    alex.get_by_role('button', name='Analyser le message').click()
    expect(alex.locator('input[name="Tâche"]')).to_have_value('acheter du lait')
    alex.get_by_role('button', name='Ajouter', exact=True).click()
    expect(alex.locator('#toast')).to_contain_text('T-001')
    alex.locator('#dialog button', has_text='Plus tard').click()      # première tâche datée : rappels proposés
    tasks = fake.sheets['feuille1']['tabs']['Tâches']
    assert tasks[1][0] == 'T-001' and tasks[1][9] == 'Alex' and tasks[1][21] == 'alex@exemple.test', tasks[1]
    assert fake.gemini_calls == []                             # rien n'est envoyé à Gemini
    add(alex, '<img src=x onerror="window.__pwn=1">', 'T-002')
    expect(alex.locator('.title', has_text='<img')).to_have_count(1)
    assert alex.evaluate('window.__pwn') is None
    alex.reload()
    opened(alex)      # session et tableau retenus

    fake.user = ('sam@exemple.test', 'Sam')                            # pas encore partagée
    sam = visitor(browser, errors, fake)
    sam.locator('#signin').click()
    sam.evaluate("window.__pick = 'feuille1'")
    sam.locator('#pick').click()
    expect(sam.locator('#toast')).to_contain_text('Google refuse')
    fake.sheets['feuille1']['access']['sam@exemple.test'] = 'writer'   # partage Google
    sam.locator('#pick').click()
    sam.locator('select[name="known"]').select_option('Autre nom')
    sam.locator('input[name="other"]').fill('Sam')
    sam.locator('#identity').click()
    opened(sam)
    add(sam, 'tâche de Sam', 'T-003')
    assert tasks[3][0] == 'T-003' and tasks[3][9] == 'Sam' and tasks[3][21] == 'sam@exemple.test', tasks[3]
    expect(sam.locator('.card', has_text='tâche de Sam').first.locator('.body')).to_have_text('tâche de Sam')   # pas de « 0 » parasite
    assert 'Sam' in fake.sheets['feuille1']['tabs']['Schéma'][4][5], fake.sheets['feuille1']['tabs']['Schéma'][4]
    sam.locator('[data-tab="all"]').click()
    assert comptes(fake, 'feuille1') == 'Alex, Sam', comptes(fake, 'feuille1')     # chacun a choisi son nom
    lait = sam.locator('.card', has_text='Acheter du lait')
    expect(lait.locator('.check')).to_be_disabled()                                  # à Alex, qui a son compte
    expect(lait.locator('.check')).to_have_css('border-top-style', 'dashed')          # et ça se voit
    lait.locator('.front').dispatch_event('keydown', {'key': 'Enter'})            # les détails restent accessibles
    sam.locator('#dialog').get_by_role('button', name='Modifier').click()
    sam.locator('select[name="Statut"]').select_option('Fait')
    sam.get_by_role('button', name='Enregistrer').click()
    expect(sam.locator('#dialog')).to_contain_text('Seule la personne assignée')   # le formulaire reste ouvert
    sam.locator('#dialog').get_by_role('button', name='Fermer').click()
    sam.locator('.card', has_text='tâche de Sam').locator('.check').click()
    sam.wait_for_timeout(2000)
    assert tasks[1][5] == 'À faire', tasks[1]
    assert tasks[3][5] == 'Fait' and tasks[3][22].startswith('sam@exemple.test'), tasks[3]
    tasks[2][3] = 'Léo'                                            # membre sans compte : tout le monde coche
    sam.reload()
    opened(sam)
    sam.locator('[data-tab="all"]').click()
    expect(sam.locator('.card', has_text='<img').locator('.check')).to_be_enabled()

    sam.evaluate("(() => { const s = JSON.parse(localStorage.getItem('tp.session')); s.expires = 1; localStorage.setItem('tp.session', JSON.stringify(s)); })()")
    sam.reload()
    expect(sam.locator('.banner')).to_contain_text('expiré')
    sam.locator('#signin').click()
    expect(sam.locator('.banner')).to_have_count(0)                             # reconnecté (la liste, elle, était déjà là)
    opened(sam)
    sam.evaluate("Date.now = ((real) => () => real() + 3600e3)(Date.now)")     # une heure plus tard, page restée ouverte
    sam.locator('#add').click()
    sam.locator('input[name="Tâche"]').fill('tapée après expiration')           # rien n'est perdu : en attente
    sam.get_by_role('button', name='Ajouter', exact=True).click()
    expect(sam.locator('#toast')).to_contain_text('Gardée sur l')
    expect(sam.locator('.banner')).to_contain_text('expiré')
    assert len(tasks) == 4, tasks
    sam.locator('#signin').click()
    expect(sam.locator('.banner')).to_have_count(0)
    assert len(tasks) == 5 and tasks[4][1] == 'tapée après expiration' and tasks[4][0] == 'T-004', tasks

    fake.sheets['feuille1']['access']['sam@exemple.test'] = 'reader'
    sam.reload()
    expect(sam.locator('.banner')).to_contain_text('Lecture seule')
    expect(sam.locator('#add')).to_be_hidden()
    shot(sam, 'lecture-seule')

    fake.sheets['autre'] = {'title': 'Budget', 'access': {'sam@exemple.test': 'writer'}, 'tabs': {'Tâches': [['Nom', 'Prix']]}}
    sam.get_by_role('button', name='Changer de tableau').click()
    sam.evaluate("window.__pick = 'autre'")
    sam.locator('#pick').click()
    expect(sam.locator('#toast')).to_contain_text('bonnes colonnes')
    assert fake.sheets['autre']['tabs']['Tâches'] == [['Nom', 'Prix']]
    print('OK  Google simulé : connexion, création, dictée locale, partage, signature, lecture seule, mauvaise feuille, texte non exécuté')

def partage(browser, errors):
    fake = FakeGoogle()
    fake.prefix, fake.strict = 'tableau-de-test-numero-', True
    sid = 'tableau-de-test-numero-1'
    alex = visitor(browser, errors, fake)
    alex.locator('#signin').click()
    alex.locator('#create').click()
    opened(alex)
    alex.get_by_role('button', name='Membres').click()
    card_ = alex.locator('#people .invitation')
    expect(card_).to_have_count(0)
    fake.share_denied = True                                   # Google refuse : rien n'est ajouté
    alex.locator('#newperson').fill('Marie')
    alex.locator('#newemail').fill('marie@exemple.test')
    alex.get_by_role('button', name='Ajouter un membre').click()
    expect(alex.locator('#people .error')).to_contain_text('sharing blocked')
    expect(alex.locator('.people tr[data-name="Marie"]')).to_have_count(0)
    expect(card_).to_have_count(0)
    fake.share_denied = False
    alex.get_by_role('button', name='Ajouter un membre').click()
    expect(alex.locator('.people tr[data-name="Marie"]')).to_be_visible()
    expect(card_).to_contain_text('marie@exemple.test')
    assert comptes(fake, sid) == 'Alex, Marie', comptes(fake, sid)   # partagé depuis l'appli : elle a un compte
    send = card_.get_by_role('button', name="Envoyer l'invitation")
    expect(send).to_be_in_viewport()
    shot(alex, 'inviter-envoyer')
    [(shared, body, url)] = fake.shares
    assert shared == sid and body == {'type': 'user', 'role': 'writer', 'emailAddress': 'marie@exemple.test'}, body
    # Le courriel de secours de Google (adresse déjà décodée par le faux Google).
    assert f'{SITE}?invite={sid}#de=Alex&pour=Marie' in url and '«+Ouvrir+»' in url, url

    alex.evaluate("navigator.share = async (data) => { window.__shared = data; }; 0")
    send.click()
    expect(card_.locator('[role=status]')).to_contain_text('Invitation')
    data = alex.evaluate('window.__shared')
    assert data['url'] == f'{SITE}?invite={sid}#de=Alex&pour=Marie', data  # ni courriel ni nom avant le « # »
    assert 'marie@exemple.test' in data['text'] and 'http' not in data['text'], data
    alex.evaluate("navigator.clipboard.writeText = async (x) => { window.__copied = x; }; 0")
    card_.get_by_role('button', name='Copier le lien').click()
    expect(card_.locator('[role=status]')).to_contain_text('Lien copié')
    assert alex.evaluate('window.__copied') == data['url']
    alex.evaluate("navigator.share = undefined; navigator.clipboard.writeText = async () => { throw new Error('non'); }; 0")
    send.click()                                              # ni partage ni copie : le lien est montré
    expect(card_).to_contain_text(data['url'])
    bulle(alex, 'partage')                                    # l'aide reste à côté de la carte d'invitation

    alex.locator('#newperson').fill('Robin')                   # sans courriel : un simple nom
    alex.get_by_role('button', name='Ajouter un membre').click()
    expect(alex.locator('.people tr[data-name="Robin"]')).to_be_visible()
    assert len(fake.shares) == 1
    alex.get_by_role('button', name='Partager la feuille avec Robin').click()
    alex.get_by_label('Courriel de Robin').fill('robin@exemple.test')
    alex.get_by_role('button', name='Partager', exact=True).click()
    expect(card_).to_contain_text('robin@exemple.test')
    assert len(fake.shares) == 2
    assert comptes(fake, sid) == 'Alex, Marie, Robin', comptes(fake, sid)
    alex.get_by_role('button', name='Terminé').click()
    alex.get_by_role('button', name='Membres').click()      # plus tard : renvoyer le lien, sans repartager
    expect(card_).to_have_count(0)
    alex.get_by_role('button', name='Renvoyer le lien').click()
    expect(card_.get_by_role('button', name="Envoyer l'invitation")).to_be_visible()
    assert len(fake.shares) == 2
    alex.evaluate("navigator.share = async (data) => { window.__shared = data; }; 0")
    card_.get_by_role('button', name="Envoyer l'invitation").click()     # renvoi sans personne précise : pas de nom
    expect(card_.locator('[role=status]')).to_contain_text('Invitation')
    assert alex.evaluate('window.__shared.url') == f'{SITE}?invite={sid}#de=Alex'
    print('OK  inviter : courriel, envoi du lien, copie, lien affiché en dernier recours, renvoi')

ANDROID_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36'
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'
MESSENGER = ANDROID_UA.replace('Pixel 8)', 'Pixel 8; wv)') + ' [FB_IAB/Orca-Android;FBAV/490.0]'
SHARED = 'tableau-de-test-numero-1'
DETAILS = 'de=Alex&tableau=Maison'

def shared_board(fake):
    """Un tableau d'Alex, déjà partagé avec Marie, qui n'a encore rien confirmé."""
    columns = ['ID', 'Tâche', 'Description', 'Assigné à', 'Échéance', 'Statut', 'Récurrente ?', 'Fréquence', 'Date de création', 'Créé par',
               'Rappel ?', 'Fréquence du rappel', 'Type', 'Lieu', 'Priorité', 'Durée estimée (min)', 'Catégorie', 'Terminé le', 'Lien',
               'Participants', 'Fin de récurrence']
    task = ['T-001', 'Sortir le recyclage', '', 'Marie', '', 'À faire']
    schema = [['Table', 'Champ', 'Obligatoire ?', 'Unique ?', 'Type / Format', 'Choix possibles']]
    schema += [['Tâches', c, '', '', '', 'Non assigné, Alex, Marie' if c == 'Assigné à' else ''] for c in columns]
    fake.prefix, fake.strict = 'tableau-de-test-numero-', True
    fake.sheets[SHARED] = {'title': 'Maison', 'access': {'alex@exemple.test': 'writer', 'marie@exemple.test': 'writer'},
                           'tabs': {'Tâches': [columns, task], 'Schéma': schema}}

def plain_words(page):
    """La personne invitée n'a jamais utilisé l'appli : pas de jargon."""
    text = page.evaluate('document.body.innerText')
    found = re.findall(r'(?i)feuille|drive\.file|sélecteur|onglet', text)
    assert not found, (found, text)

def step(page, number):
    expect(page.locator('.progress [aria-current="step"]')).to_contain_text(str(number))

def animated(page, scene='main .scene'):
    return page.evaluate(f"document.querySelector('{scene}').getAnimations({{subtree: true}}).length")

def join_help(page):
    """Le même « ? » rond à chaque étape ; l'aide dit quoi faire et se ferme sans rien perdre."""
    page.get_by_role('button', name="Besoin d'aide ?").click()
    guide = page.locator('#guide[open]')
    expect(guide).to_contain_text('Changer de compte')
    expect(guide).to_contain_text('considertaskdone@gmail.com')
    assert animated(page, '#guide .scene') > 0
    plain_words(page)
    guide.get_by_role('button', name='Compris').click()
    expect(page.locator('#guide[open]')).to_have_count(0)

def invitation(browser, errors):
    for dark in (False, True):
        suffix = '-sombre' if dark else ''
        fake = FakeGoogle()
        shared_board(fake)
        fake.user = ('autre@exemple.test', 'Mar')             # d'abord le mauvais compte
        marie = visitor(browser, errors, fake, dark=dark, ua=ANDROID_UA, query=f'?invite={SHARED}#{DETAILS}')
        expect(marie.locator('h1')).to_have_text("Alex t'invite !")
        expect(marie.locator('.welcome')).to_contain_text('« Maison »')
        expect(marie.locator('.welcome')).to_contain_text('liste de tâches partagée')
        assert marie.url == URL, marie.url                    # rien ne reste dans l'adresse
        step(marie, 1)
        assert animated(marie) > 0
        expect(marie.locator('main .scene .frame')).to_have_count(3)
        plain_words(marie)
        href = marie.get_by_role('link', name="Ouvrir dans l'appli").get_attribute('href')
        assert href.startswith(f'intent://app.considertaskdone.com/?invite={SHARED}#{DETAILS}#Intent;') and 'package=com.considertaskdone.app' in href, href
        marie.wait_for_timeout(1200)
        shot(marie, f'invite-1-bienvenue{suffix}')
        join_help(marie)
        marie.locator('#signin').click()

        expect(marie.locator('h1')).to_have_text('Confirme le tableau')
        step(marie, 2)
        expect(marie.locator('.welcome')).to_contain_text('autre@exemple.test')
        assert animated(marie) > 0
        plain_words(marie)
        marie.wait_for_timeout(2600)
        shot(marie, f'invite-2-confirmer{suffix}')
        join_help(marie)
        marie.evaluate(f"window.__pick = '{SHARED}'")             # ce compte ne voit pas le tableau : fenêtre vide, puis fermée
        marie.locator('#accept').click()
        problem = marie.locator('.recover')
        expect(problem).to_contain_text('autre@exemple.test')
        expect(problem).to_be_in_viewport()
        assert marie.evaluate('window.__ids') == SHARED
        plain_words(marie)
        shot(marie, f'invite-3-autre-compte{suffix}')
        fake.user = ('marie@exemple.test', 'Marie-Jo')
        problem.get_by_role('button', name='Changer de compte Google').click()
        expect(marie.locator('.welcome')).to_contain_text('marie@exemple.test')
        assert marie.evaluate('window.__prompt') == 'select_account'
        expect(marie.locator('.recover')).to_have_count(0)

        marie.evaluate("window.__pick = ''")
        marie.locator('#accept').click()                           # fenêtre fermée sans choisir
        expect(marie.locator('.recover')).to_be_visible()
        marie.evaluate(f"window.__pick = '{SHARED}'")
        marie.locator('#accept').click()
        expect(marie.locator('h1')).to_have_text('Dans ce tableau, qui es-tu ?')
        step(marie, 3)
        plain_words(marie)
        shot(marie, f'invite-4-qui{suffix}')
        join_help(marie)
        expect(marie.locator('select[name="known"]')).to_have_value('Marie')   # jamais le nom de la personne qui invite
        title, bar = marie.locator('h1').bounding_box(), marie.locator('.progress').bounding_box()
        assert title['y'] - (bar['y'] + bar['height']) < 30, (bar, title)
        marie.locator('select[name="known"]').select_option('Marie')
        marie.locator('#identity').click()
        joined = marie.locator('#dialog .joined')
        expect(joined).to_contain_text("C'est fait")
        expect(joined).to_contain_text('Alex')
        plain_words(marie)
        marie.wait_for_timeout(700)
        shot(marie, f'invite-5-cest-fait{suffix}')
        expect(joined.get_by_role('button', name="Découvrir l'appli")).to_be_visible()   # la visite est offerte, pas imposée
        expect(marie.locator('.tour')).to_have_count(0)
        joined.get_by_role('button', name='Voir les tâches').click()
        expect(marie.locator('[data-section="mine"]')).to_be_visible()
        expect(marie.locator('#boardname')).to_have_text('Maison')
        marie.reload()                                             # l'invitation ne revient pas
        expect(marie.locator('[data-section="mine"]')).to_be_visible()
        expect(marie.locator('#accept, .joined')).to_have_count(0)
        marie.evaluate(EXPIRE)                                     # le lien retouché plus tard : le tableau, pas les étapes
        marie.goto(URL + f'?invite={SHARED}#{DETAILS}')
        expect(marie.locator('[data-section="mine"]')).to_be_visible()
        expect(marie.locator('#accept, .joined, .progress')).to_have_count(0)

    fake.user = ('marie@exemple.test', 'Marie')                    # déjà confirmé ailleurs : aucune fenêtre de Google
    again = visitor(browser, errors, fake, query=f'?invite={SHARED}')
    expect(again.locator('h1')).to_have_text('Tu es invité !')     # lien sans détails
    again.locator('#signin').click()
    expect(again.locator('#dialog .joined')).to_contain_text("C'est fait")
    expect(again.locator('#accept')).to_have_count(0)

    unsure = FakeGoogle()                                          # aucun nom ne ressemble : on ne devine pas
    shared_board(unsure)
    unsure.sheets[SHARED]['tabs']['Schéma'][4][5] = 'Non assigné, Alex, Maman, Papa'
    unsure.user = ('marie@exemple.test', 'Marie')
    mum = visitor(browser, errors, unsure, query=f'?invite={SHARED}#{DETAILS}')
    mum.locator('#signin').click()
    mum.evaluate(f"window.__pick = '{SHARED}'")
    mum.locator('#accept').click()
    expect(mum.locator('select[name="known"]')).to_have_value('')
    expect(mum.locator('#identity')).to_be_disabled()
    mum.locator('select[name="known"]').select_option('Maman')
    mum.locator('#identity').click()
    expect(mum.locator('#dialog .joined')).to_contain_text("C'est fait, Maman")
    mum.locator('#dialog .joined').get_by_role('button', name="Découvrir l'appli").click()
    expect(mum.locator('.tour')).to_be_visible()
    expect(mum.locator('#dialog')).to_be_hidden()

    named = FakeGoogle()                                           # le lien porte son nom : on ne le redemande pas
    shared_board(named)
    named.sheets[SHARED]['tabs']['Tâches'].append(['T-002', 'Vider le lave-vaisselle', '', 'Non assigné', '', 'À faire'])
    named.user = ('marie@exemple.test', 'Maman')
    sam = visitor(browser, errors, named, query=f'?invite={SHARED}#{DETAILS}&pour=Marie')
    sam.locator('#signin').click()
    sam.evaluate(f"window.__pick = '{SHARED}'")
    sam.locator('#accept').click()
    expect(sam.locator('#dialog .joined')).to_contain_text("C'est fait, Marie")
    expect(sam.locator('select[name="known"]')).to_have_count(0)
    sam.locator('#dialog .joined').get_by_role('button', name='Voir les tâches').click()

    rows = lambda: named.sheets[SHARED]['tabs']['Tâches']
    owner = lambda title: next(r[3] for r in rows() if r[1] == title)
    box = lambda title: sam.locator('.card', has_text=title).first.locator('.check')
    for title, before in (('Vider le lave-vaisselle', 'Non assigné'), ('Sortir le recyclage', 'Marie')):
        box(title).click()                                         # cochée : à mon nom
        expect(sam.locator('.card.done', has_text=title)).to_be_visible()
        sam.wait_for_timeout(400)
        assert owner(title) == 'Marie', rows()
        box(title).click()                                         # décochée : comme avant la coche
        expect(sam.locator('.card.done', has_text=title)).to_have_count(0)
        sam.wait_for_timeout(400)
        assert owner(title) == before, rows()

    wrong = FakeGoogle()                                           # nom retiré de la liste depuis : on demande
    shared_board(wrong)
    wrong.user = ('marie@exemple.test', 'Maman')               # ni le lien ni le compte Google ne donnent un nom connu
    lost = visitor(browser, errors, wrong, query=f'?invite={SHARED}#de=Alex&pour=Zo%C3%A9')
    lost.locator('#signin').click()
    lost.evaluate(f"window.__pick = '{SHARED}'")
    lost.locator('#accept').click()
    expect(lost.locator('select[name="known"]')).to_be_visible()

    later = visitor(browser, errors, FakeGoogle(), query=f'?invite={SHARED}')
    later.get_by_role('button', name='Plus tard').click()
    expect(later.locator('#signin')).to_be_visible()
    expect(later.locator('.progress')).to_have_count(0)

    still = visitor(browser, errors, FakeGoogle(), query=f'?invite={SHARED}#{DETAILS}')
    still.emulate_media(reduced_motion='reduce')                   # sans animation : les trois images côte à côte
    expect(still.locator('h1')).to_be_visible()
    assert animated(still) == 0
    boxes = [still.locator('main .scene .frame').nth(i).bounding_box() for i in range(3)]
    assert boxes[0]['x'] + boxes[0]['width'] <= boxes[1]['x'] + 1 and boxes[1]['x'] + boxes[1]['width'] <= boxes[2]['x'] + 1, boxes
    shot(still, 'invite-sans-animation')

    english_fake = FakeGoogle()
    shared_board(english_fake)
    english_fake.user = ('autre@exemple.test', 'Sam')
    en = visitor(browser, errors, english_fake, lang='en-US', query=f'?invite={SHARED}#de=Alex')
    expect(en.locator('h1')).to_have_text('Alex invited you!')
    only_english(en, 'invitation')
    en.locator('#signin').click()
    en.locator('#accept').click()
    expect(en.locator('.recover')).to_be_visible()
    only_english(en, 'wrong account')
    en.get_by_role('button', name='Need help?').click()
    only_english(en, 'join help')
    print('OK  invitation : accueil, étapes, mauvais compte, annulation, qui es-tu, « c\'est fait », déjà permis, anglais')

def navigateur_integre(browser, errors):
    query = f'?invite={SHARED}#{DETAILS}'
    inside = visitor(browser, errors, FakeGoogle(), ua=MESSENGER, query=query)
    expect(inside.locator('h1')).to_have_text('Ouvre ce lien dans Chrome')
    expect(inside.locator('#signin')).to_have_count(0)        # Google refuserait ici
    assert inside.url == URL + query, inside.url              # « Ouvrir dans le navigateur » doit garder le lien
    assert animated(inside) > 0
    plain_words(inside)
    colors = "e => getComputedStyle(e).color"
    link = inside.get_by_role('link', name='Ouvrir dans Chrome')
    assert link.evaluate(colors) != inside.locator('h1').evaluate(colors), 'texte lisible sur le bouton plein'
    href = link.get_attribute('href')
    assert href.startswith('intent://app.considertaskdone.com/?invite=') and 'package=com.android.chrome' in href, href
    inside.evaluate("navigator.clipboard.writeText = async (x) => { window.__copied = x; }; 0")
    inside.get_by_role('button', name='Copier le lien').click()
    expect(inside.locator('.welcome [role=status]')).to_contain_text('Lien copié')
    assert inside.evaluate('window.__copied') == SITE + query
    shot(inside, 'invite-messenger')
    join_help(inside)
    inside.get_by_role('button', name='Continuer ici quand même').click()
    expect(inside.locator('#signin')).to_be_visible()

    iphone = visitor(browser, errors, FakeGoogle(), ua=IPHONE_UA + ' Mobile/15E148 [FBAN/MessengerForiOS;FBAV/490.0]', query=query, dark=True)
    expect(iphone.locator('h1')).to_have_text('Ouvre ce lien dans Safari')
    expect(iphone.get_by_role('link')).to_have_count(0)
    shot(iphone, 'invite-messenger-iphone-sombre')
    safari = visitor(browser, errors, FakeGoogle(), ua=IPHONE_UA + ' Version/18.0 Mobile/15E148 Safari/604.1', query=query)
    expect(safari.locator('#signin')).to_be_visible()
    expect(safari.get_by_role('link', name="Ouvrir dans l'appli")).to_have_count(0)
    print('OK  navigateur de Messenger : comment sortir (Android et iPhone), lien gardé et copiable')

def offline(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.locator('#signin').click()
    page.locator('#create').click()
    add(page, 'avant la coupure', 'T-001')
    tasks = fake.sheets['feuille1']['tabs']['Tâches']

    fake.down = True
    page.reload()                                                        # ouverture sans Google
    expect(page.locator('[data-section="mine"] .card', has_text='avant')).to_be_visible()
    expect(page.locator('.banner')).to_contain_text('Hors ligne')
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill('écrite sans réseau')
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text('Gardée sur l')
    page.locator('[data-section="mine"] .card', has_text='avant').locator('.check').click()
    expect(page.locator('.banner')).to_contain_text('2 changements en attente')
    shot(page, 'hors-ligne')
    assert len(tasks) == 2 and tasks[1][5] == 'À faire', tasks

    page.reload()                                                        # les deux changements ont survécu
    expect(page.locator('[data-section="mine"] .card', has_text='écrite sans réseau')).to_be_visible()
    expect(page.locator('[data-section="done"] .card', has_text='avant')).to_be_visible()

    fake.down = False
    page.evaluate("dispatchEvent(new Event('online'))")
    expect(page.locator('.banner')).to_have_count(0)
    assert len(tasks) == 3 and tasks[1][5] == 'Fait' and tasks[2][1] == 'écrite sans réseau' and tasks[2][0] == 'T-002', tasks

    fake.down = True                                                     # sans réseau, « qui je suis » ne perd rien
    page.get_by_role('button', name='Membres').click()
    page.get_by_role('button', name='Renommer Alex').click()
    page.get_by_label('Nouveau nom de Alex').fill('Alexandre')
    page.get_by_role('button', name='OK').click()
    expect(page.locator('#people .error')).to_contain_text('Pas de réseau')
    page.get_by_role('button', name='Choisir un autre membre').click()
    expect(page.locator('#toast')).to_contain_text('Pas de réseau')
    page.reload()
    expect(page.locator('[data-section="mine"] .card', has_text='écrite sans réseau')).to_be_visible()

    fake.down, fake.denied = False, True                                # Google retire l'accès avant l'heure prévue
    page.reload()
    expect(page.locator('#signin')).to_have_text('Reconnecter')
    page.get_by_role('button', name='Changer de tableau').click()
    expect(page.locator('#signin')).to_have_text('Reconnecter')          # aussi sur la liste des tableaux
    fake.denied = False
    page.locator('#signin').click()
    expect(page.locator('#signin')).to_have_count(0)
    page.locator('.boardcard', has_text='ConsiderTaskDone').click()
    opened(page)

    fake.down = True                                                     # se déconnecter prévient d'abord
    page.reload()
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill('pas encore partie')
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('.banner')).to_contain_text('1 changement en attente')
    page.locator('#settings').click()
    page.get_by_role('button', name='Se déconnecter').click()
    expect(page.locator('#dialog')).to_contain_text('pas encore envoyé')
    page.locator('#dialog').get_by_role('button', name='Annuler').click()
    opened(page)
    print('OK  sans réseau : ouverture, ajout, coche, reprise après rechargement, envoi sans doublon, déconnexion prudente')

def gestures(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.locator('#signin').click()
    page.locator('#create').click()
    add(page, 'à glisser', 'T-001')
    page.wait_for_timeout(500)
    tasks = fake.sheets['feuille1']['tabs']['Tâches']
    target = page.locator('[data-section="mine"] .card', has_text='à glisser')

    kept = target.element_handle()
    page.evaluate("dispatchEvent(new Event('online'))")                   # relecture sans rien de neuf
    page.wait_for_timeout(700)
    assert kept.evaluate('el => el.isConnected'), 'l\'écran est redessiné pour rien'

    front = target.locator('.front')                                      # doigt posé, glissement entamé…
    front.evaluate("el => el.scrollIntoView({block: 'center'})")
    box = front.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x - 60, y, steps=3)
    other = [''] * 21
    for i, v in {0: 'T-002', 1: 'arrivée d\'ailleurs', 3: 'Alex', 5: 'À faire', 9: 'Sam'}.items(): other[i] = v
    tasks.append(other)
    page.evaluate("dispatchEvent(new Event('online'))")                   # …et du neuf arrive de la feuille
    page.wait_for_timeout(700)
    page.mouse.move(x - 160, y, steps=3); page.mouse.up()
    expect(target).to_have_count(0)                                       # le geste a compté
    expect(page.locator('[data-section="mine"] .card', has_text='ailleurs')).to_be_visible()
    page.wait_for_timeout(500)
    assert tasks[1][5] == 'Fait', tasks[1]
    print('OK  gestes : une synchronisation ne coupe pas un glissement')

def toucher(browser, errors):
    page = new_page(browser, errors)
    page.goto(URL + '?demo')
    mine = lambda name: card(page, 'mine', name)
    tap = lambda loc: loc.locator('.title').first.click()

    faite = page.locator('.card.done', has_text='Glisse-moi').first
    tap(mine('Glisse-moi'))                                    # toucher court : fait
    expect(mine('Glisse-moi').locator('.check:not(:checked)')).to_have_count(0)
    expect(faite).to_be_visible()
    tap(faite)                      # déjà faite : la toucher ne la rouvre pas
    page.wait_for_timeout(700)
    expect(faite).to_be_visible()
    page.locator('#toast button').click()                      # Annuler
    expect(mine('Glisse-moi')).to_have_count(1)

    bacs = card(page, 'unassigned', 'bacs').locator('.front')
    bacs.evaluate("el => el.scrollIntoView({block: 'center'})")
    box = bacs.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 40, y, steps=4); page.mouse.up()   # glissement abandonné
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x, y + 30, steps=4); page.mouse.up()   # défilement
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 30, y, steps=3); page.mouse.move(x, y, steps=3); page.mouse.up()   # aller-retour
    page.wait_for_timeout(700)
    expect(card(page, 'unassigned', 'bacs')).to_have_count(1)

    page.mouse.move(x, y); page.mouse.down(); page.wait_for_timeout(700); page.mouse.up()   # appui long : les détails
    expect(page.locator('#dialog .detail h2')).to_contain_text('bacs')
    page.locator('#dialog').evaluate('d => d.close()')
    expect(card(page, 'unassigned', 'bacs')).to_have_count(1)
    print('OK  toucher court : coche la tâche ; glissements, défilement et appui long inchangés')

def installed(browser, errors):
    page = new_page(browser, errors, workers='allow')
    page.goto(URL + '?demo')
    page.evaluate('navigator.serviceWorker.ready')
    page.context.set_offline(True)
    page.reload()
    expect(page.locator('.card').first).to_be_visible()
    print('OK  la page se rouvre sans réseau (service worker)')

def add_dated(page, title, time, expected, rappel=None):
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill(title)
    page.locator('input[name="date"]').fill('2027-01-10')
    page.locator('input[name="time"]').fill(time)
    if rappel:
        page.locator('dialog summary').click()
        page.locator('select[name="Rappel ?"]').select_option(rappel)
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text(f'Ajoutée : {expected}')

def type_dated(page, title, time):
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill(title)
    page.locator('input[name="date"]').fill('2027-01-10')
    page.locator('input[name="time"]').fill(time)
    page.get_by_role('button', name='Ajouter', exact=True).click()

def agenda(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.locator('#signin').click()
    page.locator('#create').click()
    add_dated(page, 'appeler le garage', '10:00', 'T-001', rappel='Non')
    assert fake.calendars == []                                  # rien sans activation
    page.locator('#settings').click()
    bulle(page, 'rappels')
    page.locator('#agenda').click()
    assert 'calendar' not in page.evaluate('window.__scope')     # l'explication vient avant Google
    shot(page, 'agenda')
    page.locator('#authorize').click()
    expect(page.locator('#dialog')).to_contain_text('1 sans rappel : elle ne sonnera pas')
    shot(page, 'agenda-bilan')
    page.locator('#dialog button', has_text='OK').click()
    assert 'calendar.app.created' in page.evaluate('window.__scope')
    assert [e['extendedProperties']['private']['taskId'] for e in fake.events.values()] == ['T-001'], fake.events
    zone = page.evaluate('Intl.DateTimeFormat().resolvedOptions().timeZone')
    assert [(e['extendedProperties']['private']['board'], e['start']['timeZone']) for e in fake.events.values()] == [('feuille1', zone)], fake.events
    assert fake.calendars[0]['timeZone'] == zone, fake.calendars
    add_dated(page, 'rapporter le colis', '11:00', 'T-002')
    page.wait_for_timeout(500)
    assert len(fake.events) == 2, fake.events
    page.locator('[data-section="mine"] .card', has_text='garage').locator('.check').click()
    page.wait_for_timeout(1000)
    assert len(fake.events) == 1 and len(fake.calendars) == 1, fake.events
    ids = lambda: sorted(e['extendedProperties']['private']['taskId'] for e in fake.events.values())
    fake.down = True                                             # sans réseau : pas d'alarme sur l'agenda
    type_dated(page, 'sortir le chien', '07:00')
    page.wait_for_timeout(700)
    expect(page.locator('#toast')).to_contain_text('Gardée sur l')
    fake.down = False
    page.evaluate("dispatchEvent(new Event('online'))")
    expect(page.locator('.banner')).to_have_count(0)
    page.wait_for_timeout(700)
    assert ids() == ['T-002', 'T-003'], ids()                    # copiée une seule fois, avec son vrai ID
    page.locator('[data-section="mine"] .card', has_text='chien').locator('.check').click()
    page.wait_for_timeout(700)
    assert ids() == ['T-002'], ids()
    fake.revoked = True
    type_dated(page, 'arroser', '08:00')                  # le refus remplace aussitôt « Ajoutée »
    expect(page.locator('#toast')).to_contain_text('accès refusé')
    page.locator('#settings').click()
    expect(page.locator('#agenda')).to_contain_text('Réactiver')
    fake.revoked = False
    page.locator('#agenda').click()
    page.locator('#authorize').click()
    expect(page.locator('#dialog')).to_contain_text('à jour')
    page.locator('#dialog button', has_text='OK').click()
    assert len(fake.events) == 2, fake.events
    page.locator('#settings').click()
    page.locator('#agendaoff').click()
    expect(page.locator('#toast')).to_contain_text('événements retirés')
    assert fake.events == {}, fake.events
    print('OK  agenda : activation expliquée, miroir, tâche faite retirée, accès révoqué, arrêt')

def micro(browser, errors):
    page = new_page(browser, errors)
    page.goto(URL + '?demo')
    page.locator('#add').click()
    page.evaluate("""window.__said = 'appeler le garage'; window.__micBlocked = true;
      navigator.mediaDevices.getUserMedia = async () => { window.__asked = true; window.__micBlocked = false;
        return { getTracks: () => [{ stop() {} }] }; }; 0""")
    page.locator('.mic').click()                                 # pas encore permis : la fenêtre du navigateur, puis la dictée
    expect(page.locator('input[name="Tâche"]')).to_have_value('appeler le garage')
    assert page.evaluate('window.__asked') is True
    page.locator('input[name="Tâche"]').fill('')
    page.evaluate("""window.__micBlocked = true;
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('non', 'NotAllowedError'); }; 0""")
    page.locator('.mic').click()                                 # bloqué : le clavier prend le relais
    expect(page.locator('input[name="Tâche"]')).to_be_focused()
    expect(page.locator('#dialog')).to_contain_text('micro de ton clavier')
    shot(page, 'micro-bloque')
    print('OK  micro : permission demandée au premier toucher, clavier si bloqué')

def offre_agenda(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    add(page, 'sans date', 'T-001')
    add_dated(page, 'sans rappel', '09:00', 'T-002', rappel='Non')
    expect(page.locator('#dialog')).to_be_hidden()               # rien à rappeler
    add_dated(page, 'appeler le garage', '10:00', 'T-003')
    expect(page.locator('#dialog')).to_contain_text('te le rappelle')
    shot(page, 'agenda-offre')
    page.locator('#authorize').click()
    expect(page.locator('#dialog')).to_contain_text('à jour')
    page.locator('#dialog button', has_text='OK').click()
    assert len(fake.events) == 2, fake.events                    # la tâche sans rappel est copiée aussi
    page.locator('#settings').click()
    page.locator('#agendaoff').click()
    expect(page.locator('#toast')).to_contain_text('événements retirés')
    add_dated(page, 'rapporter le colis', '11:00', 'T-004')
    expect(page.locator('#dialog')).to_be_hidden()               # proposé une seule fois
    print('OK  rappels : proposés à la première tâche datée, une seule fois')

def alarmes(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.add_init_script("""
      const pending = new Map(JSON.parse(localStorage.getItem('fauxAlarmes') || '[]'));
      const keep = () => localStorage.setItem('fauxAlarmes', JSON.stringify([...pending]));
      window.Capacitor = { isNativePlatform: () => true, Plugins: { LocalNotifications: {
        checkPermissions: async () => ({ display: 'granted' }),
        getPending: async () => ({ notifications: [...pending.values()] }),
        schedule: async ({ notifications }) => { notifications.forEach((n) => pending.set(n.id, n)); keep(); },
        cancel: async ({ notifications }) => { notifications.forEach((n) => pending.delete(n.id)); keep(); },
      } } };""")
    page.reload()
    def alarms(count):                       # la CSP de la page interdit wait_for_function
        for _ in range(100):
            found = page.evaluate("JSON.parse(localStorage.getItem('fauxAlarmes') || '[]').map(([, n]) => n.title)")
            if len(found) == count:
                return found
            page.wait_for_timeout(100)
        raise AssertionError(f'{count} alarmes attendues : {found}')
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    add_dated(page, 'appeler le garage', '10:00', 'T-001')
    assert alarms(1) == ['appeler le garage']
    fake.down = True                                              # sans réseau, ça sonne quand même
    type_dated(page, 'rapporter le colis', '11:00')
    expect(page.locator('#toast')).to_contain_text('Gardée sur l')
    alarms(2)
    fake.down = False
    page.evaluate("dispatchEvent(new Event('online'))")
    expect(page.locator('.banner')).to_have_count(0)
    page.locator('#settings').click()
    page.get_by_role('button', name='Se déconnecter').click()
    alarms(0)
    print('OK  alarmes natives : programmées, même sans réseau, retirées à la déconnexion')

def appli_android(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())   # l'APK ne charge pas la fenêtre web de Google
    page.add_init_script("""window.Capacitor = { isNativePlatform: () => true, Plugins: {
      GoogleAuth: { signIn: async () => ({ token: 'jeton' }) },
      LocalNotifications: { checkPermissions: async () => ({ display: 'granted' }), getPending: async () => ({ notifications: [] }),
        schedule: async () => {}, cancel: async () => {} } } };""")
    page.reload()
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    add_dated(page, 'appeler le garage', '10:00', 'T-001')
    expect(page.locator('#dialog')).to_be_hidden()               # le téléphone sonne : pas d'offre d'agenda
    page.locator('#settings').click()
    expect(page.locator('#agenda')).to_have_count(0)
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    page.get_by_role('button', name='Changer de tableau').click()
    page.locator('#pick').click()                                # liste des feuilles, sans le sélecteur web
    page.locator('#dialog button', has_text='ConsiderTaskDone').click()
    opened(page)
    print('OK  appli Android : connexion native, liste des feuilles, sans agenda')

def barres_systeme(browser, errors):
    page = new_page(browser, errors)
    page.goto(URL + '?demo')
    # Ce que Capacitor injecte quand la page passe sous les barres d'Android.
    page.evaluate("""for (const [side, size] of [['top', '40px'], ['bottom', '30px']])
      document.documentElement.style.setProperty(`--safe-area-inset-${side}`, size); 0""")
    height = page.viewport_size['height']
    box = lambda selector: page.locator(selector).first.bounding_box()
    assert box('#boardname')['y'] >= 40, box('#boardname')
    assert box('#settings')['y'] >= 40, box('#settings')
    page.evaluate('scrollTo(0, document.body.scrollHeight); 0')
    assert box('#boardname')['y'] >= 40, box('#boardname')          # l'en-tête reste collé sous la barre
    tab, add, tabs = box('#tabs button'), box('#add'), box('#tabs')
    assert tab['y'] + tab['height'] <= height - 30, (tab, height)   # au-dessus de la barre de navigation
    assert add['y'] + add['height'] <= tabs['y'], (add, tabs)
    shot(page, 'barres-systeme')
    print('OK  barres d\'Android : en-tête, onglets et bouton hors des barres système')

# Tout ce qu'on peut lire à l'écran, y compris les noms lus par les lecteurs d'écran.
TEXTS = """() => [document.body.innerText,
  ...[...document.querySelectorAll('[aria-label],[placeholder]')].flatMap((e) => [e.getAttribute('aria-label'), e.getAttribute('placeholder')]),
  ...[...document.querySelectorAll('option, dialog[open] *')].map((e) => (e.children.length ? '' : e.textContent))].join('\\n')"""
FRENCH = re.compile(r"[éèêàçùîôâ]|\b(Ajouter|Fermer|Modifier|Supprimer|Toutes|Tous|Accueil|Recherche|Membres|Personne|Terminé|Aucune?|Rien|Demain|Fait|Oui|Non|Maison|Haute|Moyenne|Basse|Courses)\b")

def only_english(page, where):
    text = page.evaluate(TEXTS).replace('Langue / Language', '').replace('Français', '')
    found = [line for line in text.split('\n') if FRENCH.search(line)]
    assert not found, (where, sorted(set(found)))

def english(browser, errors):
    page = new_page(browser, errors, lang='en-US')
    page.goto(URL + '?demo')
    expect(card(page, 'overdue', 'library')).to_be_visible()
    only_english(page, 'home')
    shot(page, 'english-home')
    swipe(page, card(page, 'mine', 'Swipe me'), -160)
    expect(page.locator('#toast button')).to_have_text('Undo')
    only_english(page, 'toast')

    page.locator('#add').click()
    page.evaluate("window.__said = 'call the garage tomorrow at 10am'")
    page.locator('.mic').click()
    expect(page.locator('input[name="Tâche"]')).to_have_value('call the garage')
    expect(page.locator('input[name="time"]')).to_have_value('10:00')
    only_english(page, 'form')
    shot(page, 'english-form')
    page.locator('input[name="Lieu"]').evaluate("el => el.closest('details').open = true")
    page.locator('input[name="Lieu"]').fill('Home')
    page.get_by_role('button', name='Add', exact=True).click()
    expect(card(page, 'mine', 'call the garage')).to_contain_text('Home')

    front = card(page, 'mine', 'garage').locator('.front')
    front.evaluate("el => el.scrollIntoView({block: 'center'})")
    box = front.bounding_box()
    page.mouse.move(box['x'] + 100, box['y'] + 20); page.mouse.down(); page.wait_for_timeout(700); page.mouse.up()
    expect(page.locator('dialog dt')).to_have_count(21)
    only_english(page, 'detail')
    page.get_by_role('button', name='Edit').click()
    expect(page.locator('input[name="Lieu"]')).to_have_value('Home')
    page.locator('select[name="Priorité"]').select_option(label='High')
    page.get_by_role('button', name='Save').click()
    expect(card(page, 'mine', 'garage')).to_contain_text('High')

    page.locator('[data-tab="all"]').click()
    only_english(page, 'all')
    page.locator('[data-tab="search"]').click()
    page.locator('#query').fill('health')
    expect(page.locator('[data-section="search"] .card')).to_have_count(1)
    only_english(page, 'search')
    page.locator('[data-tab="home"]').click()

    page.get_by_role('button', name='Members').click()
    only_english(page, 'members')
    page.get_by_role('button', name='Finished').click()
    page.get_by_role('button', name='Help', exact=True).click()
    for n in range(1, 7):
        expect(page.locator('#guide[open]').get_by_label(f'Step {n} of 6')).to_be_visible()
        only_english(page, f'guide {n}')
        page.locator('#guide').get_by_role('button', name='Got it' if n == 6 else 'Next').click()
    page.locator('#settings').click()
    only_english(page, 'settings')
    page.locator('#language').select_option('fr')              # le choix survit au rechargement
    expect(card(page, 'overdue', 'bibliothèque')).to_be_visible()
    page.reload()
    expect(page.locator('[data-tab="home"]')).to_have_text('Accueil')

    fake = FakeGoogle()
    page = visitor(browser, errors, fake, lang='en-US')
    only_english(page, 'welcome')
    shot(page, 'english-welcome')
    page.locator('#signin').click()
    only_english(page, 'boards')
    page.locator('#create').click()
    opened(page)
    only_english(page, 'google home')
    page.locator('#settings').click()
    only_english(page, 'settings')
    page.locator('#dialog').get_by_role('button', name='Close').click()
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill('Call the garage')
    page.get_by_role('button', name='Add', exact=True).click()
    expect(page.locator('#toast')).to_contain_text('Added: T-001')
    page.locator('#dialog').get_by_role('button', name='Later').click()  if page.locator('#authorize').count() else None
    tabs = fake.sheets['feuille1']['tabs']
    assert list(tabs) == ['Tasks', 'Schema'], list(tabs)
    assert tabs['Tasks'][0][:6] == ['ID', 'Task', 'Description', 'Assigned to', 'Due', 'Status'], tabs['Tasks'][0]
    assert tabs['Tasks'][1][5] == 'To do', tabs['Tasks'][1]
    page.reload()                                             # relue : la langue de la feuille est reconnue
    expect(card(page, 'mine', 'Call the garage')).to_be_visible()
    only_english(page, 'google board')

    page = visitor(browser, errors, FakeGoogle(), lang='en-US')
    page.locator('#lang').click()                             # depuis l'accueil, sans passer par les réglages
    expect(page.locator('#signin')).to_have_text('Se connecter avec Google')
    print('OK  anglais : interface, dictée, feuille anglaise, choix de la langue')

# Fausse appli Android : ce que les modules natifs répondent, et ce qu'on leur a demandé.
ANDROID = """window.__auth = []; window.__heard = []; window.__picks = [];
window.Capacitor = { isNativePlatform: () => true, Plugins: {
  GoogleAuth: { signIn: async (o = {}) => { window.__auth.push(o); return { token: 'jeton' }; },
    pickSheet: async (o) => { window.__picks.push(o);
      const ok = window.__pick && (await (await fetch(`https://www.googleapis.com/fake/grant?id=${window.__pick}`)).json()).ok;
      return { id: ok ? window.__pick : '' }; } },
  Invite: { getLink: async () => { const url = window.__link || ''; window.__link = ''; return { url }; },
    share: async (data) => { window.__shared = data; } },
  Dictation: { listen: async (o) => { window.__heard.push(o); return { text: window.__said || '' }; } },
  LocalNotifications: { checkPermissions: async () => ({ display: 'granted' }), getPending: async () => ({ notifications: [] }),
    schedule: async () => {}, cancel: async () => {} } } };"""
EXPIRE = "const s = JSON.parse(localStorage.getItem('tp.session')); s.expires = 0; localStorage.setItem('tp.session', JSON.stringify(s))"

def frictions(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.add_init_script(ANDROID)
    page.reload()
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    add(page, 'un', 'T-001')

    page.evaluate(EXPIRE)                                     # une heure plus tard
    page.reload()
    opened(page)
    add(page, 'deux', 'T-002')
    expect(page.locator('#signin')).to_have_count(0)          # aucune reconnexion à faire
    asked = page.evaluate('window.__auth')
    assert asked == [{'silent': True, 'stale': 'jeton', 'email': 'alex@exemple.test'}], asked

    fake.down = True                                          # sans réseau, jeton expiré
    page.evaluate(EXPIRE)
    page.reload()
    opened(page)
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill('trois')
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text("Gardée sur l'appareil")
    expect(page.locator('#signin')).to_have_count(0)
    expect(page.locator('.banner', has_text='Hors ligne')).to_be_visible()
    fake.down = False
    page.evaluate("dispatchEvent(new Event('online'))")
    expect(page.locator('.banner')).to_have_count(0)
    assert [r[1] for r in fake.sheets['feuille1']['tabs']['Tâches'][1:]] == ['un', 'deux', 'trois']

    page.locator('#add').click()                              # dictée du téléphone
    page.evaluate("window.__said = 'appeler le garage demain à 10h'")
    page.locator('.mic').click()
    expect(page.locator('input[name="Tâche"]')).to_have_value('appeler le garage')
    expect(page.locator('input[name="time"]')).to_have_value('10:00')
    heard = page.evaluate('window.__heard')
    assert heard == [{'language': 'fr-CA', 'prompt': 'Parle maintenant…'}], heard
    print('OK  appli Android : connexion gardée, hors ligne, dictée du téléphone')

WIDGET = """window.__widget = [];
window.Capacitor.Plugins.Widget = { update: async (o) => { window.__widget.push(o.state); },
  addListener: async (name, fn) => { window.__tap = fn;
  const early = localStorage.getItem('__early');   // toucher gardé par Android pendant que l'appli démarre
  if (early) { localStorage.removeItem('__early'); setTimeout(() => fn(early.startsWith('{') ? JSON.parse(early) : { name: early }), 0); } } };"""

def widget(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.add_init_script(ANDROID + WIDGET)
    page.reload()
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    sent = lambda: json.loads(page.evaluate('window.__widget.at(-1)'))
    add(page, 'sortir les bacs', 'T-001')                      # sans date : pas sur le widget
    add_dated(page, 'appeler le garage', '23:59', 'T-002')
    assert [i['title'] for i in sent()['items']] == ['appeler le garage'], sent()

    page.evaluate("window.__tap({ name: 'add' })")            # bouton + du widget
    expect(page.locator('#dialog input[name="Tâche"]')).to_be_visible()
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    page.evaluate("window.__said = 'acheter du pain'; window.__tap({ name: 'dictate' })")   # bouton micro
    expect(page.locator('#dialog input[name="Tâche"]')).to_have_value('acheter du pain')
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    page.evaluate("window.__tap({ name: 'open', taskId: 'T-002' })")   # toucher une ligne
    expect(page.locator('#dialog .detail h2')).to_have_text('appeler le garage')
    page.locator('#dialog').evaluate('d => d.close()')
    page.evaluate("localStorage.setItem('__early', 'add')")   # appli fermée : le toucher arrive avant le tableau
    page.reload()
    expect(page.locator('#dialog input[name="Tâche"]')).to_be_visible()
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    sent_again = sent()['items']                              # le widget est rafraîchi dès l'ouverture
    assert [i['title'] for i in sent_again] == ['appeler le garage'], sent_again

    page.locator('.card', has_text='garage').first.locator('.check').click()
    expect(page.locator('#toast')).to_be_visible()
    for _ in range(50):
        if all(i.get('done') for i in sent()['items']): break
        page.wait_for_timeout(100)
    [only] = sent()['items']                                  # tâche cochée : gardée barrée, pour pouvoir annuler
    assert only['done'] and only['act'] == '' and sent()['board'] == 'feuille1' and sent()['readOnly'] is False, sent()
    page.locator('#settings').click()
    page.get_by_role('button', name='Se déconnecter').click()
    expect(page.locator('#signin')).to_be_visible()
    assert page.evaluate('window.__widget.at(-1)') == ''      # plus rien à l'écran d'accueil après déconnexion
    print('OK  widget Android : tâches envoyées, boutons et lignes ouvrent l\'appli au bon endroit, vidé à la déconnexion')

# Texte venu d'une autre appli et raccourcis de l'icône : le même chemin que le widget.
def partage_texte(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.add_init_script(ANDROID + WIDGET)
    share = lambda text, subject='': page.evaluate('([text, subject]) => window.__tap({ name: "share", text, subject })', [text, subject])
    later = lambda action: page.evaluate('a => localStorage.setItem("__early", JSON.stringify(a))', action)   # avant que la page écoute
    title, form = page.locator('#dialog input[name="Tâche"]'), page.locator('#dialog')
    close = lambda: form.get_by_role('button', name='Fermer').click()

    later({'name': 'share', 'text': 'appeler le garage demain à 10h'})   # appli fermée, personne de connecté
    page.reload()
    expect(page.locator('#signin')).to_be_visible()
    expect(form).to_be_hidden()
    page.locator('#signin').click()
    expect(page.locator('#create')).to_be_visible()                      # connecté, mais aucun tableau
    expect(form).to_be_hidden()
    page.locator('#create').click()
    expect(title).to_have_value('appeler le garage')                     # analysé comme une dictée
    expect(page.locator('input[name="time"]')).to_have_value('10:00')
    expect(page.locator('.chips')).to_contain_text("Voici ce que j'ai compris")
    rows = lambda: fake.sheets['feuille1']['tabs']['Tâches'][1:]
    page.wait_for_timeout(300)
    assert rows() == [], rows()                                          # rien sans confirmation
    shot(page, 'partage-phrase')
    confirme(page)
    form.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text('Ajoutée : T-001')
    assert [r[1] for r in rows()] == ['appeler le garage']

    share('Épicerie\n- lait\n- <img src=x onerror=alert(1)>')         # plusieurs lignes, déjà ouverte
    expect(title).to_have_value('Épicerie')
    expect(page.locator('textarea[name="Description"]')).to_be_visible()  # ce qui sera gardé se voit
    expect(page.locator('textarea[name="Description"]')).to_have_value('Épicerie\n- lait\n- <img src=x onerror=alert(1)>')
    expect(page.locator('.chips')).to_be_empty()
    shot(page, 'partage-lignes')

    share('https://exemple.test/recette', 'Tarte aux pommes')            # remplace le formulaire ouvert
    expect(title).to_have_value('Tarte aux pommes')
    expect(page.locator('input[name="Lien"]')).to_have_value('https://exemple.test/recette')
    expect(page.locator('input[name="Lien"]')).to_be_visible()
    close()

    share('')                                                            # rien de reçu : formulaire vide
    expect(title).to_have_value('')
    close()
    assert len(rows()) == 1, rows()

    page.get_by_role('button', name='Membres').click()                   # fenêtre par-dessus : refermée
    page.evaluate("window.__tap({ name: 'add' })")                       # raccourci « Nouvelle tâche »
    expect(page.locator('#people')).to_be_hidden()
    expect(title).to_be_visible()
    close()

    later({'name': 'dictate'})                                           # raccourci « Dictée », appli fermée
    page.add_init_script("window.__said = 'acheter du pain'")
    page.reload()
    expect(title).to_have_value('acheter du pain')
    close()

    fake.sheets['feuille1']['access']['alex@exemple.test'] = 'reader'    # lecture seule
    page.reload()
    expect(page.locator('.banner', has_text='Lecture seule')).to_be_visible()
    for action in ({'name': 'add'}, {'name': 'dictate'}, {'name': 'share', 'text': 'non'}):
        page.locator('#toast').evaluate('el => { el.hidden = true; }')
        page.evaluate('a => window.__tap(a)', action)
        expect(page.locator('#toast')).to_contain_text('Lecture seule')
        expect(form).to_be_hidden()
    assert len(rows()) == 1, rows()
    print('OK  texte partagé et raccourcis : formulaire prérempli, jamais enregistré seul ; fermée, non connectée, sans tableau, lecture seule')

HOST = """if (location.pathname.endsWith('widget.html')) window.WidgetHost = {
  input: () => localStorage.getItem('__input'), done: (out) => { window.__done = JSON.parse(out); } };"""

def arriere_plan(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.context.add_init_script(HOST)
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    today = datetime.now().strftime('%Y-%m-%d')
    for title, number in (('appeler le garage', 'T-001'), ('sortir les bacs', 'T-002')):
        expect(page.locator('#dialog')).to_be_hidden()
        page.locator('#add').click()
        page.locator('input[name="Tâche"]').fill(title)
        page.locator('input[name="date"]').fill(today)
        page.locator('input[name="time"]').fill('23:59')
        page.get_by_role('button', name='Ajouter', exact=True).click()
        expect(page.locator('#toast')).to_contain_text(f'Ajoutée : {number}')
        if number == 'T-001': page.locator('#dialog button', has_text='Plus tard').click()   # rappels par l'agenda proposés une fois
    rows = fake.sheets['feuille1']['tabs']['Tâches']
    row = lambda number: next(r for r in rows if r[0] == number)

    def neutre():
        page.goto(URL + 'privacy.html')                        # même origine, sans l'appli : elle viderait la file elle-même

    phone = {}                                                  # les rappels programmés sur ce faux téléphone

    def background(*actions, token=None, ago=0, **extra):
        at = int(datetime.now().timestamp() * 1000) - ago * 60000
        payload = [{'n': i + 1, 'board': 'feuille1', 'id': task, 'name': name, 'at': at} for i, (task, name) in enumerate(actions)]
        neutre()
        pending = [{'id': n['id'], 'extra': n['extra']} for n in phone.values()]
        page.evaluate('(v) => localStorage.setItem("__input", v)', json.dumps({'actions': payload, 'board': 'feuille1', 'token': token, 'alarms': pending, **extra}))
        page.goto(URL + 'widget.html')
        for _ in range(100):
            if page.evaluate('Boolean(window.__done)'): break
            page.wait_for_timeout(100)
        out = page.evaluate('window.__done')
        assert out and out['handled'] == [a['n'] for a in payload], out
        for number in out['cancelAlarms']: phone.pop(number, None)
        phone.update({n['id']: n for n in out['scheduleAlarms']})
        return out

    def run(*actions, expect_pending=0, **options):
        out = background(*actions, **options)
        assert out['pending'] == expect_pending, out
        return out, {i['id']: i for i in json.loads(out['state'])['items']}

    ringing = lambda: sorted(n['extra']['taskId'] for n in phone.values())
    neutre()
    out, _ = run()                                             # appli fermée : les rappels se programment quand même
    assert ringing() == ['T-001', 'T-002'], out
    out, _ = run()
    assert out['scheduleAlarms'] == [] and out['cancelAlarms'] == [], out   # déjà là : rien en double
    out, items = run(('T-001', 'done'))                        # coché sur le widget : écrit dans la feuille
    assert row('T-001')[5] == 'Fait' and items['T-001']['done'] == today, (row('T-001'), items)
    assert len(out['cancelAlarms']) == 1 and out['notice'] == '', out      # son rappel ne sonnera pas
    out, _ = run(('T-001', 'done'))                            # rejoué : rien ne change
    assert row('T-001')[5] == 'Fait' and out['cancelAlarms'] == [], out
    _, items = run(('T-001', 'reopen'))                        # deuxième toucher : annulé
    assert row('T-001')[5] == 'À faire' and 'done' not in items['T-001'], (row('T-001'), items)
    _, items = run(('T-002', 'postpone'))
    assert row('T-002')[4][:10] > today and items['T-002']['date'] > today, row('T-002')
    moved = row('T-002')[4]
    run(('T-002', 'postpone'))
    assert row('T-002')[4] == moved, row('T-002')

    out, _ = run(updated='08:00', day='2020-01-01')
    assert json.loads(out['state'])['day'] == today, out['state']

    fake.down = True                                           # sans réseau : l'heure affichée ne ment pas
    out, _ = run(updated='08:00', day='2020-01-01')
    state = json.loads(out['state'])
    assert (state['updated'], state['day']) == ('08:00', '2020-01-01'), state

    fake.down = True                                           # sans réseau : gardé, envoyé plus tard
    _, items = run(('T-001', 'done'), expect_pending=1)
    assert row('T-001')[5] == 'À faire' and items['T-001']['done'] == today, (row('T-001'), items)
    fake.down = False
    run()
    assert row('T-001')[5] == 'Fait', row('T-001')

    rows.append(['T-003', 'ajoutée par Sam', '', 'Alex', f'{today} 23:00', 'À faire'])
    rows[-1].extend([''] * (23 - len(rows[-1])))
    header = rows[0]
    rows[-1][header.index('Rappel ?')] = 'Oui'
    out, items = run()                                         # rafraîchi sans ouvrir l'appli
    assert items['T-003']['title'] == 'ajoutée par Sam', items
    assert [n['title'] for n in out['scheduleAlarms']] == ['ajoutée par Sam'], out   # et son rappel est programmé

    rows.append(['T-004', 'libre', '', 'Non assigné', f'{today} 23:00', 'À faire'])
    _, items = run(('T-004', 'claim'))
    assert row('T-004')[3] == 'Alex' and items['T-004']['act'] == 'postpone', (row('T-004'), items)
    rows.append(['T-005', 'déjà prise', '', 'Sam', f'{today} 23:00', 'À faire'])
    run(('T-005', 'claim'))                                    # le widget retardait : Sam la garde
    assert row('T-005')[3] == 'Sam', row('T-005')

    rows.append(['T-007', 'celle de Sam', '', 'Sam', f'{today} 23:00', 'À faire'])
    _, items = run(('T-007', 'done'))                          # cochée pour un autre : reste là, annulable
    assert row('T-007')[5] == 'Fait' and items['T-007']['done'] == today, items
    _, items = run()
    assert 'T-007' in items, items
    _, items = run(('T-007', 'reopen'))
    assert row('T-007')[5] == 'À faire' and 'T-007' not in items, items   # à un autre : ne revient pas dans la liste

    mine = row('T-003')                                        # retouchée après le toucher : la plus récente gagne
    mine.extend([''] * (23 - len(mine)))
    mine[22] = f"sam@exemple.test · {datetime.now().strftime('%Y-%m-%d %H:%M')}"
    out, _ = run(('T-003', 'done'), ago=10)
    assert mine[5] == 'À faire' and 'ajoutée par Sam' in out['notice'], (mine, out['notice'])

    schema = fake.sheets['feuille1']['tabs']['Schéma']          # Sam a maintenant son compte
    next(r for r in schema if r[1] == 'Comptes')[5] = 'Alex, Sam'
    rows.append(['T-008', 'au compte de Sam', '', 'Sam', f'{today} 23:00', 'À faire'])
    _, items = run(('T-008', 'done'))                          # widget en retard : le toucher est ignoré
    assert row('T-008')[5] == 'À faire' and 'T-008' not in items, (row('T-008'), items)

    fake.denied = True                                         # jeton refusé : gardé, la session de l'appli reste intacte
    run(('T-004', 'done'), expect_pending=1)
    neutre()
    session = json.loads(page.evaluate("localStorage.getItem('tp.session')"))
    assert not session.get('lost') and session['expires'] > 1, session
    fake.denied = False
    page.evaluate("(() => { const s = JSON.parse(localStorage.getItem('tp.session')); s.expires = 1; localStorage.setItem('tp.session', JSON.stringify(s)); })()")
    run(token='jeton')                                         # renouvelé avec le jeton du téléphone
    assert row('T-004')[5] == 'Fait', row('T-004')

    neutre()                                                   # appli fermée depuis des jours, session tenue pour perdue
    page.evaluate("(() => { const s = JSON.parse(localStorage.getItem('tp.session')); s.expires = 1; s.lost = true; localStorage.setItem('tp.session', JSON.stringify(s)); })()")
    rows.append(['T-006', 'ajoutée depuis le web', '', 'Alex', f'{today} 23:00', 'À faire'])
    _, items = run(token='jeton')
    assert items['T-006']['title'] == 'ajoutée depuis le web', items

    neutre()
    page.evaluate("localStorage.removeItem('tp.session')")     # déconnecté entre-temps : rien n'est écrit
    out = background(('T-002', 'done'))
    assert row('T-002')[5] == 'À faire' and out['state'] is None and out['pending'] == 0, out
    assert out['scheduleAlarms'] == [] and out['cancelAlarms'] == [], out
    print('OK  widget en arrière-plan : fait, annulé, reporté, pris, hors ligne puis envoyé, conflit, jeton refusé')

# Faux module Android de l'essai et de l'achat : mêmes réponses que LicensePlugin.java, gardées d'un rechargement à l'autre.
LICENSE = """(() => {
  const DAY = 86400000;
  const read = () => JSON.parse(localStorage.getItem('__license') || 'null');
  const write = (s) => localStorage.setItem('__license', JSON.stringify(s));
  if (!read()) write({ start: Date.now() - 10 * DAY, sheet: {}, owned: false, pending: false, email: '' });
  window.__license = { set: (change) => write({ ...read(), ...change }), buy: 'owned', opened: [] };
  window.__notes = [];
  const listeners = [];
  const answer = (data = {}) => {
    const s = read();
    if ('email' in data) s.email = data.email;
    if (data.sheetStart) s.sheet[data.email] = Math.min(s.sheet[data.email] || Infinity, data.sheetStart);
    write(s);
    const start = Math.min(s.start, s.sheet[s.email] || Infinity);
    const state = s.owned ? 'owned' : Date.now() >= start + 30 * DAY ? 'expired' : 'trial';
    return { enforced: true, state, start, end: start + 30 * DAY, daysLeft: Math.max(0, Math.ceil((start + 30 * DAY - Date.now()) / DAY)),
      owned: s.owned, pending: s.pending, price: '2,99 $', regularPrice: '12,99 $', play: true };
  };
  window.__license.change = (change) => { window.__license.set(change); for (const fn of listeners) fn(answer()); };
  window.Capacitor.Plugins.License = {
    status: async (data) => answer(data), refresh: async (data) => answer(data),
    buy: async () => { setTimeout(() => window.__license.change({ [window.__license.buy]: true }), 20); return answer(); },
    openWeb: async ({ url }) => { window.__license.opened.push(url); return { opened: true }; },
    addListener: (name, fn) => listeners.push(fn),
  };
  window.Capacitor.Plugins.LocalNotifications = {
    checkPermissions: async () => ({ display: 'granted' }),
    getPending: async () => ({ notifications: window.__notes }),
    schedule: async ({ notifications }) => { window.__notes.push(...notifications); },
    cancel: async ({ notifications }) => { window.__notes = window.__notes.filter((n) => !notifications.some((c) => c.id === n.id)); },
  };
})();"""

def essai(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.add_init_script(ANDROID + LICENSE)
    page.reload()
    day = 86400000
    now = lambda: page.evaluate('Date.now()')
    license = lambda change: page.evaluate('(c) => window.__license.set(c)', change)
    change = lambda values: page.evaluate('(c) => window.__license.change(c)', values)
    notices = lambda: page.evaluate("window.__notes.filter((n) => n.extra.app === 'considertaskdone-essai').length")
    paywall = page.locator('.welcome .paywall')

    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    sheet = fake.sheets['feuille1']
    for _ in range(50):                                        # sa date d'essai, cachée dans la feuille
        if sheet.get('meta'): break
        page.wait_for_timeout(100)
    [entry] = sheet['meta']
    assert entry['metadataKey'] == 'essai:alex@exemple.test' and entry['visibility'] == 'PROJECT', entry
    assert list(sheet['tabs']) == ['Tâches', 'Schéma'], list(sheet['tabs'])       # le modèle de la feuille ne change pas
    expect(page.locator('.banner.trial')).to_have_count(0)    # 20 jours : rien sur l'accueil
    assert notices() == 2
    add(page, 'avant la fin', 'T-001')

    page.locator('#settings').click()                          # acheter avant la fin reste possible
    expect(page.locator('#dialog')).to_contain_text('encore 20 jours')
    page.locator('#license').click()
    expect(page.locator('#dialog #unlock')).to_have_text('Débloquer · 2,99 $')
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    expect(page.locator('#dialog')).to_be_hidden()

    license({'start': now() - 27 * day})
    page.reload()
    opened(page)
    expect(page.locator('.banner.trial')).to_contain_text('encore 3 jours')
    shot(page, 'essai-fin-proche')

    fake.down = True                                           # un ajout hors ligne, pas encore envoyé
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill('écrite hors ligne')
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text("Gardée sur l'appareil")
    fake.down = False
    # Réinstallation : le téléphone repart à zéro, la feuille se souvient d'il y a 40 jours.
    sheet['meta'][0]['metadataValue'] = datetime.fromtimestamp(now() / 1000 - 40 * 86400).astimezone().isoformat()
    license({'start': now(), 'sheet': {}})
    page.reload()
    expect(paywall.locator('h1')).to_have_text("Ton mois d'essai est terminé")
    for hidden in ('#tabs', '#add', '#settings', '#refresh'):
        expect(page.locator(hidden)).to_be_hidden()
    expect(page.locator('.card')).to_have_count(0)
    expect(page.locator('#unlock')).to_have_text('Débloquer · 2,99 $')
    expect(paywall).to_contain_text('prix courant : 12,99 $')
    expect(paywall).to_contain_text('app.considertaskdone.com')
    for _ in range(50):                                        # les données ne sont pas prises en otage
        if any(r[1] == 'écrite hors ligne' for r in sheet['tabs']['Tâches'][1:]): break
        page.wait_for_timeout(100)
    assert [r[1] for r in sheet['tabs']['Tâches'][1:]] == ['avant la fin', 'écrite hors ligne'], sheet['tabs']['Tâches']
    assert notices() == 0
    page.locator('#openweb').click()
    page.wait_for_timeout(100)
    assert page.evaluate('window.__license.opened') == [SITE]
    shot(page, 'achat')

    fake.down = True                                           # sans réseau : toujours l'écran d'achat
    page.reload()
    expect(paywall.locator('h1')).to_be_visible()
    fake.down = False
    page.locator('#restore').click()
    expect(page.locator('#toast')).to_contain_text('Aucun achat trouvé')

    page.evaluate("window.__license.buy = 'pending'")          # paiement en attente
    page.locator('#unlock').click()
    expect(paywall).to_contain_text('Achat en attente')
    expect(page.locator('#unlock')).to_be_disabled()
    change({'pending': False, 'owned': True})                  # confirmé par Google Play
    opened(page)
    expect(page.locator('#toast')).to_contain_text('débloquée')
    expect(page.locator('.banner.trial')).to_have_count(0)
    page.locator('#settings').click()
    expect(page.locator('#dialog')).to_contain_text('Appli débloquée')
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    page.reload()                                              # l'achat est gardé
    opened(page)

    change({'owned': False})                                   # remboursé
    expect(paywall.locator('h1')).to_be_visible()
    change({'owned': True})
    opened(page)

    dark = visitor(browser, errors, FakeGoogle(), dark=True, lang='en-US')
    dark.add_init_script(ANDROID + LICENSE + "window.__license.set({ start: Date.now() - 31 * 86400000 });")
    dark.reload()
    expect(dark.locator('.paywall h1')).to_have_text('Your one-month trial has ended')   # même sans connexion
    only_english(dark, 'paywall')
    shot(dark, 'achat-sombre-anglais')

    web = visitor(browser, errors, FakeGoogle())               # le site : gratuit, rien de tout ça
    web.locator('#signin').click()
    web.locator('#create').click()
    opened(web)
    web.locator('#settings').click()
    expect(web.locator('#license')).to_have_count(0)
    expect(web.locator('.paywall, .banner.trial')).to_have_count(0)
    print('OK  essai et achat : date par personne dans la feuille, écran d\'achat, attente, remboursement, web libre')

def invitation_android(browser, errors):
    fake = FakeGoogle()
    shared_board(fake)
    fake.user = ('marie@exemple.test', 'Marie')
    link = f'{SITE}?invite={SHARED}#{DETAILS}'
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.add_init_script(ANDROID)                              # l'appli s'ouvre par le lien touché
    page.add_init_script(f"if (!sessionStorage.getItem('pris')) {{ window.__link = '{link}'; sessionStorage.setItem('pris', '1'); }}")
    page.reload()
    expect(page.locator('h1')).to_have_text("Alex t'invite !")
    expect(page.get_by_role('link', name="Ouvrir dans l'appli")).to_have_count(0)
    page.locator('#signin').click()
    expect(page.locator('h1')).to_have_text('Confirme le tableau')
    page.get_by_role('button', name='Changer de compte Google').click()
    expect(page.locator('h1')).to_have_text('Confirme le tableau')
    assert page.evaluate('window.__auth')[-1] == {'choose': True}
    page.locator('#accept').click()                            # fenêtre de Google fermée sans choisir
    expect(page.locator('.recover')).to_contain_text('marie@exemple.test')
    page.evaluate(f"window.__pick = '{SHARED}'")
    page.locator('#accept').click()
    assert page.evaluate('window.__picks')[-1] == {'fileId': SHARED, 'email': 'marie@exemple.test'}
    page.locator('#dialog .joined').get_by_role('button', name='Voir les tâches').click()
    expect(page.locator('#boardname')).to_have_text('Maison')

    page.get_by_role('button', name='Membres').click()      # inviter depuis l'appli : partage du téléphone
    page.get_by_role('button', name='Renvoyer le lien').click()
    page.get_by_role('button', name="Envoyer l'invitation").click()
    shared = page.evaluate('window.__shared')
    assert shared['text'].endswith(f'{SITE}?invite={SHARED}#de=Marie&tableau=Maison'), shared
    page.get_by_role('button', name='Terminé').click()

    other = 'tableau-de-test-numero-2'                         # lien touché alors que l'appli est déjà ouverte
    fake.sheets[other] = {**fake.sheets[SHARED], 'title': 'Chalet'}
    page.evaluate(f"window.__link = '{SITE}?invite={other}#de=Sam'; window.__pick = '{other}'; dispatchEvent(new Event('invitation'))")
    expect(page.locator('.welcome')).to_contain_text('Invitation envoyée par Sam')   # déjà connectée : droit à l'étape 2
    expect(page.locator('#dialog')).to_be_hidden()
    page.locator('#accept').click()
    expect(page.locator('#dialog .joined .colors button[aria-pressed="true"]')).to_have_count(1)   # deuxième tableau : sa couleur
    page.locator('#dialog .joined').get_by_role('button', name='Voir les tâches').click()
    expect(page.locator('#boardname')).to_have_text('Chalet')

    page.get_by_role('button', name='Changer de tableau').click()   # sans lien : la liste, et la fenêtre de Google au besoin
    fake.sheets['tableau-de-test-numero-3'] = {**fake.sheets[SHARED], 'title': 'Bureau'}
    page.evaluate("window.__pick = 'tableau-de-test-numero-3'")
    page.locator('#pick').click()
    page.get_by_role('button', name='Chercher dans Google Drive').click()
    expect(page.locator('#boardname')).to_have_text('Bureau')
    assert page.evaluate('window.__picks')[-1] == {'email': 'marie@exemple.test'}
    print('OK  appli Android : lien qui ouvre l\'invitation, confirmation dans l\'appli, envoi, autre compte')

def confirmation(browser, errors):
    page = new_page(browser, errors)
    page.add_init_script("speechSynthesis.speak = (u) => (window.__spoken ??= []).push(u.text); speechSynthesis.cancel = () => {};")
    page.clock.set_fixed_time(datetime(2026, 12, 13, 15, 0))
    page.goto(URL + '?demo')
    ask, time = page.locator('.ask'), page.locator('input[name="time"]')
    add_button = page.get_by_role('button', name='Ajouter', exact=True)

    page.locator('#add').click()                               # dictée : « 8 h » demain, matin ou soir ?
    page.evaluate("window.__said = 'appeler le plombier demain à 8h'")
    page.locator('.mic').click()
    expect(ask).to_contain_text('matin ou soir')
    expect(ask.get_by_role('button')).to_have_count(2)
    assert page.evaluate('window.__spoken')[0].startswith('8 h'), 'question dite à voix haute'
    shot(page, 'matin-ou-soir')
    add_button.click()                                         # pas de réponse : rien n'est ajouté
    expect(page.locator('dialog[open] form')).to_be_visible()
    expect(page.locator('.card', has_text='plombier')).to_have_count(0)
    ask.get_by_role('button', name='8 h du soir').click()
    expect(time).to_have_value('20:00')
    expect(ask).to_be_empty()
    expect(page.locator('.spoken-time')).to_have_text('8 h du soir')
    add_button.click()
    expect(page.locator('.card', has_text='plombier')).to_contain_text('20:00')

    page.locator('#add').click()                               # écrit : 8 h aujourd'hui est déjà passé
    page.locator('input[name="Tâche"]').fill('nourrir le chat')
    page.locator('input[name="date"]').fill('2026-12-13')
    time.fill('08:00')
    add_button.click()
    expect(ask.get_by_role('button')).to_have_count(2)
    ask.get_by_role('button', name='8 h du matin').click()     # voulu : on ne redemande pas
    add_button.click()
    expect(page.locator('dialog[open] form')).to_have_count(0)

    page.locator('#add').click()                               # autre champ à deux sens ; corriger à la main répond
    page.evaluate("window.__said = 'payer la facture du dentiste'")
    page.locator('.mic').click()
    ask.get_by_role('button', name='Finances').click()
    expect(page.locator('select[name="Catégorie"]')).to_have_value('Finances')
    page.locator('input[name="Tâche"]').fill('dentiste à 9h')
    page.get_by_role('button', name='Analyser le message').click()
    expect(ask).to_contain_text('matin ou soir')
    time.fill('09:30')
    expect(ask).to_be_empty()
    print('OK  confirmation : matin ou soir, catégorie à deux sens, saisie à la main')

def rows(fake, sid):
    return fake.sheets[sid]['tabs']['Tâches'][1:]

def rename_board(page, old, new):
    """Depuis « Choisir un tableau » : le crayon de la carte."""
    page.get_by_role('button', name=f'Modifier « {old} »').click()
    page.locator('input[name="boardtitle"]').fill(new)
    page.locator('#dialog').get_by_role('button', name='Renommer').click()

def second_board(page, color=None):
    page.get_by_role('button', name='Changer de tableau').click()
    page.locator('#create').click()
    expect(page.locator('#dialog')).to_contain_text("s'affiche maintenant avec tes autres tableaux")
    if color:
        page.locator(f'#dialog .colors button[data-color="{color}"]').click()
    page.locator('#dialog').get_by_role('button', name='OK').click()

def add_in(page, board, title, time='23:59', date=None):
    page.locator('#add').click()
    page.locator('select[name="tableau"]').select_option(label=board)
    page.locator('input[name="Tâche"]').fill(title)
    page.locator('input[name="date"]').fill(date or '2027-01-10')
    page.locator('input[name="time"]').fill(time)
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text(f'Ajoutée dans « {board} »')

def multi(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    add_dated(page, 'sortir les bacs', '09:00', 'T-001')
    page.locator('#dialog button', has_text='Plus tard').click()
    expect(page.locator('.sheetbar, .sheettag')).to_have_count(0)          # un seul tableau : rien ne change
    stored = "JSON.parse(localStorage.getItem('tp.boards.alex@exemple.test'))"
    page.evaluate(f"localStorage.setItem('tp.boards.alex@exemple.test', JSON.stringify({stored}.map(({{ id, title }}) => ({{ id, title }}))))")
    page.reload()                                                           # liste d'une version d'avant : sans couleur
    opened(page)
    assert page.evaluate(f"{stored}.map((b) => b.color)") == ['7']
    page.locator('#add').click()
    expect(page.locator('select[name="tableau"]')).to_have_count(0)
    page.locator('#dialog').get_by_role('button', name='Fermer').click()

    page.get_by_role('button', name='Changer de tableau').click()
    rename_board(page, 'ConsiderTaskDone', 'Famille')
    expect(page.locator('.boardcard', has_text='Famille')).to_be_visible()
    expect(page.locator('#toast')).to_contain_text('« Famille »')
    assert fake.sheets['feuille1']['title'] == 'Famille'                    # la feuille elle-même : les autres le voient
    page.locator('.boardcard').click()
    expect(page.locator('#boardname')).to_have_text('Famille')

    second_board(page, color=None)
    swatches = lambda: page.evaluate("JSON.parse(localStorage.getItem('tp.boards.alex@exemple.test')).map(b => [b.id, b.color])")
    assert swatches() == [['feuille1', '7'], ['feuille2', '10']], swatches()   # proposée : une couleur libre
    expect(page.locator('#boardname')).to_have_text('ConsiderTaskDone')       # le nouveau est montré
    assert fake.sheets['feuille2']['title'] == 'ConsiderTaskDone'              # « Famille » a libéré le nom
    expect(page.locator('.sheetbar button')).to_have_count(3)
    expect(page.locator('.card', has_text='bacs')).to_have_count(0)
    page.get_by_role('button', name='Changer de tableau').click()
    page.get_by_role('button', name='Modifier « ConsiderTaskDone »').click()
    page.keyboard.press('Escape')                                             # fermée au clavier : la liste reste
    expect(page.locator('#dialog')).to_be_hidden()
    expect(page.locator('.boardrow')).to_have_count(2)
    page.get_by_role('button', name='Modifier « ConsiderTaskDone »').click()
    page.wait_for_timeout(400)
    shot(page, 'multi-modifier')
    expect(page.locator('#dialog')).to_contain_text('toutes les personnes qui la partagent verront le nouveau nom')
    page.locator('input[name="boardtitle"]').fill('Travail')
    page.locator('#dialog').get_by_role('button', name='Renommer').click()
    expect(page.locator('.boardrow')).to_have_count(2)
    shot(page, 'multi-liste')
    page.locator('#allboards').click()
    expect(page.locator('#boardname')).to_have_text('Tous les tableaux')
    expect(card(page, 'mine', 'bacs').locator('.sheettag')).to_have_text('Famille')

    page.get_by_role('button', name='Membres').click()                        # chacun ses membres
    expect(page.locator('#dialog')).to_contain_text('Membres de quel tableau ?')
    page.locator('#dialog .boardcard', has_text='Travail').click()
    page.locator('#newperson').fill('Robin')
    page.get_by_role('button', name='Ajouter un membre').click()
    expect(page.locator('.people tr[data-name="Robin"]')).to_be_visible()
    page.get_by_role('button', name='Terminé').click()

    page.locator('#add').click()
    sheet = page.locator('select[name="tableau"]')
    assert sheet.locator('option').all_inner_texts() == ['Famille', 'Travail']
    page.locator('input[name="Tâche"]').fill('préparer la réunion')
    robin = page.locator('select[name="Assigné à"] option[value="Robin"]')
    sheet.select_option(label='Travail')
    expect(robin).to_have_count(1)
    page.locator('select[name="Assigné à"]').select_option('Robin')
    sheet.select_option(label='Famille')                                      # Robin n'y est pas : la tâche revient à moi
    expect(robin).to_have_count(0)
    expect(page.locator('select[name="Assigné à"]')).to_have_value('Alex')
    sheet.select_option(label='Travail')
    expect(page.locator('input[name="Tâche"]')).to_have_value('préparer la réunion')   # ce qui est tapé reste
    page.locator('input[name="date"]').fill('2027-01-10')
    page.locator('input[name="time"]').fill('14:00')
    page.wait_for_timeout(400)
    shot(page, 'multi-ajout')
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text('Ajoutée dans « Travail » : T-001')
    assert [r[1] for r in rows(fake, 'feuille2')] == ['préparer la réunion'] and [r[1] for r in rows(fake, 'feuille1')] == ['sortir les bacs']
    expect(card(page, 'mine', 'réunion').locator('.sheettag')).to_have_text('Travail')
    shot(page, 'multi-accueil')

    page.locator('#settings').click()                                         # un agenda, une couleur par tableau
    page.locator('#agenda').click()
    page.locator('#authorize').click()
    expect(page.locator('#dialog')).to_contain_text('2 tâches copiées')
    page.locator('#dialog button', has_text='OK').click()
    def agenda_(count=None):
        for _ in range(60):
            found = {(e['extendedProperties']['private']['board'], e['extendedProperties']['private']['taskId']): (i, e.get('colorId')) for i, e in fake.events.items()}
            if count is None or count(found): return found
            page.wait_for_timeout(100)
        raise AssertionError(fake.events)
    before = agenda_()
    assert {k: c for k, (_, c) in before.items()} == {('feuille1', 'T-001'): '7', ('feuille2', 'T-001'): '10'}, before
    assert len(fake.calendars) == 1

    page.get_by_role('button', name='Changer de tableau').click()             # couleur modifiable : mêmes événements
    page.get_by_role('button', name='Modifier « Travail »').click()
    page.locator('#dialog .colors button[data-color="11"]').click()
    expect(page.locator('#dialog .colors button[aria-pressed="true"]')).to_have_attribute('data-color', '11')
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    page.locator('#allboards').click()
    after = agenda_(lambda f: f.get(('feuille2', 'T-001'), ('', ''))[1] == '11')
    assert {k: i for k, (i, _) in after.items()} == {k: i for k, (i, _) in before.items()} and after[('feuille1', 'T-001')][1] == '7', (before, after)

    page.set_viewport_size({'width': 230, 'height': 844})                    # rangée trop étroite : le filtre choisi reste visible
    page.locator('.sheetbar button', has_text='Travail').click()
    expect(page.locator('.sheetbar button[aria-pressed="true"]')).to_be_in_viewport(ratio=0.95)
    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('.sheetbar button', has_text='Famille').click()              # filtre par tableau, gardé
    expect(page.locator('#boardname')).to_have_text('Famille')
    expect(page.locator('.card', has_text='réunion')).to_have_count(0)
    page.reload()
    expect(page.locator('#boardname')).to_have_text('Famille')
    expect(page.locator('.card', has_text='bacs').first).to_be_visible()
    expect(page.locator('.card', has_text='réunion')).to_have_count(0)
    page.locator('.sheetbar button', has_text='Tous').click()
    page.reload()
    expect(card(page, 'mine', 'réunion')).to_be_visible()
    expect(card(page, 'mine', 'bacs')).to_be_visible()
    page.locator('[data-tab="all"]').click()
    expect(page.locator('[data-section="allTasks"] .card')).to_have_count(2)
    shot(page, 'multi-toutes')
    page.locator('[data-tab="search"]').click()
    page.locator('#query').fill('réunion')
    expect(page.locator('[data-section="search"] .card .sheettag')).to_have_text('Travail')
    page.locator('[data-tab="home"]').click()

    card(page, 'mine', 'réunion').locator('.check').click()                   # même numéro T-001 : la bonne feuille
    expect(card(page, 'done', 'réunion')).to_be_visible()
    agenda_(lambda f: list(f) == [('feuille1', 'T-001')])
    assert rows(fake, 'feuille2')[0][5] == 'Fait' and rows(fake, 'feuille1')[0][5] == 'À faire'

    fake.down = True                                                          # sans réseau : les deux copies de l'appareil
    page.reload()
    expect(card(page, 'mine', 'bacs')).to_be_visible()
    expect(card(page, 'done', 'réunion')).to_be_visible()
    card(page, 'done', 'réunion').locator('.check').click()
    expect(page.locator('.banner')).to_contain_text('1 changement en attente')
    assert rows(fake, 'feuille2')[0][5] == 'Fait'
    page.get_by_role('button', name='Changer de tableau').click()
    page.get_by_role('button', name='Modifier « Famille »').click()
    page.locator('input[name="boardtitle"]').fill('Maison')
    page.locator('#dialog').get_by_role('button', name='Renommer').click()
    expect(page.locator('#dialog .error')).to_contain_text('Pas de réseau')
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    fake.down = False
    page.locator('#allboards').click()
    expect(card(page, 'mine', 'réunion')).to_be_visible()
    expect(page.locator('.banner')).to_have_count(0)
    agenda_(lambda f: len(f) == 2)                                            # l'agenda suit une fois la feuille relue
    assert rows(fake, 'feuille2')[0][5] == 'À faire' and rows(fake, 'feuille1')[0][5] == 'À faire'

    fake.sheets['feuille2']['access']['alex@exemple.test'] = 'reader'          # lecture seule
    page.get_by_role('button', name='Changer de tableau').click()
    rename_board(page, 'Travail', 'Bureau')
    expect(page.locator('#dialog .error')).to_contain_text('seulement lire')
    shot(page, 'multi-renommer-refus')
    assert fake.sheets['feuille2']['title'] == 'Travail'
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    expect(page.locator('.boardcard', has_text='Travail')).to_be_visible()
    page.locator('#allboards').click()
    expect(page.locator('.banner')).to_contain_text('Lecture seule : « Travail »')
    expect(card(page, 'mine', 'réunion').locator('.check')).to_be_disabled()
    expect(card(page, 'mine', 'bacs').locator('.check')).to_be_enabled()
    page.locator('#add').click()
    assert page.locator('select[name="tableau"] option').all_inner_texts() == ['Famille']
    page.locator('#dialog').get_by_role('button', name='Fermer').click()

    page.evaluate("(() => { const s = JSON.parse(localStorage.getItem('tp.session')); s.expires = 1; localStorage.setItem('tp.session', JSON.stringify(s)); })()")
    page.reload()                                                             # connexion expirée
    page.get_by_role('button', name='Changer de tableau').click()
    rename_board(page, 'Famille', 'Maison')
    expect(page.locator('#dialog .error')).to_contain_text('expiré')
    assert fake.sheets['feuille1']['title'] == 'Famille'
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    page.locator('#signin').click()
    expect(page.locator('#signin')).to_have_count(0)

    page.get_by_role('button', name='Modifier « Travail »').click()            # retirer : ses événements partent, les autres restent
    page.locator('#removeboard').click()
    expect(page.locator('#dialog')).to_contain_text('La feuille et les autres membres ne changent pas')
    page.locator('#dialog').get_by_role('button', name='Retirer', exact=True).click()
    expect(page.locator('.boardrow')).to_have_count(1)
    page.locator('.boardcard').click()
    expect(card(page, 'mine', 'bacs')).to_be_visible()
    expect(page.locator('.sheetbar, .sheettag')).to_have_count(0)
    agenda_(lambda f: list(f) == [('feuille1', 'T-001')])
    assert len(rows(fake, 'feuille2')) == 1
    print('OK  plusieurs tableaux : renommer, couleur, vue d\'ensemble, filtre, bonne feuille, agenda, hors ligne, lecture seule, retrait')

    dark = visitor(browser, errors, FakeGoogle(), dark=True)
    dark.locator('#signin').click()
    dark.locator('#create').click()
    opened(dark)
    add_dated(dark, 'sortir les bacs', '09:00', 'T-001')
    dark.locator('#dialog button', has_text='Plus tard').click()
    dark.get_by_role('button', name='Changer de tableau').click()
    dark.locator('#create').click()
    expect(dark.locator('#dialog .colors')).to_be_visible()
    dark.wait_for_timeout(400)
    shot(dark, 'multi-couleur-sombre')
    dark.locator('#dialog').get_by_role('button', name='OK').click()
    expect(dark.locator('.sheetbar button')).to_have_text(['Tous', 'ConsiderTaskDone', 'ConsiderTaskDone 2'])
    dark.locator('.sheetbar button', has_text='Tous').click()
    shot(dark, 'multi-sombre')
    dark.evaluate("localStorage.setItem('tp.lang', JSON.stringify('en'))")   # des tableaux, pas des personnes
    dark.reload()
    expect(dark.locator('.sheetbar button').first).to_have_text('All')

ALARMS = """const pending = new Map(JSON.parse(localStorage.getItem('fauxAlarmes') || '[]'));
const keep = () => localStorage.setItem('fauxAlarmes', JSON.stringify([...pending]));
Object.assign(window.Capacitor.Plugins.LocalNotifications, {
  getPending: async () => ({ notifications: [...pending.values()] }),
  schedule: async ({ notifications }) => { notifications.forEach((n) => pending.set(n.id, n)); keep(); },
  cancel: async ({ notifications }) => { notifications.forEach((n) => pending.delete(n.id)); keep(); } });"""

def multi_android(browser, errors):
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.add_init_script(ANDROID + WIDGET + ALARMS)
    page.context.add_init_script(HOST)
    page.reload()
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    today = datetime.now().strftime('%Y-%m-%d')
    add_dated(page, 'bien plus tard', '23:00', 'T-001')
    second_board(page)
    page.get_by_role('button', name='Changer de tableau').click()
    page.get_by_role('button', name='Modifier « ConsiderTaskDone 2 »').click()
    page.locator('input[name="boardtitle"]').fill('Travail')
    page.locator('#dialog').get_by_role('button', name='Renommer').click()
    page.locator('#allboards').click()
    add_in(page, 'Travail', 'appeler le client', date=today)
    add_in(page, 'ConsiderTaskDone', 'sortir les bacs', date=today)                 # le premier, qui garde son nom

    def eventually(script, ok):
        for _ in range(60):
            found = page.evaluate(script)
            if ok(found): return found
            page.wait_for_timeout(100)
        raise AssertionError(found)
    sonne = eventually("JSON.parse(localStorage.getItem('fauxAlarmes') || '[]').map(([, n]) => n.extra.board + ' ' + n.title)",
                       lambda f: any('bien plus tard' in x for x in f) and len(f) >= 1)
    assert 'feuille1 bien plus tard' in sonne, sonne                             # les alarmes des deux tableaux
    add_in(page, 'Travail', 'envoyer le rapport', date='2027-01-11')
    eventually("JSON.parse(localStorage.getItem('fauxAlarmes') || '[]').map(([, n]) => n.extra.board)", lambda f: {'feuille1', 'feuille2'} <= set(f))

    state = eventually("window.__widget.at(-1)", lambda x: x and len(json.loads(x)['items']) >= 3)
    items = {i['title']: i for i in json.loads(state)['items']}
    assert items['appeler le client']['id'] == 'feuille2|T-001' and items['sortir les bacs']['id'] == 'feuille1|T-002', items
    assert items['appeler le client']['who'] == 'Travail', items
    board = json.loads(state)['board']
    page.evaluate("window.__tap({ name: 'open', taskId: 'feuille2|T-001' })")     # toucher une ligne du widget
    expect(page.locator('#dialog .detail h2')).to_have_text('appeler le client')
    expect(page.locator('#dialog .detail .sheettag')).to_have_text('Travail')
    page.locator('#dialog').evaluate('d => d.close()')

    page.goto(URL + 'privacy.html')                                               # appli fermée : le widget agit seul
    at = int(datetime.now().timestamp() * 1000)
    page.evaluate('(v) => localStorage.setItem("__input", v)', json.dumps({'board': board, 'token': None, 'actions': [
        {'n': 1, 'board': board, 'id': 'feuille2|T-001', 'name': 'done', 'at': at}]}))
    page.goto(URL + 'widget.html')
    out = eventually('window.__done || null', bool)
    assert out['handled'] == [1] and out['pending'] == 0, out
    assert rows(fake, 'feuille2')[0][5] == 'Fait' and [r[5] for r in rows(fake, 'feuille1')] == ['À faire', 'À faire'], fake.sheets
    state = json.loads(out['state'])
    items = {i['title']: i for i in state['items']}
    assert state['board'] == board and items['appeler le client']['done'] == today and not items['sortir les bacs'].get('done'), state

    fake.sheets['feuille2']['access'] = {}                                        # plus partagé : il quitte le widget
    page.goto(URL + 'privacy.html')
    page.evaluate('(v) => localStorage.setItem("__input", v)', json.dumps({'board': board, 'token': None, 'actions': []}))
    page.goto(URL + 'widget.html')
    out = eventually('window.__done || null', bool)
    assert [i['title'] for i in json.loads(out['state'])['items']] == ['sortir les bacs', 'bien plus tard'], out

    page.goto(URL)                                                                # puis l'appli
    expect(page.locator('#toast')).to_contain_text('Google refuse')
    expect(page.locator('.sheetbar')).to_have_count(0)
    expect(page.locator('.card', has_text='bacs').first).to_be_visible()
    eventually("JSON.parse(localStorage.getItem('fauxAlarmes') || '[]').map(([, n]) => n.extra.board)", lambda f: set(f) == {'feuille1'})
    page.locator('#settings').click()
    page.get_by_role('button', name='Se déconnecter').click()
    expect(page.locator('#signin')).to_be_visible()
    eventually("JSON.parse(localStorage.getItem('fauxAlarmes') || '[]').length", lambda n: n == 0)
    print('OK  plusieurs tableaux (Android) : alarmes, widget, gestes sans écran dans la bonne feuille, partage retiré')

def multi_essai(browser, errors):
    """Appli Android, deux tableaux : essai, texte partagé, « Ce n'est pas toi ? » et écran d'achat."""
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    page.add_init_script(ANDROID + WIDGET + LICENSE)
    page.reload()
    page.locator('#signin').click()
    page.locator('#create').click()
    opened(page)
    second_board(page)
    first, second = 'ConsiderTaskDone', 'ConsiderTaskDone 2'
    day = 86400000
    now = lambda: page.evaluate('Date.now()')
    license = lambda change: page.evaluate('(c) => window.__license.set(c)', change)
    change = lambda values: page.evaluate('(c) => window.__license.change(c)', values)
    date = lambda days: page.evaluate('(n) => new Date(Date.now() + n * 86400000).toLocaleDateString("sv")', days)
    def eventually(script, ok):
        for _ in range(60):
            found = page.evaluate(script) if isinstance(script, str) else script()
            if ok(found): return found
            page.wait_for_timeout(100)
        raise AssertionError(found)
    trial_dates = lambda: [m['metadataValue'][:10] for sid in ('feuille1', 'feuille2') for m in fake.sheets[sid].get('meta', [])]
    eventually(trial_dates, lambda d: len(d) == 2)                                  # la date d'essai : dans chaque feuille
    before = trial_dates()

    license({'start': now() - 28 * day})                                            # il reste deux jours d'essai
    page.reload()
    expect(page.locator('.banner.trial')).to_contain_text('encore 2 jours')
    eventually(trial_dates, lambda d: len(d) == 2 and d[0] == d[1] < before[0])
    expect(page.locator('.sheetbar button')).to_have_count(3)
    for board, n in ((first, 1), (second, 2)):
        add_in(page, board, f'avant la fin {n}', date=date(1))
        add_in(page, board, f'après la fin {n}', date=date(5))
    alarms = """window.__notes.filter((n) => n.extra.app === 'considertaskdone').map((n) => n.extra.board + ' ' + n.title).sort()"""
    bounded = lambda f: set(f) == {'feuille1 avant la fin 1', 'feuille2 avant la fin 2'}
    eventually(alarms, bounded)                                                     # la fin de l'essai borne les deux tableaux
    page.wait_for_timeout(500)
    assert bounded(page.evaluate(alarms)), page.evaluate(alarms)

    share = lambda text: page.evaluate('(text) => window.__tap({ name: "share", text, subject: "" })', text)
    title, form = page.locator('#dialog input[name="Tâche"]'), page.locator('#dialog')
    target = page.locator('select[name="tableau"]')
    close = lambda: form.get_by_role('button', name='Fermer').click()
    share('Liste\n- un')                                                             # « Tous » : le tableau du dernier ajout
    expect(target).to_have_value('feuille2')
    close()
    page.locator('.sheetbar button[data-sheet="feuille1"]').click()                  # un tableau choisi : celui-là
    share('Épicerie\n- lait')
    expect(target).to_have_value('feuille1')
    expect(title).to_have_value('Épicerie')
    page.wait_for_timeout(400)
    shot(page, 'multi-partage')
    form.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text(f'Ajoutée dans « {first} »')
    assert rows(fake, 'feuille1')[-1][1] == 'Épicerie' and len(rows(fake, 'feuille2')) == 2, fake.sheets
    page.locator('.sheetbar button', has_text='Tous').click()

    page.locator('#settings').click()                                                # offre d'achat ouverte, puis un partage
    page.locator('#license').click()
    expect(page.locator('#dialog #unlock')).to_be_visible()
    share('pendant\nl\'offre')
    change({'pending': False})                                                        # des nouvelles de Google Play
    page.wait_for_timeout(300)
    expect(title).to_have_value('pendant')
    close()
    change({'owned': True})                                                           # acheté avant la fin : le bandeau part
    expect(page.locator('.banner.trial')).to_have_count(0)
    change({'owned': False})
    page.reload()
    expect(page.locator('.banner.trial')).to_contain_text('encore 2 jours')
    eventually(alarms, bounded)

    def members_of(board):
        page.get_by_role('button', name='Membres').click()
        page.locator('#dialog .boardcard', has_text=re.compile(f'^{board}$')).click()
    members_of(second)                                                                # pas derrière Membres
    expect(page.locator('#people')).to_be_visible()
    share('par-dessus')
    expect(page.locator('#people')).to_be_hidden()
    expect(title).to_be_visible()
    close()

    # « Ce n'est pas toi ? » vise le tableau dont on regarde les membres, pas l'autre.
    page.locator('.sheetbar button[data-sheet="feuille1"]').click()
    page.locator('.sheetbar button', has_text='Tous').click()
    members_of(second)
    page.locator('#people').get_by_role('button', name='Choisir un autre membre').click()
    page.locator('select[name="known"]').select_option(label='Autre nom')
    page.locator('input[name="other"]').fill('Robin')
    page.locator('#identity').click()
    expect(page.locator('.sheetbar button')).to_have_count(3)
    mine = lambda sid: page.evaluate(f"JSON.parse(localStorage.getItem('tp.me.{sid}.alex@exemple.test'))")
    assert (mine('feuille1'), mine('feuille2')) == ('Alex', 'Robin'), (mine('feuille1'), mine('feuille2'))
    people = lambda sid: next(r for r in fake.sheets[sid]['tabs']['Schéma'] if r[:2] == ['Tâches', 'Assigné à'])[5]
    assert 'Robin' in people('feuille2') and 'Robin' not in people('feuille1'), (people('feuille1'), people('feuille2'))
    eventually(alarms, lambda f: f == ['feuille1 avant la fin 1'])                    # dans le 2e, c'est Robin qui sonne
    members_of(second)
    page.locator('#people').get_by_role('button', name='Choisir un autre membre').click()
    page.locator('select[name="known"]').select_option('Alex')
    page.locator('#identity').click()
    expect(page.locator('.sheetbar button')).to_have_count(3)
    eventually(alarms, bounded)

    fake.down = True                                                                  # un ajout du 2e tableau pas encore envoyé
    page.locator('#add').click()
    target.select_option(label=second)
    title.fill('écrite hors ligne')
    page.get_by_role('button', name='Ajouter', exact=True).click()
    expect(page.locator('#toast')).to_contain_text("Gardée sur l'appareil")
    fake.down = False
    change({'start': now() - 31 * day})                                               # l'essai finit, les deux tableaux ouverts
    expect(page.locator('.paywall h1')).to_be_visible()
    eventually(lambda: [r[1] for r in rows(fake, 'feuille2')], lambda r: 'écrite hors ligne' in r)
    eventually(alarms, lambda f: not f)
    share('après\nla fin')
    page.evaluate("window.__tap({ name: 'open', taskId: 'feuille2|T-001' })")
    page.evaluate("window.__tap({ name: 'share', text: 'après\\nla fin' })")            # le dernier geste attend
    page.wait_for_timeout(800)
    expect(page.locator('.paywall h1')).to_be_visible()
    expect(form).to_be_hidden()
    for hidden in ('#tabs', '#add', '#settings', '#refresh', '.sheetbar', '.card'):
        expect(page.locator(hidden).first).to_be_hidden()
    change({'owned': True})                                                           # débloquée : les deux reviennent
    expect(title).to_have_value('après')
    expect(target).to_be_visible()
    close()
    expect(page.locator('.sheetbar button')).to_have_count(3)
    expect(page.locator('.banner.trial')).to_have_count(0)
    eventually(alarms, lambda f: {'feuille1 après la fin 1', 'feuille2 après la fin 2'} <= set(f))

    fake.sheets['feuille1']['access']['alex@exemple.test'] = 'reader'                 # un tableau en lecture seule
    page.reload()
    expect(page.locator('.banner', has_text=f'Lecture seule : « {first} »')).to_be_visible()
    page.locator('.sheetbar button[data-sheet="feuille1"]').click()
    share('ailleurs')                                                                 # le texte n'est pas perdu : l'autre, montré
    expect(title).to_have_value('ailleurs')
    assert target.locator('option').all_inner_texts() == [second]
    close()
    fake.sheets['feuille2']['access']['alex@exemple.test'] = 'reader'                 # les deux
    page.reload()
    page.locator('.sheetbar button', has_text='Tous').click()
    expect(page.locator('.banner', has_text=f'« {first} », « {second} »')).to_be_visible()
    share('non')
    expect(page.locator('#toast')).to_contain_text('Lecture seule')
    expect(form).to_be_hidden()

    page.locator('#settings').click()
    page.get_by_role('button', name='Se déconnecter').click()
    expect(page.locator('#signin')).to_be_visible()
    page.locator('#signin').click()                                                   # reconnexion : le tableau, avec son en-tête
    expect(page.locator('.sheetbar button')).to_have_count(3)
    expect(page.locator('#settings')).to_be_visible()
    print('OK  plusieurs tableaux (Android) : essai, texte partagé, autre membre, écran d\'achat, lecture seule')

def bulle(page, sujet):
    """Le petit « ? » ouvre un guide animé ; « Compris » le ferme sans rien perdre."""
    page.get_by_role('button', name=f'Comment ça marche : {sujet}').click()
    guide = page.locator('#guide[open]')
    expect(guide.locator('.scene')).to_be_visible()
    assert page.evaluate("document.querySelector('#guide .scene').getAnimations({subtree: true}).length") > 0, f'{sujet} : animé'
    shot(page, f'guide-{sujet}')
    guide.get_by_role('button', name='Compris').click()
    expect(page.locator('#guide[open]')).to_have_count(0)

def etape(page, n, titre):
    guide = page.locator('#guide[open]')
    expect(guide.get_by_label(f'Étape {n} sur 6')).to_be_visible()
    expect(guide.locator('h2')).to_have_text(titre)
    expect(guide.locator('.scene')).to_be_visible()
    return guide

ETAPES = ['Ajouter une tâche', 'Glisser tes tâches', 'Tâches sans personne', 'Retrouver tes tâches', 'Partager avec les tiens', 'Être averti à l\'heure']
ANIMATIONS = "document.querySelector('#guide .scene').getAnimations({subtree: true}).length"

def visite(page, nom):
    """Les six étapes, l'une après l'autre : animées, avec une photo de chacune."""
    places = []
    for n, titre in enumerate(ETAPES, 1):
        guide = etape(page, n, titre)
        assert page.evaluate(ANIMATIONS) > 0, f'{titre} : animé'
        page.wait_for_timeout(1900)                             # la photo au milieu de la boucle
        shot(page, f'{nom}-{n}')
        places.append(round(guide.locator('.actions .primary').bounding_box()['y']))
        if n < 6: guide.get_by_role('button', name='Suivant').click()
    assert len(set(places)) == 1, f'« Suivant » ne bouge pas : {places}'

def aide(browser, errors):
    page = new_page(browser, errors)
    page.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(content_type='text/javascript', body=GSI))
    page.goto(URL)                                             # rien d'imposé à la connexion
    expect(page.locator('#signin')).to_be_visible()
    expect(page.locator('dialog[open]')).to_have_count(0)
    expect(page.get_by_role('button', name='Aide', exact=True)).to_have_count(0)   # à la place du « ? » : l'appli en images
    peek = page.locator('.peek')
    expect(peek.locator('.peek-title')).to_have_text(ETAPES[0])
    assert animated(page, '.peek .scene') > 0
    for titre in ETAPES[1:5]:
        peek.get_by_role('button', name=titre).click()
        expect(peek.locator('.peek-title')).to_have_text(titre)
        expect(peek.locator('.scene')).to_be_visible()
    peek.get_by_role('button', name=ETAPES[0]).click()
    page.wait_for_timeout(5600)                                   # choisi à la main : ne défile plus
    expect(peek.locator('.peek-title')).to_have_text(ETAPES[0])
    expect(peek.get_by_role('button', name=ETAPES[5])).to_have_count(0)
    for size in [(360, 640), (390, 844)]:                         # la connexion reste à portée sans défiler
        page.set_viewport_size({'width': size[0], 'height': size[1]})
        box = page.locator('#demo').bounding_box()
        assert box['y'] + box['height'] <= size[1], f'{size} : {box}'
        shot(page, f'connexion-{size[1]}')
    page.reload()
    expect(page.locator('.peek-title')).to_have_text(ETAPES[1], timeout=8000)   # sinon, ça tourne seul

    page.goto(URL + '?demo')
    expect(page.locator('.card').first).to_be_visible()
    expect(page.locator('dialog[open]')).to_have_count(0)        # jamais ouvert tout seul
    rond = page.get_by_role('button', name='Aide', exact=True)
    box = rond.bounding_box()
    assert box['width'] == box['height'] >= 44 and box['y'] + box['height'] < 300, f'rond, en haut de l\'accueil : {box}'
    rond.click()
    guide = etape(page, 1, ETAPES[0])
    expect(guide.get_by_role('button', name='Précédent')).to_be_disabled()
    visite(page, 'guide')
    expect(guide.get_by_role('button', name='Passer')).to_be_hidden()
    guide.get_by_role('button', name='Précédent').click()
    etape(page, 5, ETAPES[4])
    guide.get_by_role('button', name='Suivant').click()
    guide.get_by_role('button', name='Compris').click()
    expect(page.locator('#guide[open]')).to_have_count(0)
    rond.click()                                                # repart du début ; Échap ferme
    etape(page, 1, ETAPES[0])
    page.keyboard.press('Escape')
    expect(page.locator('#guide[open]')).to_have_count(0)

    bulle(page, 'gestes')                                       # les petits « ? » restent
    bulle(page, 'non assigné')
    page.locator('#add').click()
    page.locator('input[name="Tâche"]').fill('à moitié tapé')
    bulle(page, 'dictée')                                      # par-dessus le formulaire
    expect(page.locator('input[name="Tâche"]')).to_have_value('à moitié tapé')
    page.locator('#dialog').get_by_role('button', name='Fermer').click()
    page.get_by_role('button', name='Membres').click()
    bulle(page, 'partage')
    page.locator('#people').get_by_role('button', name='Terminé').click()

    page.emulate_media(reduced_motion='reduce')                # sans animation, le texte dit tout
    rond.click()
    for n, titre in enumerate(ETAPES, 1):
        guide = etape(page, n, titre)
        assert page.evaluate(ANIMATIONS) == 0, f'{titre} : immobile'
        expect(guide.locator('li').first).to_be_visible()
        shot(page, f'guide-immobile-{n}')
        if n < 6: guide.get_by_role('button', name='Suivant').click()
    guide.get_by_role('button', name='Aide écrite et dépannage').click()   # l'aide complète reste à portée
    expect(page.locator('#guide[open]')).to_have_count(0)
    for title in ['Premiers pas', 'Dictée', 'Partage', 'Dépannage']:
        expect(page.locator('dialog[open] summary', has_text=title)).to_be_visible()
    shot(page, 'aide')
    support = 'mailto:considertaskdone@gmail.com'
    expect(page.locator('dialog[open] a[href^="mailto:"]')).to_have_attribute('href', re.compile('^' + support))
    page.locator('dialog[open]').get_by_role('button', name='Fermer').click()
    page.locator('#settings').click()
    expect(page.locator('#dialog').get_by_role('button', name='Aide', exact=True)).to_have_count(0)
    report = page.locator('dialog[open]').get_by_role('link', name='Signaler un problème')
    expect(report).to_have_attribute('href', re.compile('^' + support + r'\?subject='))

    appli = visitor(browser, errors, FakeGoogle())              # dans l'appli Android, c'est le téléphone qui sonne
    appli.route('https://accounts.google.com/gsi/client', lambda r: r.abort())
    appli.add_init_script(ANDROID)
    appli.goto(URL + '?demo')
    appli.get_by_role('button', name='Aide', exact=True).click()
    for n in range(5):
        appli.locator('#guide').get_by_role('button', name='Suivant').click()
    expect(etape(appli, 6, ETAPES[5])).not_to_contain_text('Agenda')
    print('OK  aide : guide d\'ensemble animé et passable, bulles « ? », aide écrite, rien d\'imposé à la connexion')

def grand_ecran(browser, errors):
    page = new_page(browser, errors)
    box = lambda selector: page.locator(selector).bounding_box()
    page.goto(URL + '?demo')
    expect(card(page, 'overdue', 'bibliothèque')).to_be_visible()
    assert box('[data-section="overdue"]')['x'] == box('[data-section="mine"]')['x'], 'téléphone : une seule colonne'

    page.set_viewport_size({'width': 1440, 'height': 900})     # PC : sections côte à côte
    sections = page.locator('main section').evaluate_all('els => els.map(e => Math.round(e.getBoundingClientRect().x))')
    assert len(set(sections)) >= 3, f'au moins 3 colonnes : {sections}'
    assert box('main')['width'] > 1000 and box('.week')['width'] > 1000, 'la largeur est utilisée'
    assert box('#tabs')['width'] < 700, 'les onglets restent regroupés'
    assert not page.evaluate('document.documentElement.scrollWidth > innerWidth'), 'aucun défilement horizontal'
    shot(page, 'pc-accueil')
    swipe(page, card(page, 'mine', 'Glisse-moi'), -160)        # les gestes marchent encore à la souris
    expect(card(page, 'mine', 'Glisse-moi')).to_have_count(0)
    page.get_by_role('button', name='Toutes').click()
    cards = page.locator('[data-section="allTasks"] .card').evaluate_all('els => els.map(e => Math.round(e.getBoundingClientRect().x))')
    assert len(set(cards)) >= 3, f'liste en plusieurs colonnes : {cards}'
    shot(page, 'pc-toutes')
    print('OK  grand écran : colonnes sur PC, une seule sur téléphone')


def environnement_dev(browser, errors):
    """Version « dev » : la feuille est créée marquée [dev] ; une feuille sans la marque est refusée."""
    source = (ROOT / 'js/env.js').read_text().replace("const BUILT = '';", "const BUILT = 'dev';")
    fake = FakeGoogle()
    page = visitor(browser, errors, fake)
    page.route('**/js/env.js', lambda r: r.fulfill(content_type='text/javascript', body=source))
    page.reload()
    page.locator('#signin').click()
    page.locator('#create').click()
    expect(page.locator('[data-section="mine"]')).to_be_visible()
    expect(page.locator('#boardname')).to_have_text('ConsiderTaskDone [dev]')
    assert fake.sheets['feuille1']['title'] == 'ConsiderTaskDone [dev]', fake.sheets['feuille1']
    fake.sheets['feuille1']['title'] = 'Famille'
    autre = visitor(browser, errors, fake)
    autre.route('**/js/env.js', lambda r: r.fulfill(content_type='text/javascript', body=source))
    autre.reload()
    autre.locator('#signin').click()
    autre.evaluate("window.__pick = 'feuille1'")
    autre.locator('#pick').click()
    expect(autre.locator('#toast')).to_contain_text('[dev]')
    print('OK  environnement dev : feuille marquée à la création, feuille sans marque refusée')

def accueil(browser, errors):
    page = new_page(browser, errors)
    page.goto(URL + '?demo')
    membres = page.get_by_role('button', name='Membres')
    expect(membres).to_be_visible()
    assert membres.bounding_box()['y'] < 300, 'en haut de l\'accueil'
    expect(page.get_by_role('button', name='Changer de tableau')).to_have_count(0)   # un seul tableau en démo
    shot(page, 'accueil-demo')
    membres.click()
    expect(page.locator('#people .people')).to_be_visible()
    page.locator('#people').get_by_role('button', name='Terminé').click()
    page.locator('[data-tab="all"]').click()
    expect(membres).to_have_count(0)                             # l'accueil seulement

    fake = FakeGoogle()
    for dark in (False, True):
        page = visitor(browser, errors, fake)
        if dark: page.emulate_media(color_scheme='dark')
        theme = 'sombre' if dark else 'clair'
        page.locator('#signin').click()
        if dark:
            page.evaluate("window.__pick = 'feuille1'")
            page.locator('#pick').click()
        else:
            page.locator('#create').click()
        opened(page)
        if not dark: add_dated(page, 'appeler le garage', '10:00', 'T-001', rappel='Non')
        page.wait_for_timeout(4500)                              # le message « Ajoutée » s'efface
        shot(page, f'accueil-{theme}')
        page.locator('#settings').click()
        reglages = page.locator('#dialog')
        for parti in ['Membres', 'Aide', 'Changer de tableau', 'Changer qui je suis', 'Changer mon nom affiché']:
            expect(reglages.get_by_role('button', name=parti, exact=True)).to_have_count(0)
        expect(reglages.locator('a[href*="docs.google.com"]')).to_have_count(0)
        expect(reglages).not_to_contain_text('feuille Google')
        expect(reglages).not_to_contain_text('tu es «')
        page.wait_for_timeout(500)
        shot(page, f'reglages-{theme}')
        reglages.get_by_role('button', name='Fermer').click()
        page.get_by_role('button', name='Aide', exact=True).click()
        page.wait_for_timeout(1900)
        shot(page, f'guide-{theme}')
        page.keyboard.press('Escape')

    page.get_by_role('button', name='Changer de tableau').click()
    expect(page.locator('h1')).to_have_text('Choisir un tableau')
    page.locator('.boardcard', has_text='ConsiderTaskDone').click()
    opened(page)

    # Se renommer (dans Membres) : les tâches suivent.
    tabs = fake.sheets['feuille1']['tabs']
    people = lambda: next(r for r in tabs['Schéma'] if r[:2] == ['Tâches', 'Assigné à'])[5]
    def ouvrir():
        page.get_by_role('button', name='Membres').click()
    ouvrir()
    page.locator('#newperson').fill('Robin')
    page.get_by_role('button', name='Ajouter un membre').click()
    expect(page.locator('.people tr[data-name="Robin"]')).to_be_visible()
    page.get_by_role('button', name='Renommer Alex').click()
    page.get_by_label('Nouveau nom de Alex').fill('robin')
    page.get_by_role('button', name='OK').click()
    expect(page.locator('#people .error')).to_contain_text('déjà')
    page.get_by_label('Nouveau nom de Alex').fill('Alexandre')
    row = next(r for r in tabs['Schéma'] if r[:2] == ['Tâches', 'Assigné à'])
    row[5] = 'Non assigné, Zoé, Alex, Robin'                   # entre-temps, la liste a changé ailleurs
    page.get_by_role('button', name='OK').click()
    expect(page.locator('.people tr[data-name="Alexandre"] .me')).to_be_visible()
    page.locator('#people').get_by_role('button', name='Terminé').click()
    assert people() == 'Non assigné, Zoé, Alexandre, Robin', people()
    assert tabs['Tâches'][1][3] == 'Alexandre', tabs['Tâches'][1]
    expect(page.locator('[data-section="mine"] .card', has_text='garage')).to_have_count(1)
    page.reload()
    opened(page)

    # Choisir un autre membre : même si le prénom Google correspond à un membre, on le demande.
    ouvrir()
    page.get_by_role('button', name='Choisir un autre membre').click()
    expect(page.locator('select[name="known"]')).to_have_value('Alexandre')
    page.locator('select[name="known"]').select_option('Robin')
    page.locator('#identity').click()
    opened(page)
    assert people() == 'Non assigné, Zoé, Alexandre, Robin', people()
    expect(page.locator('[data-section="mine"] .card', has_text='garage')).to_have_count(0)
    fake.user = ('alex@exemple.test', 'Robin')
    ouvrir()
    page.get_by_role('button', name='Choisir un autre membre').click()
    page.locator('select[name="known"]').select_option('Alexandre')
    page.locator('#identity').click()
    opened(page)
    expect(page.locator('[data-section="mine"] .card', has_text='garage')).to_have_count(1)

    fake.sheets['feuille1']['access']['alex@exemple.test'] = 'reader'   # lecture seule : pas de renommage
    page.reload()
    expect(page.locator('.banner')).to_contain_text('Lecture seule')
    ouvrir()
    expect(page.get_by_role('button', name='Renommer Alexandre')).to_have_count(0)
    expect(page.get_by_role('button', name='Choisir un autre membre')).to_be_visible()
    print('OK  accueil : membres, tableaux et aide à portée ; nom affiché renommé ou autre membre choisi')

with sync_playwright() as p:
    browser = p.chromium.launch()
    errors = []
    demo(browser, errors)
    google(browser, errors)
    overdue_recurrence(browser, errors)
    partage(browser, errors)
    invitation(browser, errors)
    navigateur_integre(browser, errors)
    offline(browser, errors)
    gestures(browser, errors)
    toucher(browser, errors)
    installed(browser, errors)
    agenda(browser, errors)
    micro(browser, errors)
    offre_agenda(browser, errors)
    alarmes(browser, errors)
    appli_android(browser, errors)
    barres_systeme(browser, errors)
    english(browser, errors)
    frictions(browser, errors)
    widget(browser, errors)
    partage_texte(browser, errors)
    essai(browser, errors)
    invitation_android(browser, errors)
    confirmation(browser, errors)
    arriere_plan(browser, errors)
    multi(browser, errors)
    multi_android(browser, errors)
    multi_essai(browser, errors)
    aide(browser, errors)
    grand_ecran(browser, errors)
    accueil(browser, errors)
    environnement_dev(browser, errors)
    browser.close()
server.shutdown()
# Les 403 volontaires du scénario de partage apparaissent dans la console.
unexpected = [e for e in errors if not re.search(r'status of 40[013]|net::ERR_INTERNET_DISCONNECTED', e)]
assert not unexpected, unexpected
print('OK  aucune erreur JavaScript')
