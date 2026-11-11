import type {
  Member,
  Expense,
  Settlement,
  PairwiseBalance,
  UserBalanceSummary,
  Split,
  SimplifiedDebt,
  SettlementMode,
} from '../types';

/**
 * Converts English digits to Persian numerals
 */
export function toPersianDigits(input: string | number): string {
  if (input === null || input === undefined) return '';
  const str = input.toString();
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return str.replace(/[0-9]/g, (char) => persianDigits[parseInt(char, 10)]);
}

/**
 * Bulletproof numeric helper that parses English, Persian, and Arabic numerals into an integer.
 */
export function parseNumericInput(raw: string): number {
  if (!raw) return 0;
  // Convert Persian (۰-۹) and Arabic (٠-٩) digits to standard ASCII (0-9)
  const ascii = raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[^0-9]/g, '');
  return parseInt(ascii, 10) || 0;
}

/**
 * Formats a numeric amount with thousands separator and Persian digits
 */
export function formatAmount(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = new Intl.NumberFormat('en-US').format(Math.abs(rounded));
  return toPersianDigits(formatted);
}

/**
 * Formats currency in Toman with Persian digits
 */
export function formatToman(amount: number, includeCurrency = true): string {
  const formatted = formatAmount(amount);
  return includeCurrency ? `${formatted} تومان` : formatted;
}

/**
 * Formats relative time in natural Persian
 */
export function formatRelativeTime(dateInput: string | Date): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) {
    return 'همین الان';
  }
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    return `${toPersianDigits(diffInMinutes)} دقیقه پیش`;
  }
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) {
    return `${toPersianDigits(diffInHours)} ساعت پیش`;
  }
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays === 1) {
    return 'دیروز';
  }
  if (diffInDays < 7) {
    return `${toPersianDigits(diffInDays)} روز پیش`;
  }
  const diffInWeeks = Math.floor(diffInDays / 7);
  if (diffInWeeks < 4) {
    return `${toPersianDigits(diffInWeeks)} هفته پیش`;
  }
  
  // Format as readable localized Persian date
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return `${toPersianDigits(diffInDays)} روز پیش`;
  }
}

/**
 * Computes net balance for each member in a room:
 * (Total Paid + Confirmed Settlements Paid) - (Total Share + Confirmed Settlements Received)
 * Positive balance = Creditor (owed money)
 * Negative balance = Debtor (owes money)
 */
export function computeMemberNetBalances(
  members: Member[],
  expenses: Expense[],
  settlements: Settlement[]
): Map<string, number> {
  const netBalances = new Map<string, number>();
  for (const m of members) {
    netBalances.set(m.id, 0);
  }

  // 1. Process expenses: payer is credited (+totalAmount), each split member is debited (-split.amount)
  for (const expense of expenses) {
    const currentPayerBal = netBalances.get(expense.paidById) ?? 0;
    netBalances.set(expense.paidById, currentPayerBal + expense.totalAmount);

    for (const split of expense.splits) {
      const currentSplitBal = netBalances.get(split.memberId) ?? 0;
      netBalances.set(split.memberId, currentSplitBal - split.amount);
    }
  }

  // 2. Process confirmed settlements: payer gets +amount, receiver gets -amount
  for (const settlement of settlements) {
    if (settlement.status !== 'confirmed') {
      continue;
    }

    const currentPayerBal = netBalances.get(settlement.payerId) ?? 0;
    netBalances.set(settlement.payerId, currentPayerBal + settlement.amount);

    const currentRecvBal = netBalances.get(settlement.receiverId) ?? 0;
    netBalances.set(settlement.receiverId, currentRecvBal - settlement.amount);
  }

  return netBalances;
}

/**
 * Computes strictly bilateral (pairwise) net debts for all distinct pairs in the room.
 * For each pair of members (User A, User B), calculates the direct net difference between them.
 * Debts are NEVER shifted, pooled, or transferred across other room members.
 */
