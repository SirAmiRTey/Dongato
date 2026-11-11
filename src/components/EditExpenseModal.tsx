/* eslint-disable react-hooks/set-state-in-effect */
import React, { useState, useEffect, useId, useRef, useMemo } from 'react';
import {
  X,
  Edit3,
  Users,
  Check,
  ShoppingBag,
  Utensils,
  Sparkles,
  Wifi,
  Film,
  Car,
  CircleDollarSign,
  Upload,
  Paperclip,
  Loader2,
  Trash2,
  Equal,
  Coins,
  Percent,
  PieChart,
  Plus,
  Minus,
  AlertCircle,
} from 'lucide-react';
import type { Member, Expense, ExpenseCategory, SplitType } from '../types';
import {
  calculateEqualSplits,
  calculateExactSplits,
  calculatePercentageSplits,
  calculateSharesSplits,
  formatToman,
  toPersianDigits,
  parseNumericInput,
  formatAmount,
} from '../lib/calculations';
import { uploadReceiptImage } from '../services/api';

interface EditExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  expense: Expense | null;
  members: Member[];
  currentUserId: string;
  onUpdateExpense: (updatedData: {
    title: string;
    totalAmount: number;
    paidById: string;
    category: ExpenseCategory;
    splits: { memberId: string; amount: number; percentage?: number; shares?: number }[];
    notes?: string;
    receiptUrl?: string;
  }) => void;
}

const CATEGORIES: { id: ExpenseCategory; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'groceries', label: 'سوپرمارکت', icon: ShoppingBag },
  { id: 'food', label: 'غذا و رستوران', icon: Utensils },
  { id: 'cleaning', label: 'نظافت و شوینده', icon: Sparkles },
  { id: 'utilities', label: 'اینترنت و قبوض', icon: Wifi },
  { id: 'entertainment', label: 'تفریح و بازی', icon: Film },
  { id: 'transport', label: 'رفت‌وآمد', icon: Car },
  { id: 'other', label: 'متفرقه', icon: CircleDollarSign },
];

const PRESET_AMOUNTS = [50000, 100000, 200000];

