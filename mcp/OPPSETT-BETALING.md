# Oppsett av betaling (Stripe) og innlogging (Clerk)

Koden er klar. Dette er det som må gjøres i Stripe, Clerk og Cloudflare før den kan settes i drift.
Hemmelige nøkler legges bare inn med `npx wrangler secret put …` fra `mcp/`, aldri i filene.

Kløver bruker **kontakt@kloverdata.no** overalt: kontoene hos Stripe og Clerk, e-posten for kundeservice
og svaradressen på e-postene til kundene.

Rekkefølge: 1 Stripe → 2 Clerk → 4 nøkler → 5 sette i drift → 3 test i drift → 6 etterpå.

---

## 1. Stripe

1. Opprett konto på stripe.com med firmaopplysningene (navn, org.nr., adresse, bankkonto).
2. **Produkt og priser.** ✅ Gjort 2026-12-04 gjennom Stripe-koblingen i Claude (live):
   produktet «Kløver» (`prod_VkNGgA3wVbg3qG`, kontoutskrift «KLOVERDATA.NO») med
   - 159 kr per måned **eks. mva.** (198,75 kr med mva.), oppslagsnøkkel `klover_maaned` (`price_1UiyOx9krynMY0yAtIbby7dN`)
   - 1 499 kr per år **eks. mva.** (1 873,75 kr med mva.), oppslagsnøkkel `klover_aar` (`price_1UiyOy9krynMY0yA4xP2T0kr`)
   Koden finner prisene etter oppslagsnøkkelen. Prisene er uten mva. (tax behavior «exclusive»), og det står
   «eks. mva.» på nettsiden og i dashboardet. De første prisene (med mva. inkludert) ble arkivert 2026-12-04,
   fordi de ikke passet med momssatsen. Nye priser lages med samme oppslagsnøkkel og «transfer lookup key».
   **Pro.** ✅ Gjort 2026-12-07 (live): produktet «Kløver Pro» (`prod_VlX4x3A8bkmcIx`, `pakke=pro` i metadata) med
   - 349 kr per måned eks. mva., oppslagsnøkkel `klover_pro_maaned` (`price_1Uk00H9krynMY0yA1bEryUI1`)
   - 3 290 kr per år eks. mva., oppslagsnøkkel `klover_pro_aar` (`price_1Uk00H9krynMY0yA7RfIKTiy`)
   Prisene har også `pakke=pro` i metadata. Kassen bruker Pro-prisene når kjøpslenken har `pakke=pro`
   (`/api/kjop?valg=maaned&pakke=pro`), og abonnementet lagres med pakken (kolonnen `pakke` i `abonnementer`).
   Pro gir plass til 2 000 selskaper i overvåkingslisten (200 i Basis).
3. **MVA.** ✅ Gjort 2026-12-04: «MVA» 25 %, lagt på toppen (exclusive), `txr_1Uiscu9krynMY0yAbrB9mGPG`, lagt i
   `STRIPE_MVA` i `wrangler.toml`. Prisene og momssatsen må ha samme type (begge exclusive), ellers avviser
   Stripe kassen.
4. **Webhook** (varslene om abonnementene):
   1. Åpne https://dashboard.stripe.com/webhooks. Sjekk at det ikke står «Test mode» eller
      «Sandbox» øverst.
   2. Trykk **+ Add destination**.
   3. «Events from»: **Your account**. API-versjonen kan stå som den er.
   4. Søk opp og huk av disse fire hendelsene:
      `checkout.session.completed`, `customer.subscription.created`,
      `customer.subscription.updated`, `customer.subscription.deleted`. Trykk **Continue**.
   5. Velg **Webhook endpoint** og trykk **Continue**. Spør den om «payload style», velg **Snapshot**.
   6. «Destination name»: `Kløver`. «Endpoint URL»:
      `https://klover-mcp.klover.workers.dev/stripe/webhook`. Trykk **Create destination**.
   7. På siden som åpnes: finn **Signing secret**, trykk **Reveal** og kopier verdien (`whsec_…`).
   8. I terminalen, fra `mcp/`: `npx wrangler secret put STRIPE_WEBHOOK_SECRET`, lim inn verdien når den
      spør, og trykk Enter. Aldri i chatten.
   ✅ Lagt inn 2026-12-04.
5. **E-post til kundene.** ✅ Gjort 2026-12-04.
   1. https://dashboard.stripe.com/settings/emails: slå **av** «Successful payments» (kvittering for
      hver betaling).
   2. https://dashboard.stripe.com/settings/billing/automatic: slå **av** «Send finalized invoices
      and credit notes to customers» og påminnelsen om «upcoming renewals». La være **på**:
      påminnelsen før prøveperioden slutter, e-post når en kortbetaling feiler, og om kort som går ut.
