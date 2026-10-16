import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      groupTabs="Interview Config"
      title="Score & Weightage"
      apiPath="/api/masters/interview-score-configs"
      mastersGroup="definition"
      codeLabel="Config Code"
      nameLabel="Config"
    />
  );
}
