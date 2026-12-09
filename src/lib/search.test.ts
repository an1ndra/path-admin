import { describe, expect, it } from "vitest";
import { auditSearch, dashboardHref, dashboardSearch, str, usageSearch } from "./search";

describe("str", () => {
  it("takes the first value of a repeated param", () => {
    expect(str(["a", "b"])).toBe("a");
  });

  it("trims and treats blank as absent", () => {
    expect(str("  x  ")).toBe("x");
    expect(str("   ")).toBeUndefined();
    expect(str(undefined)).toBeUndefined();
    expect(str(42)).toBeUndefined();
  });
});

describe("usageSearch", () => {
  it("keeps known windows and drops unknown ones", () => {
    expect(usageSearch({ window: "7d" }).window).toBe("7d");
    expect(usageSearch({ window: "99y" }).window).toBeUndefined();
  });

  it("drops junk page values instead of sending page=NaN", () => {
    expect(usageSearch({ page: "3" }).page).toBe(3);
    expect(usageSearch({ page: "-2" }).page).toBeUndefined();
    expect(usageSearch({ page: "abc" }).page).toBeUndefined();
  });

  it("keeps filters", () => {
    expect(usageSearch({ keyId: "7", endUser: "cust-1" })).toMatchObject({
      keyId: "7",
      endUser: "cust-1",
    });
  });
});

describe("auditSearch", () => {
  it("keeps an exact action filter", () => {
    expect(auditSearch({ action: "key.create", page: "1" })).toEqual({
      action: "key.create",
      page: 1,
    });
  });
});

describe("dashboardSearch", () => {
  it("accepts presets and custom ranges", () => {
    expect(dashboardSearch({ range: "30d" }).range).toBe("30d");
    expect(dashboardSearch({ range: "custom", from: "2026-01-01", to: "2026-01-07" })).toEqual({
      range: "custom",
      from: "2026-01-01",
      to: "2026-01-07",
    });
  });

  it("drops an unknown range", () => {
    expect(dashboardSearch({ range: "forever" }).range).toBeUndefined();
  });
});

describe("dashboardHref", () => {
  it("omits the default range", () => {
    expect(dashboardHref({ range: "24h" })).toBe("/");
  });

  it("keeps custom dates in the link", () => {
    expect(dashboardHref({ range: "custom", from: "2026-01-01", to: "2026-01-07" })).toBe(
      "/?range=custom&from=2026-01-01&to=2026-01-07",
    );
  });

  it("does not add dates to a preset", () => {
    expect(dashboardHref({ range: "7d", from: "2026-01-01", to: "2026-01-07" })).toBe("/?range=7d");
  });
});
