import { normalizeTodoPriority, TODO_PRIORITY_VALUES, type TodoPriority } from '../../types/todo';

export { normalizeTodoPriority };

export interface TodoPriorityMeta {
  value: TodoPriority;
  label: string;
  tileClass: string;
  selectedTileClass: string;
  stripeClass: string;
  badgeClass: string;
  chipActiveClass: string;
  dotClass: string;
  showTileBadge: boolean;
}

const PRIORITY_META_MAP: Record<TodoPriority, TodoPriorityMeta> = {
  low: {
    value: 'low',
    label: '低',
    tileClass: 'border-sky-200 bg-white hover:border-sky-300 hover:bg-sky-50/40 shadow-sm',
    selectedTileClass: 'border-sky-500 bg-sky-50/70 ring-2 ring-sky-200 shadow-sm',
    stripeClass: 'bg-sky-400',
    badgeClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
    chipActiveClass: 'bg-sky-100 text-sky-800 ring-1 ring-sky-300',
    dotClass: 'bg-sky-500',
    showTileBadge: true
  },
  normal: {
    value: 'normal',
    label: '普通',
    tileClass: 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/60 shadow-sm',
    selectedTileClass: 'border-sky-500 bg-sky-50/60 ring-2 ring-sky-200 shadow-sm',
    stripeClass: '',
    badgeClass: '',
    chipActiveClass: 'bg-sky-100 text-sky-800 ring-1 ring-sky-300',
    dotClass: 'bg-slate-400',
    showTileBadge: false
  },
  high: {
    value: 'high',
    label: '高',
    tileClass: 'border-amber-200 bg-white hover:border-amber-300 hover:bg-amber-50/40 shadow-sm',
    selectedTileClass: 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-200 shadow-sm',
    stripeClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    chipActiveClass: 'bg-amber-100 text-amber-800 ring-1 ring-amber-300',
    dotClass: 'bg-amber-500',
    showTileBadge: true
  },
  urgent: {
    value: 'urgent',
    label: '紧急',
    tileClass: 'border-rose-200 bg-white hover:border-rose-300 hover:bg-rose-50/40 shadow-sm',
    selectedTileClass: 'border-rose-500 bg-rose-50/70 ring-2 ring-rose-200 shadow-sm',
    stripeClass: 'bg-rose-500',
    badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
    chipActiveClass: 'bg-rose-100 text-rose-800 ring-1 ring-rose-300',
    dotClass: 'bg-rose-500',
    showTileBadge: true
  }
};

export const TODO_PRIORITY_OPTIONS: TodoPriorityMeta[] = TODO_PRIORITY_VALUES.map(
  value => PRIORITY_META_MAP[value]
);

export function getTodoPriorityMeta(raw?: string | null): TodoPriorityMeta {
  return PRIORITY_META_MAP[normalizeTodoPriority(raw)];
}
