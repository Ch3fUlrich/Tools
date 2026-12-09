// Elterngeld decision model (BEEG) — is it worth declaring a *higher* profit in
// the assessment year, paying more income tax, in order to receive more
// Elterngeld during parental leave?
//
// Everything here is a pure function of its inputs. No network, no storage:
// financial data never leaves the browser.
//
// Statutory basis
//   § 1 Abs. 8 BEEG   Einkommensgrenze (175,000 € zvE) — entitlement cut-off
//   § 2  BEEG         Höhe des Elterngeldes: 67 %, sliding rate, 300/1,800 €, 2,770 € cap
//   § 2a BEEG         Geschwisterbonus (+10 %, min. 75 €), Mehrlingszuschlag (300 €)
//   § 2b BEEG         Bemessungszeitraum: last completed tax year for self-employed
//   § 2d BEEG         Gewinn from the Einkommensteuerbescheid
//   § 2e BEEG         Abzüge für Steuern (Lohnsteuer-style, Steuerklasse IV)
//   § 2f BEEG         Abzüge für Sozialabgaben: flat 9 % / 10 % / 2 %
//   § 4  BEEG         12 Basiselterngeld months + 2 Partnermonate
//   § 4a BEEG         ElterngeldPlus: half the amount, twice the duration
//   § 32b EStG        Progressionsvorbehalt — Elterngeld is tax-free but raises the rate

import {
  calculateTax,
  getTariff,
  type FilingStatus,
  type TaxBreakdown,
  type TaxYear,
} from './germanTax';

// ─────────────────────────────────────────────────────────────────────────────
// Statutory constants
// ─────────────────────────────────────────────────────────────────────────────

/** § 2f Abs. 1 Nr. 1 BEEG — flat deduction for Kranken-/Pflegeversicherung. */
export const SV_RATE_KV = 0.09;
/** § 2f Abs. 1 Nr. 2 BEEG — flat deduction for Rentenversicherung. */
export const SV_RATE_RV = 0.1;
/** § 2f Abs. 1 Nr. 3 BEEG — flat deduction for Arbeitsförderung. */
export const SV_RATE_AV = 0.02;

/** § 2 Abs. 1 Satz 3 BEEG — the pre-birth Elterngeld-Netto counts at most this much. */
export const BEMESSUNG_CAP = 2_770;
/** § 2 Abs. 4 BEEG. */
export const BASIS_MIN = 300;
/** § 2 Abs. 1 BEEG. */
export const BASIS_MAX = 1_800;
/** § 4a Abs. 2 BEEG. */
export const PLUS_MIN = 150;
/** § 4a Abs. 2 BEEG. */
export const PLUS_MAX = 900;

/** § 2a Abs. 1 BEEG. */
export const SIBLING_BONUS_RATE = 0.1;
/** § 2a Abs. 1 BEEG. */
export const SIBLING_BONUS_MIN = 75;
/** § 2a Abs. 4 BEEG — per additional child of a multiple birth. */
export const MULTIPLE_BIRTH_SUPPLEMENT = 300;

/** § 1 Abs. 8 BEEG — births from 1 April 2025, couples and single parents alike. */
export const INCOME_LIMIT_ZVE = 175_000;

/** § 24i SGB V / § 47 SGB V — Mutterschaftsgeld equals the Krankengeld rate. */
export const MUTTERSCHAFTSGELD_RATE = 0.7;
/** § 24i Abs. 2 SGB V — flat daily Mutterschaftsgeld when jobless with Krankengeld. */
export const MUTTERSCHAFTSGELD_JOBLESS_DAILY = 13;
/** Default health insurance contribution rate as a share of profit (14 %). */
export const DEFAULT_HEALTH_INSURANCE_RATE = 0.14;
/** § 10 Abs. 1 Nr. 3 Satz 1 Buchst. a EStG — 96 % of GKV contributions count as Sonderausgaben. */
export const HEALTH_INSURANCE_SONDERAUSGABEN_RATE = 0.96;
/** § 10 Abs. 1 Nr. 2a/2b & Nr. 3 Buchst. b EStG — 100 % for RV, PV, and Rürup-Rente. */
export const CARE_PENSION_SONDERAUSGABEN_RATE = 1.0;
/** Social-insurance convention: a year counts as 360 days for the Regelentgelt. */
export const SV_DAYS_PER_YEAR = 360;
/** § 3 Abs. 1 MuSchG — protection period before the expected date of birth. */
export const MUTTERSCHUTZ_WEEKS_BEFORE = 6;
/** § 3 Abs. 2 MuSchG — 8 weeks normally, 12 for multiple/premature births. */
export const MUTTERSCHUTZ_WEEKS_AFTER = 8;
/** Average length of a Lebensmonat (365.25 / 12). */
export const DAYS_PER_LEBENSMONAT = 365.25 / 12;

/** § 9a Satz 1 Nr. 1 Buchst. a EStG — only applied when there is employment income. */
export const ARBEITNEHMER_PAUSCHBETRAG = 1_230;
/** § 39b Abs. 2 Satz 5 Nr. 3 Buchst. e EStG — Mindestvorsorgepauschale ceiling. */
export const MINDESTVORSORGE_CAP = 1_900;
/** § 39b Abs. 2 Satz 5 Nr. 3 Buchst. e EStG — 12 % of the assessment base. */
export const MINDESTVORSORGE_RATE = 0.12;
/** Childless surcharge on long-term care insurance (§ 55 Abs. 3 SGB XI). */
export const PV_CHILDLESS_SURCHARGE = 0.006;