6. **Mislykkede betalinger.** ✅ Gjort 2026-12-04. Samme side (eller «Revenue recovery → Retries»): **Smart Retries** på,
   og når alle forsøk har feilet: **Cancel the subscription**. Koden gir tilgang i inntil 14 dager
   mens betalingen prøves på nytt.
7. **Kundeportalen.** ✅ Gjort 2026-12-04. https://dashboard.stripe.com/settings/billing/portal:
   - «Payment methods»: kunden kan bytte kort (på).
   - «Subscriptions» → «Customers can switch plans» (på): legg til produktet «Kløver» med begge
     prisene. Uten dette virker ikke «Bytt plan» i dashboardet. Byttes prisene, må de nye prisene
     velges her også (prisene eks. mva. fra 2026-12-04 må legges inn her). «Let customers apply promotion
     codes»: på. «End trials on subscription updates»: **av**, ellers trekkes kunden med en gang hvis
     de bytter plan i prøveperioden. «When changes take effect»: endringen skjer **straks**, ikke ved
     slutten av perioden (da lager Stripe en tidsplan som hindrer «Si opp» i dashboardet).
     **Når Pro selges** (`PRO_KLAR = true` på nettsiden): legg også til «Kløver Pro» med begge prisene her, så
     kundene kan bytte mellom Basis og Pro. Ikke før, ellers kan Basis-kunder bytte til Pro før Pro er klar.
   - «Cancel subscriptions»: av (oppsigelsen skjer i dashboardet).
   - «Customer information»: ikke la kunden endre e-posten (den må være lik innloggingen).
   - «Business information»: personvern `https://kloverdata.no/#/personvern`, vilkår
     `https://kloverdata.no/#/vilkar`.
   - Trykk **Save**. Portalen må være lagret én gang før den virker.
8. **Firmaopplysningene.** ✅ Gjort 2026-12-04.
   - https://dashboard.stripe.com/settings/public: navn «Kløver», support-e-post
     kontakt@kloverdata.no, nettside https://kloverdata.no, kontoutskrift «KLOVERDATA.NO».
   - https://dashboard.stripe.com/settings/billing/invoice: bunntekst «Pesom Holding AS ·
     Org.nr. 923 729 674 MVA · Agathe Grøndahls gate 46, 0478 Oslo», og legg inn
     MVA-nummeret (`NO923729674MVA`) som firmaets tax ID.
9. **Nøkkelen** (`STRIPE_SECRET_KEY`). ✅ Lagt inn 2026-12-04: den hemmelige nøkkelen «klover-mcp»
   (https://dashboard.stripe.com/apikeys → Create a secret key → «Full access—except sensitive
   operations»). Ikke den publiserbare (`pk_live_…`): da svarer Stripe `secret_key_required`. Stripe
   viser den hemmelige nøkkelen bare én gang, når den lages.
10. **Utseendet.** ✅ Farger og font satt 2026-12-04 gjennom koblingen: merkefarge #EBECA0, knapper
    #111, bakgrunn i kassen #F7F6F1 (som dashboardet), fonten Inter (nærmest Inter Tight), avrundede
    hjørner. Logo og ikon lastet opp for hånd 2026-12-04 (logo `klover-logo.png`). Ikonet ble byttet
    2026-12-05 til `klover-ikon-svart.png`: gult kløver på svart, kvadratisk uten runde hjørner. Kassen viser ikonet med navnet «Kløver», ikke hele logoen (valgt).

## 2. Clerk (rett i produksjon, valgt 2026-12-04)

Appen er «Kløver» (`app_3N0DHfH2qR566Ph9kSbkdoiBYZ8`). Det finnes en lik app til
(`app_3N0EDOyJ5lPB0iOwvD32cpiNGrq`) som ikke brukes og kan slettes i Clerk.

**Gjort 2026-12-04 gjennom Clerk-koblingen i Claude:**
- Innstillingene i Development rettet, og Production laget på `kloverdata.no` med samme innstillinger:
  bare e-post med kode, passord av, fornavn/etternavn av, organisasjoner av (de ville stoppet
  innloggingen), Google/Apple/Microsoft av, åpen registrering, botvernet av.
- `CLERK_PUBLISHABLE_KEY = "pk_live_Y2xlcmsua2xvdmVyZGF0YS5ubyQ"` (clerk.kloverdata.no) i `wrangler.toml`.

