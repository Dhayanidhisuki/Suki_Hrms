'use client';

import { ReactNode } from 'react';
import { RichTables } from '@/components/ui/RichTables';

/** Report tables here get the same badges, striping and search highlight as /reports. */
export default function ReportsTablesLayout({ children }: { children: ReactNode }) {
  return <RichTables>{children}</RichTables>;
}