// ─────────────────────────────────────────────────────────────────────────────
// Inputs
// ─────────────────────────────────────────────────────────────────────────────

export interface InsuranceStatus {
  /** Versicherungspflichtig in der gesetzlichen Krankenversicherung (not: freiwillig versichert). */
  pflichtKV: boolean;
  /** Versicherungspflichtig in der gesetzlichen Rentenversicherung. Kindertagespflege: yes (§ 2 Satz 1 Nr. 3 SGB VI). */
  pflichtRV: boolean;
  /** Versicherungspflichtig nach SGB III (rare for the self-employed). */
  pflichtAV: boolean;
  /** Childless for long-term care insurance purposes (affects the Vorsorgepauschale only). */
  childless: boolean;
}

export interface ElterngeldProfile {
  /** Bemessungszeitraum — the last completed tax year before the birth (§ 2b Abs. 2 BEEG). */
  baseYear: TaxYear;
  /** Annual Gewinn from self-employment in the Bemessungszeitraum (§ 2d BEEG). */
  annualProfit: number;
  /** Annual gross salary from employment in the Bemessungszeitraum (§ 2c BEEG). */
  annualEmploymentGross: number;
  insurance: InsuranceStatus;
  /** Monthly Elterngeld-Netto still earned *during* the leave months (§ 2 Abs. 3 BEEG). */
  monthlyNetIncomeDuringLeave: number;
  /** Two children under 3, or three or more under 6 (§ 2a Abs. 1 BEEG). */
  siblingBonus: boolean;
  /** Additional children of a multiple birth (twins = 1, triplets = 2). */
  multipleBirthExtraChildren: number;
  /** Months of Basiselterngeld drawn (§ 4 BEEG: up to 12, or 14 with Partnermonate). */
  basisMonths: number;
  /** Months of ElterngeldPlus drawn (§ 4a BEEG). */
  plusMonths: number;
}

/**
 * What actually causes the profit difference between two scenarios. This is the
 * single most important switch in the model, because it decides whether the extra
 * declared profit is extra *money* or merely extra *taxable income*.
 *
 *  'timing' — depreciation and valuation elections (Sofortabschreibung vs.
 *             Sammelposten vs. lineare AfA, Betriebsausgabenpauschale vs. actual
 *             costs). These are non-cash: the same euros sit in the account either
 *             way, only the taxable profit moves, and the forgone deductions come
 *             back in later years.
 *  'cash'   — genuinely earning more: more hours, more children in care, a higher
 *             fee. The extra profit really is extra money in hand.
 */
export type ProfitDeltaKind = 'timing' | 'cash';

/**
 * Employment / insurance situation governing Mutterschaftsgeld calculation:
 *  - 'jobless'       : 13 €/day when Krankengeld is requested (if not allowed to work)
 *  - 'self_employed' : 70 % of contributory income / 360 (§ 44 Abs. 2 / § 47 SGB V)
 *  - 'employed'      : pre-Mutterschutz monthly net salary / 30 (§ 20 MuSchG)
 */
export type MaternityMode = 'jobless' | 'self_employed' | 'employed';

/** Default self-employed occupation preset for insurance classification. */
export type JobPreset = 'tagesmutter' | 'other';

/**
 * Insurance costs and their German tax classification:
 *  - Betriebsausgaben (reduce profit, NOT Sonderausgaben):
 *      Betriebshaftpflicht, Unfallversicherung
 *  - Sonderausgaben (reduce taxable income zvE only, NOT profit):
 *      Health insurance (96 %), gesetzliche Pflege- & Rentenversicherung (100 %),
 *      Rürup-Rente (100 %), and other insurances (configurable partial %)
 */
export interface InsuranceCosts {
  /** Health insurance rate as fraction of profit (default 0.14 = 14 %). */
  healthInsuranceRate: number;
  /** Rürup-Rente / Basisrente (€/yr) — 100 % Sonderausgaben. */
  ruerupAnnual: number;
  /** Gesetzliche Rentenversicherung (€/yr) — 100 % Sonderausgaben. */
  pensionInsuranceAnnual: number;
  /** Gesetzliche Pflegeversicherung (€/yr) — 100 % Sonderausgaben. */
  careInsuranceAnnual: number;
  /** Other private insurances (€/yr) — partially Sonderausgaben. */
  otherInsuranceAnnual: number;
  /** Deductible fraction (0..1) of otherInsuranceAnnual added to Sonderausgaben. */
  otherInsuranceDeductibleRate: number;
  /** Betriebshaftpflicht (€/yr) — Betriebsausgabe (reduces profit, NOT Sonderausgabe). */
  businessLiabilityAnnual: number;
  /** Unfallversicherung (€/yr) — Betriebsausgabe (reduces profit, NOT Sonderausgabe). */
  accidentInsuranceAnnual: number;
}

/**
 * Mutterschaftsgeld from the statutory health insurer.
 */
