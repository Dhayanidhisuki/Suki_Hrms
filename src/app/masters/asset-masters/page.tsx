/**
 * Masters > Asset Masters — the asset types (AssetMastersView), "Allocate" to
 * jump to an employee's Assets tab, and the Asset managers who run the ESS
 * Asset Desk (one list for every asset type).
 */

'use client';

import AssetMastersView from '@/components/assets/AssetMastersView';
import AssetManagersLine from '@/components/assets/AssetManagersLine';

export default function AssetMastersPage() {
  return <AssetMastersView allowAllocate subtitle={<AssetManagersLine />} />;
}
