import type { CounselingProgram } from "@/lib/counseling-programs"

export function matchesSearchQuery(program: CounselingProgram, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) {
    return true
  }

  const haystack = [
    program.program,
    program.organization,
    program.description ?? "",
    program.location ?? "",
    ...program.tags,
  ]
    .join(" ")
    .toLowerCase()

  return terms.every((term) => haystack.includes(term))
}