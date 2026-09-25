import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      title="Other Joining Document Types"
      apiPath="/api/masters/other-joining-doc-types"
      mastersGroup="definition"
      codeLabel="Doc Code"
      nameLabel="Document Name"
    />
  );
}
