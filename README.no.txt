Overvåk en UPS fra Homey via Network UPS Tools.

NUT er måten Linux, NAS-er og rutere snakker med strømutstyr på, og dekker
flere tusen modeller fra over 170 produsenter. Hvis en maskin på nettverket
ditt allerede holder øye med UPS-en, kan denne appen lese den.

HVA DU FÅR

Hver verdi UPS-en rapporterer blir en kapabilitet med egen graf i Insights:
spenning inn og ut, strøm, frekvens, last, effektfaktor, virkningsgrad,
batterinivå og batterispenning. Målinger UPS-en din ikke rapporterer fjernes
framfor å stå igjen som et tomt felt, slik at enhetssiden viser maskinvaren
din og ikke en generisk mal.

Gjenværende driftstid vises i minutter. NUT oppgir den i sekunder, som er
riktig, men vanskelig å forholde seg til når varselet kommer klokka tre om
natta.

FLOWS

UPS-en gikk over på batteri - utløses i det øyeblikket nettstrømmen
forsvinner, med driftstid og batterinivå som tagger.

UPS-en er tilbake på nettstrøm.

UPS-en ber om nytt batteri - RB-flagget betyr at batteriet ikke lenger holder
oppgitt kapasitet. Verdt å vite måneder før et strømbrudd beviser det.

UPS-status ble endret, og en betingelse for om UPS-en går på batteri akkurat
nå.

BRYTBARE UTTAK

Enkelte modeller, som Eatons 5P-serie med PowerShare, har uttaksgrupper som
kan brytes hver for seg. Slå det på i enhetsinnstillingene for å styre dem fra
en Flow - nyttig for å koble fra mindre viktig last under et strømbrudd, så
det viktige utstyret får resten av batteriet.

Det er avslått som standard, fordi å bryte et uttak kutter strømmen til det
som står i det. Det krever også en NUT-konto med kommandorettigheter;
lesekontoer, inkludert Synologys innebygde monuser, kan ikke kjøre kommandoer.

OPPSETT PÅ SYNOLOGY

Kontrollpanel, Maskinvare og strøm, UPS: slå på nettverks-UPS-server og legg
Homeys IP-adresse i tillatelseslisten. Den innebygde kontoen er monuser med
passordet secret. UPS-en heter ups.
