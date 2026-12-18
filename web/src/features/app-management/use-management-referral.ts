"use client";

/**
 * Refer & Earn's three lists.
 *
 * Plain team-scoped tables, so they go through the shared collection factory
 * — the wallet's balance is worked out from these rows rather than stored,
 * which is why there is no "balance" hook here to go stale.
 */

import { managementCollection } from "./use-management-collection";

/** The leads a team has passed on, newest referral first. */
export const managementReferrals = managementCollection(
  "app_management_referrals",
  {
    key: "management-referrals",
    order: [{ column: "referred_on", ascending: false }],
    // A lead turning into a purchase credits the wallet, and the mini-stats
    // above the table read both lists.
    alsoInvalidate: ["management-referral-wallet"],
  },
);
export const useManagementReferrals = managementReferrals.useList;
export const useCreateManagementReferral = managementReferrals.useCreate;
export const useUpdateManagementReferral = managementReferrals.useUpdate;
export const useDeleteManagementReferral = managementReferrals.useRemove;

/** Every credit and debit, newest first. The balance is their difference. */
export const managementWallet = managementCollection(
  "app_management_referral_wallet",
  {
    key: "management-referral-wallet",
    order: [{ column: "created_at", ascending: false }],
  },
);
export const useManagementWallet = managementWallet.useList;
export const useCreateManagementWalletEntry = managementWallet.useCreate;
export const useDeleteManagementWalletEntry = managementWallet.useRemove;

/**
 * Requests to move the wallet into a bank.
 *
 * Paying one out writes a debit to the wallet, so this invalidates the wallet
 * alongside itself — otherwise the balance above the tabs would still show the
 * money that has just left.
 */
export const managementWithdrawals = managementCollection(
  "app_management_referral_withdrawals",
  {
    key: "management-referral-withdrawals",
    order: [{ column: "created_at", ascending: false }],
    alsoInvalidate: ["management-referral-wallet"],
  },
);
export const useManagementWithdrawals = managementWithdrawals.useList;
export const useCreateManagementWithdrawal = managementWithdrawals.useCreate;
export const useUpdateManagementWithdrawal = managementWithdrawals.useUpdate;
export const useDeleteManagementWithdrawal = managementWithdrawals.useRemove;
