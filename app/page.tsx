"use client"

import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { ArrowUp, GraduationCap, Search, X } from "lucide-react"
import ProgramCard from "@/components/program-card"
import FilterPanel from "@/components/filter-panel"
import ThemeToggle from "@/components/theme-toggle"
import type { CounselingProgram } from "@/lib/counseling-programs"
import { loadPrograms, SheetLoadError } from "@/lib/programs"
import { PROGRAM_CATEGORIES } from "@/lib/program-categories"
import { matchesSearchQuery } from "@/lib/search"
import Image from "next/image"
import { usePathname, useRouter, useSearchParams, type ReadonlyURLSearchParams } from "next/navigation"

const PAGE_SIZE = 6

// An env var explicitly set to "" (e.g. in .env.local) means "turn this off"
// and must be told apart from one that's simply unset, so these compare
// against undefined rather than using `||`.
const REPO_URL =
  process.env.NEXT_PUBLIC_REPO_URL !== undefined
    ? process.env.NEXT_PUBLIC_REPO_URL
    : "https://github.com/LukeG294/enrichment-programs"
const SITE_HEADING = process.env.NEXT_PUBLIC_SITE_HEADING || "Summer Enrichment Opportunities"
const LOGO_PATH =
  process.env.NEXT_PUBLIC_LOGO_PATH !== undefined ? process.env.NEXT_PUBLIC_LOGO_PATH : "/ljcds.png"
const LOGO_ALT =
  process.env.NEXT_PUBLIC_LOGO_ALT !== undefined
    ? process.env.NEXT_PUBLIC_LOGO_ALT
    : "La Jolla Country Day School logo"
const RESOURCE_LINK_LABEL =
  process.env.NEXT_PUBLIC_RESOURCE_LINK_LABEL !== undefined
    ? process.env.NEXT_PUBLIC_RESOURCE_LINK_LABEL
    : "Letter of Recommendation Policy"
const RESOURCE_LINK_URL =
  process.env.NEXT_PUBLIC_RESOURCE_LINK_URL !== undefined
    ? process.env.NEXT_PUBLIC_RESOURCE_LINK_URL
    : "https://docs.google.com/document/d/1VuRe9v97OJVgCZ6biSROmiFRgc9XbdIQ5U0T5KZLVk4/edit?tab=t.0#heading=h.2r84iwffua82"

type Filters = {
  location: string[]
  category: string[]
  organization: string[]
  tags: string[]
}

const FILTER_KEYS: (keyof Filters)[] = [
  "location",
  "category",
  "organization",
  "tags",
]

// The search and filter state is shared through the URL, so a filtered view
// can be linked: `?q=robotics&category=STEM&category=Arts`. Each filter value
// is its own repeated param rather than a comma-joined list, because values
// such as the location "San Diego, CA" contain commas themselves.
function filtersFromSearchParams(params: ReadonlyURLSearchParams): Filters {
  const filters: Filters = {
    location: [],
    category: [],
    organization: [],
    tags: [],
  }
  for (const key of FILTER_KEYS) {
    filters[key] = params.getAll(key).filter(Boolean)
  }
  return filters
}

function filtersEqual(a: Filters, b: Filters): boolean {
  return FILTER_KEYS.every(
    (key) =>
      a[key].length === b[key].length &&
      a[key].every((value, index) => value === b[key][index])
  )
}

function buildSearchParams(query: string, filters: Filters): URLSearchParams {
  const params = new URLSearchParams()
  if (query) {
    params.set("q", query)
  }
  for (const key of FILTER_KEYS) {
    for (const value of filters[key]) {
      params.append(key, value)
    }
  }
  return params
}

// GitHub mark (Octicons "mark-github", MIT licensed).
function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

function HomeContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname() ?? "/"
  const [searchQuery, setSearchQuery] = useState(
    () => searchParams.get("q") ?? ""
  )
  const [selectedFilters, setSelectedFilters] = useState<Filters>(() =>
    filtersFromSearchParams(searchParams)
  )
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery)
  const [debouncedFilters, setDebouncedFilters] = useState(selectedFilters)
  const [programs, setPrograms] = useState<CounselingProgram[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [showScrollTop, setShowScrollTop] = useState(false)
  const loadMoreRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery)
      setDebouncedFilters(selectedFilters)
    }, 350)

    return () => clearTimeout(timeout)
  }, [searchQuery, selectedFilters])

  // Back/forward navigation changes the URL, so the state follows it.
  // This runs before the effect below and marks the navigation, so the
  // debounced values catching up cannot overwrite it.
  const justNavigatedRef = useRef(false)
  // Latest local state, read by the restore effect below. That effect
  // must only run when the URL itself changes: listing searchQuery or
  // selectedFilters as dependencies made every keystroke re-run it, and
  // it snapped the input back to the not-yet-updated URL (the write-back
  // is debounced by 350 ms).
  const searchQueryRef = useRef(searchQuery)
  const selectedFiltersRef = useRef(selectedFilters)
  // URLs this component has written with router.replace that the router has
  // not reported back yet. The router updates searchParams a moment after the
  // call, and the user may have typed more in the meantime. Without this, that
  // late update looks like a navigation and the restore effect would snap the
  // input back to the older text, dropping the newest keystrokes.
  const pendingWritesRef = useRef<string[]>([])

  useEffect(() => {
    searchQueryRef.current = searchQuery
    selectedFiltersRef.current = selectedFilters
  })

  useEffect(() => {
    const currentUrlParams = searchParams.toString()
    const pendingIndex = pendingWritesRef.current.indexOf(currentUrlParams)
    if (pendingIndex !== -1) {
      // Our own write coming back, not a navigation: keep local state.
      pendingWritesRef.current.splice(0, pendingIndex + 1)
      return
    }
    // A real navigation (back/forward): anything still pending is stale.
    pendingWritesRef.current = []

    const nextQuery = searchParams.get("q") ?? ""
    const nextFilters = filtersFromSearchParams(searchParams)
    let changed = false
    if (nextQuery !== searchQueryRef.current) {
      setSearchQuery(nextQuery)
      changed = true
    }
    if (!filtersEqual(nextFilters, selectedFiltersRef.current)) {
      setSelectedFilters(nextFilters)
      changed = true
    }
    if (changed) {
      justNavigatedRef.current = true
    }
  }, [searchParams])

  // Write the debounced search state to the URL without adding a history
  // entry or scrolling. Skipped when the URL already matches.
  useEffect(() => {
    const params = buildSearchParams(debouncedSearchQuery, debouncedFilters)
    if (params.toString() === searchParams.toString()) {
      justNavigatedRef.current = false
      return
    }
    if (justNavigatedRef.current) {
      return
    }
    const query = params.toString()
    pendingWritesRef.current.push(query)
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }, [debouncedSearchQuery, debouncedFilters, pathname, router, searchParams])

  useEffect(() => {
    let cancelled = false

    setIsLoading(true)
    setErrorMessage(null)

    loadPrograms()
      .then((data) => {
        if (!cancelled) {
          setPrograms(data)
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error("Failed to load programs:", error)
          setErrorMessage(
            error instanceof SheetLoadError
              ? error.message
              : "We're making some changes right now, sorry for the inconvenience. Please try again soon."
          )
          setPrograms([])
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const handleScroll = () => {
      setShowScrollTop(window.scrollY > 240)
    }

    handleScroll()
    window.addEventListener("scroll", handleScroll, { passive: true })

    return () => window.removeEventListener("scroll", handleScroll)
  }, [])

  const availableFilters = useMemo(() => {
    const locations = new Set<string>()
    const organizations = new Set<string>()
    const tags = new Set<string>()

    programs.forEach((program) => {
      if (program.location) locations.add(program.location)
      if (program.organization) organizations.add(program.organization)
      program.tags.forEach((tag) => tags.add(tag))
    })

    return {
      locations: Array.from(locations),
      organizations: Array.from(organizations),
      tags: Array.from(tags),
      categories: [...PROGRAM_CATEGORIES],
    }
  }, [programs])

  const filteredPrograms = useMemo(() => {
    return programs.filter((program) => {
      if (!matchesSearchQuery(program, debouncedSearchQuery)) {
        return false
      }

      if (debouncedFilters.location.length > 0 && (!program.location || !debouncedFilters.location.includes(program.location))) {
        return false
      }

      if (debouncedFilters.category.length > 0 && (!program.category || !debouncedFilters.category.includes(program.category))) {
        return false
      }

      if (debouncedFilters.organization.length > 0 && !debouncedFilters.organization.includes(program.organization)) {
        return false
      }

      if (debouncedFilters.tags.length > 0 && !debouncedFilters.tags.some((tag) => program.tags.includes(tag))) {
        return false
      }

      return true
    })
  }, [programs, debouncedSearchQuery, debouncedFilters])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [debouncedSearchQuery, debouncedFilters])

  const visiblePrograms = filteredPrograms.slice(0, visibleCount)
  const hasMore = visibleCount < filteredPrograms.length

  useEffect(() => {
    if (!loadMoreRef.current || !hasMore) {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const firstEntry = entries[0]
        if (firstEntry?.isIntersecting) {
          setVisibleCount((prev) => prev + PAGE_SIZE)
        }
      },
      { rootMargin: "120px" }
    )

    observer.observe(loadMoreRef.current)

    return () => observer.disconnect()
  }, [hasMore])

  const clearFilters = () => {
    setSearchQuery("")
    setSelectedFilters({
      location: [],
      category: [],
      organization: [],
      tags: [],
    })
  }

  const hasActiveFilters =
    searchQuery ||
    selectedFilters.location.length > 0 ||
    selectedFilters.category.length > 0 ||
    selectedFilters.organization.length > 0 ||
    selectedFilters.tags.length > 0

  const isInitialLoading = isLoading && programs.length === 0 && !errorMessage
  const showEmptyState = !isLoading && !errorMessage && filteredPrograms.length === 0
  const resultsLabel = isInitialLoading
    ? "Loading programs..."
    : `${filteredPrograms.length} program${filteredPrograms.length !== 1 ? "s" : ""} found`

  return (
    <main className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-border ">
        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="mb-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {LOGO_PATH && <Image src={LOGO_PATH} alt={LOGO_ALT} width={48} height={48} priority />}
              <h1 className="text-3xl font-bold text-foreground">{SITE_HEADING}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {REPO_URL && (
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="View source and contribute on GitHub"
                  title="View source and contribute on GitHub"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  <GitHubMark className="h-5 w-5" />
                </a>
              )}
              <ThemeToggle />
            </div>
          </div>

          {RESOURCE_LINK_URL && (
            <a
              href={RESOURCE_LINK_URL}
              target="_blank"
              rel="noreferrer"
              className="mb-6 flex w-full items-center gap-3 rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-left transition hover:bg-primary/15"
            >
              <GraduationCap aria-hidden="true" className="h-5 w-5 shrink-0 text-primary" />
              <span className="flex flex-wrap items-center gap-x-2">
                <span className="font-semibold text-primary underline-offset-4 hover:underline">
                  {RESOURCE_LINK_LABEL}
                </span>
              </span>
            </a>
          )}

          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search by program name, organization, or keywords..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-border bg-background py-3 pl-12 pr-4 text-foreground placeholder-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-4">
          {/* Filters Sidebar */}
          <aside className="lg:col-span-1">
            <FilterPanel
              selectedFilters={selectedFilters}
              setSelectedFilters={setSelectedFilters}
              filters={availableFilters}
            />
          </aside>

          {/* Results */}
          <div className="lg:col-span-3">
            {/* Active Filters Display */}
            {hasActiveFilters && (
              <div className="mb-6 flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-muted-foreground">Active filters:</span>
                {searchQuery && (
                  <button
                    aria-label={`Remove search: ${searchQuery}`}
                    onClick={() => setSearchQuery("")}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary hover:bg-primary/20"
                  >
                    Search: {searchQuery}
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                )}
                {selectedFilters.location.map((location) => (
                  <button
                    key={location}
                    aria-label={`Remove location filter: ${location}`}
                    onClick={() =>
                      setSelectedFilters({
                        ...selectedFilters,
                        location: selectedFilters.location.filter((value) => value !== location),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary hover:bg-primary/20"
                  >
                    {location}
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                ))}
                {selectedFilters.category.map((category) => (
                  <button
                    key={category}
                    aria-label={`Remove category filter: ${category}`}
                    onClick={() =>
                      setSelectedFilters({
                        ...selectedFilters,
                        category: selectedFilters.category.filter((value) => value !== category),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary hover:bg-primary/20"
                  >
                    {category}
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                ))}
                {selectedFilters.organization.map((organization) => (
                  <button
                    key={organization}
                    aria-label={`Remove organization filter: ${organization}`}
                    onClick={() =>
                      setSelectedFilters({
                        ...selectedFilters,
                        organization: selectedFilters.organization.filter((value) => value !== organization),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary hover:bg-primary/20"
                  >
                    {organization}
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                ))}
                {selectedFilters.tags.map((tag) => (
                  <button
                    key={tag}
                    aria-label={`Remove tag filter: ${tag}`}
                    onClick={() =>
                      setSelectedFilters({
                        ...selectedFilters,
                        tags: selectedFilters.tags.filter((value) => value !== tag),
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-sm text-primary hover:bg-primary/20"
                  >
                    {tag}
                    <X aria-hidden="true" className="h-3 w-3" />
                  </button>
                ))}
                <button onClick={clearFilters} className="text-sm font-medium text-muted-foreground hover:text-foreground">
                  Clear all
                </button>
              </div>
            )}

            {/* Results Count */}
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 aria-live="polite" aria-atomic="true" className="text-lg font-semibold text-foreground">
                  <span>{resultsLabel}</span>
                </h2>
              </div>
            </div>

            {/* Programs Grid */}
            {errorMessage ? (
              <div className="rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
                {errorMessage}
              </div>
            ) : isInitialLoading ? (
              <div className="rounded-lg border border-border bg-card p-12 text-center text-muted-foreground">
                Fetching the latest opportunities...
              </div>
            ) : visiblePrograms.length > 0 ? (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  {visiblePrograms.map((program) => (
                    <ProgramCard key={program.id} program={program} />
                  ))}
                </div>
                <div
                  ref={loadMoreRef}
                  className="mt-8 flex flex-col items-center gap-2 text-sm text-muted-foreground"
                >
                  {hasMore ? (
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                      className="rounded-full border border-border px-4 py-2 font-medium text-foreground transition hover:bg-muted"
                    >
                      Load more programs
                    </button>
                  ) : (
                    <span>You’ve reached the end of the list.</span>
                  )}
                </div>
              </>
            ) : showEmptyState ? (
              <div className="rounded-lg border border-border bg-card p-12 text-center">
                <p className="text-muted-foreground">No programs match your search criteria. Try adjusting your filters.</p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-4 rounded-full border border-border px-4 py-2 text-sm font-medium text-foreground transition hover:bg-muted"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        aria-label="Jump to top"
        className={`fixed bottom-6 right-6 z-50 inline-flex items-center justify-center rounded-full border border-border bg-background/90 p-3 text-foreground shadow-lg backdrop-blur transition-all hover:-translate-y-0.5 hover:bg-background ${
          showScrollTop ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <ArrowUp className="h-4 w-4" />
      </button>
    </main>
  )
}

export default function Home() {
  return (
    <Suspense>
      <HomeContent />
    </Suspense>
  )
}
