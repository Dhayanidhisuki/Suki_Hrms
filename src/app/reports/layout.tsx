import { ReactNode } from 'react';
import ReportColumnPicker from '@/components/ui/ReportColumnPicker';

export default function ReportsLayout({ children }: { children: ReactNode }) {
  return <ReportColumnPicker>{children}</ReportColumnPicker>;
}