export const EditExpenseModal: React.FC<EditExpenseModalProps> = ({
  isOpen,
  onClose,
  roomId,
  expense,
  members,
  currentUserId,
  onUpdateExpense,
}) => {
  const modalTitleId = useId();
  const activeMembers = members.filter((m) => m.isActive);

  const [title, setTitle] = useState('');
  const [rawAmount, setRawAmount] = useState('');
  const [paidById, setPaidById] = useState(currentUserId);
  const [category, setCategory] = useState<ExpenseCategory>('groceries');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [exactAmounts, setExactAmounts] = useState<Record<string, number>>({});
  const [percentages, setPercentages] = useState<Record<string, number>>({});
  const [shares, setShares] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptName, setReceiptName] = useState<string>('');
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const activeMemberIds = members.filter((m) => m.isActive).map((m) => m.id);

      if (expense) {
        setTitle(expense.title);
        setRawAmount(expense.totalAmount.toString());
        setPaidById(expense.paidById);
        setCategory(expense.category);
        const existingSplits = expense.splits?.map((s) => s.memberId) || [];
        const validSplits = existingSplits.filter((id) =>
          members.some((m) => m.id === id && m.isActive)
        );
        const effectiveMembers = validSplits.length > 0 ? validSplits : activeMemberIds;
        setSelectedMemberIds(effectiveMembers);

        // Detect split mode and populate existing allocations
        const initialShares: Record<string, number> = {};
        const initialPcts: Record<string, number> = {};
        const initialExact: Record<string, number> = {};

        activeMemberIds.forEach((id) => {
          initialShares[id] = 1;
          initialPcts[id] = 0;
          initialExact[id] = 0;
        });

        let detectedMode: SplitType = 'equal';
        if (expense.splits && expense.splits.length > 0) {
          const hasShares = expense.splits.some((s) => s.shares !== undefined && s.shares > 0);
          const hasPercentages = expense.splits.some((s) => s.percentage !== undefined && s.percentage > 0);
          const amounts = expense.splits.map((s) => s.amount);
          const allEqual = amounts.every((a) => a === amounts[0]);

          expense.splits.forEach((s) => {
            initialExact[s.memberId] = s.amount;
            if (s.percentage !== undefined) initialPcts[s.memberId] = s.percentage;
            if (s.shares !== undefined) initialShares[s.memberId] = s.shares;
          });

          if (hasShares) {
            detectedMode = 'shares';
          } else if (hasPercentages && !allEqual) {
            detectedMode = 'percentage';
          } else if (!allEqual) {
            detectedMode = 'exact';
          } else {
            detectedMode = 'equal';
          }
        }

        setShares(initialShares);
        setPercentages(initialPcts);
        setExactAmounts(initialExact);
        setSplitType(detectedMode);

        setNotes(expense.notes || '');
        setReceiptUrl(expense.receiptUrl || null);
        setReceiptName(expense.receiptUrl ? 'فاکتور پیوست‌شده' : '');
      } else {
        setSelectedMemberIds(activeMemberIds);
        setSplitType('equal');
      }
      setReceiptError(null);
      setError(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, expense, members]);

  const numericAmount = parseNumericInput(rawAmount);

  const computedSplits = useMemo(() => {
    if (splitType === 'equal') {
      const res = calculateEqualSplits(numericAmount, selectedMemberIds);
      return {
        splits: res,
        totalAllocated: numericAmount,
        remaining: 0,
        totalPercentage: 100,
        totalShares: selectedMemberIds.length,
        isValid: numericAmount > 0 && selectedMemberIds.length > 0,
        errorMessage: selectedMemberIds.length === 0 ? 'حداقل یک نفر را انتخاب کنید' : null,
      };
    } else if (splitType === 'exact') {
      const res = calculateExactSplits(numericAmount, exactAmounts);
      return {
        splits: res.splits,
        totalAllocated: res.totalAllocated,
        remaining: res.remaining,
        totalPercentage: 100,
        totalShares: 0,
        isValid: res.isValid,
        errorMessage:
          numericAmount <= 0
            ? 'لطفاً مبلغ کل فاکتور را وارد کنید'
            : res.remaining !== 0
            ? res.remaining > 0
              ? `${formatToman(res.remaining)} هنوز تخصیص داده نشده است`
              : `${formatToman(Math.abs(res.remaining))} بیش از کل مبلغ فاکتور است`
            : null,
      };
    } else if (splitType === 'percentage') {
      const res = calculatePercentageSplits(numericAmount, percentages);
      return {
        splits: res.splits,
        totalAllocated: numericAmount,
        remaining: 0,
        totalPercentage: res.totalPercentage,
        totalShares: 0,
        isValid: res.isValid,
        errorMessage:
          numericAmount <= 0
            ? 'لطفاً مبلغ کل فاکتور را وارد کنید'
            : !res.isValid
            ? `مجموع درصدها باید ۱۰۰٪ باشد (در حال حاضر ${toPersianDigits(res.totalPercentage)}٪)`
            : null,
      };
    } else {
      const res = calculateSharesSplits(numericAmount, shares);
      return {
        splits: res.splits,
        totalAllocated: numericAmount,
        remaining: 0,
        totalPercentage: 100,
        totalShares: res.totalShares,
        isValid: res.isValid,
        errorMessage:
          numericAmount <= 0
            ? 'لطفاً مبلغ کل فاکتور را وارد کنید'
            : res.totalShares <= 0
            ? 'مجموع سهام باید حداقل ۱ سهم باشد'
            : null,
      };
    }
  }, [splitType, numericAmount, selectedMemberIds, exactAmounts, percentages, shares]);

  const splits = computedSplits.splits;
  const perPersonAmount = splits.length > 0 ? splits[0].amount : 0;

  const handleTabSwitch = (newType: SplitType) => {
    if (newType === splitType) return;
    setError(null);

    if (newType === 'exact') {
      const currentSum = Object.values(exactAmounts).reduce((a, b) => a + b, 0);
      if (currentSum === 0 && numericAmount > 0 && selectedMemberIds.length > 0) {
        const equalShares = calculateEqualSplits(numericAmount, selectedMemberIds);
        const nextExact: Record<string, number> = {};
        equalShares.forEach((s) => {
          nextExact[s.memberId] = s.amount;
        });
        setExactAmounts(nextExact);
      }
    } else if (newType === 'percentage') {
      const currentSum = Object.values(percentages).reduce((a, b) => a + b, 0);
      if (currentSum === 0 && selectedMemberIds.length > 0) {
        const nextPcts: Record<string, number> = {};
        const count = selectedMemberIds.length;
        const basePct = Math.floor(100 / count);
        let rem = 100 - basePct * count;
        selectedMemberIds.forEach((id) => {
          const extra = rem > 0 ? 1 : 0;
          if (rem > 0) rem--;
          nextPcts[id] = basePct + extra;
        });
        setPercentages(nextPcts);
      }
    } else if (newType === 'shares') {
      const nextShares: Record<string, number> = { ...shares };
      selectedMemberIds.forEach((id) => {
        if (!nextShares[id] || nextShares[id] <= 0) {
          nextShares[id] = 1;
        }
      });
      setShares(nextShares);
    }

    setSplitType(newType);
  };

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const rawVal = input.value;
    const cursorPosition = input.selectionStart || 0;

    // Count how many numeric digits were before the cursor
    const textBeforeCursor = rawVal.slice(0, cursorPosition);
    const digitsBeforeCursor = (textBeforeCursor.match(/[0-9۰-۹٠-٩]/g) || []).length;

    const num = parseNumericInput(rawVal);
    const nextRaw = num === 0 && !rawVal.match(/[0-9۰-۹٠-٩]/) ? '' : num.toString();
    setRawAmount(nextRaw);

    // Restore cursor position seamlessly in the formatted value
    requestAnimationFrame(() => {
      if (!input) return;
      const formatted = num > 0 ? formatAmount(num) : '';
      let targetCursor = 0;
      let count = 0;
      for (let i = 0; i < formatted.length; i++) {
        if (/[0-9۰-۹٠-٩]/.test(formatted[i])) {
          count++;
          if (count === digitsBeforeCursor) {
            targetCursor = i + 1;
            break;
          }
        }
      }
      if (digitsBeforeCursor === 0) {
        targetCursor = 0;
      } else if (count < digitsBeforeCursor) {
        targetCursor = formatted.length;
      }
      try {
        input.setSelectionRange(targetCursor, targetCursor);
      } catch {
        // ignore
      }
    });
  };

  const handleAmountKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      const input = e.currentTarget;
      const { selectionStart, selectionEnd, value } = input;
      if (selectionStart === selectionEnd && selectionStart !== null && selectionStart > 0) {
        const prevChar = value[selectionStart - 1];
        if (prevChar === ',' || prevChar === '،' || prevChar === ' ') {
          e.preventDefault();
          const newValue = value.slice(0, selectionStart - 2) + value.slice(selectionStart);
          const num = parseNumericInput(newValue);
          setRawAmount(num === 0 && !newValue.match(/[0-9۰-۹٠-٩]/) ? '' : num.toString());
        }
      }
    }
  };

  const handleToggleMember = (id: string) => {
    setSelectedMemberIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) {
          setError('حداقل یک نفر باید در تقسیم دنگ سهیم باشد');
          return prev;
        }
        setError(null);
        return prev.filter((mId) => mId !== id);
      } else {
        setError(null);
        return [...prev, id];
      }
    });
  };

  const handleSelectAll = () => {
    setSelectedMemberIds(activeMembers.map((m) => m.id));
    setError(null);
  };

  const handleAddPreset = (amount: number) => {
    const nextAmount = (numericAmount + amount).toString();
    setRawAmount(nextAmount);
  };

  const handleExactAmountChange = (memberId: string, val: string) => {
    const num = parseNumericInput(val);
    setExactAmounts((prev) => ({
      ...prev,
      [memberId]: num,
    }));
  };

  const handleAssignRemaining = (memberId: string) => {
    const currentAllocated = Object.entries(exactAmounts).reduce(
      (sum, [id, amt]) => sum + (id === memberId ? 0 : amt),
      0
    );
    const needed = Math.max(0, numericAmount - currentAllocated);
    setExactAmounts((prev) => ({
      ...prev,
      [memberId]: needed,
    }));
  };

  const handlePercentageChange = (memberId: string, val: string) => {
    const cleaned = val
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
      .replace(/[^0-9.]/g, '');
    const num = parseFloat(cleaned) || 0;
    setPercentages((prev) => ({
      ...prev,
      [memberId]: num,
    }));
  };

  const handleFillRemainingPercentage = () => {
    const active = activeMembers.map((m) => m.id);
    const count = active.length;
    if (count === 0) return;
    const basePct = Math.floor(100 / count);
    let rem = 100 - basePct * count;
    const nextPcts: Record<string, number> = {};
    active.forEach((id) => {
      const extra = rem > 0 ? 1 : 0;
      if (rem > 0) rem--;
      nextPcts[id] = basePct + extra;
    });
    setPercentages(nextPcts);
  };

  const handleShareChange = (memberId: string, delta: number) => {
    setShares((prev) => {
      const current = prev[memberId] !== undefined ? prev[memberId] : 1;
      const next = Math.max(0, current + delta);
      return { ...prev, [memberId]: next };
    });
  };

  const handleFileProcess = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setReceiptError('تنها فایل‌های تصویری (JPG, PNG, WebP) مجاز هستند.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setReceiptError('حداکثر حجم مجاز تصویر ۵ مگابایت است.');
      return;
    }

    setReceiptError(null);
    setIsUploadingReceipt(true);
    setReceiptName(file.name);

    try {
      const url = await uploadReceiptImage(file, roomId);
      setReceiptUrl(url);
    } catch (err: unknown) {
      setReceiptError(err instanceof Error ? err.message : 'خطا در بارگذاری تصویر فاکتور');
    } finally {
      setIsUploadingReceipt(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('لطفاً عنوان هزینه را وارد کنید');
      return;
    }
    if (numericAmount <= 0) {
      setError('لطفاً مبلغ معتبری وارد کنید');
      return;
    }
    if (!computedSplits.isValid) {
      setError(computedSplits.errorMessage || 'لطفاً تقسیم دنگ‌ها را کامل و معتبر کنید');
      return;
    }
    if (splits.length === 0) {
      setError('حداقل یک نفر باید در تقسیم دنگ سهیم باشد');
      return;
    }

    onUpdateExpense({
      title: title.trim(),
      totalAmount: numericAmount,
      paidById,
      category,
      splits,
      notes: notes.trim() || undefined,
      receiptUrl: receiptUrl || undefined,
    });

    onClose();
  };

  if (!isOpen || !expense) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={modalTitleId}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-lg bg-[#141d38] border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700/50 bg-[#172242]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <Edit3 className="w-5 h-5" />
            </div>
            <div>
              <h2 id={modalTitleId} className="text-lg font-bold text-white">ویرایش هزینه</h2>
              <p className="text-xs text-slate-400">تغییرات در دفتر رویدادهای اتاق ثبت و حساب‌ها مجدداً محاسبه می‌شوند</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/50 transition-colors"
            aria-label="بستن پنجره"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 text-sm rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300">
              {error}
            </div>
          )}

          {/* Title */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              عنوان هزینه <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#0b132b] border border-slate-700 rounded-xl text-white focus:outline-none focus:border-blue-500 transition-all text-sm"
            />
          </div>

          {/* Amount */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-300">
                مبلغ کل (تومان) <span className="text-rose-400">*</span>
              </label>
              {numericAmount > 0 && (
                <span className="text-xs font-semibold text-blue-400">
                  {formatToman(numericAmount)}
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
                required
                value={numericAmount > 0 ? formatAmount(numericAmount) : ''}
                onChange={handleAmountChange}
                onKeyDown={handleAmountKeyDown}
                placeholder="مبلغ جدید به تومان..."
                className="w-full px-4 py-3 bg-[#0b132b] border border-slate-700 rounded-xl text-white focus:outline-none focus:border-blue-500 transition-all text-base font-semibold"
              />
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">
                تومان
              </span>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap gap-1.5 mt-2">
              {PRESET_AMOUNTS.map((amt) => (
                <button
                  type="button"
                  key={amt}
                  onClick={() => handleAddPreset(amt)}
                  className="px-2.5 py-1 text-xs rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 transition-colors"
                >
                  +{toPersianDigits(amt / 1000)} هزار
                </button>
              ))}
            </div>
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-2">دسته‌بندی</label>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const isSelected = category === cat.id;
                return (
                  <button
                    type="button"
                    key={cat.id}
                    onClick={() => setCategory(cat.id)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                      isSelected
                        ? 'bg-blue-500/20 border border-blue-500 text-blue-300 shadow-sm'
                        : 'bg-slate-800/60 border border-slate-700/60 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Payer Dropdown */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              پرداخت‌کننده <span className="text-rose-400">*</span>
            </label>
            <select
              value={paidById}
              onChange={(e) => setPaidById(e.target.value)}
              className="w-full px-4 py-2.5 bg-[#0b132b] border border-slate-700 rounded-xl text-white focus:outline-none focus:border-blue-500 transition-all text-sm"
            >
              {activeMembers.map((member) => (
                <option key={member.id} value={member.id} className="bg-[#141d38] text-white">
                  {member.name} {member.id === currentUserId ? '(شما)' : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Split Mode Selector & Input Views */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                روش تقسیم دنگ
              </label>
              {splitType === 'equal' && (
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-xs text-blue-400 hover:text-blue-300 underline underline-offset-4"
                >
                  انتخاب همه ({toPersianDigits(activeMembers.length)} نفر)
                </button>
              )}
            </div>

            {/* Segmented Tab Bar */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-[#0b132b] rounded-xl border border-slate-700/70 mb-3">
              <button
                type="button"
                onClick={() => handleTabSwitch('equal')}
                className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-xs font-bold transition-all ${
                  splitType === 'equal'
                    ? 'bg-blue-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Equal className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">مساوی</span>
              </button>
              <button
                type="button"
                onClick={() => handleTabSwitch('exact')}
                className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-xs font-bold transition-all ${
                  splitType === 'exact'
                    ? 'bg-blue-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Coins className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">مبلغ دقیق</span>
              </button>
              <button
                type="button"
                onClick={() => handleTabSwitch('percentage')}
                className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-xs font-bold transition-all ${
                  splitType === 'percentage'
                    ? 'bg-blue-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Percent className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">درصدی</span>
              </button>
              <button
                type="button"
                onClick={() => handleTabSwitch('shares')}
                className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-xs font-bold transition-all ${
                  splitType === 'shares'
                    ? 'bg-blue-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <PieChart className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">ضریب/سهم</span>
              </button>
            </div>

            {/* TAB 1: EQUAL */}
            {splitType === 'equal' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {activeMembers.map((member) => {
                    const isSelected = selectedMemberIds.includes(member.id);
                    return (
                      <button
                        type="button"
                        key={member.id}
                        onClick={() => handleToggleMember(member.id)}
                        className={`flex items-center justify-between p-2.5 rounded-xl border text-right transition-all ${
                          isSelected
                            ? 'bg-blue-950/30 border-blue-500/50 text-blue-200'
                            : 'bg-slate-800/40 border-slate-700/50 text-slate-400 opacity-60 hover:opacity-80'
                        }`}
                      >
                        <div className="flex items-center gap-2 overflow-hidden">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 bg-gradient-to-br ${
                              member.color || 'from-blue-500 to-indigo-600'
                            }`}
                          >
                            {member.name.slice(0, 1)}
                          </div>
                          <span className="text-xs font-medium truncate">
                            {member.name} {member.id === currentUserId ? '(شما)' : ''}
                          </span>
                        </div>
                        <div
                          className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-blue-500 text-slate-950' : 'border border-slate-600'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {numericAmount > 0 && selectedMemberIds.length > 0 && (
                  <div className="mt-3 p-3.5 rounded-xl bg-[#0b132b] border border-blue-500/30 flex items-center justify-between">
                    <div>
                      <span className="text-xs text-slate-400 block">سهم جدید هر فرد</span>
                      <span className="text-sm font-bold text-blue-400">
                        {formatToman(perPersonAmount)}
                      </span>
                    </div>
                    <div className="text-left">
                      <span className="text-xs text-slate-400 block">تعداد افراد سهیم</span>
                      <span className="text-xs font-medium text-slate-200">
                        {toPersianDigits(selectedMemberIds.length)} نفر
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* TAB 2: EXACT AMOUNTS */}
            {splitType === 'exact' && (
              <div className="space-y-2.5">
                <div
                  className={`p-3 rounded-xl border flex items-center justify-between text-xs transition-colors ${
                    numericAmount <= 0
                      ? 'bg-slate-800/40 border-slate-700 text-slate-400'
                      : computedSplits.remaining === 0
                      ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                      : computedSplits.remaining && computedSplits.remaining > 0
                      ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                      : 'bg-rose-950/30 border-rose-500/40 text-rose-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    {computedSplits.remaining === 0 && numericAmount > 0 ? (
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {numericAmount <= 0
                        ? 'ابتدا مبلغ کل فاکتور را در بالا وارد کنید'
                        : computedSplits.remaining === 0
                        ? 'تطابق کامل مبالغ با فاکتور ✓'
                        : computedSplits.remaining && computedSplits.remaining > 0
                        ? `${formatToman(computedSplits.remaining)} هنوز تخصیص نیافته`
                        : `${formatToman(Math.abs(computedSplits.remaining || 0))} مازاد بر کل فاکتور`}
                    </span>
                  </div>
                  <span className="text-[11px] font-bold shrink-0">
                    {formatToman(computedSplits.totalAllocated || 0)} / {formatToman(numericAmount)}
                  </span>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                  {activeMembers.map((member) => {
                    const amount = exactAmounts[member.id] || 0;
                    return (
                      <div
                        key={member.id}
                        className="p-2 rounded-xl bg-slate-800/40 border border-slate-700/60 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 bg-gradient-to-br ${
                              member.color || 'from-blue-500 to-indigo-600'
                            }`}
                          >
                            {member.name.slice(0, 1)}
                          </div>
                          <span className="text-xs font-medium text-slate-200 truncate">
                            {member.name} {member.id === currentUserId ? '(شما)' : ''}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {computedSplits.remaining && computedSplits.remaining > 0 ? (
                            <button
                              type="button"
                              onClick={() => handleAssignRemaining(member.id)}
                              className="text-[10px] text-blue-400 hover:text-blue-300 bg-blue-950/40 border border-blue-500/30 px-2 py-1 rounded-lg transition-colors"
                              title="تخصیص مانده به این فرد"
                            >
                              + مانده
                            </button>
                          ) : null}
                          <div className="relative">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={amount > 0 ? formatAmount(amount) : ''}
                              onChange={(e) => handleExactAmountChange(member.id, e.target.value)}
                              placeholder="۰"
                              className="w-28 sm:w-32 px-2.5 py-1.5 bg-[#0b132b] border border-slate-700 rounded-lg text-white text-xs font-bold text-left focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-400 transition-all placeholder:text-slate-600"
                            />
                            <span className="text-[10px] text-slate-400 absolute left-2 top-2 pointer-events-none">
                              تومان
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 3: PERCENTAGE */}
            {splitType === 'percentage' && (
              <div className="space-y-2.5">
                <div
                  className={`p-3 rounded-xl border flex items-center justify-between text-xs transition-colors ${
                    numericAmount <= 0
                      ? 'bg-slate-800/40 border-slate-700 text-slate-400'
                      : computedSplits.isValid
                      ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                      : 'bg-rose-950/30 border-rose-500/40 text-rose-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    {computedSplits.isValid ? (
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {computedSplits.isValid
                        ? 'مجموع درصدها ۱۰۰٪ و معتبر است ✓'
                        : `مجموع: ${toPersianDigits(computedSplits.totalPercentage || 0)}٪ (باید ۱۰۰٪ باشد)`}
                    </span>
                  </div>
                  {computedSplits.totalPercentage !== 100 && (
                    <button
                      type="button"
                      onClick={handleFillRemainingPercentage}
                      className="text-[11px] font-bold underline text-blue-400 shrink-0"
                    >
                      تقسیم مساوی درصدها
                    </button>
                  )}
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                  {activeMembers.map((member) => {
                    const pct = percentages[member.id] || 0;
                    const calculatedShare =
                      numericAmount > 0 && pct > 0
                        ? Math.round((numericAmount * pct) / 100)
                        : 0;

                    return (
                      <div
                        key={member.id}
                        className="p-2 rounded-xl bg-slate-800/40 border border-slate-700/60 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 bg-gradient-to-br ${
                              member.color || 'from-blue-500 to-indigo-600'
                            }`}
                          >
                            {member.name.slice(0, 1)}
                          </div>
                          <div>
                            <span className="text-xs font-medium text-slate-200 block truncate">
                              {member.name} {member.id === currentUserId ? '(شما)' : ''}
                            </span>
                            {calculatedShare > 0 && (
                              <span className="text-[10px] text-blue-400 font-bold block">
                                {formatToman(calculatedShare)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="relative">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="any"
                              value={pct > 0 ? pct : ''}
                              onChange={(e) => handlePercentageChange(member.id, e.target.value)}
                              placeholder="۰"
                              className="w-20 px-2.5 py-1.5 bg-[#0b132b] border border-slate-700 rounded-lg text-white text-xs font-bold text-left focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-400 transition-all placeholder:text-slate-600"
                            />
                            <span className="text-xs text-slate-400 absolute left-2 top-2 pointer-events-none">
                              ٪
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 4: SHARES / RATIO */}
            {splitType === 'shares' && (
              <div className="space-y-2.5">
                <div className="p-3 rounded-xl border bg-slate-800/40 border-slate-700 flex items-center justify-between text-xs text-slate-300">
                  <div className="flex items-center gap-1.5 font-medium">
                    <PieChart className="w-4 h-4 text-blue-400 shrink-0" />
                    <span>مجموع سهام: {toPersianDigits(computedSplits.totalShares || 0)} سهم</span>
                  </div>
                  {numericAmount > 0 && computedSplits.totalShares && computedSplits.totalShares > 0 ? (
                    <span className="text-[11px] font-bold text-blue-400">
                      هر ۱ سهم = {formatToman(Math.floor(numericAmount / computedSplits.totalShares))}
                    </span>
                  ) : null}
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                  {activeMembers.map((member) => {
                    const s = shares[member.id] !== undefined ? shares[member.id] : 1;
                    const calculatedShare =
                      numericAmount > 0 && computedSplits.totalShares && computedSplits.totalShares > 0 && s > 0
                        ? Math.floor((numericAmount * s) / computedSplits.totalShares)
                        : 0;

                    return (
                      <div
                        key={member.id}
                        className="p-2 rounded-xl bg-slate-800/40 border border-slate-700/60 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 bg-gradient-to-br ${
                              member.color || 'from-blue-500 to-indigo-600'
                            }`}
                          >
                            {member.name.slice(0, 1)}
                          </div>
                          <div>
                            <span className="text-xs font-medium text-slate-200 block truncate">
                              {member.name} {member.id === currentUserId ? '(شما)' : ''}
                            </span>
                            {calculatedShare > 0 && (
                              <span className="text-[10px] text-blue-400 font-bold block">
                                {formatToman(calculatedShare)} ({toPersianDigits(s)} سهم)
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 bg-[#0b132b] p-1 rounded-lg border border-slate-700">
                          <button
                            type="button"
                            onClick={() => handleShareChange(member.id, -1)}
                            disabled={s <= 0}
                            className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-7 text-center font-bold text-xs text-white">
                            {toPersianDigits(s)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleShareChange(member.id, 1)}
                            className="w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              یادداشت یا توضیحات (اختیاری)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-4 py-2 bg-[#0b132b] border border-slate-700 rounded-xl text-white focus:outline-none focus:border-blue-500 transition-all text-xs"
            />
          </div>

          {/* Receipt / Invoice Upload Section */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-blue-400" />
                تصویر رسید یا فاکتور خرید (اختیاری)
              </span>
              <span className="text-[10px] text-slate-500">حداکثر ۵ مگابایت</span>
            </label>

            {receiptUrl ? (
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-700/80 flex items-center gap-3">
                <img
                  src={receiptUrl}
                  alt="رسید خرید"
                  className="w-14 h-14 object-cover rounded-lg border border-slate-700 shrink-0 bg-slate-950 shadow-inner"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-slate-200 truncate">
                    {receiptName || 'رسید ضمیمه‌شده'}
                  </p>
                  <span className="text-[10px] text-blue-400 flex items-center gap-1 mt-0.5">
                    <Check className="w-3 h-3" /> تصویر فاکتور متصل است
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReceiptUrl(null);
                    setReceiptName('');
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="p-1.5 rounded-lg text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                  title="حذف رسید"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleFileProcess(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-3.5 text-center cursor-pointer transition-all ${
                  isDragging
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-slate-700 hover:border-slate-600 bg-[#0b132b]/50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileProcess(file);
                  }}
                />
                {isUploadingReceipt ? (
                  <div className="flex items-center justify-center gap-2 py-1 text-xs text-blue-400 font-medium">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>در حال آماده‌سازی تصویر رسید...</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-center gap-2 py-1 text-xs text-slate-400">
                    <Upload className="w-4 h-4 text-blue-400" />
                    <span>کلیک برای تغییر یا انتخاب عکس فاکتور (Drag & Drop)</span>
                  </div>
                )}
              </div>
            )}

            {receiptError && (
              <p className="text-[11px] text-rose-400 mt-1">{receiptError}</p>
            )}
          </div>

          {/* Action Buttons */}
          <div className="pt-2 flex items-center gap-3">
            <button
              type="submit"
              disabled={isUploadingReceipt}
              className="flex-1 py-3 px-4 rounded-xl bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-blue-500/20 active:scale-[0.98] transition-all"
            >
              ذخیره تغییرات هزینه
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-3 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-sm transition-all"
            >
              انصراف
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
