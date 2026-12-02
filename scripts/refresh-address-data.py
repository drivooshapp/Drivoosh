"""Build offline address indexes from the latest maintained Data.gov.il CSVs."""
import csv
import io
import json
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
DATASETS = {
    'citiesandsettelments': '8f714b6f-c35c-4b40-a0e7-547b675eee0e',
    '321': '9ad3862c-8391-4b2f-84a4-2d4c68625f4b',
    'israel-streets-synom': 'bf185c7f-1a4e-4662-88c5-fa118a244bda',
}


def download(dataset):
    with urlopen(f'https://data.gov.il/api/3/action/package_show?id={dataset}', timeout=60) as response:
        metadata = json.load(response)['result']
    if metadata.get('license_id') not in ('', None, 'other-open'):
        raise ValueError(f'Review changed license for {dataset}')
    resource = next(r for r in metadata['resources'] if r['id'] == DATASETS[dataset])
    url = urlsplit(resource['url'])
    if url.scheme != 'https' or url.netloc not in ('data.gov.il', 'e.data.gov.il'):
        raise ValueError(f'Unexpected download host for {dataset}')
    public_url = urlunsplit(url._replace(netloc='data.gov.il'))
    with urlopen(public_url, timeout=60) as response:
        if urlsplit(response.url).hostname not in ('data.gov.il', 'e.data.gov.il'):
            raise ValueError(f'Unexpected redirect for {dataset}')
        raw = response.read()
    try:
        content = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        content = raw.decode('cp1255')
    return list(csv.DictReader(io.StringIO(content))), {
        'dataset': f'https://data.gov.il/he/datasets/population_authority/{dataset}',
        'csv': public_url, 'lastModified': resource['last_modified'],
        'catalogLicense': metadata.get('license_title') or None,
    }


def code(value):
    value = value.strip()
    return str(int(value)) if re.fullmatch(r'[0-9]+', value) and int(value) else None


def name(value):
    return ' '.join(value.split())


def key(value):
    return re.sub(r'''[\s'״׳"`’‘“”־–—-]''', '', value).lower()


def write_json(path, value):
    def compact(item):
        return json.dumps(item, ensure_ascii=False, separators=(',', ':'))

    if isinstance(value, dict):
        body = ',\n'.join(f'{compact(k)}:{compact(v)}' for k, v in value.items())
        text = '{\n' + body + '\n}\n'
    else:
        text = '[\n' + ',\n'.join(map(compact, value)) + '\n]\n'
    path.write_text(text, encoding='utf8')


def main():
    with ThreadPoolExecutor() as pool:
        (city_rows, city_source), (street_rows, street_source), (alias_rows, alias_source) = pool.map(download, DATASETS)

    cities = {}
    for row in city_rows:
        city, label = code(row['city_code']), name(row['city_name_he'])
        if city and label:
            cities[city] = [city, label]
            if english := name(row['city_name_en']):
                cities[city].append(english)

    official = {}
    for row in street_rows:
        city, street = code(row['סמל_ישוב']), code(row['סמל_רחוב'])
        label = name(row['שם_רחוב'])
        if city in cities and street and label and street != '9000':
            official[city, street] = label

    streets = defaultdict(dict)
    for (city, _), label in official.items():
        streets[city].setdefault(key(label), [label])

    for row in alias_rows:
        city, street = code(row['city_code']), code(row['official_code'])
        label = name(row['street_name'])
        if not label or not row['street_name_status'].startswith('synonym of'):
            continue
        official_name = official.get((city, street))
        if official_name:
            names = streets[city][key(official_name)]
            if key(label) not in {key(existing) for existing in names}:
                names.append(label)

    if len(cities) < 1000 or len(official) < 50000 or not any(
        len(names) > 1 for group in streets.values() for names in group.values()
    ):
        raise ValueError('Incomplete source data; existing files kept')

    grouped = {city: sorted(group.values()) for city, group in sorted(streets.items())}
    ordered_cities = sorted(cities.values(), key=lambda row: row[1])
    student = ROOT / 'mobile/DrivooshStudent/src/data'
    tutor = ROOT / 'mobile/DrivooshTutor/src/data'
    write_json(student / 'cities.json', ordered_cities)
    write_json(tutor / 'cities.json', ordered_cities)
    write_json(student / 'streets.json', grouped)
    # Tutor uses a membership index only, without aliases or autocomplete records.
    by_name = defaultdict(list)
    for city, label, *_ in ordered_cities:
        by_name[key(label)].append(city)
    write_json(tutor / 'addressIndex.json', {
        label: sorted(streets[ids[0]]) for label, ids in by_name.items()
        if len(ids) == 1 and ids[0] in streets
    })
    print(f'{len(cities)} localities, {sum(map(len, grouped.values()))} street names, '
          f'{sum(len(names)-1 for group in grouped.values() for names in group)} aliases')
    provenance = {'downloaded': date.today().isoformat(), 'publisher': 'Population and Immigration Authority',
                  'terms': 'https://data.gov.il/he/terms-of-use',
                  'sources': [city_source, street_source, alias_source]}
    (ROOT / 'docs/address-data-sources.json').write_text(json.dumps(provenance, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    main()
