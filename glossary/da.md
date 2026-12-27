# Danish glossary (`da.json`)

Read [`concepts.md`](concepts.md) first for what the English terms mean. This file fixes the Danish
term for each concept, plus register and writing conventions.

## Register

Informal **du** throughout (no *De/Deres*), including legal and consent text. Labels aimed at
companies carry no pronoun.

- Full sentences to the user: plain imperative ("Vælg dit køretøj", "Kontrollér
  internetforbindelsen, og prøv igen"). Do not add *venligst*, and avoid *bedes du*.
- Buttons, labels, menu items: **imperative stem** ("Gem", "Slet", "Rediger", "Accepter",
  "Prøv igen", "Åbn indstillinger") or a noun phrase ("Start kørsel"). Never the infinitive
  ("Ignorere", "Sortere"). "Åbn" (verb), not "Åben" (adjective).
- In-progress status: present tense ("Indlæser", "Gemmer", "Opretter forbindelse...",
  "Planlægger..."), not a noun ("Sletning af ...", "Beregning af ...") and not an imperative.
- Speaker: **vi** where English says "we" ("Vi kunne ikke beregne din rute"); keep "ABRP" as the
  subject only where English does.

## Terms

| English | Use | Avoid |
| --- | --- | --- |
| charger, charging station (site) | **lader** (pl. ladere; laderen): "Bedøm lader", "Ladere langs ruten", "Laderdetaljer"; **ladestation** only where English says charging station/location | oplader (as a noun) |
| stall | **ladeplads** (pl. ladepladser): "Mindste antal ladepladser" | ladepunkt, ladestander, ladebås, Stall |
| plug type, connector | **stik**, **stiktype** | opladertype |
| outlet | **stik** ("Hvilket stik") | forretning |
| charging network | **netværk**; heading: **Ladenetværk** | Lade netværk |
| internet connection | **internetforbindelse** | netværk |
| charge card | **ladekort** | betalingskort, opladningskort, Charge Card |
| charge (one session) | **opladning** (pl. opladninger): "Ingen nylige opladninger" | ladestop, opkrævning |
| charging, to charge | **opladning**, **oplade**; live status **Oplader** ("Oplader: {{soc}}%"); compounds with **lade-**: ladetid, ladepriser, ladescore | ladning |
| charge stop | **ladestop** (pl. ladestop) | opladningsstop |
| waypoint | **via-punkt** (pl. via-punkter; via-punktet): "Tilføj via-punkt", "Indstillinger for via-punkt" | delmål, viapunkt, vejpunkt, waypoint |
| guidepoint (route-shaping point, `add_guidepoint`) | **styrepunkt** ("Tilføj styrepunkt"), kept apart from via-punkt | via-punkt, rutepunkt |
| plan (route plan), route | **rute** for both: "Gem rute", "Indlæs rute", "Gemte ruter", "Ruteindstillinger"; **plan** only in fixed compounds ("opladningsplan", "rejseplan") | plan, planer |
| amenity (nearby place, amenity search) | **facilitet** (pl. faciliteter; common gender: "din facilitet", "faciliteten") | interessepunkt, bekvemmeligheder, sted |
| amenity (charger attributes) | **faciliteter**, the same word as amenity search; compound **laderfaciliteter** | bekvemmeligheder |
| vehicle | **køretøj**; **bil** where English says car, and in running text about the physical car ("bilens OBD-stik") | |
| EV | **elbil** ("elbiltur", "Åben for alle elbiler") | |
| car battery | **batteri** | |
| SoC | **batteriniveau**; spelled out **batteriniveau (SoC)** ("Aktuelt batteriniveau (SoC)", "Batteriniveau ved ankomst (SoC)"); bare **SoC** in compact labels ("SoC: {{x}}%") | ladetilstand, opladningstilstand |
| battery degradation | **batteriforringelse**, **forringelse** | batteridegradering, degradering, batterinedbrydning |
| phone | **telefon** | mobil |
| dongle, OBD adapter | **dongle** / **OBD-adapter**, mirroring English | ODB |
| sign in, log in | **log ind**, noun **login** | Log in, log på |
| sign up, create account | **opret konto** | tilmeld |
| register (a device) | **registrere** | |
| password | **adgangskode** | kodeord |
| connect (vehicle, device, adapter, live data) | **tilslutte**: "Tilslut køretøj", "Tilslut live-data", status **Tilsluttet** / **Ikke tilsluttet** | forbinde |
| connect (generic action, service, brand), connection | **oprette forbindelse**: "Opret forbindelse", "Opretter forbindelse..."; noun **forbindelse** ("Forbindelsesfejl"); disconnect **Afbryd forbindelsen** | |
| link (account, token, vehicle, telemetry) | **tilknytte**, **tilknytning**: "Tilknyt live-data igen" | linke |
| link (URL) | **link** ("Link", "Del ABRP-link") | |
| live data | **live-data**; compounds with a hyphen: "live-datakilde", "live-data-gruppe" | livedata, live data |
| subscription | **abonnement** | Premium-medlemskab |
| feature | **funktion** | feature |
| distance | **afstand** | distance |
| speed limit | **hastighedsgrænse** | hastighedsbegrænsning |
| maximum speed | **maksimal hastighed**; "top speed" is **tophastighed** | maks. hastighed |
| trip | **tur**; **rejse** where English says journey or in running text ("din rejse") | |
| drive (recorded trip) | **køretur** (pl. køreture): "Mine køreture", "Del live-køretur" | drev, strækning |
| location | **placering**; **position** where English says position | lokation, plads |
| photo, image | **billede** | foto |
| notification | settings heading **Notifikationer**; a notification message is a **besked**: "Ladebeskeder", "Få besked, når ..." | advisering |
| cancel | **Annuller** | Afbryd |
| dismiss, reject, deny | **Afvis** | Afbryd |
| close | **Luk** | |
| settings, preferences | **indstillinger**, **præferencer** ("Netværkspræferencer") | |
| chart, graph | **diagram**, **graf** | |
| map mode | **Kortvisning** | Kort mode |
| unit system labels (`imperial`, `british`) | **US**, **UK**, as in English | USA, Britisk, Storbritannien |

## Conventions

- Quotes: mirror the English quote characters (straight `"..."` where English has them, `'...'`
  for quoted setting names like 'Gem min aktivitet'). Placeholders stay inside.
- Dash as punctuation: a spaced en dash ` – ` where English uses ` - ` or ` — ` ("Ingen gyldig rute
  fundet – dette er det bedste forsøg").
- Compounds are written together: "Ladenetværk", "Hundevenlig", "Laderdetaljer", "Startpunkt",
  "Kortvisning". Hyphen only with abbreviations, brands, numbers and placeholders
  ("OBD-adapter", "Tesla-netværket", "{{operator}}-appen", "{{tlm_type}}-forbindelse").
- Percent and units: a space after a literal number (`15 %`, `0-50 %`, `5 min`, `30-300 km/t`).
  After a placeholder, mirror English exactly: `{{x}}%`, `{{y}}kW`, `{{power}} kW`, `({{speed}} %)`.
  Compass: N, Ø, S, V.
- Mirror English terminal punctuation. Ellipsis: mirror English exactly, `...` where English
  has `...` and `…` where English has `…`.
- Brand names stay as written; "A Better Routeplanner" is never translated.
- `premium_option_payment_desription`: "derefter {{price}} hver {{duration}}".
- `charging` is both a settings title and a live status: "Oplader".
- Turn-by-turn `direction_*` strings use the same terms as the rest of the file ("Via-punktet er
  lige fremme").
- Descriptions are translated from the English text; do not add explanations that English does
  not have.

## To be confirmed

Proposals not yet checked by a native speaker. Once one is agreed, move it into the sections above.

- `imperial` / `british` = "US" / "UK" (as in English) or the country names "USA" /
  "Storbritannien"? The two must match.
- `for` = "i" (the "charge for X minutes" option next to "til", like `stay_for` = "Bliv i"),
  instead of the English "for"?
- `session_price` = "opladning" (as for charging sessions elsewhere) instead of "session"?
- `sleep` (listed with amenity types such as shopping) = "Overnatning" instead of "Søvn"?
- live-data compounds: "live-data-gruppe" and "live-datakilde" are both in use; pick one form?
