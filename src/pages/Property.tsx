import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
// ArrowLeftIcon, Calendar1Icon and CalendarClockIcon are unused — each only
// appears in commented-out markup below.
import { ArrowRightIcon, BedDoubleIcon, CalendarIcon, DiamondIcon, DoorOpenIcon, MapPinIcon } from "lucide-react"
import { Tabs } from "radix-ui"
import { Bath, ReceiptText, Users, type LucideIcon } from "lucide-react"
import {
  AMENITY_ICONS,
  CATALOG_ICON_SIZE,
  INCLUDED_ICONS,
  NEARBY_ICONS,
  UNIT_FEATURE_ICONS,
  type UnitFeature,
} from "@/lib/catalogIcons"
import type { AmenityKey, IncludedKey } from "@/models/common"
import { Tag } from "@/components/Tag"
import {
  RoomCard,
  RoomCardAction,
  RoomCardContent,
  RoomCardFooter,
  RoomCardGroup,
  RoomCardHeader,
  RoomCardList,
  type RoomCardListItem,
  RoomCardMedia,
  RoomCardNote,
  RoomCardStatus,
} from "@/components/RoomCard"
import { ContactCard } from "@/components/ContactCard"
import { Footer } from "@/sections/Footer"
import { cn } from "@/lib/utils"
import { useCatalogStore } from "@/store/catalogStore"
import { isInCart, useCartStore, type PropertyRef } from "@/store/cartStore"
import type { UnitDetail } from "@/store/types"
import {
  isUnitBookable as isBookable,
  selectAvailabilityLabel,
  selectReplicaAvailability,
  selectStartingRate,
  selectUnitStatusLabel,
} from "@/store/selectors"
import {
  basisOf,
  displayRate,
  otherBasis,
  otherRate,
  periodOf,
} from "@/lib/rates"
import type { Photo } from "@/models/Photo"
import { Button } from "@/components/ui/button"
import { PhotoGallery } from "@/components/gallery/PhotoGallery"
import { PhotoViewer } from "@/components/gallery/PhotoViewer"
// import { Separator } from "@/components/ui/separator" // unused — only appears in commented-out markup

// Matches the listings page — the fixed navbar occupies the first 64px.
const NAV_OFFSET = 64

const monoLabel =
  "font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground"

// The same tones `TestimonialCard` (the home page's marquee reviews) cycles
// through, so a review here and a review there read as the same kind of card.
const REVIEW_CARD_COLORS = [
  "bg-blue-50",
  "bg-orange-50",
  "bg-green-50",
  "bg-violet-50",
  "bg-amber-50",
]

const COLORS = [
  "bg-blue-50",
  // "bg-orange-100",
  // "bg-green-100",
  // "bg-violet-100",
  // "bg-amber-50",
]

/** A color for this review, picked by a number derived from its id and
 *  wrapped into the list by `%`. Keyed off the id rather than `Math.random`
 *  so it stays the same color across re-renders — React requires render to
 *  be a pure function of its inputs, which a literal random call is not. */
const reviewCardColor = (id: string) => {
  let n = 0
  for (let i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) | 0
  return REVIEW_CARD_COLORS[Math.abs(n) % REVIEW_CARD_COLORS.length]
}

/** Icons for the whole-home facts list — keyed by the label above, since
 *  these six are assembled ad hoc for this one card rather than drawn from
 *  an enum with a map of its own. */
const WHOLE_FACT_ICONS: Record<string, LucideIcon> = {
  Sleeps: Users,
  Bedrooms: BedDoubleIcon,
  Bathrooms: Bath,
  "Carpet area": DiamondIcon,
  Deposit: ReceiptText,
  "Minimum stay": CalendarIcon,
}

// Read straight off `PropertyDetail` for now — no selector layer. These are the
// few formatting bits the page cannot do without, kept local so there is one
// obvious place to lift them from when selectors come back.
const formatINR = (value: number) => `₹ ${value.toLocaleString("en-IN")}`