**Gjenstår (for hånd):**
1. **DNS hos Domeneshop.** ✅ Gjort 2026-12-04, og Clerk har godkjent domenet (DNS, sertifikat og e-post).
   Fem CNAME-oppføringer (vert → verdi):
   | Vert | Verdi |
   |---|---|
   | `clerk` | `frontend-api.clerk.services` |
   | `accounts` | `accounts.clerk.services` |
   | `clkmail` | `mail.7zmtoxqw21bw.clerk.services` |
   | `clk._domainkey` | `dkim1.7zmtoxqw21bw.clerk.services` |
   | `clk2._domainkey` | `dkim2.7zmtoxqw21bw.clerk.services` |

   Clerk ber også om en DMARC-oppføring (`_dmarc`), men kloverdata.no har allerede en fra
   Domeneshop (`p=quarantine`). Den skal **ikke** legges inn på nytt: to DMARC-oppføringer er feil.
   Clerk godtar den som finnes.
2. **Den hemmelige nøkkelen.** ✅ Lagt inn 2026-12-04 (nøkkelen «klover-mcp»). Clerk viser bare
   nøkkelen én gang, når den lages. Skal den byttes: Clerk → API keys (Production) → **Add new key**,
   kopier den med en gang, og fra `mcp/`: `npx wrangler secret put CLERK_SECRET_KEY`. Den første
   nøkkelen («default») ble aldri brukt og kan slettes.
3. **E-posten med koden.** Venter (valgt 2026-12-04). Både Reply-To `kontakt` og norsk tekst krever
   betalt plan hos Clerk, og vi ser først om det trengs. Uten den kommer e-posten på engelsk, og svar
   på den går ikke til kontakt@kloverdata.no. (Clerk → Customization → Emails → Verification code.)
4. ~~Når DNS er på plass, sjekker Claude domenet i Clerk.~~ ✅ Godkjent 2026-12-04.

## 3. Test i drift (valgt 2026-12-04)

Vi tester rett i drift i stedet for med testnøkler, fordi Stripe-koblingen i Claude bare ser live-kontoen.
Prøveperioden gjør testen gratis: ingenting trekkes før dag 7.

1. Når punkt 1, 2 og 4 er gjort og alt er satt i drift (punkt 5):
   logg inn på https://dashboard.kloverdata.no med kontakt@kloverdata.no og koden på e-post.
2. Velg abonnement og start prøveperioden med ditt eget kort.
3. Sjekk at «Konto og abonnement» viser prøveperioden, første trekk og knappene.
4. Koble Claude til Kløver (https://klover-mcp.klover.workers.dev/mcp) og still et spørsmål.
5. Prøv «Bytt plan» og «Endre kort» (kundeportalen), si opp og fortsett.
6. **Si opp før dag 7**, så trekkes ingenting. Prøveperioden er da brukt opp for kontakt@kloverdata.no.

## 4. Produksjon

Fra `mcp/`:

```
npx wrangler secret put CLERK_SECRET_KEY
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
```

Innloggingen er stengt så lenge `CLERK_PUBLISHABLE_KEY` er tom, så nøklene må være på plass før
noe settes i drift.

## 5. Sette i drift

I denne rekkefølgen, når nøklene er lagt inn (gjøres etter «Commit og push»):

1. MCP-Workeren (`klover-mcp`), med `CLERK_PUBLISHABLE_KEY`, `STRIPE_MVA` og eventuelt
   `INNLOGGING_GOOGLE` satt i `wrangler.toml`.
2. Dashboardet (Pages-prosjektet `klover-dashboard`).
3. Nettsiden (kjøpsknappene går da til dashboardet).

## 6. Etterpå

1. **Flytt dine egne data.** Segmenter, overvåking og bruk ligger på den gamle Shopify-ID-en
   (`gid://shopify/Customer/…`). Etter første innlogging med Clerk finnes den nye ID-en (`user_…`)
   i tabellen `kunder`. Da flyttes radene med én SQL i `klover-mcp`-databasen:
   ```sql
   UPDATE segmenter        SET kunde = 'user_NY' WHERE kunde = 'gid://shopify/Customer/GAMMEL';
   UPDATE overvaking       SET kunde = 'user_NY' WHERE kunde = 'gid://shopify/Customer/GAMMEL';
   UPDATE overvaking_kunde SET kunde = 'user_NY' WHERE kunde = 'gid://shopify/Customer/GAMMEL';
   UPDATE bruk             SET kunde = 'user_NY' WHERE kunde = 'gid://shopify/Customer/GAMMEL';
   ```
2. **Claude-koblingene** fra før byttet slutter å virke ved neste fornyelse (innen en time). De
   må kobles til på nytt i Claude.
3. **Shopify:** ✅ Alt i Shopify er fjernet 2026-12-05, og `SHOPIFY_KLIENT_HEMMELIGHET` er slettet fra
   Workeren samme dag. Koden har bare igjen det som avviser gamle Shopify-innlogginger.
