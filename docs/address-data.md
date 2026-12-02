# Offline Israeli address data

The dictionaries are derived from official CSVs published by Israel's Population and Immigration Authority on Data.gov.il. The snapshots were downloaded on 2026-11-30. Exact CSV links, catalog license labels and resource timestamps are in [address-data-sources.json](address-data-sources.json).

| Official source | Resource update | Included data |
| --- | --- | --- |
| [Localities](https://data.gov.il/he/datasets/population_authority/citiesandsettelments) | 2026-11-08 | 1,316 locality codes and Hebrew names, with published English names where present |
| [Streets](https://data.gov.il/he/datasets/population_authority/321) | 2026-11-01 | 62,338 street names after cleanup |
| [Alternate street names](https://data.gov.il/he/datasets/population_authority/israel-streets-synom) | 2026-11-01 | 64,149 distinct searchable alternatives joined by locality and official street codes |

The localities catalog marks its license as “Other (Open)” and provides no separate license link. The two street catalogs leave their license fields blank. The [Data.gov.il government data license](https://data.gov.il/he/terms-of-use) permits reuse, redistribution and technical adaptation and requires attribution where applicable. The authority's data is provided as-is. Drivoosh normalizes spacing, drops invalid or unlinked records and removes duplicates within a locality. Code 9000 represents the locality-level entry and is excluded from street suggestions. The data contains names only and supplies no house-number verification, coordinates or endorsement.

The student app stores compact locality and street dictionaries. Its search indexes only the selected locality's streets and returns up to six items. The tutor app stores the same locality names for profile autocomplete and a normalized locality-to-official-street index for pickup navigation. It offers navigation for a recognizable “street and house number, locality” pickup on an active or upcoming lesson. Unnumbered, ambiguous, or unmatched pickup text remains visible. Numbers are user-entered and the external map may interpret the text differently. The existing string contract means that a free-text pickup written in the same recognized address format can also qualify.

Run from the repository root to refresh the dictionaries and provenance using Python 3.8+ and access to Data.gov.il.

```sh
python3 scripts/refresh-address-data.py
```

Review the reported counts, source updates, and changes in the generated files before committing. The app bundle uses the committed snapshot, so refreshes ship with app releases. The refresh script does not run in the app.

Run focused tests after installing the student app dependencies.

```sh
temp_dir=$(mktemp -d)
mobile/DrivooshStudent/node_modules/.bin/tsc \
  --module commonjs --target es2022 --skipLibCheck --resolveJsonModule \
  --esModuleInterop --types node --typeRoots mobile/DrivooshStudent/node_modules/@types \
  --rootDir mobile --outDir "$temp_dir" \
  mobile/DrivooshStudent/src/utils/address.ts mobile/DrivooshTutor/src/utils/address.ts \
  mobile/DrivooshTutor/src/utils/citySearch.ts
mkdir -p "$temp_dir/DrivooshTutor/src/data"
cp mobile/DrivooshTutor/src/data/addressIndex.json "$temp_dir/DrivooshTutor/src/data/"
node mobile/tests/address.test.cjs "$temp_dir"
```
