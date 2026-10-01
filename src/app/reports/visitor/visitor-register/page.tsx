import GatePassList from '@/components/visitor/GatePassList';

export default function VisitorRegisterReportPage() {
  return <GatePassList title="Visitor Register" subtitle="All visitor requests and passes" primaryAction="none" readOnly showExport showChart />;
}
