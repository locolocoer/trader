import { z } from "zod";

/** 现金账户只做定期校准；余额由定投扣款/退回自动调整。 */
export const cashAccountCalibrateInputSchema = z.object({
  balance: z.number().finite().min(0).max(1_000_000_000),
});

export type CashAccountCalibrateInput = z.infer<typeof cashAccountCalibrateInputSchema>;

export type CashAccount = {
  balance: number;
  /** 上次手动校准时间；从未校准时为 null */
  calibratedAt: string | null;
  /** 最近一次变动时间（包括定投自动扣减） */
  updatedAt: string | null;
};
