#!/usr/bin/env node
// Re-checks every program link in the Sheet and writes the result to
// data/link-check.json. Run on a schedule by .github/workflows/check-links.yml;
// `/links` (app/links/page.tsx) statically imports that file to show a
// broken-link report. No AI involved — just real HTTP requests, classified
// by status code / network error.
//
// Shells out to curl rather than using fetch(): several real sites in this
// list (mostly .edu/.gov) trip up Node's undici with HTTP/2 framing or
// header-parsing errors that curl handles fine.
//
// Uses curl's own default User-Agent rather than overriding it at all.
// Both a spoofed browser UA and a custom "honest bot" UA were tried and
// made things worse: at least one site that works fine and consistently
// with curl's plain default identity (confirmed 200, repeatedly) failed at
// the TLS/HTTP2 layer with *any* custom -A value — almost certainly
// bot-mitigation that's more suspicious of a non-default UA than of none
// at all. A 401/403/406 is recorded as "blocked" (ambiguous, possibly just
// anti-bot) rather than retried with a different identity.
//
// A connection-level failure (DNS/timeout/refused — no HTTP response at
// all) is recorded as "unreachable", separately from "broken" (an actual
// 404/410/5xx from the origin). The first run of this script from GitHub
// Actions found several well-known, presumably-live institutions (Rockefeller
// University among them — independently confirmed reachable from elsewhere
// the same day) as connection failures, almost certainly GitHub's shared
// runner IPs being firewalled by those institutions, not dead sites. An
// explicit HTTP status is trustworthy regardless of who's asking; "couldn't
// connect at all" isn't, so it gets its own, more hedged bucket.
import { execFile } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { promisify } from "node:util"
import Papa from "papaparse"

const execFileAsync = promisify(execFile)

const SHEET_ID = process.env.NEXT_PUBLIC_SHEET_ID || "1yJWdjWMs1Yv_Zf6kwxtfAlmi3n8ymW6Hujjvz69g470"
const TAB_NAME = process.env.NEXT_PUBLIC_SHEET_TAB || "Sheet1"
const OUTPUT_PATH = new URL("../data/link-check.json", import.meta.url)

const TIMEOUT_SECONDS = 15
const RETRY_DELAY_MS = 3000
const CONCURRENCY = 10
const BLOCKED_CODES = new Set([401, 403, 406])

// Mirrors mapRow's row-validity rule in lib/programs.ts (id present +
// numeric, program/organization non-blank). Duplicated rather than imported
// because this script runs under plain Node, not the Next.js/TS build — if
// that rule changes, mirror the change here too.
const isValidRow = (row) => {
  const idText = String(row.id ?? "").trim()
  if (idText === "" || !Number.isFinite(Number(idText))) return false
  const program = String(row.program ?? "").trim()
  const organization = String(row.organization ?? "").trim()
  return Boolean(program && organization)
}

// Returns { httpCode: number|null } — null only when curl couldn't complete
// the request at all (DNS, connect, timeout, TLS/HTTP2...), as opposed to a
// clean HTTP response like 404 or 500.
async function curlOnce(url) {
  try {
    const { stdout } = await execFileAsync(
      "curl",
      ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-L", "--max-time", String(TIMEOUT_SECONDS), "--max-redirs", "8", url],
      { timeout: (TIMEOUT_SECONDS + 5) * 1000 }
    )
    const code = Number.parseInt(stdout.trim(), 10)
    return { httpCode: Number.isFinite(code) && code !== 0 ? code : null }
  } catch {
    return { httpCode: null }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const MAX_ATTEMPTS = 3

// 404 / 5xx / other 4xx / curl-level failure (DNS, timeout, TLS...) gets
// retried with increasing delay before being called broken, so a single
// transient blip doesn't land in the report.
async function checkLink(program) {
  let last = { httpCode: null }
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) {
      await sleep(RETRY_DELAY_MS * (attempt - 1))
    }
    last = await curlOnce(program.link)
    if (last.httpCode !== null && last.httpCode < 400) {
      return { ...program, status: "ok", httpStatus: last.httpCode, reason: null }
    }
    if (BLOCKED_CODES.has(last.httpCode)) {
      return { ...program, status: "blocked", httpStatus: last.httpCode, reason: `HTTP ${last.httpCode}` }
    }
  }

  if (last.httpCode === null) {
    return {
      ...program,
      status: "unreachable",
      httpStatus: null,
      reason: "no response (DNS/connection/timeout)",
    }
  }

  return { ...program, status: "broken", httpStatus: last.httpCode, reason: `HTTP ${last.httpCode}` }
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

async function main() {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(TAB_NAME)}`
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Failed to fetch Sheet CSV: HTTP ${response.status}`)
  }
  const csvText = await response.text()
  const { data } = Papa.parse(csvText, { header: true, skipEmptyLines: true })

  const programs = data
    .filter(isValidRow)
    .map((row) => ({
      id: Number(row.id),
      program: String(row.program).trim(),
      organization: String(row.organization).trim(),
      link: String(row.link ?? "").trim() || null,
    }))
    .filter((program) => program.link !== null)

  console.log(`Checking ${programs.length} links...`)
  const results = await mapWithConcurrency(programs, CONCURRENCY, checkLink)

  const broken = results.filter((r) => r.status === "broken").length
  const blocked = results.filter((r) => r.status === "blocked").length
  const unreachable = results.filter((r) => r.status === "unreachable").length
  const ok = results.length - broken - blocked - unreachable
  console.log(`Done: ${ok} ok, ${blocked} blocked, ${unreachable} unreachable, ${broken} broken.`)

  const output = {
    lastChecked: new Date().toISOString(),
    results,
  }
  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
