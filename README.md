# Alta Living — Landing & Listings

The public website for Alta Living: a marketing home page, a listings page, a page for each property, an enquiry cart that sends to WhatsApp, and an unlisted editor that ops uses to prepare catalog changes.

Built with **React 19 · TypeScript · Vite · Tailwind v4 · shadcn/ui · Zustand · Zod · GSAP / Motion**.

The data path is built in **layers**. Each layer has one job and talks only to the layer directly below it. That rule is why the catalog could move from JSON fixtures to a live Google Sheet without touching a component. The same rule should make a move to a real database or backend a change to one or two files, not a rewrite.

---

## Contents

1. [Quick start](#1-quick-start)
2. [The big picture](#2-the-big-picture)
3. [How data is stored today](#3-how-data-is-stored-today)
4. [The layers, one by one](#4-the-layers-one-by-one)
5. [The data model](#5-the-data-model)
6. [Following one request](#6-following-one-request-end-to-end)
7. [Visitor-owned state: the enquiry cart](#7-visitor-owned-state-the-enquiry-cart)
8. [The ops editor](#8-the-ops-editor)
9. [Static marketing content](#9-static-marketing-content)
10. [Folder map](#10-folder-map)
11. [Future scope: migrating to a backend](#11-future-scope-migrating-to-a-backend)
12. [Known gaps](#12-known-gaps)
13. [Further reading](#13-further-reading)

---

## 1. Quick start

```bash
npm install
npm run dev          # local dev server
npm test             # vitest; always reads fixtures and never touches the network
npm run typecheck
npm run build        # tsc -b && vite build
npm run lint
npm run format
```

### Environment

Config lives in `.env`, and `.env.example` documents every key. Every table reads from its own source:

| Variable                      | Meaning                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| `VITE_SHEET_PUB_ID`           | The `2PACX-…` id from **File → Share → Publish to web**. This is *not* the spreadsheet id in the edit URL. |
| `VITE_DB_SOURCE`              | Default source for any table that has no switch of its own: `mock` (the default) or `sheets`.          |
| `VITE_DB_SOURCE_<TABLE>`      | Per-table override, e.g. `VITE_DB_SOURCE_PROPERTIES=sheets`.                                          |

`.env.test` pins **every** table to `mock`, so the test suite never reads production data.

Today's `.env` points `properties`, `units`, `photos` and `amenities` at the published sheet. Every other table reads from fixtures.

---

## 2. The big picture

```mermaid
%%{init: {'theme':'neutral'}}%%
flowchart TB
    subgraph UI["UI layer: src/pages · src/sections · src/components"]
        direction LR
        Home["Home page"]
        Listings["Listings page"]
        PropertyPage["Property page"]
        Cart["Cart bar + dialog"]
        Ops["Ops editor (unlisted)"]
    end

    subgraph STATE["State layer: src/store"]
        direction LR
        Selectors["selectors.ts<br/>derived reads: '2 BHK', '₹ 3,200', rating"]
        Catalog["catalogStore.ts<br/>cached server state"]
        CartStore["cartStore.ts<br/>visitor-owned, persisted"]
    end

    subgraph SERVICE["Service layer: src/service"]
        PS["PropertyService<br/>joins flat rows → PropertyDetail<br/>filters to status = live"]
    end

    subgraph REPO["Repository layer: src/repositories"]
        R["One read-only repository per table<br/>findAll · findById · findByPropertyId · groupBy"]
    end

    subgraph DB["DB layer: src/db"]
        direction LR
        DBObj["db.ts<br/>cache · coerce · validate"]
        Config["config.ts<br/>table registry + per-table source"]
    end

    subgraph MODELS["Models: src/models"]
        Z["Zod schemas, one per table<br/>the contract every layer is typed by"]
    end

    subgraph SOURCES["Data sources (today)"]
        direction LR
        Mock[("JSON fixtures<br/>src/data/mock/*.json")]
        Sheet[("Google Sheet<br/>published CSV per tab")]
    end

    Content[["src/content/site.ts<br/>static marketing copy"]]

    UI --> STATE
    Selectors --> Catalog
    Catalog --> SERVICE
    SERVICE --> REPO
    REPO --> DB
    DB --> SOURCES
    MODELS -. "types & validation" .-> DB
    MODELS -. types .-> SERVICE
    MODELS -. types .-> STATE
    Home --> Content
    Home -- "PropertyCoverflow" --> Selectors
    Ops -- "raw rows, no validation" --> DBObj
    Cart --> CartStore
```

**The one rule:** arrows point down only. A component never imports `db`, a repository never imports the store, and the service never formats a rupee. Because of this, every layer can be replaced as long as its interface stays the same.

| Layer        | Its one job                                      | It never…                                        |
| ------------ | ------------------------------------------------ | ------------------------------------------------- |
| Sources      | Hold the rows                                    | know what a property is                           |
| DB           | Turn raw string cells into typed, valid objects  | join tables                                       |
| Repository   | Find rows (by id, by property, grouped)          | parse, validate or join                           |
| Service      | Join the flat rows into one nested property      | coerce, validate or format                        |
| Store        | Cache what was loaded, and track load status     | store a derived or display value                  |
| Selectors    | Compute what the UI shows                        | fetch anything                                    |
| UI           | Render                                           | know where the data came from                     |

---

## 3. How data is stored today

There is **no backend and no database server**. The site is a static SPA. Catalog data comes from one of two places, chosen **per table**:

```mermaid
%%{init: {'theme':'neutral'}}%%
flowchart LR
    Env[".env<br/>VITE_DB_SOURCE_UNITS=sheets"] --> Config["config.ts<br/>sourceFor('units')"]
    Config --> Decide{source?}
    Decide -- mock --> Fixture["src/data/mock/units.json<br/>imported at build time<br/>then structuredClone'd"]
    Decide -- sheets --> URL["csvUrl(pubId, gid)<br/>docs.google.com/…/pub?output=csv&gid=0"]
    URL --> Fetch["sheets.ts fetchTable()<br/>10 s timeout · HTML-page guard<br/>empty-tab guard"]
    Fetch --> CSV["csv.ts rowsFromCsv()<br/>RFC-4180 parser"]
    Fixture --> Rows["Row[]<br/>every cell is a string"]
    CSV --> Rows
    Rows --> Parse["parse.ts parseTable()<br/>coerce + Zod validate"]
    Parse --> Typed["Unit[]<br/>typed and trusted"]
```

### 3.1 JSON fixtures (`mock`)

- Location: `src/data/mock/<table>.json`, one file per table.
- **Every value is a string**, the same as a CSV export. This is on purpose: fixtures go through the same coercion and validation as the sheet, so a fixture can't pass a check the sheet would fail.
- Imported statically. A missing fixture fails the build instead of returning a 404 at runtime.
- This is the default for a fresh clone, CI and every test run.

### 3.2 Google Sheets, "Publish to web" (`sheets`)

- Each table is one tab of one spreadsheet. The tab's `gid` is registered in `src/db/config.ts`.
- Read over HTTPS as CSV. The client needs no API key, because an API key in a browser bundle isn't secret: it's a quota someone else can spend.
- Things to know about this endpoint:
  - **Google caches responses at the edge for about 5 minutes.** An ops edit can take that long to appear, however many times the page refreshes.
  - **Published tabs are world-readable.** For that reason the `hosts` table, which holds phone numbers, is never published and stays a fixture.
  - It answers CORS directly, so no proxy is needed.

### 3.3 Where each table reads from today

| Table          | Gid registered | Source in `.env` | Bad row behaviour | Optional? |
| -------------- | :------------: | :--------------: | :---------------: | :-------: |
| `properties`   | ✅             | **sheets**       | skip              |           |
| `units`        | ✅             | **sheets**       | fail              |           |
| `photos`       | ✅             | **sheets**       | skip              | ✅        |
| `amenities`    | ✅             | **sheets**       | fail              |           |
| `reviews`      | —              | mock             | fail              |           |
| `nearby`       | —              | mock             | fail              |           |
| `included`     | —              | mock             | fail              |           |
| `notIncluded`  | —              | mock             | fail              |           |
| `housekeeping` | —              | mock             | fail              |           |
| `highlights`   | —              | mock             | fail              |           |
| `hosts`        | never          | mock (no switch) | fail              |           |

**Moving a table to the sheet:** publish the tab → copy its `gid` into `config.ts` → set `VITE_DB_SOURCE_<TABLE>=sheets`. Nothing else changes.

### 3.4 Browser storage

| Key                  | Owner                 | Holds                                      |
| -------------------- | --------------------- | ------------------------------------------ |
| `alta.cart.v1`       | `store/cartStore.ts`  | The visitor's enquiry cart                 |
| `alta.ops.draft.v1`  | `ops/draftStore.ts`   | Ops' unsaved edits, as raw sheet strings   |

---

## 4. The layers, one by one

### 4.1 Models: `src/models/`

One Zod schema per table, plus shared enums in `common.ts` (cities, statuses, amenity keys, …). These schemas are the contract every other layer is typed by.

- **Flat rows only.** There are no nested objects and no arrays. A 1:1 group becomes prefixed columns (`kitchenType`, `kitchenHob`, …). A 1:N group becomes its own table keyed by `propertyId`.
- **Store facts, derive display.** The model holds `bedrooms: 2`; "2 BHK" is computed by a selector.
- The TypeScript type is always `z.infer<typeof zX>`, so a type and its schema can't drift apart.

### 4.2 DB layer: `src/db/`

The **only trust boundary** in the app. Everything above it can assume its data is typed and valid.

| File         | Responsibility                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `types.ts`   | `Row` (all strings), `DbError`, `RowValidationError`                                                             |
| `config.ts`  | **The table registry:** name → `{ gid, schema, coerce?, onBadRow?, optional? }`, plus the source for each table |
| `sheets.ts`  | Google Sheets driver: builds the URL, fetches with a timeout, guards against HTML and empty responses            |
| `csv.ts`     | Hand-written RFC-4180 CSV parser (handles quoted commas, newlines, BOM and `\r\n`)                              |
| `coerce.ts`  | Cell → value: `num("₹ 3,200")`, `bool("yes")`, `date("14/03/2021")`, `list("a\|b")`, Drive link → image URL     |
| `parse.ts`   | Picks each column's coercer **from its Zod type**, then validates every row                                      |
| `db.ts`      | The `db` singleton: `getTable()`, `getRawTable()`, `invalidate()`, `issues()`                                    |

```mermaid
%%{init: {'theme':'neutral'}}%%
flowchart LR
    A["Row<br/>{ bedrooms: '2', hasLift: 'TRUE', listedOn: '01/10/2025' }"]
    -- "coercerFor(z.number) → num<br/>coercerFor(z.boolean) → bool<br/>coercerFor(z.date) → date" -->
    B["{ bedrooms: 2, hasLift: true, listedOn: Date }"]
    -- "zProperty.safeParse()" --> C{valid?}
    C -- yes --> D["Property"]
    C -- "no, table is 'fail'" --> E["throw RowValidationError<br/>the whole table fails"]
    C -- "no, table is 'skip'" --> F["drop the row<br/>log it · record in db.issues()"]
```

**Behaviours worth knowing:**

- **The promise is cached, not the result.** Ten components asking for `properties` at the same moment share one network request. A failed read removes its own cache entry, so the next call retries.
- **`onBadRow`.** With `"fail"`, one bad row fails the whole table. `units` uses this, because a silently dropped room misprices a home. With `"skip"`, the bad row is dropped and reported. `properties` and `photos` use this, so one typo costs one home instead of the whole catalog.
- **`optional: true`.** If the table can't be read at all, it reads as empty. Only `photos` uses this, because the UI already has a placeholder for a missing photo.
- **Extra columns in the sheet are ignored.** `coerceRow` walks the schema's keys, not the row's, so ops can keep working columns in the sheet.
- A **blank cell and a missing column mean the same thing** (`undefined`). The schema's `.optional()` or `.default()` decides what happens next.

### 4.3 Repository layer: `src/repositories/`

One **read-only** repository per table. Its job is to find rows, nothing else.

```ts
interface ReadRepository<T>            // every table
  findAll · findBy · findOneBy · findWhere · groupBy · count

interface IdentifiedRepository<T>      // only tables with an `id` column
  findById · findByIds · exists

interface PropertyScopedRepository<T>  // only tables with a `propertyId` column
  findByPropertyId · findByPropertyIds
```

`Repository<T>` grants each method group **only where its key column exists**. For example, `amenityRepository.findById()` is a compile error, not an empty result at runtime.

`InMemoryRepository` is today's implementation. It loads the whole table from `db` and filters arrays in memory. A spreadsheet can't serve a single row, so this is the honest implementation, not a shortcut.

> 🔌 **Seam #1.** `repositories/index.ts` is the **only** file that decides which implementation backs each repository.

### 4.4 Service layer: `src/service/`

`PropertyService` runs the one join in the app.

```mermaid
%%{init: {'theme':'neutral'}}%%
flowchart LR
    P["properties row"] --> A
    U["units rows"] --> A
    Ph["photos rows"] --> A
    Rv["reviews rows"] --> A
    Other["amenities · included · notIncluded<br/>housekeeping · nearby · highlights"] --> A
    H["hosts row (by hostId)"] --> A
    A["assemble()<br/>Promise.all over repositories"] --> B["PropertyBuilder<br/>.withUnits().withPhotos()…build()"]
    B --> D["PropertyDetail<br/>one nested object"]
```

- **Public methods:** `getAllProperties()`, `getPropertyBySlug(slug)`, `getPropertyById(id)`. All three go through the same private `assemble()`, so the listing page and the detail page can't disagree about what a property is.
- **Visibility is decided once, here.** Only `status === "live"` is returned unless the caller passes `{ includeNonLive: true }`. A non-live slug throws `PropertyNotFoundError`, the same as a slug that doesn't exist, so a paused home is hidden from everyone, including people who have the direct link.
- **The builder shapes the data:**
  - photos sorted hero first, then by `order`
  - unit photos attached to their unit
  - `propertyId` stripped from nested children
  - join rows collapsed to bare keys (`amenities: AmenityKey[]`)
  - the `entire` unit dropped when `allowsEntireBooking` is off
- Repositories are **injected** through the constructor. Tests pass stand-ins, and `service/index.ts` wires in the real ones.

> 🔌 **Seam #2.** `service/index.ts` is the only place the service meets concrete repositories.

### 4.5 State layer: `src/store/`

| File              | What it is                                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`        | `PropertyDetail` and `UnitDetail`, built from the model types (plain TS, no Zod: validation already happened in the DB layer)                     |
| `catalogStore.ts` | Zustand + Immer. `properties` keyed by id, `slugIndex`, `allLoaded`, `notFound`, `status`, `error`. Actions: `loadAllProperties()`, `loadProperty(slug)` |
| `selectors.ts`    | Pure derived reads (`selectStartingRate`, `selectRating`, `selectBedLabel`, `toCardView`, `formatINR`, …) plus React hooks (`useAllProperties`, `useCatalogStatus`, …) |
| `cartStore.ts`    | The enquiry cart. See [§7](#7-visitor-owned-state-the-enquiry-cart)                                                                                |

Catalog store rules:

- **Two ways in.** The listing page fills everything. A deep link fills exactly one property. So *"do we have this property?"* and *"do we have all of them?"* are separate questions, answered by `slugIndex` and `allLoaded`.
- **Requests in flight are shared.** Two components that mount in the same tick share one round trip.
- **`force: true` calls `db.invalidate()`.** This is the only way from the UI to fresh sheet data without a full page reload.
- **Nothing derived is stored.** "2 BHK", "starting from ₹ 18,000" and "2 of 3 available" are computed by selectors when they're read, so they can't go stale.

`src/lib/rates.ts` and `src/lib/pricing.ts` hold the pricing rules (which rate a unit shows, totals, quotes). The selectors, the cart and the WhatsApp message all use them.

### 4.6 UI layer: `src/pages`, `src/sections`, `src/components`

- **Pages** (`Listings`, `Property`, `OpsEditor`) start data loads, and so does one home-page section, `PropertyCoverflow`. The store shares duplicate requests, so a second load costs nothing.
- **Sections** are the large blocks of the marketing page. They read copy from `src/content/site.ts`.
- **Components** are presentational. `components/ui/` is shadcn/ui.

Routing (`src/main.tsx`):

| Path                  | Page        | Data                                         |
| --------------------- | ----------- | -------------------------------------------- |
| `/`                   | Home        | `content/site.ts` for copy; `PropertyCoverflow` → `loadAllProperties()` → `selectHomePageProperties` |
| `/listings`           | Listings    | `loadAllProperties()` → selectors            |
| `/listings/:slug`     | Property    | `loadProperty(slug)` → selectors, cart       |
| `OPS_ROUTE` (opaque)  | OpsEditor   | `db.getRawTable()` → draft store             |

---

## 5. The data model

Every table is flat and every relation is a foreign key. The sheet stores each home as rows across these tabs:

```mermaid
%%{init: {'theme':'neutral'}}%%
erDiagram
    HOSTS ||--o{ PROPERTIES : "hosts"
    PROPERTIES ||--|{ UNITS : "has rooms + 1 entire"
    PROPERTIES ||--o{ PHOTOS : "has"
    UNITS ||--o{ PHOTOS : "optionally tagged with"
    PROPERTIES ||--o{ REVIEWS : "has"
    UNITS ||--o{ REVIEWS : "optionally about"
    PROPERTIES ||--o{ AMENITIES : "tagged"
    PROPERTIES ||--o{ INCLUDED : "price includes"
    PROPERTIES ||--o{ NOT_INCLUDED : "price excludes"
    PROPERTIES ||--o{ HOUSEKEEPING : "covers"
    PROPERTIES ||--o{ NEARBY : "is near"
    PROPERTIES ||--o{ HIGHLIGHTS : "headline facts"

    PROPERTIES {
        string id PK
        string slug UK
        string name
        enum status "draft|live|paused|archived"
        enum city
        string neighbourhood
        int bedrooms
        bool allowsEntireBooking
        string hostId FK
        string more "~60 flat scalar columns"
    }
    UNITS {
        string id PK
        string propertyId FK
        enum kind "room|entire"
        string name
        number monthlyRate
        number nightlyRate
        enum rateBasis "monthly|nightly"
        enum status "available|booked|on_notice|blocked"
        bool hasReplicas
        int totalCount
        int occupiedCount
    }
    PHOTOS {
        string id PK
        string propertyId FK
        string unitId FK "optional"
        string url
        string alt
        int order
        bool isHero
    }
    REVIEWS {
        string id PK
        string propertyId FK
        string unitId FK "optional"
        number rating
        string text
        enum source
    }
    HOSTS {
        string id PK
        string name
        string phone "never published"
        list languages
    }
    AMENITIES {
        string propertyId FK
        enum amenityKey
    }
    INCLUDED {
        string propertyId FK
        enum includedKey
    }
    NOT_INCLUDED {
        string propertyId FK
        string item
        int order
    }
    HOUSEKEEPING {
        string propertyId FK
        string cover
        enum frequency
    }
    NEARBY {
        string propertyId FK
        enum kind
        string name
        int minutes
    }
    HIGHLIGHTS {
        string propertyId FK
        string value
        string label
        int order
    }
```

The **service** turns these flat rows into the nested shape the UI reads:

```text
PropertyDetail
├── property         ← the flat properties row (all ~60 scalars)
├── units[]          ← UnitDetail = unit row (no propertyId) + photos[]
├── photos[]         ← hero first, then by order
├── reviews[]
├── nearby[] · highlights[] · notIncluded[] · housekeeping[]   (propertyId stripped)
├── amenities[]      ← AmenityKey[]  (join rows collapsed to keys)
├── includedInPrice[]← IncludedKey[]
└── host             ← Host | null
```

---

## 6. Following one request end to end

What happens when a visitor opens `/listings`:

```mermaid
%%{init: {'theme':'neutral'}}%%
sequenceDiagram
    autonumber
    participant Page as Listings.tsx
    participant Sel as selectors.ts
    participant Store as catalogStore
    participant Svc as PropertyService
    participant Repo as Repositories
    participant DB as db.ts
    participant Src as Sheet / Fixture

    Page->>Sel: useLoadAllProperties()()
    Sel->>Store: loadAllProperties()
    Store->>Store: allLoaded? request in flight? → return early
    Store->>Svc: getAllProperties()
    Svc->>Repo: properties.findAll()
    Repo->>DB: getTable("properties")
    DB->>Src: fetch CSV  (or clone fixture)
    Src-->>DB: Row[] (strings)
    DB->>DB: coerce → Zod validate → cache promise
    DB-->>Repo: Property[]
    Repo-->>Svc: Property[]
    Svc->>Svc: filter status === "live"
    loop each live property
        Svc->>Repo: units / photos / reviews / … findByPropertyId(id)
        Repo->>DB: getTable(...)  (each table cached after its first read)
        Svc->>Svc: PropertyBuilder…build()
    end
    Svc-->>Store: PropertyDetail[]
    Store->>Store: replace properties, slugIndex · status = "ready"
    Store-->>Page: re-render
    Page->>Sel: useAllProperties() → toCardView(p)
    Sel-->>Page: { name, area, "₹ 18,000 / month", rating, … }
```

On an error, `status` becomes `"error"` and the page shows a Retry button, which calls `loadAllProperties({ force: true })` and so `db.invalidate()`. On a property page, a bad slug sets `notFound`, not `error`, so the route can show a 404 without fetching again.

---

## 7. Visitor-owned state: the enquiry cart

The cart is **separate from the catalog on purpose**. The catalog is server state: read-only, replaced on every load, owned by the sheet. The cart is the only state the **visitor** owns.

```mermaid
%%{init: {'theme':'neutral'}}%%
flowchart LR
    PP["Property page"] -- "add(unit, PropertyRef)" --> CS["cartStore<br/>persisted to localStorage<br/>key: alta.cart.v1"]
    PP -- "syncFromProperty()<br/>refresh stored rates" --> CS
    CS --> Bar["CartBar<br/>shown on every public route"]
    Bar --> Dlg["CartDialog<br/>items → name"]
    Dlg -- "enquiryMessage() + whatsappLink()" --> WA(["wa.me/…?text=…<br/>visitor presses send"])
```

- Each cart item **stores its own copy** of the unit's name, rate, photo and property. The bar can then draw itself on any page, including straight after a reload, without loading the catalog.
- A stored copy can go stale, so `syncFromProperty` refreshes cart lines whenever the property page renders fresh units. Quoting yesterday's price over WhatsApp is the failure this prevents.
- **Nothing is sent to a server.** The enquiry opens WhatsApp with the message already written.

---

## 8. The ops editor

An unlisted route (`OPS_ROUTE` in `src/ops/route.ts`) where ops can view and edit **one home at a time across every tab**, then export the result to paste into the sheet.

```mermaid
%%{init: {'theme':'neutral'}}%%
flowchart LR
    Sheet[("Google Sheet")] -- "db.getRawTable()<br/>strings, nothing dropped" --> Draft["draftStore<br/>baseline + edits<br/>localStorage: alta.ops.draft.v1"]
    JSON["Bulk JSON file<br/>docs/bulk-import-format.md"] -- "importJson.ts" --> Draft
    Draft --> Editor["OpsEditor<br/>forms built from the Zod schemas<br/>(ops/fields.ts)"]
    Editor -- "check() runs the real<br/>coercer + Zod field" --> Editor
    Editor --> Export["export.ts → .zip of TSV files<br/>full-tabs/ and this-home/"]
    Export -. "ops pastes by hand" .-> Sheet
```

- It reads **raw** rows (`getRawTable`), not validated ones. The rows that fail validation are exactly the ones ops needs to see and fix.
- Form fields are **built from the models**. Add a column to a model and it shows up in the editor with the right control: an enum becomes a dropdown, a boolean becomes a toggle.
- **It can't write anywhere.** Its only output is a zip file. The opaque route is obscurity, **not access control**. The path ships in the JS bundle, so anyone who finds it can read public data and nothing more.

---

## 9. Static marketing content

`src/content/site.ts` holds all copy for the home page and marketing sections: hero, FAQs, pricing tiers, testimonials, contact details, nav, footer. Sections import from it and stay presentational. This file isn't part of the catalog data path. To change site copy, edit this file.

> `src/content/properties.ts` and `src/content/schema.ts` are **legacy**, from before the layered model. Only `src/lib/pricing.ts` still imports `content/schema`. See [Known gaps](#12-known-gaps).

---

## 10. Folder map

```text
src/
├── main.tsx                 Routes + providers
├── pages/                   UI · route components; these trigger data loads
├── sections/                UI · large marketing blocks (read content/site.ts)
├── components/              UI · presentational; ui/ = shadcn; cart/; gallery/
├── content/site.ts          Static copy (not catalog data)
│
├── store/                   STATE
│   ├── catalogStore.ts        cached server state
│   ├── selectors.ts           derived reads + hooks
│   ├── cartStore.ts           visitor-owned, persisted
│   └── types.ts               PropertyDetail / UnitDetail
├── service/                 SERVICE  · join + visibility
│   ├── index.ts               🔌 wires repositories → service
│   ├── propertyService.ts
│   ├── propertyBuilder.ts · unitBuilder.ts · nesting.ts
├── repositories/            REPOSITORY · addressing
│   ├── index.ts               🔌 picks the implementation per table
│   ├── types.ts               the port (interfaces)
│   └── InMemoryRepository.ts  today's adapter
├── db/                      DB · the trust boundary
│   ├── config.ts              table registry + per-table source
│   ├── db.ts                  getTable / getRawTable / invalidate / issues
│   ├── sheets.ts · csv.ts     Google Sheets driver
│   └── parse.ts · coerce.ts   strings → typed, validated rows
├── models/                  Zod schemas (one per table) + common enums
├── data/mock/               JSON fixtures, one per table, all strings
├── lib/                     rates, pricing, whatsapp, icons, cn()
└── ops/                     Ops editor: draft store, fields, import, export
```

Tests live next to each layer in `test/` or `tests/` folders and run with Vitest.

---

## 11. Future scope: migrating to a backend

The layers were cut so that **each kind of migration is absorbed at one seam**. The higher up a change stops, the more of the code stays untouched.

```mermaid
%%{init: {'theme':'neutral'}}%%
flowchart TB
    UI["UI · pages / components"]:::keep
    Sel["Selectors"]:::keep
    Store["catalogStore"]:::keep
    Svc["PropertyService + Builder"]:::maybe
    SvcIdx["SEAM · service/index.ts"]:::seam
    RepoIdx["SEAM · repositories/index.ts"]:::seam
    Repo["Repository port (types.ts)"]:::keep
    DBL["db.ts · parse · coerce"]:::maybe
    Drv["SEAM · db driver: loadRaw()"]:::seam
    Models["models/ (Zod)"]:::keep

    UI --> Sel --> Store --> SvcIdx --> Svc --> RepoIdx --> Repo --> DBL --> Drv
    Models -.-> DBL

    classDef keep fill:#ffffff,stroke:#333333,stroke-width:1px,color:#111111
    classDef seam fill:#ffffff,stroke:#111111,stroke-width:3px,color:#111111
    classDef maybe fill:#ffffff,stroke:#333333,stroke-width:1px,stroke-dasharray:5 4,color:#111111
```

<sub>**Thick border, labelled SEAM:** where a migration plugs in · **Solid thin border:** unchanged in every path below · **Dashed border:** unchanged in most paths</sub>

### Path A: more tables on the sheet *(available now)*

Publish the tab, add its `gid` to `config.ts`, and flip `VITE_DB_SOURCE_<TABLE>=sheets`. **Files touched: 1 config line + `.env`.**

### Path B: a new raw-row driver (e.g. Supabase / Airtable / a JSON API returning flat rows)

Add a third `TableSource` (say `"api"`) and a branch in `db.ts → loadRaw()` that returns `Row[]`.

- Coercion, validation, repositories, service, store and UI are **unchanged**.
- If the new source already returns typed JSON (numbers, booleans), the coercers pass those values through. Only `date` needs ISO strings, which it already accepts.

**Files touched:** `db/config.ts`, `db/db.ts`, plus a new driver file next to `sheets.ts`.

### Path C: a real database behind a REST/GraphQL API *(the recommended target)*

Once the data lives in Postgres or similar, loading whole tables into the browser stops making sense. Write an `ApiRepository` that implements the **same `Repository<T>` port** with HTTP calls, and push filtering to the server:

```ts
// repositories/index.ts: the only file that changes
- export const unitRepository = createInMemoryRepository("units")
+ export const unitRepository = createApiRepository("units")   // GET /api/units?propertyId=…
```

- `findByPropertyId` becomes `WHERE property_id = $1`.
- The repository can still validate responses with the same Zod models. The models then guard the API boundary instead of the CSV boundary.
- **Service, store, selectors and UI: unchanged.**

### Path D: move the join to the server (backend-for-frontend)

When the API can return a fully joined property, the browser no longer needs the service layer:

```ts
// service/index.ts: swap the implementation; keep the same three methods
export const propertyService = {
  getAllProperties: () => api.get<PropertyDetail[]>("/properties"),
  getPropertyBySlug: (slug) => api.get<PropertyDetail>(`/properties/${slug}`),
  getPropertyById: (id) => api.get<PropertyDetail>(`/properties/id/${id}`),
}
```

`PropertyService`, `PropertyBuilder` and the repository code can move to the server **as they are**. They're plain TypeScript with no React and no browser APIs. `PropertyDetail` (`store/types.ts`) becomes the API's response contract. **Store, selectors and UI: unchanged.**

### Which files change in each path

| Path | models | db | repositories | service | store / selectors | UI |
| ---- | :----: | :-: | :----------: | :-----: | :---------------: | :-: |
| A · more sheet tabs        | — | config | — | — | — | — |
| B · new row driver         | — | ✏️ driver | — | — | — | — |
| C · DB + REST API          | reused | bypassed | ✏️ `index.ts` + new adapter | — | — | — |
| D · server-side join (BFF) | reused on server | server | server | ✏️ `index.ts` | — | — |

### Next steps beyond reads

```mermaid
%%{init: {'theme':'neutral', 'timeline': {'disableMulticolor': true}, 'themeVariables': {'cScale0':'#ffffff','cScale1':'#ffffff','cScale2':'#ffffff','cScale3':'#ffffff','cScaleLabel0':'#111111','cScaleLabel1':'#111111','cScaleLabel2':'#111111','cScaleLabel3':'#111111'}}}%%
timeline
    title Suggested roadmap
    Now : Fixtures + published Google Sheet
        : Ops editor exports a zip, pasted by hand
    Next : Move remaining tabs to the sheet (Path A)
         : Show db.issues() in an ops health banner
         : Enforce MAX_HIGHLIGHTS, use findByPropertyIds
    Backend : Postgres/Supabase + REST API (Path C)
            : Auth for ops; hosts table behind it
            : Write repositories (create/update/delete)
    Later : Server-side join / SSR for SEO (Path D)
          : Ops editor saves directly instead of exporting
          : Enquiries also logged as leads (still via WhatsApp)
          : Real availability and booking
```

What each of these adds:

- **Writes.** Repositories are read-only today. Add a `WriteRepository<T>` port (`create`, `update`, `delete`) next to the read one. The ops editor's draft and export flow becomes a save call. Field validation stays where it is (`ops/fields.ts → check()`), because it already uses the real models.
- **Auth.** Needed before any write path, and before `hosts` (phone numbers) can leave fixtures. The opaque `OPS_ROUTE` is not a substitute for it.
- **Caching.** The DB layer caches each table for the whole session. With an API, add TTLs or a query cache (e.g. TanStack Query) **inside `catalogStore`**. The rest of the app reads selectors and won't notice the change.
- **SEO / SSR.** Property pages are client-rendered today. Path D makes server rendering easy, because the data contract (`PropertyDetail`) is already serialisable.
- **Marketing copy.** `content/site.ts` is a natural candidate for a headless CMS later. Sections already read it through named exports, so only that file would change.

---

## 12. Known gaps

Accurate as of 30 Nov 2026. See also `docs/data-layer-review.md`.

| Where                                   | Gap                                                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/lib/pricing.ts`                    | Imports `Unit` from the legacy `content/schema` instead of `models/Rooms`                                        |
| `src/models/Highlight.ts`               | `MAX_HIGHLIGHTS_PER_PROPERTY` is documented but not enforced by the service                                      |
| `propertyService.getAllProperties`      | Calls `findByPropertyId` once per property instead of `findByPropertyIds`. Cheap at today's size; switch before the catalog grows |
| `db.issues()`                           | Records skipped rows, but nothing in the UI shows them yet                                                       |
| `db/config.ts → sourceReport()`         | Has no callers                                                                                                   |
| `src/App.tsx`, `components/PropertyCard copy.tsx` | Template leftovers that nothing uses                                                                   |

---

## 13. Further reading

| Doc                              | What it covers                                                         |
| -------------------------------- | ---------------------------------------------------------------------- |
| `docs/data-layer-review.md`      | A detailed review of the data layer, with reasoning and resolved items |
| `docs/typescript-types.md`       | How the conditional `Repository<T>` types and `RowOf<K>` work          |
| `docs/bulk-import-format.md`     | The nested JSON format the ops editor imports                          |
| `docs/mock-data-sheets.txt`      | Fixtures laid out tab by tab, for seeding a new sheet                  |
| `docs/sliding-panels.md`         | How the cart dialog's panel transition works                           |
| `PRODUCT.md`                     | Product and brand context                                              |