export function computeBilateralDebts(
  members: Member[],
  expenses: Expense[],
  settlements: Settlement[]
): SimplifiedDebt[] {
  const bilateralDebts: SimplifiedDebt[] = [];

  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const m1 = members[i];
      const m2 = members[j];

      let m1PaidForM2 = 0;
      let m2PaidForM1 = 0;

      for (const expense of expenses) {
        if (expense.paidById === m1.id) {
          const split = expense.splits.find((s) => s.memberId === m2.id);
          if (split) m1PaidForM2 += split.amount;
        } else if (expense.paidById === m2.id) {
          const split = expense.splits.find((s) => s.memberId === m1.id);
          if (split) m2PaidForM1 += split.amount;
        }
      }

      let m1SettledToM2 = 0;
      let m2SettledToM1 = 0;

      for (const settlement of settlements) {
        if (settlement.status !== 'confirmed') continue;
        if (settlement.payerId === m1.id && settlement.receiverId === m2.id) {
          m1SettledToM2 += settlement.amount;
        } else if (settlement.payerId === m2.id && settlement.receiverId === m1.id) {
          m2SettledToM1 += settlement.amount;
        }
      }

      const net = Math.round((m1PaidForM2 + m1SettledToM2) - (m2PaidForM1 + m2SettledToM1));

      if (net > 0) {
        // m2 owes m1
        bilateralDebts.push({
          debtorId: m2.id,
          debtorName: m2.name,
          creditorId: m1.id,
          creditorName: m1.name,
          amount: net,
        });
      } else if (net < 0) {
        // m1 owes m2
        bilateralDebts.push({
          debtorId: m1.id,
          debtorName: m1.name,
          creditorId: m2.id,
          creditorName: m2.name,
          amount: Math.abs(net),
        });
      }
    }
  }

  return bilateralDebts;
}

// Compatibility export
export const computeBilateralDebtsExport = computeBilateralDebts;

/**
 * Computes simplified debts using the Min-Cash-Flow algorithm.
 * 1. Computes net balance for every member.
 * 2. Members with 0 net balance (including debt cycles like 1 -> 2 -> 3 -> 1) are eliminated.
 * 3. Greedily matches largest debtors with largest creditors to minimize total transactions across the room.
 */
export function computeMinCashFlowDebts(
  members: Member[],
  expenses: Expense[],
  settlements: Settlement[]
): SimplifiedDebt[] {
  const memberMap = new Map<string, Member>(members.map((m) => [m.id, m]));
  const netBalances = computeMemberNetBalances(members, expenses, settlements);

  // Collect non-zero debtors and creditors
  const debtors: { memberId: string; amount: number }[] = [];
  const creditors: { memberId: string; amount: number }[] = [];

  for (const [memberId, balance] of netBalances.entries()) {
    const rounded = Math.round(balance);
    if (rounded < 0) {
      debtors.push({ memberId, amount: Math.abs(rounded) });
    } else if (rounded > 0) {
      creditors.push({ memberId, amount: rounded });
    }
  }

  // Sort descending by amount for optimal greedy matching
  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const simplifiedDebts: SimplifiedDebt[] = [];
  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < debtors.length && cIdx < creditors.length) {
    const debtor = debtors[dIdx];
    const creditor = creditors[cIdx];

    const settleAmount = Math.min(debtor.amount, creditor.amount);

    if (settleAmount > 0) {
      const debtorMember = memberMap.get(debtor.memberId);
      const creditorMember = memberMap.get(creditor.memberId);

      simplifiedDebts.push({
        debtorId: debtor.memberId,
        debtorName: debtorMember?.name || 'نامشخص',
        creditorId: creditor.memberId,
        creditorName: creditorMember?.name || 'نامشخص',
        amount: settleAmount,
      });

      debtor.amount -= settleAmount;
      creditor.amount -= settleAmount;
    }

    if (debtor.amount <= 0) {
      dIdx++;
    }
    if (creditor.amount <= 0) {
      cIdx++;
    }
  }

  return simplifiedDebts;
}

// Canonical export for simplified debts
export const computeSimplifiedDebts = computeMinCashFlowDebts;

/**
 * Computes pairwise balances between current user and all other room members.
 * Supports two settlement architectures:
 * - 'simplified' (Default / Min-Cash-Flow): Eliminates debt cycles and minimizes group transactions.
 * - 'direct' (Strict Bilateral): Shows exact direct shared expenses only between the pair.
 *
 * @param currentUserId - The user whose perspective we are calculating from
 * @param members - All room members
 * @param expenses - All room expenses
 * @param settlements - All room settlements
 * @param mode - 'simplified' | 'direct'
 */
