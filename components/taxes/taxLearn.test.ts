import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reassignStatementEntity } from "@/components/taxes/taxLearn";
import { normalizeOwnerName } from "@/lib/ownerNames";

// Records every write as { table, op, values, filters } and answers with
// no error (or the error set for a table).
function fakeClient(failOn?: string) {
  const calls: Array<{ table: string; op: string; values?: unknown; options?: unknown; filters: Array<[string, unknown]> }> = [];
  const client = {
    from(table: string) {
      const call: (typeof calls)[number] = { table, op: "", filters: [] };
      const result = () => ({ error: failOn === table ? { message: `${table} refused` } : null });
      const chain = {
        eq(col: string, val: unknown) {
          call.filters.push([col, val]);
          return chain;
        },
        then(resolve: (v: unknown) => void) {
          resolve(result());
        },
      };
      return {
        update(values: unknown) {
          Object.assign(call, { op: "update", values });
          calls.push(call);
          return chain;
        },
        delete() {
          call.op = "delete";
          calls.push(call);
          return chain;
        },
        upsert(values: unknown, options: unknown) {
          Object.assign(call, { op: "upsert", values, options });
          calls.push(call);
          return Promise.resolve(result());
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const EDGEHILL_2026 = {
  orgId: "org",
  statementId: "stmt-8060-2026",
  fromEntityId: "trusts",
  toEntityId: "vlm-epm-dmc",
  county: " Lawrence ",
  state: "al",
  accountNumber: "8060",
  taxpayerPrinted: "MARTIN VIRGINA LARKIN MARTIN ELLEN PRATT CARLSON D",
};

describe("reassignStatementEntity", () => {
  it("moves the statement, the account, and the printed spelling to the chosen entity", async () => {
    const { client, calls } = fakeClient();
    expect(await reassignStatementEntity(client, EDGEHILL_2026)).toBeNull();
    expect(calls.map((c) => `${c.table}:${c.op}`)).toEqual(["tax_statements:update", "entity_accounts:upsert", "entity_aliases:update"]);
    expect(calls[0].values).toEqual({ entity_id: "vlm-epm-dmc", entity_evidence: "Set by hand" });
    expect(calls[1].values).toMatchObject({ organization_id: "org", county: "Lawrence", state: "AL", account_number: "8060", entity_id: "vlm-epm-dmc" });
    expect(calls[1].options).toEqual({ onConflict: "organization_id,county,state,account_number" });
    expect(calls[2].values).toEqual({ entity_id: "vlm-epm-dmc" });
    // Only the spelling learned under the OLD entity moves.
    expect(calls[2].filters).toEqual([
      ["organization_id", "org"],
      ["normalized_alias", normalizeOwnerName(EDGEHILL_2026.taxpayerPrinted).normalized],
      ["entity_id", "trusts"],
    ]);
  });

  it("forgets the account and the spelling when set to No entity", async () => {
    const { client, calls } = fakeClient();
    expect(await reassignStatementEntity(client, { ...EDGEHILL_2026, toEntityId: null })).toBeNull();
    expect(calls.map((c) => `${c.table}:${c.op}`)).toEqual(["tax_statements:update", "entity_accounts:delete", "entity_aliases:delete"]);
    expect(calls[0].values).toEqual({ entity_id: null, entity_evidence: null });
    expect(calls[1].filters).toContainEqual(["entity_id", "trusts"]);
  });

  it("registers the account for a statement that had no entity, with no spelling to move", async () => {
    const { client, calls } = fakeClient();
    await reassignStatementEntity(client, { ...EDGEHILL_2026, fromEntityId: null });
    expect(calls.map((c) => `${c.table}:${c.op}`)).toEqual(["tax_statements:update", "entity_accounts:upsert"]);
  });

  it("touches only the statement when the entity is unchanged or there is no account", async () => {
    const same = fakeClient();
    await reassignStatementEntity(same.client, { ...EDGEHILL_2026, toEntityId: "trusts" });
    expect(same.calls.map((c) => c.table)).toEqual(["tax_statements"]);
    const noAccount = fakeClient();
    await reassignStatementEntity(noAccount.client, { ...EDGEHILL_2026, accountNumber: null, taxpayerPrinted: null });
    expect(noAccount.calls.map((c) => c.table)).toEqual(["tax_statements"]);
  });

  it("stops and reports when the statement cannot be saved", async () => {
    const { client, calls } = fakeClient("tax_statements");
    expect(await reassignStatementEntity(client, EDGEHILL_2026)).toBe("tax_statements refused");
    expect(calls).toHaveLength(1);
  });
});
