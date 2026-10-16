import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      groupTabs="Interview Config"
      title="Interview Types"
      apiPath="/api/masters/interview-types"
      mastersGroup="definition"
      codeLabel="Type Code"
      nameLabel="Type Name"
    />
  );
}