export function computePairwiseBalances(
  currentUserId: string,
  members: Member[],
  expenses: Expense[],
  settlements: Settlement[],
  mode: SettlementMode = 'simplified'
): PairwiseBalance[] {
  const otherMembers = members.filter((m) => m.id !== currentUserId);

  if (mode === 'simplified') {
    const simplifiedDebts = computeMinCashFlowDebts(members, expenses, settlements);

    return otherMembers.map((member) => {
      // Find if this member owes current user in simplified graph
      const owesYou = simplifiedDebts.find(
        (d) => d.debtorId === member.id && d.creditorId === currentUserId
      );

      // Find if current user owes this member in simplified graph
      const youOwe = simplifiedDebts.find(
        (d) => d.debtorId === currentUserId && d.creditorId === member.id
      );

      let netBalance = 0;
      let status: 'owes_you' | 'you_owe' | 'settled' = 'settled';

      if (owesYou && owesYou.amount > 0) {
        netBalance = owesYou.amount;
        status = 'owes_you';
      } else if (youOwe && youOwe.amount > 0) {
        netBalance = -youOwe.amount;
        status = 'you_owe';
      }

      return {
        memberId: member.id,
        memberName: member.name,
        memberAvatar: member.avatarUrl,
        memberColor: member.color,
        memberIsActive: member.isActive,
        cardNumber: member.cardNumber,
        bankName: member.bankName,
        amount: netBalance,
        status,
      };
    });
  }

  // mode === 'direct': Strictly direct bilateral pairwise netting
  return otherMembers.map((member) => {
    let currentPaidForMember = 0;
    let memberPaidForCurrent = 0;

    // 1. Process direct expenses between current user and this member
    for (const expense of expenses) {
      if (expense.paidById === currentUserId) {
        const split = expense.splits.find((s) => s.memberId === member.id);
        if (split) {
          currentPaidForMember += split.amount;
        }
      } else if (expense.paidById === member.id) {
        const split = expense.splits.find((s) => s.memberId === currentUserId);
        if (split) {
          memberPaidForCurrent += split.amount;
        }
      }
    }

    // 2. Process direct confirmed settlements between current user and this member
    let currentSettledToMember = 0;
    let memberSettledToCurrent = 0;

    for (const settlement of settlements) {
      if (settlement.status !== 'confirmed') {
        continue;
      }

      if (settlement.payerId === currentUserId && settlement.receiverId === member.id) {
        currentSettledToMember += settlement.amount;
      } else if (settlement.payerId === member.id && settlement.receiverId === currentUserId) {
        memberSettledToCurrent += settlement.amount;
      }
    }

    const netBalance = Math.round(
      (currentPaidForMember + currentSettledToMember) - (memberPaidForCurrent + memberSettledToCurrent)
    );

    let status: 'owes_you' | 'you_owe' | 'settled' = 'settled';
    if (netBalance > 0) {
      status = 'owes_you';
    } else if (netBalance < 0) {
      status = 'you_owe';
    }

    return {
      memberId: member.id,
      memberName: member.name,
      memberAvatar: member.avatarUrl,
      memberColor: member.color,
      memberIsActive: member.isActive,
      cardNumber: member.cardNumber,
      bankName: member.bankName,
      amount: netBalance,
      status,
    };
  });
}

/**
 * Computes high-level balance overview (Total lent, Total owed, Net balance)
 * for a user based on their pairwise balances.
 */
export function computeUserSummary(pairwiseBalances: PairwiseBalance[]): UserBalanceSummary {
  let totalLent = 0;
  let totalOwed = 0;

  for (const pb of pairwiseBalances) {
    if (pb.amount > 0) {
      totalLent += pb.amount;
    } else if (pb.amount < 0) {
      totalOwed += Math.abs(pb.amount);
    }
  }

  return {
    totalLent,
    totalOwed,
    netBalance: totalLent - totalOwed,
  };
}

/**
 * Splits an expense equally among selected members, ensuring the exact total
 * is matched without loss due to integer division.
 */
export function calculateEqualSplits(
  totalAmount: number,
  selectedMemberIds: string[]
): Split[] {
  if (!selectedMemberIds.length || totalAmount <= 0) {
    return [];
  }

  const count = selectedMemberIds.length;
  const baseShare = Math.floor(totalAmount / count);
  let remainder = totalAmount - baseShare * count;

  return selectedMemberIds.map((memberId) => {
    // Distribute the 1-toman remainder across the first few members
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder--;

    const amount = baseShare + extra;
    const percentage = Number(((amount / totalAmount) * 100).toFixed(1));

    return {
      memberId,
      amount,
      percentage,
    };
  });
}

// Compatibility export
export const calculateSplitShares = calculateEqualSplits;

/**
 * Validates and computes exact amount splits.
 * Checks that the sum of exact amounts precisely matches totalAmount.
 */
