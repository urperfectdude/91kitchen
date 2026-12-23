#!/usr/bin/env python3
"""Creates the WhatsApp templates in deploy/whatsapp-templates.json that Twilio doesn't have yet, and submits
each to WhatsApp for approval. Run on the server, where .env holds the Twilio credentials:
    set -a; . ./.env; set +a; python3 deploy/whatsapp-templates.py [--check]
--check only lints the file and prints each template's approval status. Nothing secret is printed."""
import base64, json, os, re, sys, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = json.load(open(os.path.join(HERE, 'whatsapp-templates.json'), encoding='utf-8'))['templates']
API = 'https://content.twilio.com/v1/Content'

def lint(t):
    body, used = t['body'], set(re.findall(r'\{\{(\d+)\}\}', t['body'] + t.get('button', {}).get('url', '')))
    errs = []
    if re.match(r'[\s\W]*\{\{', body) or re.search(r'\}\}[\s\W]*$', body): errs.append('body starts or ends with a variable (punctuation around it still counts)')
    if used != set(t['samples']): errs.append(f'variables {sorted(used)} vs samples {sorted(t["samples"])}')
    if sorted(map(int, used)) != list(range(1, len(used) + 1)): errs.append('variables must be numbered 1, 2, 3…')
    if any('\n' in v or '\t' in v for v in t['samples'].values()): errs.append('a sample has a line break')
    b = t.get('button')
    if b and ('{{' in b['title'] or len(b['title']) > 25): errs.append('button title: no variables, at most 25 characters')
    if b and '{{' in b['url'] and not re.search(r'\{\{\d+\}\}$', b['url']): errs.append('a URL variable must be at the end')
    if not re.fullmatch(r'[a-z0-9_]{1,512}', t['name']): errs.append('name: lowercase letters, digits, underscores')
    if t['category'] not in ('UTILITY', 'MARKETING'): errs.append('category')
    return errs

bad = {t['name']: e for t in SPEC if (e := lint(t))}
if bad: sys.exit('Fix these first: ' + json.dumps(bad, indent=1))
if len({t['name'] for t in SPEC}) != len(SPEC): sys.exit('Two templates share a name.')

auth = 'Basic ' + base64.b64encode(f"{os.environ['TWILIO_API_KEY']}:{os.environ['TWILIO_API_SECRET']}".encode()).decode()
def call(url, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'authorization': auth, 'content-type': 'application/json'}, method='POST' if body is not None else 'GET')
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        d = json.loads(e.read() or b'{}'); raise RuntimeError(f"{e.code} {d.get('code', '')} {d.get('message', '')}")

have, url = {}, API + '?PageSize=500'
while url:
    page = call(url)
    have.update({c['friendly_name']: c['sid'] for c in page['contents']})
    url = page['meta'].get('next_page_url')

sids, check = {}, '--check' in sys.argv
for t in SPEC:
    sid = have.get(t['name'])
    if not sid and not check:
        b = t.get('button')
        types = {'twilio/call-to-action': {'body': t['body'], 'actions': [{'type': 'URL', 'title': b['title'], 'url': b['url']}]}} if b else {'twilio/text': {'body': t['body']}}
        sid = call(API, {'friendly_name': t['name'], 'language': 'en', 'variables': t['samples'], 'types': types})['sid']
    if not sid: print(f"{t['name']:18} not created yet"); continue
    sids[t['name']] = sid
    w = call(f'{API}/{sid}/ApprovalRequests').get('whatsapp') or {}
    if w.get('status') in (None, 'unsubmitted') and not check:
        try: call(f'{API}/{sid}/ApprovalRequests/whatsapp', {'name': t['name'], 'category': t['category']})
        except RuntimeError as e: print(f"{t['name']:18} {sid} submit FAILED: {e}"); continue
        w = call(f'{API}/{sid}/ApprovalRequests').get('whatsapp') or {}
    print(f"{t['name']:18} {sid} {t['category']:9} {w.get('status')} {w.get('rejection_reason') or ''}")
if not check:  # added to what's there, so templates made by hand (menu_reminder) stay
    out = os.path.join(HERE, '..', 'server', 'whatsapp-templates.json')
    json.dump({**json.load(open(out)), **sids}, open(out, 'w'), indent=1)
