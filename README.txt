CHEAPCHARGE PWA – PRIVAT PROTOTYPE

VIGTIGT:
Dette er en webapp-prototype, ikke en færdig App Store-app. Den skal hostes på HTTPS
for at Safari kan installere den som webapp og give geolokation/service worker-adgang.

INSTALLATION PÅ IPHONE:
1. Udgiv hele mappens indhold på et HTTPS-webhotel eller en statisk host (fx GitHub Pages).
2. Åbn sidens HTTPS-adresse i Safari på iPhone.
3. Tryk Del -> Føj til hjemmeskærm -> Føj til.
4. Åbn CheapCharge-ikonet fra hjemmeskærmen.
5. Indsæt Lynoplad API-nøglen i appen og tryk Gem.
6. Giv tilladelse til lokalitet, indtast destination og tryk Find.

DATA OG BEGRÆNSNINGER:
- API-forespørgslen bruger Lynoplads nearby endpoint og feltnavne som i den tidligere
  Swift-starter. Kontroller API-dokumentationen, hvis endpoint-/JSON-formatet afviger.
- API-nøglen lagres i localStorage på enheden; dette er mindre sikkert end iOS Keychain.
  Brug kun en personlig nøgle på din egen iPhone, og ryd browserdata hvis du sælger telefonen.
- Rutegeokodning bruger OpenStreetMap Nominatim, rute bruger OSRM demo-server.
  Disse er offentlige tjenester med fair-use-begrænsninger, ikke SLA'er.
- Søgning bruger ca. fire opslag (start + 20/40/60 km). Rate limit i Lynoplad er gældende.
- Højst 10 stationer pr. søgepunkt kan medføre manglende resultater i tætte områder.
- Tesla-stationer skjules, indtil adgang for VW ID.7 kan verificeres.
- Resultater er kun vejledende; tjek altid pris, stiktype og adgang hos operatøren.
- Appen søger kun ved tryk på Find. Ingen automatisk GPS-baggrundsopdatering endnu.
- Åbn i Apple Maps er inkluderet for hver fundet station.
- Telefonen skal ikke betjenes under kørsel.

FILSTRUKTUR:
index.html, app.js, manifest.webmanifest, sw.js, icons/
