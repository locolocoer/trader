import { describe, expect, it } from "vitest";
import { cashAccountCalibrateInputSchema } from "@trader/shared/contracts/cash";

describe("现金账户校准输入", () => {
  it("只接受非负有限余额", () => {
    expect(cashAccountCalibrateInputSchema.safeParse({ balance: 0 }).success).toBe(true);
    expect(cashAccountCalibrateInputSchema.safeParse({ balance: 1234.56 }).success).toBe(true);
    expect(cashAccountCalibrateInputSchema.safeParse({ balance: -1 }).success).toBe(false);
    expect(cashAccountCalibrateInputSchema.safeParse({ balance: Number.NaN }).success).toBe(false);
  });
});
