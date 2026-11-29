import { describe, expect, it } from "vitest";
import { iconOf, nameOf, restOf, SHOWN, TAVILY_ICON } from "./sourceIcon";

describe("a row of sources", () => {
  it("shows two as chips", () => {
    expect(SHOWN).toBe(2);
  });

  it("has no +N while every source has a chip", () => {
    expect(restOf(0)).toBe(0);
    expect(restOf(1)).toBe(0);
    expect(restOf(2)).toBe(0);
  });

  it("counts the rest behind +N", () => {
    expect(restOf(3)).toBe(1);
    expect(restOf(5)).toBe(3);
  });
});

describe("a source's icon (D-023)", () => {
  it("comes from the source's own site", () => {
    expect(iconOf("https://www.mayoclinic.org/diseases-conditions/acl-injury/symptoms-causes/syc-20350738")).toBe("https://www.mayoclinic.org/favicon.ico");
    expect(iconOf("https://orthoinfo.aaos.org/en/diseases--conditions/anterior-cruciate-ligament-acl-injuries")).toBe("https://orthoinfo.aaos.org/favicon.ico");
  });

  it("is asked for where the site keeps it", () => {
    expect(iconOf("https://medlineplus.gov/ency/patientinstructions/000681.htm")).toBe("https://medlineplus.gov/images/favicon.ico");
    expect(iconOf("https://my.clevelandclinic.org/health/diseases/16576-acl-tear")).toBe("https://my.clevelandclinic.org/assets/imgs/favicon.ico");
  });

  it("is never asked for over plain http or from something that is no address", () => {
    expect(iconOf("http://www.nhs.uk/conditions/")).toBeNull();
    expect(iconOf("not an address")).toBeNull();
  });

  it("is Tavily's own for the Tavily mark", () => {
    expect(new URL(TAVILY_ICON).hostname).toBe("www.tavily.com");
  });
});

describe("a source's name on its chip", () => {
  it("is the publisher the route named", () => {
    expect(nameOf({ url: "https://orthoinfo.aaos.org/en/x", publisher: "AAOS OrthoInfo", title: "Anterior Cruciate Ligament (ACL) Injuries - OrthoInfo - AAOS" })).toBe("AAOS OrthoInfo");
  });

  it("is the site when no publisher was named, not the page's title", () => {
    expect(nameOf({ url: "https://www.nhs.uk/conditions/knee-ligament-surgery/", title: "Knee ligament surgery - NHS" })).toBe("nhs.uk");
  });

  it("falls back to the title for an address that cannot be read", () => {
    expect(nameOf({ url: "nowhere", title: "A page" })).toBe("A page");
  });
});
