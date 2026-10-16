import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      groupTabs="Interview Config"
      title="Interview Criteria"
      apiPath="/api/masters/interview-criteria"
      mastersGroup="definition"
      codeLabel="Criteria Code"
      nameLabel="Criteria Name"
    />
  );
}
