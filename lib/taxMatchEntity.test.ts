import { describe, expect, it } from "vitest";
import { matchEntity, settleEntityByLand, type MatchableEntityRef } from "./taxMatch";

// Martin Trusts sorts first and carries long trust aliases that contain
// every word of shorter personal names; those used to tie at a perfect
// score with the person's own exact alias and win by list order.
const entities: MatchableEntityRef[] = [
  { id: "trusts", name: "Martin Trusts", aliases: ["VIRGINIA LARKIN MARTIN TRUST 25 % AND EL", "MARTIN DONIE NEAL TRUSTEE ETAL LAWSON SYKES MARTIN TRUST"] },
  { id: "vlm", name: "VLM", aliases: ["MARTIN VIRGINIA L"] },
  { id: "vlmdmc", name: "VLM/DMC", aliases: ["MARTIN VIRGINIA LARKIN ETAL"] },
  { id: "alb", name: "Albemarle Corporation", aliases: ["TMLLC", "T M L L C"] },
];
const m = (taxpayer: string) => matchEntity({ taxpayer_name: taxpayer, care_of: null }, entities);

describe("matchEntity prefers an exact alias over a longer name that contains its words", () => {
  it("Virginia L Martin is VLM (Redd), not Martin Trusts", () => {
    expect(m("MARTIN VIRGINIA L").entityId).toBe("vlm");
    expect(m("MARTIN VIRGINIA L").evidence).toBe('"MARTIN VIRGINIA L" matches alias "MARTIN VIRGINIA L" of VLM');
  });
  it("Virginia Larkin Martin et al is VLM/DMC (Mitchell)", () => {
    expect(m("MARTIN VIRGINIA LARKIN ETAL").entityId).toBe("vlmdmc");
  });
  it("TM LLC goes with Albemarle", () => {
    expect(m("TMLLC").entityId).toBe("alb");
  });
  it("a name that only contains another's words is reported as a close spelling, not a match", () => {
    const r = matchEntity({ taxpayer_name: "MARTIN VIRGINIA L", care_of: null }, [entities[0]]);
    expect(r.entityId).toBe("trusts");
    expect(r.evidence).toMatch(/is a close spelling of/);
  });
});

// 2026-12-14: eleven one-parcel Lawrence bills ("Lawrence County 2026
// Property Tax Bill", one bill number each) were all read right, but the
// eight printed to "MARTIN VIRGINIA LARKIN, CARLSON DONIE MARTIN" each
// stopped at "pick an entity": the name fits VLM, VLM/DMC and
// VLM/EPM/DMC alike. Their parcels are on Phinizy, which VLM/DMC owns.
describe("settleEntityByLand", () => {
  const family: MatchableEntityRef[] = [
    { id: "vlm", name: "VLM", aliases: ["MARTIN VIRGINIA L"] },
    { id: "vlmdmc", name: "VLM/DMC", aliases: ["MARTIN VIRGINIA LARKIN ETAL", "MARTIN VIRGINIA LARKIN AND CARLSON DONIE"] },
    { id: "vlmepmdmc", name: "VLM/EPM/DMC", aliases: ["MARTIN VIRGINA LARKIN MARTIN ELLEN PRATT CARLSON D", "MARTIN VIRGINA LARKIN AND MARTIN ELLEN P"] },
    { id: "alb", name: "Albemarle Corporation", aliases: ["BRISCOE MINNIE JEAN"] },
  ];
  const printed = "MARTIN VIRGINIA LARKIN, CARLSON DONIE MARTIN";
  const byName = matchEntity({ taxpayer_name: printed, care_of: null }, family);
  const phinizy = { entityId: "vlmdmc", propertyName: "Phinizy" };

  it("the name alone leaves a pick among the family entities", () => {
    expect(byName.entityId).toBeNull();
    expect(byName.pick).toMatch(/Pick the entity/);
    expect(byName.candidates).toContain("vlmdmc");
  });
  it("parcels all on VLM/DMC land settle it, and say why", () => {
    const r = settleEntityByLand(byName, [phinizy], family);
    expect(r.entityId).toBe("vlmdmc");
    expect(r.pick ?? null).toBeNull();
    expect(r.evidence).toBe(`"${printed}" fits more than one entity; its parcels on Phinizy belong to VLM/DMC`);
  });
  it("land of an entity the name does not fit settles nothing", () => {
    expect(settleEntityByLand(byName, [{ entityId: "alb", propertyName: "Blythe" }], family).entityId).toBeNull();
  });
  it("parcels on two owners' land, or on land with no owner, settle nothing", () => {
    expect(settleEntityByLand(byName, [phinizy, { entityId: "vlm", propertyName: "Redd" }], family).entityId).toBeNull();
    expect(settleEntityByLand(byName, [phinizy, { entityId: null, propertyName: "Leased" }], family).entityId).toBeNull();
    expect(settleEntityByLand(byName, [], family).entityId).toBeNull();
  });
  it("a name that fits no entity is never assigned by land", () => {
    const none = matchEntity({ taxpayer_name: "SMITH JOHN Q", care_of: null }, family);
    expect(settleEntityByLand(none, [phinizy], family).entityId).toBeNull();
  });
  it("a name that already matched is left alone", () => {
    const briscoe = matchEntity({ taxpayer_name: "BRISCOE MINNIE JEAN", care_of: null }, family);
    expect(briscoe.entityId).toBe("alb");
    expect(settleEntityByLand(briscoe, [phinizy], family)).toBe(briscoe);
  });
});
