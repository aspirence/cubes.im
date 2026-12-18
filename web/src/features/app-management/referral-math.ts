/**
 * The figures Refer & Earn prints above its tabs.
 *
 * Free of React so they can be checked — see check-management-logic. The
 * balance in particular is worth checking: it is the number somebody asks to
 * have paid into their bank.
 */

/** Just enough of a wallet row to add it up. */
export type WalletMovement = { kind: string; amount: number };

/** Just enough of a lead to count it. */
export type ReferralLead = { status: string; cashback: number };

/** Just enough of a withdrawal to know whether it is still holding money. */
export type WithdrawalRequest = { status: string; amount: number };

/** What the reward is worth, as the programme states it. */
export const REFERRAL_REWARD = 3000;

/**
 * What is in the wallet: everything credited, less everything taken out.
 *
 * Read off the movements every time rather than kept beside them. A stored
 * balance is a second place to read one number, and the day a wrongly
 * credited lead is undone it becomes the wrong one.
 */
export function walletBalance(movements: readonly WalletMovement[]): number {
  let balance = 0;
  for (const m of movements) {
    const amount = Number(m.amount);
    if (!Number.isFinite(amount)) continue;
    balance += m.kind === "debit" ? -amount : amount;
  }
  return balance;
}

export type ReferralStats = {
  /** Every lead passed on, whatever became of it. */
  referred: number;
  /** Those that bought. */
  successful: number;
  /** What those purchases earned, before anything was withdrawn. */
  earned: number;
};

/** The three mini-stats, straight off the leads. */
export function referralStats(
  leads: readonly ReferralLead[],
): ReferralStats {
  let successful = 0;
  let earned = 0;
  for (const lead of leads) {
    if (lead.status !== "purchased") continue;
    successful += 1;
    const cashback = Number(lead.cashback);
    if (Number.isFinite(cashback)) earned += cashback;
  }
  return { referred: leads.length, successful, earned };
}

/**
 * What may still be asked for.
 *
 * Money in an open withdrawal request is spoken for: it is still in the
 * wallet, because nothing has left the bank yet, but asking for it twice is
 * how a team ends up paid twice for one referral. A rejected request releases
 * it again; a paid one has already become a debit, so counting it here as well
 * would take it off twice.
 */
export function withdrawable(
  balance: number,
  requests: readonly WithdrawalRequest[],
): number {
  let held = 0;
  for (const r of requests) {
    if (r.status !== "pending" && r.status !== "processing") continue;
    const amount = Number(r.amount);
    if (Number.isFinite(amount)) held += amount;
  }
  return Math.max(0, balance - held);
}
