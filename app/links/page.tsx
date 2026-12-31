import linkCheck from "@/data/link-check.json"

export const metadata = {
  title: "Broken links",
  robots: { index: false, follow: false },
}

type LinkStatus = "ok" | "blocked" | "unreachable" | "broken"

interface LinkCheckResult {
  id: number
  program: string
  organization: string
  link: string
  status: LinkStatus
  httpStatus: number | null
  reason: string | null
}

const results = linkCheck.results as LinkCheckResult[]
const broken = results.filter((result) => result.status === "broken")
const unreachable = results.filter((result) => result.status === "unreachable")
const blocked = results.filter((result) => result.status === "blocked")

function ResultsTable({ rows }: { rows: LinkCheckResult[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-muted text-muted-foreground">
          <tr>
            <th className="px-4 py-2 font-medium">Program</th>
            <th className="px-4 py-2 font-medium">Organization</th>
            <th className="px-4 py-2 font-medium">Link</th>
            <th className="px-4 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="px-4 py-2 text-foreground">{row.program}</td>
              <td className="px-4 py-2 text-muted-foreground">{row.organization}</td>
              <td className="max-w-xs truncate px-4 py-2">
                <a
                  href={row.link}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {row.link}
                </a>
              </td>
              <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                {row.reason ?? (row.httpStatus ? `HTTP ${row.httpStatus}` : "unknown")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function LinksPage() {
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-bold text-foreground">Broken links</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Last checked {new Date(linkCheck.lastChecked).toLocaleString("en-US", {
            dateStyle: "medium",
            timeStyle: "short",
          })}
          . Re-checked weekly by{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">scripts/check-links.mjs</code>, plain HTTP status
          checks.
        </p>

        <section className="mt-8">
          <h2 className="text-lg font-semibold text-foreground">Broken ({broken.length})</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Confirmed dead: the origin server itself responded with a 404, 410, or 5xx.
          </p>
          {broken.length > 0 ? (
            <ResultsTable rows={broken} />
          ) : (
            <div className="rounded-lg border border-border bg-card p-6 text-center text-muted-foreground">
              No broken links as of the last check.
            </div>
          )}
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-semibold text-foreground">Couldn&apos;t connect ({unreachable.length})</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            No response at all — DNS failure, connection refused, or timeout. Less certain than the &quot;Broken&quot; list
            above: this can mean the site is genuinely down, but it can also mean the checker&apos;s own network (GitHub
            Actions&apos; shared IPs) is being firewalled by that specific institution. Worth a manual check before
            treating as dead.
          </p>
          {unreachable.length > 0 ? (
            <ResultsTable rows={unreachable} />
          ) : (
            <div className="rounded-lg border border-border bg-card p-6 text-center text-muted-foreground">
              None as of the last check.
            </div>
          )}
        </section>

        <section className="mt-10">
          <h2 className="text-lg font-semibold text-foreground">Possibly blocked ({blocked.length})</h2>
          <p className="mb-3 text-sm text-muted-foreground">
            Returned 401/403/406 — often anti-bot blocking on institutional sites rather than a dead page. Worth a
            manual check before treating as broken.
          </p>
          {blocked.length > 0 ? (
            <ResultsTable rows={blocked} />
          ) : (
            <div className="rounded-lg border border-border bg-card p-6 text-center text-muted-foreground">
              None as of the last check.
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
