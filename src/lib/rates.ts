// ─────────────────────────────────────────────────────────────────────────
// Which rate a unit shows.
//
// Every unit carries both a monthly and a nightly rate. `rateBasis` (a column
// on the units tab) picks the one the site puts on display. Everything that
// prints a unit's price goes through here, so a card, the cart and the
// WhatsApp message can never disagree about which number or which period.
// ─────────────────────────────────────────────────────────────────────────

import type { RateBasis } from "@/models/common"

export type { RateBasis }

type Rated = {
  monthlyRate: number
  nightlyRate: number
  /** Missing on carts saved before the column existed; means monthly. */
  rateBasis?: RateBasis
}

export const basisOf = (unit: Rated): RateBasis => unit.rateBasis ?? "monthly"

/** The rate on display: the monthly or nightly one, per `rateBasis`. */
export const displayRate = (unit: Rated): number =>
  basisOf(unit) === "nightly" ? unit.nightlyRate : unit.monthlyRate

/** The other rate, for a secondary mention. */
export const otherRate = (unit: Rated): number =>
  basisOf(unit) === "nightly" ? unit.monthlyRate : unit.nightlyRate

/** "month" / "night" — the period one rate covers. */
export const periodOf = (basis: RateBasis): "month" | "night" =>
  basis === "nightly" ? "night" : "month"

export const otherBasis = (basis: RateBasis): RateBasis =>
  basis === "nightly" ? "monthly" : "nightly"

/** Rates summed per basis — a monthly room and a nightly one do not add up. */
export type RateTotals = Record<RateBasis, number>

export const totalsOf = (units: Rated[]): RateTotals =>
  units.reduce<RateTotals>(
    (sum, unit) => {
      sum[basisOf(unit)] += displayRate(unit)
      return sum
    },
    { monthly: 0, nightly: 0 }
  )

/**
 * The bases the units use, monthly first: which totals a cart should show.
 * Empty only when there are no units.
 */
export const basesIn = (units: Rated[]): RateBasis[] =>
  (["monthly", "nightly"] as const).filter((basis) =>
    units.some((unit) => basisOf(unit) === basis)
  )
