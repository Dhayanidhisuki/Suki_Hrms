import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      groupTabs="Interview Config"
      title="Interview Levels"
      apiPath="/api/masters/interview-levels"
      mastersGroup="definition"
      codeLabel="Level Code"
      nameLabel="Level Name"
    />
  );
}
