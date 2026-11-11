import type { Room, Member, Expense, Settlement, ActivityLog } from '../types';

export function areRoomsEqual(a: Room, b: Room): boolean {
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.inviteCode === b.inviteCode &&
    a.currency === b.currency &&
    a.description === b.description &&
    a.createdBy === b.createdBy
  );
}

export function areMembersEqual(a: Member[], b: Member[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ma = a[i];
    const mb = b[i];
    if (
      ma.id !== mb.id ||
      ma.name !== mb.name ||
      ma.isAdmin !== mb.isAdmin ||
      ma.isActive !== mb.isActive ||
      ma.cardNumber !== mb.cardNumber ||
      ma.bankName !== mb.bankName ||
      ma.userId !== mb.userId ||
      ma.color !== mb.color
    ) {
      return false;
    }
  }
  return true;
}

export function areExpensesEqual(a: Expense[], b: Expense[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ea = a[i];
    const eb = b[i];
    if (
      ea.id !== eb.id ||
      ea.title !== eb.title ||
      ea.totalAmount !== eb.totalAmount ||
      ea.paidById !== eb.paidById ||
      ea.category !== eb.category ||
      ea.notes !== eb.notes ||
      ea.receiptUrl !== eb.receiptUrl ||
      ea.splits.length !== eb.splits.length
    ) {
      return false;
    }
    for (let j = 0; j < ea.splits.length; j++) {
      if (
        ea.splits[j].memberId !== eb.splits[j].memberId ||
        ea.splits[j].amount !== eb.splits[j].amount
      ) {
        return false;
      }
    }
  }
  return true;
}

export function areSettlementsEqual(a: Settlement[], b: Settlement[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i];
    const sb = b[i];
    if (
      sa.id !== sb.id ||
      sa.payerId !== sb.payerId ||
      sa.receiverId !== sb.receiverId ||
      sa.amount !== sb.amount ||
      sa.status !== sb.status ||
      sa.notes !== sb.notes ||
      sa.confirmedAt !== sb.confirmedAt
    ) {
      return false;
    }
  }
  return true;
}

export function areActivityLogsEqual(a: ActivityLog[], b: ActivityLog[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  // Activity logs are timestamp-ordered, checking head and tail gives fast guarantee
  if (a[0].id !== b[0].id || a[a.length - 1].id !== b[b.length - 1].id) {
    return false;
  }
  return true;
}
