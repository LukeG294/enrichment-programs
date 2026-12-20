import Papa from "papaparse"
import type { CounselingProgram } from "@/lib/counseling-programs"

// The Google Sheet is the single source of truth for program data. Editing
// happens in the Sheet directly, not in this app — see README.md. Override
// these for your own instance via NEXT_PUBLIC_SHEET_ID / NEXT_PUBLIC_SHEET_TAB.
const SHEET_ID = process.env.NEXT_PUBLIC_SHEET_ID || "1yJWdjWMs1Yv_Zf6kwxtfAlmi3n8ymW6Hujjvz69g470"
const TAB_NAME = process.env.NEXT_PUBLIC_SHEET_TAB || "Sheet1"

const REQUIRED_COLUMNS = ["id", "program", "organization"] as const

// Thrown with a message that's safe to show directly in the UI — each one
// names the likely fix, since this (a misconfigured Sheet) is the most
// common failure for anyone setting up their own instance. See README.md's
// "Sheet schema" and "Quick start" sections for the setup steps these refer to.
export class SheetLoadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SheetLoadError"
  }
}

export const normalizeTags = (tags: unknown): string[] => {
  if (Array.isArray(tags)) {
    return tags.map((tag) => String(tag).trim()).filter(Boolean)
  }
  if (typeof tags === "string") {
    return tags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean)
  }
  return []
}

const toNullableString = (value: unknown): string | null => {
  const trimmed = String(value ?? "").trim()
  return trimmed ? trimmed : null
}

export const mapRow = (row: Record<string, unknown>): CounselingProgram | null => {
  if (String(row.id ?? "").trim() === "") {
    return null
  }

  const id = Number(row.id)
  if (!Number.isFinite(id)) {
    return null
  }

  // The Sheet's id column is pre-filled many rows ahead so contributors
  // never have to pick the next id by hand — those rows have an id but
  // nothing else, and must not surface as empty program cards.
  const program = String(row.program ?? "").trim()
  const organization = String(row.organization ?? "").trim()
  if (!program || !organization) {
    return null
  }

  return {
    id,
    program,
    organization,
    location: toNullableString(row.location),
    description: toNullableString(row.description),
    link: toNullableString(row.link),
    category: toNullableString(row.category),
    tags: normalizeTags(row.tags),
  }
}

let cachedPrograms: Promise<CounselingProgram[]> | null = null

const fetchPrograms = async (): Promise<CounselingProgram[]> => {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(TAB_NAME)}`

  let response: Response
  try {
    response = await fetch(url)
  } catch {
    // A Sheet that exists but isn't shared publicly doesn't surface as a
    // readable error response in the browser — Google's response is missing
    // CORS headers, so `fetch` rejects with a generic network error,
    // indistinguishable here from actually being offline. A nonexistent
    // Sheet ID (404, handled below) does carry CORS headers and is
    // distinguishable. A wrong tab name doesn't error at all — Sheets
    // silently falls back to the first tab, caught below as a column
    // mismatch.
    throw new SheetLoadError(
      "Couldn't reach the Google Sheet. If you're online, the Sheet is probably not shared publicly — open it and set sharing to \"Anyone with the link\" (Viewer)."
    )
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new SheetLoadError(
        `Couldn't find a Google Sheet with ID "${SHEET_ID}". Check NEXT_PUBLIC_SHEET_ID (see README.md's "Quick start" section).`
      )
    }
    throw new SheetLoadError(`Unable to load the Google Sheet (HTTP ${response.status}). Please try again shortly.`)
  }

  const csvText = await response.text()
  const { data, meta } = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
  })

  const headers = meta.fields ?? []
  const missingColumns = REQUIRED_COLUMNS.filter((column) => !headers.includes(column))
  if (headers.length === 0 || missingColumns.length > 0) {
    throw new SheetLoadError(
      missingColumns.length > 0
        ? `The Sheet is missing required column(s): ${missingColumns.join(", ")}. Check NEXT_PUBLIC_SHEET_TAB ("${TAB_NAME}") is the right tab, and that its header row matches the README's "Sheet schema" section.`
        : "The Sheet returned no data. Check that it has a header row and at least one program."
    )
  }

  return data
    .map(mapRow)
    .filter((program): program is CounselingProgram => program !== null)
}

// Cache the parsed result across the whole session — this is a live Google
// Doc, not a low-latency API, so we only fetch it once per page load.
export const loadPrograms = (): Promise<CounselingProgram[]> => {
  if (!cachedPrograms) {
    cachedPrograms = fetchPrograms().catch((error) => {
      cachedPrograms = null
      throw error
    })
  }
  return cachedPrograms
}
