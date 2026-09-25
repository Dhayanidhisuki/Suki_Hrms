import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function Page() {
  return (
    <SimpleMasterPage
      title="Offer Letter Templates"
      apiPath="/api/masters/offer-templates"
      mastersGroup="definition"
      codeLabel="Template Code"
      nameLabel="Template Name"
    />
  );
}
