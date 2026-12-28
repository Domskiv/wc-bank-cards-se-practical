import type { CmsCard } from './cms/cms-stub.ts';
import type { CardOwnership } from './service/card-directory.ts';

const controls = { online: true, overseas: false, atm: true, perTransactionLimit: 5_000 };

export const sampleOwnership: CardOwnership[] = [
  { cardId: 'card-001', customerId: 'cust-001', cmsRef: 'CMS-8F21' },
  { cardId: 'card-002', customerId: 'cust-001', cmsRef: 'CMS-3B77' },
  { cardId: 'card-003', customerId: 'cust-002', cmsRef: 'CMS-C904' },
];

export const sampleCmsCards: CmsCard[] = [
  { cmsRef: 'CMS-8F21', status: 'ACTIVE', controls },
  { cmsRef: 'CMS-3B77', status: 'BLOCKED', controls },
  { cmsRef: 'CMS-C904', status: 'ACTIVE', controls },
];