export interface MaternityProfile {
  /** Whether Krankengeld / Mutterschaftsgeld is requested/active. */
  enabled: boolean;
  /** Employment mode for Mutterschaftsgeld (defaults to 'self_employed' if omitted). */
  mode?: MaternityMode;
  /**
   * Income shortly before going into Mutterschutz:
   *  - 'self_employed': annual contributory income overriding base-year profit when > 0
   *  - 'employed': monthly net salary before Mutterschutz (€/mo)
   */
  preMutterschutzIncome?: number;
  weeksBefore: number;
  weeksAfter: number;
  /** Total extra health-insurance contributions over the binding period of the election. */
  extraContributionTotal: number;
}

export interface HouseholdProfile {
  filing: FilingStatus;
  /** Whether the profit difference between scenarios is cash or merely timing. */
  profitDeltaKind: ProfitDeltaKind;
  /** Children eligible for Kindergeld / Kinderfreibetrag, excluding none. */
  children: number;
  maternity: MaternityProfile;
  /** Tax year in which the parental leave (and the Elterngeld) falls. */
  leaveYear: TaxYear;
  /** Partner's taxable income in the assessment year, 0 when single. */
  partnerIncomeBaseYear: number;
  /** Partner's taxable income in the leave year, 0 when single. */
  partnerIncomeLeaveYear: number;
  /** The applicant's own taxable income in the leave year, besides Elterngeld. */
  applicantIncomeLeaveYear: number;
  /** Sonderausgaben / Vorsorgeaufwendungen deducted from zvE in the assessment year. */
  deductionsBaseYear: number;
  /** Sonderausgaben / Vorsorgeaufwendungen deducted from zvE in the leave year. */
  deductionsLeaveYear: number;
  /** Lohnsteuer withheld plus Vorauszahlungen already made for the assessment year. */
  taxPrepaidBaseYear: number;
  /** Lohnsteuer withheld plus Vorauszahlungen already made for the leave year. */
  taxPrepaidLeaveYear: number;
  /**
   * Marginal rate at which deductions postponed out of the assessment year will
   * eventually be usable. Depreciation and write-offs are timing differences, not
   * permanent losses — skipping them now moves them to a later year.
   */
  futureReliefRate: number;
  /** Optional insurance cost & Sonderausgaben/Betriebsausgaben breakdown. */
  insuranceCosts?: InsuranceCosts;
}

// ─────────────────────────────────────────────────────────────────────────────
// Elterngeld-Netto (§§ 2c–2f BEEG)
// ─────────────────────────────────────────────────────────────────────────────

export interface ElterngeldNettoBreakdown {
  /** Annual assessment base: profit + employment gross. */
  annualBase: number;
  /** Monthly assessment base = annualBase / 12. */
  monthlyGross: number;
  /** Combined flat social-contribution rate applied under § 2f BEEG. */
  socialRate: number;
  monthlySocialContributions: number;
  /** Vorsorgepauschale used inside the § 2e tax simulation, per year. */
  vorsorgepauschale: number;
  /** Taxable base of the § 2e simulation, per year. */
  taxSimulationBase: number;
  annualTax: number;
  monthlyTax: number;
  /** The "Elterngeld-Netto" the replacement rate is applied to. */
  monthlyNetto: number;
}

/**
 * Vorsorgepauschale of § 39b Abs. 2 Satz 5 Nr. 3 EStG, as referenced by § 2e Abs. 3 BEEG.
 *
 *   VP = Teilbetrag_RV + max(Teilbetrag_KV+PV, Mindestvorsorgepauschale)
 *
 * The pension component only applies to people who are compulsorily insured.
 */
export function vorsorgepauschale(
  annualBase: number,
  insurance: InsuranceStatus,
  year: TaxYear,
): number {
  const tariff = getTariff(year);
  const base = Math.max(0, annualBase);

  const teilRV = insurance.pflichtRV
    ? Math.min(base, tariff.bbgRentenversicherung) * tariff.rvEmployeeRate
    : 0;

  const kvPvRate =
    tariff.kvEmployeeRate +
    tariff.pvEmployeeRate +
    (insurance.childless ? PV_CHILDLESS_SURCHARGE : 0);
  const teilKvPv = insurance.pflichtKV
    ? Math.min(base, tariff.bbgKrankenversicherung) * kvPvRate
    : 0;

  const mindest = Math.min(base * MINDESTVORSORGE_RATE, MINDESTVORSORGE_CAP);

  return teilRV + Math.max(teilKvPv, mindest);
}

/** Combined flat social-contribution rate under § 2f Abs. 1 BEEG. */
export function socialContributionRate(insurance: InsuranceStatus): number {
  return (
    (insurance.pflichtKV ? SV_RATE_KV : 0) +
    (insurance.pflichtRV ? SV_RATE_RV : 0) +
    (insurance.pflichtAV ? SV_RATE_AV : 0)
  );
}

