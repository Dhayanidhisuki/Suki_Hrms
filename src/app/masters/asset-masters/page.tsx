import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function AssetMastersPage() {
  return <SimpleMasterPage title="Asset Masters" apiPath="/api/masters/asset-masters"
  mastersGroup="definition" autoCode />;
}
