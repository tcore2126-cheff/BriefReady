/**
 * Phase 0 Payload-First Security TDD specification for BriefReady Firestore Rules.
 * Verifies the "Dirty Dozen" adversarial payloads against firestore.rules.
 */
export interface AdversarialTestCase {
  id: string;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated Read',
    operation: 'get',
    path: '/projects/proj_meridian',
    auth: null,
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Unverified Email Create',
    operation: 'create',
    path: '/projects/proj_unverified',
    auth: { uid: 'user_1', email_verified: false },
    payload: { id: 'proj_unverified', ownerId: 'user_1', name: 'Test' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Identity Spoofing on Project Create',
    operation: 'create',
    path: '/projects/proj_spoof',
    auth: { uid: 'user_1', email_verified: true },
    payload: { id: 'proj_spoof', ownerId: 'user_2', name: 'Hijacked' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Cross-Tenant List Query',
    operation: 'list',
    path: '/projects',
    auth: { uid: 'user_1', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Shadow Ghost Field Injection',
    operation: 'update',
    path: '/projects/proj_meridian',
    auth: { uid: 'user_1', email_verified: true },
    payload: { name: 'Updated', isAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Immutable Field Tampering (ownerId/createdAt)',
    operation: 'update',
    path: '/projects/proj_meridian',
    auth: { uid: 'user_1', email_verified: true },
    payload: { ownerId: 'user_2' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Orphaned Subcollection Requirement',
    operation: 'create',
    path: '/projects/does_not_exist/requirements/req_1',
    auth: { uid: 'user_1', email_verified: true },
    payload: { id: 'req_1', projectId: 'does_not_exist', ownerId: 'user_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Cross-Tenant Subcollection Hijack',
    operation: 'create',
    path: '/projects/proj_user1/sources/src_hijack',
    auth: { uid: 'user_2', email_verified: true },
    payload: { id: 'src_hijack', projectId: 'proj_user1', ownerId: 'user_2' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Path Variable ID Poisoning',
    operation: 'create',
    path: '/projects/bad$id!chars',
    auth: { uid: 'user_1', email_verified: true },
    payload: { id: 'bad$id!chars', ownerId: 'user_1' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/projects/proj_time_spoof',
    auth: { uid: 'user_1', email_verified: true },
    payload: { id: 'proj_time_spoof', ownerId: 'user_1', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Completed Without Reviewed Bypass',
    operation: 'update',
    path: '/projects/proj_meridian/requirements/req_1',
    auth: { uid: 'user_1', email_verified: true },
    payload: { reviewed: false, completed: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Value Poisoning (Oversized Title / Invalid Category)',
    operation: 'update',
    path: '/projects/proj_meridian/requirements/req_1',
    auth: { uid: 'user_1', email_verified: true },
    payload: { title: 'A'.repeat(5000), category: 'client_approved' },
    expectedResult: 'PERMISSION_DENIED',
  },
];