/**
 * Elterngeld-Netto: the monthly income the replacement rate is applied to.
 *
 *   monthlyGross = (Gewinn + Bruttoarbeitslohn) / 12          § 2c, § 2d BEEG
 *   − Sozialabgaben  = monthlyGross × (9 % + 10 % + 2 %)      § 2f BEEG
 *   − Steuern        = (ESt + SolZ + KiSt) / 12               § 2e BEEG
 *
 * The tax step mirrors the Lohnsteuer procedure the Elterngeldstelle uses:
 * Steuerklasse IV (i.e. the Grundtarif), no Werbungskosten beyond the
 * Arbeitnehmer-Pauschbetrag, and the Vorsorgepauschale.
 */
export function elterngeldNetto(profile: ElterngeldProfile, children = 0): ElterngeldNettoBreakdown {
  const annualBase = Math.max(0, profile.annualProfit) + Math.max(0, profile.annualEmploymentGross);
  const monthlyGross = annualBase / 12;

  const socialRate = socialContributionRate(profile.insurance);
  const monthlySocialContributions = monthlyGross * socialRate;

  // § 2e Abs. 2 BEEG — the Arbeitnehmer-Pauschbetrag only applies to § 2c income,
  // and cannot exceed the actual gross employment salary.
  const arbeitnehmerPauschbetrag =
    profile.annualEmploymentGross > 0
      ? Math.min(ARBEITNEHMER_PAUSCHBETRAG, Math.max(0, profile.annualEmploymentGross))
      : 0;
  const vp = vorsorgepauschale(annualBase, profile.insurance, profile.baseYear);
  const taxSimulationBase = Math.max(0, annualBase - arbeitnehmerPauschbetrag - vp);

  // Steuerklasse IV means the Grundtarif is applied to the individual's own income.
  const tax = calculateTax(taxSimulationBase, {
    tariff: getTariff(profile.baseYear),
    filing: 'single',
    children,
  });

  const monthlyTax = tax.total / 12;
  const monthlyNetto = Math.max(0, monthlyGross - monthlySocialContributions - monthlyTax);

  return {
    annualBase,
    monthlyGross,
    socialRate,
    monthlySocialContributions,
    vorsorgepauschale: vp,
    taxSimulationBase,
    annualTax: tax.total,
    monthlyTax,
    monthlyNetto,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Elterngeld amount (§ 2, § 2a, § 4a BEEG)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Replacement rate of § 2 Abs. 2 BEEG.
 *
 *   netto <  1,000 €  → 67 % + 0.1 pp per full 2 € below 1,000 €, capped at 100 %
 *   1,000–1,200 €     → 67 %
 *   netto >  1,200 €  → 67 % − 0.1 pp per full 2 € above 1,200 €, floored at 65 %
 */
export function replacementRate(monthlyNetto: number): number {
  if (monthlyNetto < 1_000) {
    const steps = Math.floor((1_000 - monthlyNetto) / 2);
    return Math.min(1, 0.67 + steps * 0.001);
  }
  if (monthlyNetto <= 1_200) return 0.67;
  const steps = Math.floor((monthlyNetto - 1_200) / 2);
  return Math.max(0.65, 0.67 - steps * 0.001);
}

export interface ElterngeldAmount {
  monthlyNetto: number;
  /** Netto after the § 2 Abs. 1 Satz 3 cap of 2,770 €. */
  cappedNetto: number;
  rate: number;
  /** Basiselterngeld before bonuses, after the 300/1,800 € clamp. */
  basisBeforeBonus: number;
  siblingBonus: number;
  multipleBirthSupplement: number;
  basisMonthly: number;
  plusMonthly: number;
  totalBasis: number;
  totalPlus: number;
  total: number;
}

export function elterngeldAmount(profile: ElterngeldProfile, netto: number): ElterngeldAmount {
  const cappedNetto = Math.min(netto, BEMESSUNG_CAP);
  const rate = replacementRate(netto);

  // § 2 Abs. 3 BEEG: with income during the leave months only the difference is replaced.
  const replaceable = Math.max(0, cappedNetto - Math.max(0, profile.monthlyNetIncomeDuringLeave));
  const basisBeforeBonus = Math.min(BASIS_MAX, Math.max(BASIS_MIN, rate * replaceable));

  const siblingBonus = profile.siblingBonus
    ? Math.max(SIBLING_BONUS_MIN, basisBeforeBonus * SIBLING_BONUS_RATE)
    : 0;
  const multipleBirthSupplement =
    Math.max(0, profile.multipleBirthExtraChildren) * MULTIPLE_BIRTH_SUPPLEMENT;

  const basisMonthly = basisBeforeBonus + siblingBonus + multipleBirthSupplement;

  // § 4a Abs. 2 BEEG — half the amount, own floor and ceiling; bonuses are halved too.
  const plusCore = Math.min(PLUS_MAX, Math.max(PLUS_MIN, basisBeforeBonus / 2));
  const plusMonthly = plusCore + siblingBonus / 2 + multipleBirthSupplement / 2;

  const basisMonths = Math.max(0, profile.basisMonths);
  const plusMonths = Math.max(0, profile.plusMonths);
  const totalBasis = basisMonthly * basisMonths;
  const totalPlus = plusMonthly * plusMonths;

  return {
    monthlyNetto: netto,
    cappedNetto,
    rate,
    basisBeforeBonus,
    siblingBonus,
    multipleBirthSupplement,
    basisMonthly,
    plusMonthly,
    totalBasis,
    totalPlus,
    total: totalBasis + totalPlus,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Mutterschaftsgeld (§ 24i SGB V) and its credit against Elterngeld (§ 3 BEEG)
// ─────────────────────────────────────────────────────────────────────────────

export interface MaternityResult {
  /** Daily Mutterschaftsgeld: 70 % of the contributory income per calendar day. */
  dailyRate: number;
  daysBefore: number;
  daysAfter: number;
  /** Paid before the birth — outside any Lebensmonat, so *not* credited. */
  beforeBirth: number;
  /** Paid after the birth — credited against the Elterngeld of those Lebensmonate. */
  afterBirth: number;
  total: number;
  /** Lebensmonate the post-birth payment covers. */
  monthsOffset: number;
  /** Elterngeld lost to the § 3 Abs. 1 BEEG credit. */
  elterngeldCredited: number;
  extraContributionTotal: number;
  /** Cash gained by electing the entitlement, after the credit and the contributions. */
  netGain: number;
}

/**
 * Mutterschaftsgeld and what it actually adds.
 *
 * The crucial asymmetry: § 3 Abs. 1 BEEG credits other maternity benefits against
 * Elterngeld only "ab dem Tag der Geburt". The six weeks paid *before* the birth fall
 * outside every Lebensmonat and are therefore kept in full on top of the Elterngeld,
 * while the weeks after the birth merely replace Elterngeld euro for euro (Elterngeld
 * is reduced to zero at worst, never below).
 *
 * There is no 300 € exemption here — § 3 Abs. 2 BEEG excludes it where income under
 * Absatz 1 Nr. 1 to 3 is credited, and Mutterschaftsleistungen are Nr. 1.
 */
export function mutterschaftsgeld(
  profile: ElterngeldProfile,
  maternity: MaternityProfile,
  basisMonthly: number,
  taxYear: TaxYear,
): MaternityResult | null {
  if (!maternity.enabled) return null;

  const mode: MaternityMode = maternity.mode ?? 'self_employed';
  const tariff = getTariff(taxYear);
  const preIncome = Math.max(0, maternity.preMutterschutzIncome ?? 0);

  let dailyRate: number;
  let extraContributionTotal = 0;

  if (mode === 'jobless') {
    dailyRate = MUTTERSCHAFTSGELD_JOBLESS_DAILY;
  } else if (mode === 'employed') {
    if (preIncome > 0) {
      dailyRate = preIncome / 30;
    } else {
      dailyRate = Math.max(
        MUTTERSCHAFTSGELD_JOBLESS_DAILY,
        Math.max(0, profile.annualEmploymentGross) / SV_DAYS_PER_YEAR,
      );
    }
  } else {
    // 'self_employed': contributions — and therefore the benefit — stop at the BBG.
    const rawIncome =
      preIncome > 0
        ? preIncome
        : Math.max(0, profile.annualProfit) + Math.max(0, profile.annualEmploymentGross);
    const contributoryIncome = Math.min(rawIncome, tariff.bbgKrankenversicherung);
    dailyRate = (MUTTERSCHAFTSGELD_RATE * contributoryIncome) / SV_DAYS_PER_YEAR;
    extraContributionTotal = Math.max(0, maternity.extraContributionTotal);
  }

  const daysBefore = Math.max(0, maternity.weeksBefore) * 7;
  const daysAfter = Math.max(0, maternity.weeksAfter) * 7;
  const beforeBirth = dailyRate * daysBefore;
  const afterBirth = dailyRate * daysAfter;

  const monthsOffset = daysAfter / DAYS_PER_LEBENSMONAT;
  // § 4 Abs. 5 Satz 2 BEEG: Mutterschutz months count as Basiselterngeld months even if
  // the caller only entered ElterngeldPlus months.
  const effectiveBasisMonths =
    profile.basisMonths > 0 ? profile.basisMonths : Math.max(0, profile.plusMonths) / 2;
  const creditableMonths = Math.min(monthsOffset, Math.max(0, effectiveBasisMonths));
  const elterngeldCredited = Math.min(basisMonthly * creditableMonths, afterBirth);

  return {
    dailyRate,
    daysBefore,
    daysAfter,
    beforeBirth,
    afterBirth,
    total: beforeBirth + afterBirth,
    monthsOffset,
    elterngeldCredited,
    extraContributionTotal,
    netGain: beforeBirth + afterBirth - elterngeldCredited - extraContributionTotal,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Zusammenveranlagung vs. Einzelveranlagung
// ─────────────────────────────────────────────────────────────────────────────

export interface FilingComparison {
  /** Joint assessment: Splitting applies, but the benefits raise the rate on both incomes. */
  joint: TaxBreakdown;
  /** Separate assessment: the benefits only raise the rate on the recipient's own income. */
  separateApplicant: TaxBreakdown;
  separatePartner: TaxBreakdown;
  separateTotal: number;
  better: FilingStatus;
  /** How much the better option saves. */
  advantage: number;
}

/**
 * Which assessment type costs less in the leave year.
 *
 * Two effects pull in opposite directions. Splitting favours the joint assessment
 * whenever the two incomes differ a lot. Progressionsvorbehalt favours the separate
 * one, because the benefits then only lift the rate on the recipient's own — usually
 * small — income instead of on the couple's combined income. Which wins is not
 * predictable by inspection; it has to be computed both ways.
 */
export function compareFilingStatus(params: {
  applicantIncome: number;
  partnerIncome: number;
  progressionIncome: number;
  taxYear: TaxYear;
  children: number;
}): FilingComparison {
  const { applicantIncome, partnerIncome, progressionIncome, taxYear, children } =
    params;
  const tariff = getTariff(taxYear);

  const joint = calculateTax(Math.max(0, applicantIncome) + Math.max(0, partnerIncome), {
    tariff,
    filing: 'married',
    progressionIncome,
    children,
    childAllowanceShare: 1,
  });

  // Under Einzelveranlagung each parent gets half the Kinderfreibetrag (§ 32 Abs. 6 EStG).
  const separateApplicant = calculateTax(Math.max(0, applicantIncome), {
    tariff,
    filing: 'single',
    progressionIncome,
    children,
    childAllowanceShare: 0.5,
  });
  const separatePartner = calculateTax(Math.max(0, partnerIncome), {
    tariff,
    filing: 'single',
    progressionIncome: 0,
    children,
    childAllowanceShare: 0.5,
  });

  const separateTotal = separateApplicant.total + separatePartner.total;
  const better: FilingStatus = joint.total <= separateTotal ? 'married' : 'single';

  return {
    joint,
    separateApplicant,
    separatePartner,
    separateTotal,
    better,
    advantage: Math.abs(joint.total - separateTotal),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Scenario evaluation
// ─────────────────────────────────────────────────────────────────────────────

export interface ScenarioResult {
  label: string;
  /** Declared Gewinn in the assessment year. */
  annualProfit: number;
  /** Profit after subtracting profit-reducing business insurances (Betriebsausgaben). */
  effectiveProfit: number;
  /** Profit-reducing business insurances (Betriebshaftpflicht + Unfallversicherung). */
  businessInsuranceTotal: number;
  /** Health insurance cost based on effectiveProfit (e.g. 14 %). */
  healthInsuranceCost: number;
  /** Total Sonderausgaben deducted from zvE (does not reduce profit). */
  sonderausgabenTotal: number;
  netto: ElterngeldNettoBreakdown;
  amount: ElterngeldAmount;
  /** zvE of the household in the assessment year. */
  baseYearZvE: number;
  baseYearTax: TaxBreakdown;
  /** Leave-year tax including Progressionsvorbehalt on the Elterngeld. */
  leaveYearTax: TaxBreakdown;
  /** Leave-year tax if the Elterngeld were ignored — the counterfactual. */
  leaveYearTaxWithoutProgression: TaxBreakdown;
  /** Extra leave-year tax caused purely by § 32b EStG. */
  progressionCost: number;
  /** Value of deductions pushed out of the assessment year into later years. */
  deferredDeductionValue: number;
  /** Entitlement is lost above 175,000 € zvE (§ 1 Abs. 8 BEEG). */
  exceedsIncomeLimit: boolean;
  /** Household cash after tax in the assessment year, incl. Kindergeld. */
  baseYearNetIncome: number;
  /** Household cash after tax in the leave year, incl. Kindergeld, excl. the benefits. */
  leaveYearNetIncome: number;
  /** Positive = refund, negative = back-payment, for the assessment year. */
  baseYearSettlement: number;
  /** Positive = refund, negative = back-payment, for the leave year. */
  leaveYearSettlement: number;
  /** Mutterschaftsgeld, or null when the Krankengeld entitlement is not elected. */
  maternity: MaternityResult | null;
  /** Elterngeld actually paid out, after the § 3 BEEG credit. */
  elterngeldAfterCredit: number;
  /** Elterngeld after credit + Mutterschaftsgeld — the § 32b progression base. */
  benefitsTotal: number;
  /** Joint vs. separate assessment in the leave year. */
  filingComparison: FilingComparison;
  /**
   * Household money across both years:
   *   assessment-year income + Kindergeld − assessment-year tax
   * + leave-year income     + Kindergeld − leave-year tax (incl. Progressionsvorbehalt)
   * + Elterngeld after the § 3 BEEG credit + Mutterschaftsgeld
   * − extra health-insurance contributions for the Krankengeld election
   * + later relief for the postponed deductions
   */
  netPosition: number;
}

/**
 * Evaluate one "declare this much profit" scenario end to end.
 *
 * `referenceProfit` is the lowest-profit scenario — the amount by which this
 * scenario exceeds it is the deduction that was postponed rather than lost.
 */
export function evaluateScenario(
  label: string,
  profile: ElterngeldProfile,
  household: HouseholdProfile,
  referenceProfit: number,
): ScenarioResult {
  const ic = household.insuranceCosts;
  // Business insurances (Betriebshaftpflicht, Unfallversicherung) are Betriebsausgaben:
  // they reduce profit, NOT Sonderausgaben.
  const businessInsuranceTotal =
    Math.max(0, ic?.businessLiabilityAnnual ?? 0) +
    Math.max(0, ic?.accidentInsuranceAnnual ?? 0);
  const effectiveProfit = Math.max(0, profile.annualProfit - businessInsuranceTotal);
  const effectiveProfile: ElterngeldProfile = { ...profile, annualProfit: effectiveProfit };

  // Health insurance cost = rate (default 14 %) of profit.
  const healthInsuranceRate = Math.max(0, ic?.healthInsuranceRate ?? 0);
  const healthInsuranceCost = healthInsuranceRate * effectiveProfit;

  // Sonderausgaben reduce taxable income (zvE) only, never profit or Elterngeld-Netto:
  //   - Health insurance at 96 %
  //   - Gesetzliche Pflege- & Rentenversicherung and Rürup-Rente at 100 %
  //   - Other private insurances at configurable deductible share
  const otherRate = Math.min(1, Math.max(0, ic?.otherInsuranceDeductibleRate ?? 0));
  const sonderausgabenTotal =
    Math.max(0, household.deductionsBaseYear) +
    HEALTH_INSURANCE_SONDERAUSGABEN_RATE * healthInsuranceCost +
    CARE_PENSION_SONDERAUSGABEN_RATE *
      (Math.max(0, ic?.careInsuranceAnnual ?? 0) +
        Math.max(0, ic?.pensionInsuranceAnnual ?? 0) +
        Math.max(0, ic?.ruerupAnnual ?? 0)) +
    otherRate * Math.max(0, ic?.otherInsuranceAnnual ?? 0);

  // Single filers never include a partner's income.
  const partnerBase = household.filing === 'single' ? 0 : household.partnerIncomeBaseYear;
  const partnerLeave = household.filing === 'single' ? 0 : household.partnerIncomeLeaveYear;

  const netto = elterngeldNetto(effectiveProfile, household.children);
  const amountRaw = elterngeldAmount(effectiveProfile, netto.monthlyNetto);

  // ── Assessment year: household tax on the declared profit ──
  const baseYearZvE = Math.max(
    0,
    effectiveProfit +
      profile.annualEmploymentGross +
      partnerBase -
      sonderausgabenTotal,
  );
  const baseTariff = getTariff(profile.baseYear);
  const baseYearTax = calculateTax(baseYearZvE, {
    tariff: baseTariff,
    filing: household.filing,
    children: household.children,
  });

  // § 1 Abs. 8 BEEG — above the limit there is no entitlement at all.
  const exceedsIncomeLimit = baseYearZvE > INCOME_LIMIT_ZVE;
  const amount: ElterngeldAmount = exceedsIncomeLimit
    ? { ...amountRaw, basisMonthly: 0, plusMonthly: 0, totalBasis: 0, totalPlus: 0, total: 0 }
    : amountRaw;

  // ── Leave year: Progressionsvorbehalt (§ 32b EStG) ──
  const leaveYearZvE = Math.max(
    0,
    household.applicantIncomeLeaveYear +
      partnerLeave -
      household.deductionsLeaveYear,
  );
  // ── Mutterschaftsgeld and its § 3 BEEG credit against the Elterngeld ──
  // For ElterngeldPlus-only plans, basisMonthly is 0 while plusMonthly is half a Basis month;
  // use effectiveBasisMonthly so Mutterschaftsgeld still credits properly (§ 4 Abs. 5 S. 2 BEEG).
  const creditBasisMonthly =
    amount.basisMonthly > 0 ? amount.basisMonthly : amount.plusMonthly * 2;
  const maternity = exceedsIncomeLimit
    ? mutterschaftsgeld(effectiveProfile, household.maternity, 0, household.leaveYear)
    : mutterschaftsgeld(effectiveProfile, household.maternity, creditBasisMonthly, household.leaveYear);
  const elterngeldAfterCredit = Math.max(0, amount.total - (maternity?.elterngeldCredited ?? 0));
  const benefitsTotal = elterngeldAfterCredit + (maternity?.total ?? 0);

  const leaveTariff = getTariff(household.leaveYear);
  const leaveTaxOptions = {
    tariff: leaveTariff,
    filing: household.filing,
    children: household.children,
  };
  const leaveYearTaxWithoutProgression = calculateTax(leaveYearZvE, leaveTaxOptions);
  // Both Elterngeld (§ 32b Abs. 1 Nr. 1 Buchst. j) and Mutterschaftsgeld (Buchst. c)
  // are tax-free but lift the rate on everything else.
  const leaveYearTax = calculateTax(leaveYearZvE, {
    ...leaveTaxOptions,
    progressionIncome: benefitsTotal,
  });
  const progressionCost = leaveYearTax.total - leaveYearTaxWithoutProgression.total;

  const filingComparison = compareFilingStatus({
    applicantIncome: Math.max(0, household.applicantIncomeLeaveYear - household.deductionsLeaveYear),
    partnerIncome: partnerLeave,
    progressionIncome: benefitsTotal,
    taxYear: household.leaveYear,
    children: household.children,
  });

  // Only a timing election postpones a deduction into a later year; genuinely
  // earning more money does not create anything to claim later.
  const postponedDeductions =
    household.profitDeltaKind === 'timing' ? Math.max(0, profile.annualProfit - referenceProfit) : 0;
  const deferredDeductionValue = postponedDeductions * household.futureReliefRate;

  // Under a timing election the cash in the account is the same in every scenario:
  // depreciation is non-cash, so only the tax bill moves, not the money earned.
  const cashProfit =
    household.profitDeltaKind === 'timing'
      ? Math.max(0, referenceProfit - businessInsuranceTotal)
      : effectiveProfit;

  // Kindergeld is money the household actually receives. It has to be counted, because
  // where the Kinderfreibetrag wins the Günstigerprüfung the assessed tax already
  // includes the Kindergeld as a Hinzurechnung (§ 31 Satz 5 EStG) — charging that
  // without crediting the payment would make children look like a pure cost.
  const baseYearIncome =
    cashProfit + profile.annualEmploymentGross + partnerBase;
  const baseYearNetIncome =
    baseYearIncome + baseYearTax.kindergeld - baseYearTax.total - healthInsuranceCost;

  // The leave year is a full year of the household's life, not just a tax bill: the
  // partner keeps earning. Subtracting its tax without adding its income made earning
  // more in the leave year look like a loss.
  const leaveYearIncome =
    household.applicantIncomeLeaveYear + partnerLeave;
  const leaveYearNetIncome = leaveYearIncome + leaveYearTax.kindergeld - leaveYearTax.total;

  const baseYearSettlement = household.taxPrepaidBaseYear - baseYearTax.total;
  const leaveYearSettlement = household.taxPrepaidLeaveYear - leaveYearTax.total;

  return {
    label,
    annualProfit: profile.annualProfit,
    effectiveProfit,
    businessInsuranceTotal,
    healthInsuranceCost,
    sonderausgabenTotal,
    netto,
    amount,
    baseYearZvE,
    baseYearTax,
    leaveYearTax,
    leaveYearTaxWithoutProgression,
    progressionCost,
    deferredDeductionValue,
    exceedsIncomeLimit,
    baseYearNetIncome,
    maternity,
    elterngeldAfterCredit,
    benefitsTotal,
    filingComparison,
    leaveYearNetIncome,
    baseYearSettlement,
    leaveYearSettlement,
    netPosition:
      baseYearNetIncome +
      leaveYearNetIncome +
      benefitsTotal -
      (maternity?.extraContributionTotal ?? 0) +
      deferredDeductionValue,
  };
}

export interface ScenarioDefinition {
  label: string;
  annualProfit: number;
}

export interface ComparisonResult {
  scenarios: ScenarioResult[];
  /** Index of the scenario with the highest netPosition. */
  bestIndex: number;
  /** Index of the lowest-profit scenario, used as the reference. */
  referenceIndex: number;
  /** netPosition advantage of the best scenario over the reference. */
  advantage: number;
}

export function compareScenarios(
  definitions: ScenarioDefinition[],
  profile: ElterngeldProfile,
  household: HouseholdProfile,
): ComparisonResult {
  if (definitions.length === 0) {
    return { scenarios: [], bestIndex: -1, referenceIndex: -1, advantage: 0 };
  }

  const referenceProfit = Math.min(...definitions.map((d) => d.annualProfit));
  const scenarios = definitions.map((d) =>
    evaluateScenario(d.label, { ...profile, annualProfit: d.annualProfit }, household, referenceProfit),
  );

  let bestIndex = 0;
  let referenceIndex = 0;
  scenarios.forEach((s, i) => {
    if (s.netPosition > scenarios[bestIndex].netPosition) bestIndex = i;
    if (s.annualProfit < scenarios[referenceIndex].annualProfit) referenceIndex = i;
  });

  return {
    scenarios,
    bestIndex,
    referenceIndex,
    advantage: scenarios[bestIndex].netPosition - scenarios[referenceIndex].netPosition,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Optimisation sweep
// ─────────────────────────────────────────────────────────────────────────────

export interface SweepPoint {
  annualProfit: number;
  /** Elterngeld after the § 3 BEEG credit, plus Mutterschaftsgeld. */
  benefitsTotal: number;
  baseYearTax: number;
  progressionCost: number;
  netPosition: number;
}

/**
 * Walk the declared profit across a range so the UI can plot the trade-off and
 * locate the optimum. Both effects are step functions (tariff zones, the 2 €
 * replacement-rate steps), so the curve is genuinely kinked — sample it rather
 * than differentiate it.
 */
export function sweepProfit(
  profile: ElterngeldProfile,
  household: HouseholdProfile,
  from: number,
  to: number,
  steps = 60,
  referenceProfit?: number,
): SweepPoint[] {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const count = Math.max(2, Math.floor(steps));
  const ref = referenceProfit ?? lo;
  const points: SweepPoint[] = [];

  for (let i = 0; i < count; i += 1) {
    const annualProfit = lo + ((hi - lo) * i) / (count - 1);
    const result = evaluateScenario('sweep', { ...profile, annualProfit }, household, ref);
    points.push({
      annualProfit,
      benefitsTotal: result.benefitsTotal,
      baseYearTax: result.baseYearTax.total,
      progressionCost: result.progressionCost,
      netPosition: result.netPosition,
    });
  }

  return points;
}

/** The sweep point with the highest net position. */
export function findOptimum(points: SweepPoint[]): SweepPoint | null {
  if (points.length === 0) return null;
  return points.reduce((best, p) => (p.netPosition > best.netPosition ? p : best), points[0]);
}
