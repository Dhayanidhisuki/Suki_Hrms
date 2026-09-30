import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      title="Checklist Master"
      apiPath="/api/masters/checklist-master"
      mastersGroup="definition"
      codeLabel="Item Code"
      nameLabel="Item Name"
    />
  );
}
