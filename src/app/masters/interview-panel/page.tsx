import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      groupTabs="Interview Config"
      title="Interview Panel"
      apiPath="/api/masters/interview-panels"
      mastersGroup="definition"
      codeLabel="Panel Code"
      nameLabel="Panel"
    />
  );
}
