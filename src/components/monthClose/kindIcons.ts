import type { ComponentType } from 'react';
import { Banknote, Calculator, ClipboardCheck, Hand, Lock, Send, ShieldCheck } from 'lucide-react';
import type { DeskKind } from '@/lib/monthClose/rules';

/** One icon per kind of desk, the same in the master and on the Month Close screen. */
export const KIND_ICON: Record<DeskKind, ComponentType<{ size?: number; className?: string }>> = {
  SUBMIT: ClipboardCheck,
  LOCK: Lock,
  SALARY: Calculator,
  APPROVE: ShieldCheck,
  PAY: Banknote,
  PUBLISH: Send,
  MANUAL: Hand,
};

export const kindIcon = (kind: string) => KIND_ICON[kind as DeskKind] ?? Hand;