/** "fully_furnished" → "Fully furnished". */
const humanise = (key: string) =>
  key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`

/** A label/value pair the page renders only when the value is present. */
type Fact = { label: string; value: string | undefined }
const present = (facts: Fact[]) =>
  facts.filter((f): f is Required<Fact> => Boolean(f.value))

/** A titled block that renders nothing when it has nothing to say. */
const AmenityGrid = ({ amenities }: { amenities: readonly AmenityKey[] }) => (
  <div className="flex flex-wrap gap-6">
    {amenities.map((amenity) => {
      const Icon = AMENITY_ICONS[amenity]
      return (
        <div
          key={amenity}
          className={`flex items-center gap-2.5 border border-neutral-500 rounded-full px-4 py-3.5 text-sm uppercase ${COLORS[Math.abs(amenity.length) % COLORS.length]}`}
        >
          <Icon size={CATALOG_ICON_SIZE} aria-hidden className="shrink-0" />
          {humanise(amenity)}
        </div>
      )
    })}
  </div>
)

/** Included and excluded, side by side — the exclusions carry a note. */
const PriceGrid = ({
  included,  
}: {
  included: readonly IncludedKey[]
  notIncluded?: readonly { item: string; note: string }[]
}) => (
  <div className="flex flex-wrap gap-6">
    {included.map((key) => {
      const Icon = INCLUDED_ICONS[key]
      return (
        <div
          key={key}
          className="flex items-center gap-2.5 px-6 py-3 border border-neutral-500 uppercase rounded-full bg-green-50"
        >
          <Icon size={CATALOG_ICON_SIZE} aria-hidden className="shrink-0" />
          {humanise(key)}
        </div>
      )
    })}
    {/* `item` is free text, not an enum, so there is nothing to map it to. */}
    {/* {notIncluded.map((entry) => (
      <div
        key={entry.item}
        className="flex items-center gap-2.5 px-6 font-mono text-black/65 border border-neutral-500 rounded-full bg-red-50"
      >
        <XIcon
          size={CATALOG_ICON_SIZE}
          aria-hidden
          className="mt-0.5 shrink-0"
        />
        <span>
          <span className="tracking-[0.08em] uppercase">{entry.item}</span>
          {entry.note && (
            <span className="mt-1 block normal-case">{entry.note}</span>
          )}
        </span>
      </div>
    ))} */}
  </div>
)

const FactGrid = ({ facts }: { facts: Required<Fact>[] }) => (
  <div className="grid grid-cols-1 border-t-2 border-l-2 border-black sm:grid-cols-2">
    {facts.map((fact) => (
      <div
        key={fact.label}
        className="border-r-2 border-b-2 border-black px-4 py-3.5"
      >
        <p className={monoLabel}>{fact.label}</p>
        <p className="mt-1 font-mono text-[13px]">{fact.value}</p>
      </div>
    ))}
  </div>
)

/**
 * The reference detail, folded away.
 *
 * Housekeeping, nearby, rules and terms are what someone checks once they are
 * already interested, not what decides them. Stacked inline they pushed the
 * rooms table — the one thing on this page that takes a decision — below three
 * screens of near-identical grids, and the reader had to scroll past all four
 * whether or not any of them mattered.
 *
 * Tabs rather than accordions because these are alternatives, not a sequence:
 * nobody reads the deposit terms and the walk to the metro in the same breath.
 * Vertical, so the labels read as a list of questions you can scan and answer
 * one at a time.
 */
type Panel = {
  id: string
  label: string
  /** Shown beside the label, so the size of a section is visible before opening it. */
  count: number
  /** One line of orientation, in the product's voice. */
  blurb: string
  content: React.ReactNode
}

const MoreDetails = ({ name, panels }: { name: string; panels: Panel[] }) => {
  const [active, setActive] = useState(panels[0].id)

  return (
    <Tabs.Root
      value={active}
      onValueChange={setActive}
      orientation="vertical"
      className="grid md:min-h-56 md:grid-cols-[minmax(0,16rem)_1fr]"
    >
      <Tabs.List
        aria-label={`More details about ${name}`}
        className="flex h-fit flex-col border-2 rounded-4xl overflow-hidden border-black bg-amber-50 md:border-r-2 shadow-[8px_10px_0_#000]"
      >
        {panels.map((panel) => (
          <Tabs.Trigger
            key={panel.id}
            value={panel.id}
            className={cn(
              "group border-b-2 border-black/15 px-5 py-4.5 text-left last:border-b-0",
              "text-xs data-[state=active]:font-semibold",
              "transition-colors hover:bg-amber-200",
              "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-black",
              "data-[state=active]:bg-amber-400"
            )}
          >
            <span className="flex items-baseline justify-between gap-3">
              {panel.label}
              <span className="text-[10px] text-black/60 tabular-nums group-data-[state=active]:text-black/75">
                {panel.count}
              </span>
            </span>
          </Tabs.Trigger>
        ))}
      </Tabs.List>

      {panels.map((panel) => (
        <Tabs.Content
          key={panel.id}
          value={panel.id}
          className="focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-black pl-8"
        >
          <p className="mb-5 font-mono text-[11px] leading-loose tracking-[0.16em] text-muted-foreground uppercase">
            {panel.blurb}
          </p>
          {panel.content}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  )
}

/** Which of a home's two offers is on screen. */
type UnitMode = "rooms" | "whole"

/** How many tiles the photo block always shows. */
const QUAD = 4

/** The two offers, in the order they are priced: cheapest entry first. */
const UNIT_TABS = [
  ["rooms", "Rooms"],
  ["whole", "Entire home"],
] as const satisfies readonly (readonly [UnitMode, string])[]

/**
 * Exactly four tiles, always.
 *
 * A room with two photos renders two photos and two placeholders rather than a
 * two-tile grid. Two reasons, and the second is the real one: the block keeps
 * its shape as you click from room to room, so nothing below it jumps; and a
 * half-empty grid reads as a gallery we know is thin, where a neatly-filled
 * two-tile grid would read as the whole of what there is to see.
 */
/** One tile. A missing photo keeps the slot rather than collapsing it. */
const PhotoTile = ({
  photo,
  ratio,
  label = true,
  onOpen,
}: {
  photo: Photo | undefined
  ratio: string
  /** Off when the whole grid is empty and says so once, over the top. */
  label?: boolean
  onOpen?: () => void
}) => (
  <div className={cn("relative overflow-hidden bg-[#f0f0f0]", ratio)}>
    {photo ? (
      <button
        type="button"
        onClick={onOpen}
        disabled={!onOpen}
        className="block h-full w-full cursor-zoom-in"
      >
        <img
          src={photo.url}
          alt={photo.alt}
          className="h-full w-full object-cover"
        />
      </button>
    ) : !label ? null : (
      <div className="flex h-full w-full items-center justify-center px-3 text-center">
        <span className="font-mono text-[10px] tracking-[0.18em] text-foreground/60 uppercase">
          Photo coming soon
        </span>
      </div>
    )}
  </div>
)

/**
 * A cover and three beneath it — the shape the main gallery already uses.
 *
 * Still exactly four slots, and a room with one photo still renders four, so
 * the block keeps its height as you read down the page. Four equal tiles gave
 * every photo the same weight, which is wrong: the first one is the one that
 * decides whether anybody reads the rest.
 *
 * The 2px gaps over a black ground draw the dividing lines, so the tiles sit
 * flush inside whatever frames them instead of floating in padding.
 */
const PhotoQuad = ({
  photos,
  caption,
  onOpen,
}: {
  photos: Photo[]
  caption?: string
  /** A tile was clicked; `index` is its position in `photos`. */
  onOpen?: (index: number) => void
}) => {
  const [cover, ...rest] = Array.from(
    { length: QUAD },
    (_, index) => photos[index]
  )
  // No photos at all: the same grid, empty, saying it once rather than four
  // times — the block keeps its height either way.
  const none = photos.length === 0

  return (
    <div role="group" aria-label={caption}>
      <div className="relative grid gap-0.5 overflow-hidden rounded-2xl">
        {none && (
          <span className="absolute inset-0 z-10 flex items-center justify-center font-mono text-[11px] tracking-[0.18em] text-foreground/60 uppercase">
            Photos coming soon
          </span>
        )}
        <PhotoTile
          photo={cover}
          ratio="aspect-[16/8]"
          label={!none}
          onOpen={onOpen && (() => onOpen(0))}
        />

        <div className="grid grid-cols-3 gap-0.5">
          {rest.map((photo, index) => (
            <PhotoTile
              key={photo?.id ?? `blank-${index}`}
              photo={photo}
              ratio="aspect-[4/3]"
              label={!none}
              onOpen={onOpen && (() => onOpen(index + 1))}
            />
          ))}
        </div>
      </div>
      {caption && <p className={cn(monoLabel, "mt-3.5")}>{caption}</p>}
    </div>
  )
}

/**
 * One room, whole.
 *
 * Every room gets its own card rather than a row in a table, because a room is
 * something you look at before you price it — and a table row has nowhere to
 * put a photograph. Photos left, what it is in the middle, what it costs and
 * the way to take it on the right, which is the order the decision is made in.
 *
 * Selection still exists: the enquiry form at the foot of the page names the
 * room being asked about, and it has to learn it from somewhere.
 */
/** A room's features as the generic `RoomCard.List` items it renders. */
const roomAmenities = (room: UnitDetail): RoomCardListItem[] =>
  (
    [
      room.bedType
        ? { key: "bed" as const, label: `${humanise(room.bedType)} bed` }
        : undefined,
      room.bathroom === "ensuite"
        ? { key: "ensuite" as const, label: "Ensuite bathroom" }
        : room.bathroom === "shared"
          ? { key: "sharedBath" as const, label: "Shared bathroom" }
          : undefined,
      { key: "sleeps" as const, label: plural(room.maxOccupancy, "guest") },
      room.hasDesk ? { key: "desk" as const, label: "Work desk" } : undefined,
      room.hasAc
        ? { key: "airConditioning" as const, label: "Air conditioning" }
        : undefined,
      room.hasBalcony
        ? { key: "balcony" as const, label: "Balcony" }
        : undefined,
    ] satisfies (
      | { key: UnitFeature; label: string }
      | undefined
    )[]
  )
    .filter((entry): entry is { key: UnitFeature; label: string } =>
      Boolean(entry)
    )
    .map((feature) => ({
      key: feature.key,
      label: feature.label,
      icon: UNIT_FEATURE_ICONS[feature.key],
    }))

const roomArea = (room: UnitDetail) =>
  [room.areaSqft ? `${room.areaSqft} sq ft` : undefined, room.note || undefined]
    .filter(Boolean)
    .join(" · ")

/** Shared shell for the loading, error and not-found states. */
const Notice = ({
  eyebrow,
  title,
  body,
  children,
}: {
  eyebrow: string
  title: string
  body: string
  children?: React.ReactNode
}) => (
  <div
    className="flex min-h-dvh flex-col bg-background"
    style={{ paddingTop: NAV_OFFSET }}
  >
    <div className="flex flex-1 items-center justify-center px-8 py-24">
      <div className="flex max-w-140 flex-col items-center gap-4 border-2 border-black bg-white p-14 text-center shadow-[8px_10px_0_#000]">
        <p className="cedarville-cursive-regular text-3xl text-black/70">
          {eyebrow}
        </p>
        <h1 className="bricolage-grotesque-500 text-4xl leading-none tracking-tight">
          {title}
        </h1>
        <p className="text-base text-balance text-black/70">{body}</p>
        {children}
      </div>
    </div>
    <Footer />
  </div>
)

const allHomesLink = (
  <Link
    to="/listings"
    className="mt-2 inline-flex items-center gap-2.5 border-2 border-black bg-amber-400 px-7 py-4 font-mono text-[13px] font-semibold tracking-[0.14em] uppercase shadow-[6px_6px_0_#000] transition-all hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[3px_3px_0_#000]"
  >
    See every home <ArrowRightIcon size={16} />
  </Link>
)

const Property = () => {
  const { slug } = useParams()

  const loadProperty = useCatalogStore((state) => state.loadProperty)
  const status = useCatalogStore((state) => state.status)
  const error = useCatalogStore((state) => state.error)
  const notFound = useCatalogStore((state) =>
    slug ? state.notFound.includes(slug) : false
  )

  // Two subscriptions rather than one derived object: each returns a stable
  // reference, so zustand's Object.is comparison does not re-render every tick.
  const id = useCatalogStore((state) =>
    slug ? state.slugIndex[slug] : undefined
  )
  const detail = useCatalogStore((state) =>
    id ? state.properties[id] : undefined
  )
  // What is "selected" now lives in the cart, which outlives this page. There
  // is no longer a page-local idea of a chosen room to disagree with it.
  const cartItems = useCartStore((state) => state.items)
  const toggleUnit = useCartStore((state) => state.toggle)
  const syncCart = useCartStore((state) => state.syncFromProperty)

  // The store dedupes, skips what it already has, and remembers a bad slug, so
  // this can fire on every mount without coordinating with the listings page.
  useEffect(() => {
    if (slug) void loadProperty(slug)
  }, [slug, loadProperty])

  // The cart stores a snapshot of each unit so it can draw itself anywhere.
  // While the real home is on screen, refresh that snapshot — a rate that moved
  // in the sheet must not go out over WhatsApp at yesterday's number.
  useEffect(() => {
    if (!detail) return

    const home = detail.property
    syncCart(
      {
        id: home.id,
        slug: home.slug,
        name: home.name,
        area: `${home.neighbourhood}, ${home.city}`,
        heroUrl: detail.photos[0]?.url,
        heroAlt: detail.photos[0]?.alt,
      },
      detail.units
    )
  }, [detail, syncCart])

  // Which of the two offers is on screen, and which room within the first.
  //
  // Two pieces of state rather than one signed index. Encoding "the whole home"
  // as -1 in the room list is what forced the whole home to BE a row in that
  // list: two different things to buy, listed as one kind of thing, with the
  // expensive one always sitting on top of the cheap ones. The tab separates
  // them, so the state has to separate first.
  const [mode, setMode] = useState<UnitMode>("rooms")
  const [photo, setPhoto] = useState(0)
  // The full-screen viewer pages through whichever list it was opened from:
  // the whole home's photos, or one room's.
  const [viewer, setViewer] = useState<{ photos: Photo[]; index: number | null }>(
    { photos: [], index: null }
  )
  const [galleryOpen, setGalleryOpen] = useState(false)
  const openViewer = (list: Photo[], index: number) =>
    setViewer({ photos: list, index })

  if (notFound) {
    return (
      <Notice
        eyebrow="not on the board"
        title="We can't find that home"
        body="It may have been taken off the board, or the link is off by a character."
      >
        {allHomesLink}
      </Notice>
    )
  }

  if (status === "error" && !detail) {
    return (
      <Notice
        eyebrow="something broke"
        title="We couldn't load this home"
        body={error ?? "Please try again in a moment."}
      >
        {allHomesLink}
      </Notice>
    )
  }

  if (!detail) {
    return (
      <Notice
        eyebrow="one moment"
        title="Fetching the board"
        body="Pulling the latest availability for this home."
      />
    )
  }

  const { property, photos, units, amenities, reviews } = detail
  const { nearby, housekeeping, notIncluded, includedInPrice } = detail

  const rooms = units.filter((unit) => unit.kind === "room")
  // Absent when the home does not allow whole-home booking — the service
  // leaves the unit out rather than this page hiding it.
  const whole = units.find((unit) => unit.kind === "entire")
  const offersWhole = property.allowsEntireBooking

  // A home with only one kind of thing to offer has no choice to make, so the
  // tab it would land on must be the one that exists. Derived rather than
  // corrected in an effect, which would render the empty tab for a frame first.
  const unitMode: UnitMode =
    rooms.length === 0 ? "whole" : !offersWhole ? "rooms" : mode

  const availability = selectAvailabilityLabel(detail)
  const starting = selectStartingRate(detail)

  const area = `${property.neighbourhood}`

  // What the cart needs to remember about this home. The slug is what the
  // router addresses, and after a reload the cart is the only thing that knows
  // which home a stray room came from.
  const propertyRef: PropertyRef = {
    id: property.id,
    slug: property.slug,
    name: property.name,
    area,
    heroUrl: photos[0]?.url,
    heroAlt: photos[0]?.alt,
  }

  const inCart = (unitId: string) => isInCart(cartItems, unitId)
  const beds =
    property.propertyType === "studio" ? "Studio" : `${property.bedrooms} BHK`
  const size = `${property.carpetAreaSqft.toLocaleString("en-IN")} sq ft`

  // Every value below comes from a column. Enum values render through
  // `humanise` rather than a label map, so adding a member to an enum in
  // models/common.ts displays correctly without touching this file.
  const essentials = present([
    {
      label: "Wi-Fi",
      value: `${property.wifiDownMbps} Mbps${property.wifiWired ? " · wired" : ""}${property.wifiProvider ? ` · ${property.wifiProvider}` : ""
        }`,
    },
    { label: "Power backup", value: humanise(property.powerBackup) },
    { label: "Air conditioning", value: humanise(property.acRooms) },
    { label: "Kitchen", value: humanise(property.kitchenType) },
    { label: "Laundry", value: humanise(property.laundry) },
    {
      label: "Water",
      value: `${humanise(property.waterSource)} · ${humanise(
        property.waterHotWater
      )} · ${humanise(property.waterDrinking)} drinking`,
    },
    {
      label: "Parking",
      value:
        property.parkingCar + property.parkingTwoWheeler > 0
          ? [
            property.parkingCar > 0
              ? plural(property.parkingCar, "car")
              : undefined,
            property.parkingTwoWheeler > 0
              ? plural(property.parkingTwoWheeler, "two-wheeler")
              : undefined,
            property.parkingCovered ? "covered" : undefined,
          ]
            .filter(Boolean)
            .join(" · ")
          : undefined,
    },
    { label: "Sleeps", value: plural(property.maxOccupancy, "guest") },
    {
      label: "Desks",
      value:
        property.deskCount > 0
          ? `${plural(property.deskCount, "desk")}${property.taskChairCount > 0
            ? ` · ${plural(property.taskChairCount, "task chair")}`
            : ""
          }`
          : undefined,
    },
    {
      label: "Floor",
      value:
        property.floor === undefined
          ? undefined
          : `${property.floor === 0 ? "Ground" : property.floor}${property.totalFloors ? ` of ${property.totalFloors}` : ""
          }${property.hasLift ? " · lift" : " · no lift"}`,
    },
    {
      label: "Balconies",
      value: property.balconies > 0 ? String(property.balconies) : undefined,
    },
  ])

  const rules = present([
    { label: "Suited to", value: humanise(property.tenantFit) },
    { label: "Smoking", value: humanise(property.smoking) },
    { label: "Alcohol", value: humanise(property.alcohol) },
    { label: "Pets", value: humanise(property.pets) },
    { label: "Overnight guests", value: humanise(property.overnightGuests) },
    { label: "Parties", value: humanise(property.partyPolicy) },
    { label: "Sharing with", value: property.sharedWith },
  ])

  const terms = present([
    { label: "Minimum stay", value: plural(property.minStayNights, "night") },
    {
      label: "Deposit",
      value: whole && whole.deposit > 0 ? formatINR(whole.deposit) : undefined,
    },
    {
      label: "Notice period",
      value:
        property.noticePeriodDays > 0
          ? plural(property.noticePeriodDays, "day")
          : undefined,
    },
    {
      label: "Lock-in",
      value:
        property.lockInMonths > 0
          ? plural(property.lockInMonths, "month")
          : undefined,
    },
    { label: "Agreement", value: humanise(property.agreementType) },
    { label: "KYC", value: property.kycRequired ? "Required" : "Not required" },
    {
      label: "GST invoice",
      value: property.gstInvoice ? "Available" : undefined,
    },
    { label: "Linen change", value: humanise(property.linenChange) },
  ])

  // Built here rather than inside the component so an empty group simply is not
  // offered — a tab that opens onto nothing is worse than a missing tab.
  const panels: Panel[] = [
    (includedInPrice.length > 0 || notIncluded.length > 0) && {
      id: "price",
      label: "What's in the price",
      count: includedInPrice.length + notIncluded.length,
      blurb: "What the rent covers, and what it doesn't.",
      content: (
        <PriceGrid included={includedInPrice} notIncluded={notIncluded} />
      ),
    },
    essentials.length > 0 && {
      id: "essentials",
      label: "The essentials",
      count: essentials.length,
      blurb: "Wi-Fi, power, water, kitchen — what a month here runs on.",
      content: <FactGrid facts={essentials} />,
    },
    amenities.length > 0 && {
      id: "amenities",
      label: "Amenities",
      count: amenities.length,
      blurb: "Everything the home comes with.",
      content: <AmenityGrid amenities={amenities} />,
    },
    housekeeping.length > 0 && {
      id: "housekeeping",
      label: "Housekeeping",
      count: housekeeping.length,
      blurb: "What gets cleaned, and how often.",
      content: (
        <FactGrid
          facts={housekeeping.map((task) => ({
            label: humanise(task.cover),
            value: humanise(task.frequency),
          }))}
        />
      ),
    },
    nearby.length > 0 && {
      id: "nearby",
      label: "Nearby",
      count: nearby.length,
      blurb: "How long it takes to reach the places you'll actually go.",
      content: (
        <div className="border-t-2 border-l-2 border-black">
          {nearby.map((place) => {
            const Icon = NEARBY_ICONS[place.kind]
            return (
              <div
                key={`${place.kind}-${place.name}`}
                className="flex items-center justify-between gap-4 border-r-2 border-b-2 border-black px-4 py-3.5"
              >
                <span className="flex items-center gap-2.5 font-mono text-[13px]">
                  <Icon
                    size={CATALOG_ICON_SIZE}
                    aria-hidden
                    className="shrink-0"
                  />
                  {place.name}
                  <span className={monoLabel}>{humanise(place.kind)}</span>
                </span>
                <span className="font-mono text-[13px] font-bold whitespace-nowrap">
                  {plural(place.minutes, "min")} {place.mode}
                </span>
              </div>
            )
          })}
        </div>
      ),
    },
    rules.length > 0 && {
      id: "rules",
      label: "House rules",
      count: rules.length,
      blurb: "What's allowed, so nothing is a surprise on arrival.",
      content: <FactGrid facts={rules} />,
    },
    terms.length > 0 && {
      id: "terms",
      label: "Stay terms",
      count: terms.length,
      blurb: "Deposit, notice and paperwork.",
      content: <FactGrid facts={terms} />,
    },
  ].filter(Boolean) as Panel[]

  // Shown beside the whole-home price. Deliberately the few things that differ
  // from taking a single room — everything else about the home is above.
  const wholeFacts = present([
    { label: "Sleeps", value: plural(property.maxOccupancy, "guest") },
    {
      label: "Bedrooms",
      value: property.bedrooms > 0 ? String(property.bedrooms) : undefined,
    },
    {
      label: "Bathrooms",
      value: property.bathrooms > 0 ? String(property.bathrooms) : undefined,
    },
    { label: "Carpet area", value: size },
    {
      label: "Deposit",
      value: whole && whole.deposit > 0 ? formatINR(whole.deposit) : undefined,
    },
    { label: "Minimum stay", value: plural(property.minStayNights, "night") },
  ])

  // const nightly = whole?.nightlyRate ?? 0 // unused — only read from the "Per night" block above, which is commented out

  // Guarded so an empty gallery cannot produce `n % 0` → NaN.
  const photoCount = photos.length
  const activePhoto = photoCount > 0 ? photo % photoCount : 0
  const currentPhoto = photos[activePhoto]
  // The gallery is the first four photos — `photos` is already hero-first —
  // shown as one large and three beneath. Clicking a thumbnail swaps it into
  // the large slot, so the three beneath are always "the other three". The
  // rest of a home's photos belong to its rooms, further down the page.
  const galleryIndices = photos.slice(0, QUAD).map((_, index) => index)
  const thumbnails = Array.from(
    { length: QUAD - 1 },
    (_, slot) => galleryIndices.filter((index) => index !== activePhoto)[slot]
  )

  return (
    <div className="bg-background relative" style={{ paddingTop: 0 }}>
      <PhotoGallery
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        title={property.name}
        photos={photos}
        units={units}
        onSelect={openViewer}
      />
      <PhotoViewer
        photos={viewer.photos}
        index={viewer.index}
        onIndexChange={(index) => setViewer((v) => ({ ...v, index }))}
      />
      {/* <div className="flex flex-wrap items-center justify-between gap-4 px-8 py-5">
        <Link
        to="/listings"
        className="inline-flex items-center gap-2 border-b border-b-transparent font-mono text-[11px] font-semibold tracking-[0.16em] uppercase transition-colors hover:border-b-black"
        >
        <ArrowLeftIcon size={14} /> All properties
        </Link>
        <span className="font-mono text-[11px] tracking-[0.16em] text-muted-foreground uppercase">
        {area}
        </span>
        </div> */}

      <div className="grid relative items-start border-t-2 border-t-black lg:grid-cols-[3fr_2fr]">
        {/* ── details ── */}
        <div className="absolute inset-0 w-full h-full opacity-5" style={{
          backgroundImage: "url('/pattern.jpg')",
          backgroundSize: "300px 300px"
        }}></div>
        {/* ── gallery, held in place while the details scroll ── */}
        <div
          className="flex flex-col gap-3 lg:sticky"
          style={{ top: 0, height: `calc(100dvh)` }}
        >
          {currentPhoto ? (
            <>
              <div className="relative h-[70%] overflow-hidden pb-0">
                <button
                  type="button"
                  onClick={() => openViewer(photos, activePhoto)}
                  className="block h-full w-full cursor-zoom-in"
                >
                  <img
                    src={currentPhoto.url}
                    alt={currentPhoto.alt}
                    className="h-full w-full object-cover"
                  />
                </button>
                <Button
                  variant="secondary"
                  onClick={() => setGalleryOpen(true)}
                  className="absolute right-5 bottom-5 rounded-full"
                >
                  View all {photoCount} photos
                </Button>
                {/* <div className="absolute left-5 top-5 flex gap-2">
                  <span className="px-3 py-1.5 bg-black/55 backdrop-blur-xs text-background border-2 border-background font-mono text-[10px] font-semibold uppercase tracking-[0.18em]">
                    {availability}
                  </span>
                  <span className="px-3 py-1.5 bg-amber-400 border-2 border-black font-mono text-[10px] font-semibold uppercase tracking-[0.18em]">
                    {activePhoto + 1} / {photoCount}
                  </span>
                </div> */}
                {/* {photoCount > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous photo"
                      onClick={() => setPhoto((p) => (p - 1 + photoCount) % photoCount)}
                      className="absolute left-5 top-1/2 -translate-y-1/2 size-13 bg-background border-2 border-black shadow-[4px_4px_0_#000] flex items-center justify-center hover:bg-amber-400 transition-colors"
                    >
                      <ArrowLeftIcon size={18} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      onClick={() => setPhoto((p) => (p + 1) % photoCount)}
                      className="absolute right-5 top-1/2 -translate-y-1/2 size-13 bg-background border-2 border-black shadow-[4px_4px_0_#000] flex items-center justify-center hover:bg-amber-400 transition-colors"
                    >
                      <ArrowRightIcon size={18} />
                    </button>
                  </>
                )} */}
                {/* {currentPhoto.caption && (
                  <p className="absolute right-5 bottom-5 px-3 py-1.5 bg-black/55 backdrop-blur-xs text-background font-mono text-[10px] uppercase tracking-[0.18em]">
                    {currentPhoto.caption}
                  </p>
                )} */}
              </div>
              <div className="flex h-[30%] gap-3">
                {thumbnails.map((index, slot) =>
                  index === undefined ? (
                    // Fewer than four photos: keep the slot, so the row does
                    // not stretch two pictures across the space of three.
                    <div key={`blank-${slot}`} className="h-full flex-1 bg-[#f0f0f0]" />
                  ) : (
                    <div
                      key={photos[index].id}
                      aria-label={`Show photo ${index + 1}`}
                      onClick={() => setPhoto(index)}
                      className={cn(
                        "h-full flex-1 overflow-hidden object-cover transition-opacity"
                      )}
                    >
                      <img
                        src={photos[index].url}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )
                )}
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col gap-0.5">
              <div className="flex h-[70%] items-center justify-center bg-[#f0f0f0]">
                <p className="font-mono text-[11px] tracking-[0.18em] text-foreground/60 uppercase">
                  Photos coming soon
                </p>
              </div>
              <div className="flex h-[30%] gap-0.5">
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="flex-1 bg-[#f0f0f0]" />
                ))}
              </div>
            </div>
          )}
        </div>
        <div className={cn("flex h-full flex-col justify-center gap-8 border-b-2 p-8 pb-18 md:p-11 lg:border-b-0",
        )}
        >
          <div className="flex flex-col items-start gap-3.5 z-10">
            {/* <p className={monoLabel}>
              {beds} · {size} · {property.furnishing === "fully" ? "Fully furnished" : "Semi furnished"}
            </p> */}
            <h1 className="bricolage-grotesque-500 text-5xl leading-[0.92] tracking-tight md:text-6xl">
              {property.name}
            </h1>
          </div>

          {/* `.paper-lift` (index.css) is the peeling-corner-shadow trick —
              two skewed, blurred pseudo-elements behind each tag at
              z-index:-1, hidden under its background except where they poke
              out past the bottom corners. The tag itself never rotates or
              bends; every bit of the "lifted paper" read is that shadow. */}
          {property.hook && (
            <p className="text-left -mt-4 mb-2 leading-relaxed text-muted-foreground text-pretty z-10">
              {property.hook}
            </p>
          )}
          <div className="flex flex-col justify-center z-10 gap-2 mb-2">
            {/* <div className="paper-lift -rotate-12 h-10 w-36 flex justify-center">
              <Tag className="bg-amber-100 absolute w-full h-full z-10 border-border py-4 gap-1 justify-center items-center">
                <MapPinIcon size={16} />
                {area}
              </Tag>
            </div>
            <div className="paper-lift rotate-4 h-10 w-24 flex justify-center">
              <Tag className="bg-[#ffe387] absolute w-full h-full z-10 border-border py-4 gap-1 justify-center items-center">
                <BedDoubleIcon size={16} />
                {beds}
              </Tag>
            </div>
            <div className="paper-lift -rotate-3 -translate-y-1 translate-x-1 h-10 w-36 flex justify-center">
              <Tag className="bg-amber-100 absolute w-full h-full z-10 border-border py-4 gap-1 justify-center items-center">
                <DiamondIcon size={16} />
                {size}
              </Tag>
            </div>
            <div className="paper-lift -rotate-6 -translate-x-1 h-10 w-46 flex justify-center">
              <Tag className="bg-amber-100 absolute w-full h-full z-10 border-border py-4 gap-1 justify-center items-center">
                <DoorOpenIcon size={16} />
                {availability}
              </Tag>
            </div> */}
            <Tag className="border-none font-extralight gap-5 items-center">
              <MapPinIcon size={20} />
              {area}
            </Tag>
            <Tag className="border-none font-extralight gap-5 items-center">
              <BedDoubleIcon size={20} />
              {beds}
            </Tag>
            <Tag className="border-none font-extralight gap-5 items-center">
              <DiamondIcon size={20} />
              {size}
            </Tag>
            <Tag className="border-none font-extralight gap-5 items-center">
              <DoorOpenIcon size={20} />
              {availability}
            </Tag>
          </div>

          {/* {property.founderNote && (
            <p className="cedarville-cursive-regular text-center text-2xl text-black/70">
              {property.founderNote}
            </p>
          )} */}

          {/* <p className="text-[17px] leading-relaxed text-pretty text-center text-black/70">
            {property.body}
          </p> */}

          <div className="flex justify-start gap-6 rounded-4xl">
            {/* <div className="">
              <p
                className={
                  "mb-2 font-mono text-[10px] font-semibold tracking-[0.18em] uppercase"
                }
              >
                Per night
              </p>
              <p className="font-mono text-3xl font-bold">
                {formatINR(nightly)}
              </p>
            </div>
            <Separator orientation="vertical" /> */}
            {/* The lowest rate on display of any unit, whole home included —
                not the whole home's alone, which a home let only by the room
                does not have. Monthly unless the home is shown only by the
                night (selectCheapestUnit). */}
            {starting ? (
              <div className="text-left mb-2 z-10">
                <p className="text-sm text-muted-foreground">
                  Starting from
                </p>
                <div className="flex items-baseline justify-start gap-2">
                  <p className="font-mono text-4xl font-bold">
                    {formatINR(starting.amount)}
                  </p>
                  <span className="text-sm font-normal text-muted-foreground">
                    / per {periodOf(starting.basis)}
                  </span>
                </div>
              </div>
            ) : (
              <p className="mb-2 z-10 text-sm text-muted-foreground">
                Price coming soon
              </p>
            )}
          </div>

          {/* {amenities.length > 0 && (
            <Block title="Amenities">
              <AmenityGrid amenities={amenities} />
            </Block>
          )} */}

          {/* {highlights.length > 0 && (
            <div className="grid grid-cols-3 border-2 border-black">
              {highlights.map((fact, i) => (
                <div
                  key={fact.label}
                  className={cn(
                    "flex flex-col gap-2 p-4",
                    i < highlights.length - 1 && "border-r border-black/25"
                  )}
                >
                  <span className="bricolage-grotesque-500 text-3xl leading-none">
                    {fact.value}
                  </span>
                  <span className={monoLabel}>{fact.label}</span>
                </div>
              ))}
            </div>
          )} */}

          <div className="flex flex-col gap-4 items-start z-10">
            <a
              href="#enquire"
              className="inline-flex rounded-full w-1/2 items-center border-2 border-black px-7 py-4.5 font-mono text-[13px] font-semibold tracking-[0.14em] uppercase transition-all active:translate-x-0.5 active:translate-y-0.5 active:shadow-none shadow-[3px_3px_0_#000] justify-between bg-blue-400"
            >
              Book a viewing
              <span className="text-lg leading-none"><CalendarIcon /></span>
            </a>
            {/* <a
              href="#enquire"
              className="inline-flex rounded-full flex-1 items-center gap-2.5 border-2 border-black bg-amber-400 px-7 py-4.5 font-mono text-[13px] font-semibold tracking-[0.14em] uppercase transition-all hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-0 active:translate-y-0 hover:shadow-[5px_5px_0_#000] active:shadow-none shadow-[3px_3px_0_#000] justify-between"
            >
              Enquire{" "}
              <span className="text-lg leading-none"><ArrowRightIcon /></span>
            </a> */}
          </div>
        </div>

      </div>

      {/* ── rooms and the whole home, as two separate offers ── */}
      <section className="border-t-2 border-black px-8 py-18">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="cedarville-cursive-regular mb-1 text-2xl text-black/70">
              room by room
            </p>
            <h2 className="bricolage-grotesque-500 text-4xl leading-none tracking-tight md:text-5xl">
              {rooms.length === 0
                ? "Take the whole home"
                : offersWhole
                  ? "Take one room, or take the whole home"
                  : "Take a room"}
            </h2>
          </div>
          <p className="max-w-70 font-mono text-[11px] leading-loose tracking-[0.16em] text-muted-foreground uppercase">
            {unitMode === "rooms"
              ? "Pick a room to see it and price your stay"
              : "The whole place, priced directly"}
            {property.kitchenType !== "none" &&
              rooms.length > 0 &&
              ` · rooms share the ${humanise(property.kitchenType).toLowerCase()} kitchen`}
          </p>
        </div>

        <Tabs.Root
          value={unitMode}
          onValueChange={(next) => setMode(next as UnitMode)}
          className="flex flex-col gap-8"
        >
          {rooms.length > 0 && offersWhole && (
            <Tabs.List
              aria-label="What to book"
              className="inline-flex w-fit border-2 border-black bg-white shadow-[4px_4px_0_#000] rounded-full overflow-hidden"
            >
              {UNIT_TABS.map(([value, label]) => (
                <Tabs.Trigger
                  key={value}
                  value={value}
                  className={cn(
                    "border-r-2 border-black px-6 py-3.5 font-mono text-[11px] font-semibold tracking-[0.16em] uppercase last:border-r-0",
                    "transition-colors hover:bg-amber-200",
                    "focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-black",
                    "data-[state=active]:bg-amber-400"
                  )}
                >
                  {value === "rooms" ? `${label} · ${rooms.length}` : label}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
          )}

          <Tabs.Content
            value="rooms"
            className="flex flex-col gap-7 focus-visible:outline-none"
          >
            {rooms.map((room) => {
              const bookable = isBookable(room)
              return (
                <RoomCard key={room.id} bookable={bookable}>
                  <RoomCardMedia>
                    <PhotoQuad
                      photos={room.photos}
                      onOpen={(index) => openViewer(room.photos, index)}
                    />
                  </RoomCardMedia>
                  <RoomCardContent>
                    <RoomCardHeader
                      title={room.name}
                      area={roomArea(room) || undefined}
                      price={formatINR(displayRate(room))}
                      priceUnit={`per ${periodOf(basisOf(room))}`}
                    />
                    <RoomCardList
                      items={roomAmenities(room)}
                      availability={selectReplicaAvailability(room)}
                    />
                    <RoomCardFooter>
                      <RoomCardGroup>
                        <RoomCardStatus
                          label={selectUnitStatusLabel(room)}
                          available={bookable}
                        />
                        {room.deposit > 0 && (
                          <RoomCardNote>
                            {formatINR(room.deposit)} deposit
                          </RoomCardNote>
                        )}
                      </RoomCardGroup>
                      <RoomCardGroup className="flex-nowrap gap-2.5">
                        <RoomCardAction
                          state={
                            !bookable
                              ? "unavailable"
                              : inCart(room.id)
                                ? "active"
                                : "idle"
                          }
                          onClick={() => toggleUnit(room, propertyRef)}
                        />
                      </RoomCardGroup>
                    </RoomCardFooter>
                  </RoomCardContent>
                </RoomCard>
              )
            })}
          </Tabs.Content>

          <Tabs.Content value="whole" className="focus-visible:outline-none">
            <RoomCard bookable={Boolean(whole && isBookable(whole))}>
              <RoomCardMedia>
                <PhotoQuad
                  photos={photos}
                  onOpen={(index) => openViewer(photos, index)}
                />
              </RoomCardMedia>
              <RoomCardContent>
                <RoomCardHeader
                  title={`Entire property — ${property.name}`}
                  area={`${beds} · ${size} · ${plural(property.maxOccupancy, "guest")}`}
                  price={formatINR(whole ? displayRate(whole) : 0)}
                  priceUnit={`per ${periodOf(whole ? basisOf(whole) : "monthly")}`}
                />
                <RoomCardList
                  items={wholeFacts.map((fact) => ({
                    key: fact.label,
                    label: `${fact.label}: ${fact.value}`,
                    icon: WHOLE_FACT_ICONS[fact.label],
                  }))}
                />
                <RoomCardFooter>
                  <RoomCardGroup>
                    <RoomCardStatus
                      label={whole ? humanise(whole.status) : "—"}
                      available={Boolean(whole && isBookable(whole))}
                    />
                    {/* The other rate, as an aside, when there is one. */}
                    {whole && otherRate(whole) > 0 && (
                      <RoomCardNote>
                        {formatINR(otherRate(whole))} /{" "}
                        {periodOf(otherBasis(basisOf(whole)))}
                      </RoomCardNote>
                    )}
                  </RoomCardGroup>
                  <RoomCardGroup className="flex-nowrap gap-2.5">
                    <RoomCardAction
                      state={
                        !whole || !isBookable(whole)
                          ? "unavailable"
                          : inCart(whole.id)
                            ? "active"
                            : "idle"
                      }
                      onClick={() => whole && toggleUnit(whole, propertyRef)}
                      idleLabel="Add the whole home"
                    />
                  </RoomCardGroup>
                </RoomCardFooter>
              </RoomCardContent>
            </RoomCard>
          </Tabs.Content>
        </Tabs.Root>
      </section>

      {/* ── the reference detail, one group at a time ── */}
      {panels.length > 0 && (
        <section className="px-8 pb-18">
          <div className="mb-9">
            <p className="cedarville-cursive-regular mb-1 text-2xl text-black/70">
              the fine print
            </p>
            <h2 className="bricolage-grotesque-500 max-w-220 text-4xl leading-none tracking-tight text-balance md:text-5xl">
              More details about {property.name}
            </h2>
          </div>

          <MoreDetails key={property.id} name={property.name} panels={panels} />
        </section>
      )}

      {/* ── reviews, rendered only when there are real ones ── */}
      {reviews.length > 0 && (
        <section className="px-8 pb-18">
          <div className="mb-9 flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="cedarville-cursive-regular mb-1 text-2xl text-black/70">
                from people who stayed
              </p>
              <h2 className="bricolage-grotesque-500 text-4xl leading-none tracking-tight md:text-5xl">
                {plural(reviews.length, "review")}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-2 xl:grid-cols-3">
            {reviews.map((review) => (
              <article
                key={review.id}
                className={cn(
                  "flex flex-col rounded-4xl gap-3.5 border-2 border-black p-6 shadow-[6px_6px_0_#000]",
                  reviewCardColor(review.id)
                )}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-sm font-bold">
                    {"★".repeat(review.rating)}
                    <span className="text-black/30">
                      {"★".repeat(5 - review.rating)}
                    </span>
                  </span>
                  {review.verified && (
                    <span className="border-2 border-black bg-green-100 px-2 py-1 font-mono text-[9px] font-semibold tracking-[0.16em] uppercase">
                      Verified stay
                    </span>
                  )}
                </div>

                <p className="text-[15px] leading-relaxed text-pretty text-black/80">
                  {review.text}
                </p>

                <p className={cn(monoLabel, "mt-auto")}>
                  {[
                    review.authorFirstName,
                    review.authorCity,
                    review.stayMonth,
                    review.stayDurationNights
                      ? plural(review.stayDurationNights, "night")
                      : undefined,
                    humanise(review.source),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* ── a general enquiry, not about this home ──────────────────────
          Anything about a specific room now goes through the cart, which knows
          exactly which room and at what rate. What is left for a form is the
          enquiry the catalog cannot answer: a home we have not listed, dates
          that do not fit, a city we are not in yet. Making this generic is what
          stops the two paths quietly competing. */}
      <section id="enquire" className="px-8 pb-18 mt-8 pt-16 border-t">
        <div className="mb-9 flex flex-wrap items-end justify-center gap-6">
          <div>
            <p className="cedarville-cursive-regular mb-1 text-center text-2xl text-black/70">
              Wanna get in touch?
            </p>
            <h2 className="bricolage-grotesque-500 text-4xl leading-none tracking-tight md:text-5xl">
              Contact Us
            </h2>
          </div>
        </div>
        <ContactCard
          eyebrow="something else in mind?"
          title="Tell us what you're looking for"
          body="For a specific room, add it to your enquiry and send it over WhatsApp — it reaches us with the rates attached. This is for everything else: a different area, dates that don't fit, or a home you haven't found here yet."
          submitLabel="Send enquiry"
          messagePlaceholder="Two of us, both work from home — a second desk matters more than a second bedroom."
        />
      </section>

      <section className="flex flex-wrap items-center justify-between gap-8 border-y-2 border-black bg-amber-400 px-8 py-14">
        <h2 className="bricolage-grotesque-500 text-4xl leading-none tracking-tight md:text-5xl">
          Still comparing? Send us your dates.
        </h2>
        <Link
          to="/listings"
          className="border-2 border-black bg-black px-7 py-4.5 font-mono text-[13px] font-semibold tracking-[0.14em] text-amber-300 uppercase shadow-[6px_6px_0_#000] transition-colors hover:bg-white hover:text-black"
        >
          See every home
        </Link>
      </section>

      <Footer />
    </div>
  )
}

export default Property
