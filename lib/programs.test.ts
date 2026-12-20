import { describe, expect, it } from "vitest"
import { mapRow, normalizeTags } from "@/lib/programs"

describe("normalizeTags", () => {
  it("splits comma-separated tag strings and trims whitespace", () => {
    expect(normalizeTags("  STEM , college prep, , mentorship  ")).toEqual([
      "STEM",
      "college prep",
      "mentorship",
    ])
  })

  it("normalizes array tags by converting, trimming, and dropping empty entries", () => {
    expect(normalizeTags(["  STEM ", "", "  ", 42, "leadership  "])).toEqual([
      "STEM",
      "42",
      "leadership",
    ])
  })

  it("returns an empty array for non-string, non-array inputs", () => {
    expect(normalizeTags(null)).toEqual([])
    expect(normalizeTags(undefined)).toEqual([])
    expect(normalizeTags(123)).toEqual([])
  })
})

describe("mapRow", () => {
  it("maps a valid row and trims string fields", () => {
    expect(
      mapRow({
        id: "12",
        program: "  Summer Scholars  ",
        organization: "  Youth Center  ",
        location: "  Chicago, IL  ",
        description: "  Hands-on workshops  ",
        link: "  https://example.org  ",
        category: "  STEM  ",
        tags: "coding, robotics",
      })
    ).toEqual({
      id: 12,
      program: "Summer Scholars",
      organization: "Youth Center",
      location: "Chicago, IL",
      description: "Hands-on workshops",
      link: "https://example.org",
      category: "STEM",
      tags: ["coding", "robotics"],
    })
  })

  it("converts empty or whitespace-only optional fields to null", () => {
    expect(
      mapRow({
        id: 5,
        program: "Mentoring",
        organization: "Org",
        location: "   ",
        description: "",
        link: null,
        category: undefined,
        tags: "",
      })
    ).toEqual({
      id: 5,
      program: "Mentoring",
      organization: "Org",
      location: null,
      description: null,
      link: null,
      category: null,
      tags: [],
    })
  })

  it("handles array tags on a row", () => {
    expect(
      mapRow({
        id: 7,
        program: "Arts Lab",
        organization: "Studio",
        tags: [" visual arts ", " design", ""],
      })
    ).toEqual({
      id: 7,
      program: "Arts Lab",
      organization: "Studio",
      location: null,
      description: null,
      link: null,
      category: null,
      tags: ["visual arts", "design"],
    })
  })

  it("skips rows missing an id or with a non-numeric id", () => {
    expect(mapRow({ program: "No ID", organization: "Org" })).toBeNull()
    expect(mapRow({ id: "abc", program: "Bad ID", organization: "Org" })).toBeNull()
    expect(mapRow({ id: Number.NaN, program: "NaN ID", organization: "Org" })).toBeNull()
  })

  it("skips rows with a blank, whitespace-only, or null id", () => {
    expect(mapRow({ id: "", program: "Empty ID", organization: "Org" })).toBeNull()
    expect(mapRow({ id: "   ", program: "Whitespace ID", organization: "Org" })).toBeNull()
    expect(mapRow({ id: null, program: "Null ID", organization: "Org" })).toBeNull()
  })

  it("skips rows that have an id but no program or organization (ids pre-filled ahead of data)", () => {
    expect(mapRow({ id: "500" })).toBeNull()
    expect(mapRow({ id: "500", program: "", organization: "" })).toBeNull()
    expect(mapRow({ id: "500", program: "   ", organization: "Org" })).toBeNull()
    expect(mapRow({ id: "500", program: "Program", organization: "   " })).toBeNull()
  })
})
