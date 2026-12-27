# Notice and license guidance

## Original work

The draft engine, matching coverage analysis, interface code, SVG role marks, copy, sample data, tests and documentation in this folder were created for this entry. The original code and documentation are released under the MIT License in `LICENSE`.

This license covers original code and documentation only. League of Legends
champion names and other third-party marks are not licensed by this file.

## Third-party names and game references

- **League of Legends** and the names of its champions are trademarks or registered trademarks of Riot Games, Inc. Draftroom uses champion names only as text in a drafting exercise. It includes no game art, icons, logos, audio, client files, item data, esports team marks, player images or other proprietary assets.
- **Cloud9** and **JetBrains** are names of their respective owners. This project is an independent hackathon entry and is not endorsed by, sponsored by or affiliated with either organisation. No Cloud9 or JetBrains logo is included. The project name "Draftroom" is a working title.
- The competitive references in the brief (Drafter.lol and LoL Draft Vision) are not copied. No code, layout, imagery or copy from those products is included.

## Data

- All rosters, strengths and the recorded draft are synthetic. Harbor Nine and Meridian are invented teams. No real player, team, match, result, contract or customer data is included.
- The 64 champion names are used for recognisability in a fan-facing prototype. Before commercial use or redistribution, confirm Riot Games' fan-content and legal policies or replace the names with original ones. Replacing them only requires editing the `POOL_ROWS` array in `fixtures.js` and the matching pool names in `data/sample_pool.json`; mechanics use champion ids and roles.
- Authorized real match records must not be added unless the organiser or rights holder has given permission. `data/match_record_schema.json` includes a provenance gate for that case.

## Fonts and assets

No web fonts, icon packs, image libraries, analytics, trackers or external stylesheets are loaded. Typography is set in locally installed system fonts. All five role marks and the masthead glyph are original inline SVG.

## License summary (not legal advice)

MIT is suitable if the organiser wants a permissive license for the original code. It does not grant rights to Riot Games, Cloud9 or JetBrains names, trademarks or assets. For a public release, keep this notice with the MIT license and confirm the fan-content position first. If the event rules require a different license, the original code can be relicensed by its author; third-party marks remain with their owners.
