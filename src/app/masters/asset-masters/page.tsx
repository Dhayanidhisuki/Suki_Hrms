import SimpleMasterPage from '@/components/SimpleMasterPage';

export default function AssetMastersPage() {
  return <SimpleMasterPage statsModule="asset-masters" title="Asset Masters" apiPath="/api/masters/asset-masters"
  mastersGroup="definition" />;
}