export function calculateExactSplits(
  totalAmount: number,
  memberAmounts: Record<string, number>
): {
  splits: Split[];
  totalAllocated: number;
  remaining: number;
  isValid: boolean;
} {
  const memberIds = Object.keys(memberAmounts);
  let totalAllocated = 0;

  for (const id of memberIds) {
    totalAllocated += Math.max(0, Math.round(memberAmounts[id] || 0));
  }

  const remaining = totalAmount - totalAllocated;
  const isValid = totalAmount > 0 && remaining === 0;

  const splits: Split[] = memberIds
    .filter((id) => (memberAmounts[id] || 0) > 0)
    .map((memberId) => {
      const amount = Math.max(0, Math.round(memberAmounts[memberId] || 0));
      const percentage = totalAmount > 0 ? Number(((amount / totalAmount) * 100).toFixed(1)) : 0;
      return {
        memberId,
        amount,
        percentage,
        isFixed: true,
      };
    });

  return {
    splits,
    totalAllocated,
    remaining,
    isValid,
  };
}

/**
 * Computes splits based on percentages entered by the user.
 * Validates that percentages sum to 100% and cleanly distributes single-toman
 * rounding remainders to prevent financial discrepancy.
 */
export function calculatePercentageSplits(
  totalAmount: number,
  memberPercentages: Record<string, number>
): {
  splits: Split[];
  totalPercentage: number;
  isValid: boolean;
} {
  const memberIds = Object.keys(memberPercentages);
  let totalPercentage = 0;

  for (const id of memberIds) {
    totalPercentage += memberPercentages[id] || 0;
  }

  // Rounded to 2 decimals for floating point tolerance (e.g. 33.33 + 33.33 + 33.34 = 100)
  const isValid = totalAmount > 0 && Math.abs(totalPercentage - 100) < 0.05;

  if (!isValid || totalAmount <= 0) {
    const rawSplits: Split[] = memberIds
      .filter((id) => (memberPercentages[id] || 0) > 0)
      .map((memberId) => {
        const pct = memberPercentages[memberId] || 0;
        const amount = Math.round((totalAmount * pct) / 100);
        return {
          memberId,
          amount,
          percentage: pct,
        };
      });
    return { splits: rawSplits, totalPercentage, isValid: false };
  }

  // Calculate base amounts and track fractional remainders
  const allocations = memberIds
    .filter((id) => (memberPercentages[id] || 0) > 0)
    .map((memberId) => {
      const pct = memberPercentages[memberId] || 0;
      const exactAmount = (totalAmount * pct) / 100;
      const baseAmount = Math.floor(exactAmount);
      const frac = exactAmount - baseAmount;
      return { memberId, pct, baseAmount, frac };
    });

  const sumBase = allocations.reduce((acc, a) => acc + a.baseAmount, 0);
  let remainder = totalAmount - sumBase;

  // Distribute remainder tomans to items with highest fractional parts
  allocations.sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < allocations.length && remainder > 0; i++) {
    allocations[i].baseAmount += 1;
    remainder--;
  }

  const splits: Split[] = allocations.map((a) => ({
    memberId: a.memberId,
    amount: a.baseAmount,
    percentage: a.pct,
  }));

  return {
    splits,
    totalPercentage: 100,
    isValid: true,
  };
}

/**
 * Computes splits based on integer shares / ratios (e.g. 1 share vs 2 shares).
 * Distributes fractional remainder tomans cleanly so sum matches totalAmount exactly.
 */
export function calculateSharesSplits(
  totalAmount: number,
  memberShares: Record<string, number>
): {
  splits: Split[];
  totalShares: number;
  isValid: boolean;
} {
  const memberIds = Object.keys(memberShares);
  let totalShares = 0;

  for (const id of memberIds) {
    const s = memberShares[id] || 0;
    if (s > 0) totalShares += s;
  }

  const isValid = totalAmount > 0 && totalShares > 0;

  if (!isValid) {
    return { splits: [], totalShares, isValid: false };
  }

  const active = memberIds
    .filter((id) => (memberShares[id] || 0) > 0)
    .map((memberId) => {
      const shares = memberShares[memberId];
      const exactAmount = (totalAmount * shares) / totalShares;
      const baseAmount = Math.floor(exactAmount);
      const frac = exactAmount - baseAmount;
      return { memberId, shares, baseAmount, frac };
    });

  const sumBase = active.reduce((acc, a) => acc + a.baseAmount, 0);
  let remainder = totalAmount - sumBase;

  // Distribute remainder tomans to items with largest fractional components
  active.sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < active.length && remainder > 0; i++) {
    active[i].baseAmount += 1;
    remainder--;
  }

  const splits: Split[] = active.map((a) => ({
    memberId: a.memberId,
    amount: a.baseAmount,
    percentage: Number(((a.baseAmount / totalAmount) * 100).toFixed(1)),
    shares: a.shares,
  }));

  return {
    splits,
    totalShares,
    isValid: true,
  };
}
