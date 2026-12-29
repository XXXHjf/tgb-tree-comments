"""Explain misses without loosening the matching rules or changing results."""
import json
from collections import Counter
from pathlib import Path
from match_quotes import normalize

HERE = Path(__file__).resolve().parent
data = json.loads((HERE / 'sample-pages-41-50.json').read_text(encoding='utf-8'))
result = json.loads((HERE / 'matching-results.json').read_text(encoding='utf-8'))
rows = {r['id']: r for s in data['samples'] for r in s['rows']}
earliest, latest = min(r['time'] for r in rows.values()), max(r['time'] for r in rows.values())
audit = []
for ident, relation in result['relations'].items():
    if relation['status'] != 'not_found_in_sample':
        continue
    row = rows[ident]
    q = row['quote']
    candidates = [p for p in rows.values() if p['id'] != ident
                  and p['userId'] == q['userId'] and p['time'] == q['time']]
    same_text = [p for p in candidates if normalize(p['text']) == normalize(q['text'])]
    if same_text:
        category = 'exact_text_but_image_mismatch'
    elif candidates:
        category = 'author_minute_present_but_text_differs'
    elif q['time'] < earliest:
        category = 'quote_time_before_sample'
    elif q['time'] > latest:
        category = 'quote_time_after_sample'
    else:
        category = 'author_minute_not_present_inside_sample_window'
    audit.append({'id': ident, 'floor': row['floor'], 'quoteTime': q['time'],
                  'category': category, 'candidates': [p['id'] for p in candidates],
                  'quote': q['text'], 'candidateDetails': [
                      {'id': p['id'], 'floor': p['floor'], 'text': p['text'], 'images': p['images']}
                      for p in candidates]})
output = {'sample_time_range': [earliest, latest], 'counts': dict(Counter(a['category'] for a in audit)), 'audit': audit}
(HERE / 'unmatched-audit.json').write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({k: v for k, v in output.items() if k != 'audit'}, ensure_ascii=False, indent=2))
for a in audit:
    if a['candidates']:
        print(json.dumps(a, ensure_ascii=False))
