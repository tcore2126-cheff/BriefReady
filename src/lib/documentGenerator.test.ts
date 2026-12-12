import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProjectDocumentDraft } from './documentGenerator';
import { createMeridianSampleBundle } from './sampleData';
import type { ProjectBundle } from './types';

function createEmptyBundle(): ProjectBundle {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    project: {
      id: 'proj_empty',
      workspaceName: 'Vance Studio',
      workspaceMode: 'company',
      name: 'Atelier Portfolio',
      clientName: '',
      description: '',
      status: 'draft',
      sourceCount: 0,
      confirmedCount: 0,
      unclearCount: 0,
      missingCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    sources: [],
    sections: [
      { id: 'sec_d', projectId: 'proj_empty', name: 'Designer', order: 0, assigneeId: 'mem_priya', createdAt: now, updatedAt: now },
      { id: 'sec_b', projectId: 'proj_empty', name: 'Backend', order: 1, assigneeId: null, createdAt: now, updatedAt: now },
    ],
    requirements: [],
    document: {
      id: 'main',
      projectId: 'proj_empty',
      overview: '',
      scope: '',
      timeline: '',
      budget: '',
      customNotes: '',
      createdAt: now,
      updatedAt: now,
    },
  };
}

describe('generateProjectDocumentDraft (deterministic)', () => {
  it('populates Confirmed requirements strictly with category=confirmed and source citations', () => {
    const bundle = createMeridianSampleBundle('company');
    const draft = generateProjectDocumentDraft(bundle);

    assert.equal(draft.confirmedRequirements.length, 3);
    assert.ok(
      draft.confirmedRequirements.every((item) => item.sourceCitation.length > 0),
      'Every confirmed requirement must carry a source citation'
    );
    // Ensure unclear and missing titles never leak into Confirmed requirements
    const confirmedTitles = draft.confirmedRequirements.map((r) => r.title);
    assert.ok(!confirmedTitles.includes('Online payment'));
    assert.ok(!confirmedTitles.includes('Modern, simple interface'));
    assert.ok(!confirmedTitles.includes('Shipping and delivery options'));
  });

  it('marks empty sections (or sections with only unclear items) as "To be confirmed" in Role-based deliverables', () => {
    const bundle = createMeridianSampleBundle('company');
    const draft = generateProjectDocumentDraft(bundle);

    const designer = draft.roleDeliverables.find((d) => d.sectionName === 'Designer');
    const frontend = draft.roleDeliverables.find((d) => d.sectionName === 'Frontend');
    const backend = draft.roleDeliverables.find((d) => d.sectionName === 'Backend');
    const other = draft.roleDeliverables.find((d) => d.sectionName === 'Other');

    assert.ok(designer && !designer.isEmpty);
    assert.equal(designer.assigneeName, 'Priya Nair');
    assert.ok(designer.text.includes('Product detail information'));
    // Unclear item in Designer ("Modern, simple interface") must NOT appear in confirmed deliverables
    assert.ok(!designer.text.includes('Modern, simple interface'));

    assert.ok(frontend && !frontend.isEmpty);
    assert.equal(frontend.assigneeName, 'Daniel Okoye');

    // Backend only has an UNCLEAR item ("Online payment"), so confirmed deliverables must read "To be confirmed"
    assert.ok(backend && backend.isEmpty);
    assert.equal(backend.text, 'To be confirmed');
    assert.equal(backend.assigneeName, 'Samira Haddad');

    // Other only has an UNCLEAR item ("Ready as soon as possible"), so confirmed deliverables must read "To be confirmed"
    assert.ok(other && other.isEmpty);
    assert.equal(other.text, 'To be confirmed');
  });

  it('hides assignee names in Freelancer workspaces', () => {
    const bundle = createMeridianSampleBundle('freelancer');
    const draft = generateProjectDocumentDraft(bundle);
    assert.ok(draft.roleDeliverables.every((d) => d.assigneeName === null));
  });

  it('keeps Scope starting with "Requirements confirmed so far cover" and never uses "initial release"', () => {
    const bundle = createMeridianSampleBundle('company');
    bundle.document.scope = '';
    const draft = generateProjectDocumentDraft(bundle);

    assert.ok(draft.scopeOfWork.startsWith('Requirements confirmed so far cover'));
    assert.ok(!/initial release/i.test(draft.scopeOfWork));
  });

  it('puts unclear items in Unresolved decisions and unclear + missing items in Questions for the client', () => {
    const bundle = createMeridianSampleBundle('company');
    const draft = generateProjectDocumentDraft(bundle);

    assert.equal(draft.unresolvedDecisions.length, 5);
    assert.equal(draft.questionsForClient.length, 7);
    assert.equal(
      draft.questionsForClient.filter((q) => q.category === 'unclear').length,
      5
    );
    assert.equal(
      draft.questionsForClient.filter((q) => q.category === 'missing').length,
      2
    );
  });

  it('omits Definition of done when not supplied and includes it when supplied', () => {
    const bundle = createMeridianSampleBundle('company');
    const draftWithout = generateProjectDocumentDraft(bundle);
    assert.equal(draftWithout.definitionOfDone, '');

    bundle.document.customNotes = 'All confirmed pages pass WCAG AA and client UAT sign-off.';
    const draftWith = generateProjectDocumentDraft(bundle);
    assert.equal(
      draftWith.definitionOfDone,
      'All confirmed pages pass WCAG AA and client UAT sign-off.'
    );
  });

  it('defaults anything not established by a source to "To be confirmed" (or custom label)', () => {
    const empty = createEmptyBundle();
    const draft = generateProjectDocumentDraft(empty);

    assert.equal(draft.clientOrganization, 'To be confirmed');
    assert.equal(draft.primaryContact, 'To be confirmed');
    assert.equal(draft.clientApproval, 'To be confirmed');
    assert.equal(draft.projectOverview, 'To be confirmed');
    assert.equal(draft.constraintsAndDeadlines, 'To be confirmed');
    assert.ok(draft.roleDeliverables.every((d) => d.text === 'To be confirmed'));

    const customDraft = generateProjectDocumentDraft({
      ...empty,
      settings: { unresolvedLabel: 'Pending client input' },
    });
    assert.equal(customDraft.clientOrganization, 'Pending client input');
    assert.equal(customDraft.constraintsAndDeadlines, 'Pending client input');
    assert.ok(customDraft.roleDeliverables.every((d) => d.text === 'Pending client input'));
  });

  it('accurately counts unreviewed requirements without exposing them as agreed', () => {
    const bundle = createMeridianSampleBundle('company');
    const draft = generateProjectDocumentDraft(bundle);
    // Sample Meridian bundle has 4 unreviewed items (2 unclear unassigned + 2 missing)
    assert.equal(draft.unreviewedCount, 4);
    assert.equal(draft.totalRequirementCount, 10);
  });

  it('produces a valid DOCX ZIP blob from edited draft content without the unreviewed note', async () => {
    const { buildDocxBlob } = await import('./exportDocx');
    const bundle = createMeridianSampleBundle('company');
    const draft = generateProjectDocumentDraft(bundle);
    // Simulate inline user edits prior to export
    draft.projectOverview = 'Edited overview for client review.';
    draft.definitionOfDone = '';

    const blob = await buildDocxBlob(draft);
    assert.ok(blob.size > 1500, 'Generated DOCX blob should be a non-empty OOXML package');

    const bytes = new Uint8Array(await blob.arrayBuffer());
    // Standard ZIP/OOXML magic header: PK\x03\x04
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
    assert.equal(bytes[2], 0x03);
    assert.equal(bytes[3], 0x04);
  });
});
