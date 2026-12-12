import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AlertCircle, Loader2 } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MergeAnalysisModal } from './components/MergeAnalysisModal';
import { ProjectHeader } from './components/ProjectHeader';
import { Sidebar } from './components/Sidebar';
import { AnalysisStatusBadge } from './components/StatusBadges';
import { analyzeProjectSources } from './lib/api';
import { auth, googleProvider, isFirebaseReady } from './lib/firebase';
import {
  buildAnalysisMergePlan,
  computeAttentionCount,
  draftToCreateInput,
  type AnalysisMergePlan,
} from './lib/mergeAnalysis';
import { createStore, type IBriefReadyStore } from './lib/store';
import {
  DEFAULT_STUDIO_ROLES,
  DEFAULT_WORKSPACE_SETTINGS,
  VANCE_STUDIO_MEMBERS,
  type AnalysisRunState,
  type AppRoute,
  type CreateProjectInput,
  type CreateRequirementInput,
  type CreateSourceInput,
  type Project,
  type ProjectBundle,
  type ProjectDocument,
  type ProjectStep,
  type Requirement,
  type Section,
  type SectionsSubView,
  type Source,
  type StudioMember,
  type UpdateRequirementInput,
  type WorkspaceMode,
  type WorkspaceSettings,
} from './lib/types';
import { AnalysisPage } from './pages/AnalysisPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentPage } from './pages/DocumentPage';
import { SectionsPage } from './pages/SectionsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SourcesPage } from './pages/SourcesPage';
import { TeamPage } from './pages/TeamPage';

const SETTINGS_STORAGE_KEY = 'briefready_workspace_settings_v1';

function loadSavedWorkspaceSettings(): WorkspaceSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_WORKSPACE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
    return {
      ...DEFAULT_WORKSPACE_SETTINGS,
      ...parsed,
      defaultSections:
        Array.isArray(parsed.defaultSections) && parsed.defaultSections.length > 0
          ? parsed.defaultSections
          : DEFAULT_WORKSPACE_SETTINGS.defaultSections,
    };
  } catch {
    return DEFAULT_WORKSPACE_SETTINGS;
  }
}

function initialAnalysisState(bundle: ProjectBundle | null): AnalysisRunState {
  if (!bundle || bundle.requirements.length === 0) {
    return {
      status: 'idle',
      attentionCount: 0,
      errorMessage: null,
      lastAnalyzedAt: null,
      analyzedSourceIds: [],
    };
  }
  const attention = computeAttentionCount(bundle.requirements);
  const citedReadyIds = Array.from(
    new Set(
      bundle.requirements
        .map((r) => r.sourceId)
        .filter((id): id is string =>
          Boolean(id && bundle.sources.some((s) => s.id === id && s.status === 'ready'))
        )
    )
  );
  return {
    status: attention > 0 ? 'needs_attention' : 'completed',
    attentionCount: attention,
    errorMessage: null,
    lastAnalyzedAt: bundle.project.updatedAt,
    analyzedSourceIds: citedReadyIds,
  };
}

function AppShell() {
  const firebaseAvailable = isFirebaseReady();

  // Auth & store mode
  const [authReady, setAuthReady] = useState(!firebaseAvailable);
  const [user, setUser] = useState<User | null>(null);
  const [useMemorySession, setUseMemorySession] = useState(!firebaseAvailable);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Navigation & Workspace mode
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('company');
  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<ProjectStep>('sources');
  const [sectionsSubView, setSectionsSubView] = useState<SectionsSubView>('board');

  // Data state
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const [bundle, setBundle] = useState<ProjectBundle | null>(null);
  const [bundleLoading, setBundleLoading] = useState(false);
  const [bundleError, setBundleError] = useState<string | null>(null);

  // Analysis pipeline state & protected user-edited requirement IDs
  const [analysisState, setAnalysisState] = useState<AnalysisRunState>(initialAnalysisState(null));
  const [editedRequirementIds, setEditedRequirementIds] = useState<Set<string>>(new Set());
  const [pendingMergePlan, setPendingMergePlan] = useState<AnalysisMergePlan | null>(null);

  // Local workspace UI settings & Team session directory
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(
    loadSavedWorkspaceSettings
  );
  const [teamMembers, setTeamMembers] = useState<StudioMember[]>(VANCE_STUDIO_MEMBERS);
  const [studioRoles, setStudioRoles] = useState<string[]>(DEFAULT_STUDIO_ROLES);

  // Subscribe to Firebase Auth
  useEffect(() => {
    if (!firebaseAvailable || !auth) {
      setAuthReady(true);
      setUseMemorySession(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setUseMemorySession(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [firebaseAvailable]);

  const isAuthenticatedOrMemory = Boolean(user) || useMemorySession;

  // Single swappable store instance (Cloud Firestore when signed in, InMemory fallback otherwise)
  const store: IBriefReadyStore | null = useMemo(() => {
    if (!authReady || !isAuthenticatedOrMemory) return null;
    return createStore(user?.uid ?? null);
  }, [authReady, isAuthenticatedOrMemory, user?.uid]);

  const loadProjects = useCallback(async () => {
    if (!store) return;
    setProjectsLoading(true);
    setProjectsError(null);
    try {
      const list = await store.listProjects();
      setProjects(list);
    } catch (err) {
      setProjectsError(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally {
      setProjectsLoading(false);
    }
  }, [store]);

  useEffect(() => {
    if (store) {
      void loadProjects();
    } else {
      setProjects([]);
      setBundle(null);
    }
  }, [store, loadProjects]);

  const loadProjectBundle = useCallback(
    async (projectId: string) => {
      if (!store) return;
      setBundleLoading(true);
      setBundleError(null);
      try {
        const loaded = await store.getProjectBundle(projectId);
        if (!loaded) {
          setBundleError('Project not found.');
          setBundle(null);
          return;
        }
        setBundle(loaded);
        setAnalysisState(initialAnalysisState(loaded));
        setEditedRequirementIds(new Set());
        setPendingMergePlan(null);
      } catch (err) {
        setBundleError(err instanceof Error ? err.message : 'Failed to load project.');
      } finally {
        setBundleLoading(false);
      }
    },
    [store]
  );

  // Keep attention count synced as user reviews/fixes items after analysis
  useEffect(() => {
    if (!bundle) return;
    setAnalysisState((prev) => {
      if (prev.status !== 'completed' && prev.status !== 'needs_attention') return prev;
      const attention = computeAttentionCount(bundle.requirements);
      const nextStatus = attention > 0 ? 'needs_attention' : 'completed';
      if (prev.attentionCount === attention && prev.status === nextStatus) return prev;
      return { ...prev, status: nextStatus, attentionCount: attention };
    });
  }, [bundle?.requirements]);

  const syncBundleProjectInList = useCallback((nextBundle: ProjectBundle) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === nextBundle.project.id);
      if (!exists) return [nextBundle.project, ...prev];
      return prev.map((p) => (p.id === nextBundle.project.id ? nextBundle.project : p));
    });
  }, []);

  const handleSignInWithGoogle = async () => {
    if (!auth || !googleProvider) {
      setAuthError('Firebase Authentication is not configured.');
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setUseMemorySession(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
    setActiveRoute('dashboard');
    setActiveProjectId(null);
    setBundle(null);
    setProjects([]);
    setPendingMergePlan(null);
  };

  const handleChangeWorkspaceMode = (mode: WorkspaceMode) => {
    setWorkspaceMode(mode);
    if (mode === 'freelancer' && activeRoute === 'team') {
      setActiveRoute('dashboard');
    }
  };

  const handleNavigate = (route: AppRoute) => {
    setActiveRoute(route);
    if (route !== 'project') {
      setActiveProjectId(null);
    }
  };

  const handleOpenProject = async (projectId: string, initialStep: ProjectStep = 'sources') => {
    setActiveProjectId(projectId);
    setActiveStep(initialStep);
    setActiveRoute('project');
    await loadProjectBundle(projectId);
  };

  const handleCreateProject = async (input: CreateProjectInput) => {
    if (!store) return;
    const created = await store.createProject({
      ...input,
      defaultSections: workspaceSettings.defaultSections,
    });
    setProjects((prev) => [created.project, ...prev]);
    setBundle(created);
    setAnalysisState(initialAnalysisState(created));
    setEditedRequirementIds(new Set());
    setPendingMergePlan(null);
    setActiveProjectId(created.project.id);
    setActiveStep('sources');
    setActiveRoute('project');
  };

  const handleLoadSampleProject = async () => {
    if (!store) return;
    const sample = await store.loadSampleProject(workspaceMode);
    setProjects((prev) => [sample.project, ...prev]);
    setBundle(sample);
    setAnalysisState(initialAnalysisState(sample));
    setEditedRequirementIds(new Set());
    setPendingMergePlan(null);
    setActiveProjectId(sample.project.id);
    setActiveStep('sources');
    setActiveRoute('project');
  };

  const handleDeleteProject = async (projectId: string) => {
    if (!store) return;
    await store.deleteProject(projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (activeProjectId === projectId) {
      setActiveProjectId(null);
      setBundle(null);
      setActiveRoute('dashboard');
    }
  };

  // --- Project Sub-entity Mutations ---
  const handleAddSource = async (input: CreateSourceInput): Promise<Source | null> => {
    if (!store || !bundle) return null;
    const created = await store.addSource(bundle.project.id, input);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextSources = [...prev.sources, created];
      const nextBundle: ProjectBundle = {
        ...prev,
        sources: nextSources,
        project: {
          ...prev.project,
          sourceCount: nextSources.length,
          updatedAt: new Date().toISOString(),
        },
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
    return created;
  };

  const handleUpdateSource = async (
    sourceId: string,
    patch: Partial<Pick<Source, 'name' | 'text' | 'status' | 'meta'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateSource(bundle.project.id, sourceId, patch);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sources: prev.sources.map((s) =>
              s.id === sourceId ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
            ),
          }
        : prev
    );
    // If a source leaves Ready status, immediately remove it from analyzedSourceIds
    if (patch.status && patch.status !== 'ready') {
      setAnalysisState((prev) => ({
        ...prev,
        analyzedSourceIds: prev.analyzedSourceIds.filter((id) => id !== sourceId),
      }));
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!store || !bundle) return;
    await store.deleteSource(bundle.project.id, sourceId);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextSources = prev.sources.filter((s) => s.id !== sourceId);
      const nextBundle: ProjectBundle = {
        ...prev,
        sources: nextSources,
        project: {
          ...prev.project,
          sourceCount: nextSources.length,
          updatedAt: new Date().toISOString(),
        },
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
    setAnalysisState((prev) => ({
      ...prev,
      analyzedSourceIds: prev.analyzedSourceIds.filter((id) => id !== sourceId),
    }));
  };

  const handleAddSection = async (input: {
    name: string;
    order: number;
    assigneeId: string | null;
  }) => {
    if (!store || !bundle) return;
    const created = await store.addSection(bundle.project.id, input);
    setBundle((prev) => (prev ? { ...prev, sections: [...prev.sections, created] } : prev));
  };

  const handleUpdateSection = async (
    sectionId: string,
    patch: Partial<Pick<Section, 'name' | 'order' | 'assigneeId'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateSection(bundle.project.id, sectionId, patch);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.map((s) =>
              s.id === sectionId ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
            ),
          }
        : prev
    );
  };

  const handleReorderSections = async (orderedSectionIds: string[]) => {
    if (!store || !bundle) return;
    await store.reorderSections(bundle.project.id, orderedSectionIds);
    const orderMap = new Map(orderedSectionIds.map((id, idx) => [id, idx]));
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections
              .map((s) => ({ ...s, order: orderMap.get(s.id) ?? s.order }))
              .sort((a, b) => a.order - b.order),
          }
        : prev
    );
  };

  const handleDeleteSection = async (sectionId: string) => {
    if (!store || !bundle) return;
    await store.deleteSection(bundle.project.id, sectionId);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            sections: prev.sections.filter((s) => s.id !== sectionId),
            requirements: prev.requirements.map((r) =>
              r.sectionId === sectionId ? { ...r, sectionId: null } : r
            ),
          }
        : prev
    );
  };

  const recomputeProjectFromReqs = (proj: Project, reqs: Requirement[]): Project => ({
    ...proj,
    confirmedCount: reqs.filter((r) => r.category === 'confirmed').length,
    unclearCount: reqs.filter((r) => r.category === 'unclear').length,
    missingCount: reqs.filter((r) => r.category === 'missing').length,
    updatedAt: new Date().toISOString(),
  });

  const handleAddRequirement = async (input: CreateRequirementInput) => {
    if (!store || !bundle) return;
    const created = await store.addRequirement(bundle.project.id, input);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextReqs = [...prev.requirements, created];
      const nextBundle: ProjectBundle = {
        ...prev,
        requirements: nextReqs,
        project: recomputeProjectFromReqs(prev.project, nextReqs),
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleUpdateRequirement = async (
    requirementId: string,
    patch: UpdateRequirementInput
  ) => {
    if (!store || !bundle) return;
    await store.updateRequirement(bundle.project.id, requirementId, patch);
    // Mark as user-edited so re-running Gemini analysis never overwrites or deletes it
    setEditedRequirementIds((prev) => {
      const next = new Set(prev);
      next.add(requirementId);
      return next;
    });
    const normalized: UpdateRequirementInput = { ...patch };
    if (normalized.reviewed === false) normalized.completed = false;
    if (normalized.category === 'missing') {
      normalized.quote = null;
      normalized.sourceId = null;
      normalized.location = null;
      normalized.quoteVerified = false;
    }
    setBundle((prev) => {
      if (!prev) return prev;
      const nextReqs = prev.requirements.map((r) =>
        r.id === requirementId
          ? { ...r, ...normalized, updatedAt: new Date().toISOString() }
          : r
      );
      const nextBundle: ProjectBundle = {
        ...prev,
        requirements: nextReqs,
        project: recomputeProjectFromReqs(prev.project, nextReqs),
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleDeleteRequirement = async (requirementId: string) => {
    if (!store || !bundle) return;
    await store.deleteRequirement(bundle.project.id, requirementId);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextReqs = prev.requirements.filter((r) => r.id !== requirementId);
      const nextBundle: ProjectBundle = {
        ...prev,
        requirements: nextReqs,
        project: recomputeProjectFromReqs(prev.project, nextReqs),
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleUpdateDocument = async (
    patch: Partial<Pick<ProjectDocument, 'overview' | 'scope' | 'timeline' | 'budget' | 'customNotes'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateDocument(bundle.project.id, patch);
    setBundle((prev) =>
      prev
        ? {
            ...prev,
            document: {
              ...prev.document,
              ...patch,
              updatedAt: new Date().toISOString(),
            },
          }
        : prev
    );
  };

  const handleUpdateProjectMeta = async (
    patch: Partial<Pick<Project, 'name' | 'clientName'>>
  ) => {
    if (!store || !bundle) return;
    await store.updateProject(bundle.project.id, patch);
    setBundle((prev) => {
      if (!prev) return prev;
      const nextBundle: ProjectBundle = {
        ...prev,
        project: {
          ...prev.project,
          ...patch,
          updatedAt: new Date().toISOString(),
        },
      };
      syncBundleProjectInList(nextBundle);
      return nextBundle;
    });
  };

  const handleSaveWorkspaceSettings = (next: WorkspaceSettings) => {
    setWorkspaceSettings(next);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleToggleTeamCollector = (memberId: string) => {
    setTeamMembers((prev) =>
      prev.map((m) => (m.id === memberId ? { ...m, isCollector: !m.isCollector } : m))
    );
  };

  const handleInviteTeamMember = (input: { name: string; email: string; role: string }) => {
    const initials = input.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');
    const newMember: StudioMember = {
      id: `mem_${Date.now().toString(36)}`,
      name: input.name,
      initials: initials || 'TM',
      role: input.role,
      email: input.email,
      avatarBg: '#E9F1FF',
      avatarText: '#12324E',
      isCollector: false,
      status: 'invited',
      projectCount: 0,
    };
    setTeamMembers((prev) => [...prev, newMember]);
  };

  const handleAddStudioRole = (roleName: string) => {
    setStudioRoles((prev) => [...prev, roleName]);
  };

  // --- Gemini Analysis Pipeline (Server-side) ---
  const handleRunAnalysis = async () => {
    if (!store || !bundle) return;
    const allReady =
      bundle.sources.length > 0 && bundle.sources.every((s) => s.status === 'ready');
    if (!allReady) return;

    setAnalysisState((prev) => ({
      ...prev,
      status: 'analyzing',
      errorMessage: null,
    }));

    try {
      const readySourceIds = bundle.sources.map((s) => s.id);
      const response = await analyzeProjectSources({
        projectName: bundle.project.name,
        clientName: bundle.project.clientName,
        sources: bundle.sources,
        sectionNames: bundle.sections.map((s) => s.name),
      });

      // If existing requirements exist, open diff-safe merge confirmation modal before mutating
      if (bundle.requirements.length > 0) {
        const plan = buildAnalysisMergePlan({
          existing: bundle.requirements,
          editedRequirementIds,
          drafts: response.requirements,
          sections: bundle.sections,
          summary: response.summary,
          analyzedSourceIds: readySourceIds,
        });
        setPendingMergePlan(plan);
        setAnalysisState((prev) => ({
          ...prev,
          status:
            computeAttentionCount(bundle.requirements) > 0 ? 'needs_attention' : 'completed',
          attentionCount: computeAttentionCount(bundle.requirements),
          errorMessage: null,
        }));
        return;
      }

      // First analysis run on empty project: save all verified AI items directly
      const saved: Requirement[] = [];
      for (const draft of response.requirements) {
        const created = await store.addRequirement(
          bundle.project.id,
          draftToCreateInput(draft, bundle.sections)
        );
        saved.push(created);
      }

      const nextBundle: ProjectBundle = {
        ...bundle,
        requirements: saved,
        project: recomputeProjectFromReqs(bundle.project, saved),
      };
      setBundle(nextBundle);
      syncBundleProjectInList(nextBundle);

      const attention = computeAttentionCount(saved);
      setAnalysisState({
        status: attention > 0 ? 'needs_attention' : 'completed',
        attentionCount: attention,
        errorMessage: null,
        lastAnalyzedAt: new Date().toISOString(),
        analyzedSourceIds: readySourceIds,
      });
      setActiveStep('analysis');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini analysis failed.';
      setAnalysisState((prev) => ({
        ...prev,
        status: 'failed',
        errorMessage: msg,
      }));
    }
  };

  const handleApplyMerge = async (strategy: 'safe_merge' | 'append_only') => {
    if (!store || !bundle || !pendingMergePlan) return;

    try {
      // Save incoming items FIRST so a write error can never leave existing requirements deleted
      const added: Requirement[] = [];
      for (const input of pendingMergePlan.incomingNew) {
        const created = await store.addRequirement(bundle.project.id, input);
        added.push(created);
      }

      let remainingReqs = [...bundle.requirements];
      if (strategy === 'safe_merge') {
        // Delete ONLY untouched, unreviewed AI drafts; manual/reviewed/edited are NEVER deleted
        const removeIds = new Set(pendingMergePlan.replaceableAi.map((r) => r.id));
        for (const req of pendingMergePlan.replaceableAi) {
          await store.deleteRequirement(bundle.project.id, req.id);
        }
        remainingReqs = remainingReqs.filter((r) => !removeIds.has(r.id));
      }

      const finalReqs = [...remainingReqs, ...added];
      const nextBundle: ProjectBundle = {
        ...bundle,
        requirements: finalReqs,
        project: recomputeProjectFromReqs(bundle.project, finalReqs),
      };
      setBundle(nextBundle);
      syncBundleProjectInList(nextBundle);

      const attention = computeAttentionCount(finalReqs);
      setAnalysisState({
        status: attention > 0 ? 'needs_attention' : 'completed',
        attentionCount: attention,
        errorMessage: null,
        lastAnalyzedAt: new Date().toISOString(),
        analyzedSourceIds: pendingMergePlan.analyzedSourceIds,
      });
      setPendingMergePlan(null);
      setActiveStep('analysis');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save merged requirements.';
      setPendingMergePlan(null);
      setAnalysisState((prev) => ({
        ...prev,
        status: 'failed',
        errorMessage: msg,
      }));
    }
  };

  // Auth loading state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-body-sm text-on-surface-secondary">
          <Loader2 className="w-5 h-5 text-primary animate-spin" />
          <span>Initializing BriefReady…</span>
        </div>
      </div>
    );
  }

  // Google Sign-In Gate
  if (!isAuthenticatedOrMemory) {
    return (
      <AuthGate
        loading={authLoading}
        error={authError}
        firebaseAvailable={firebaseAvailable}
        onSignInWithGoogle={handleSignInWithGoogle}
        onContinueInMemory={() => setUseMemorySession(true)}
      />
    );
  }

  return (
    <div className="min-h-screen w-full bg-background text-on-surface flex">
      <Sidebar
        activeRoute={activeRoute}
        workspaceMode={workspaceMode}
        onChangeWorkspaceMode={handleChangeWorkspaceMode}
        onNavigate={handleNavigate}
        userDisplayName={user?.displayName || 'Elena Vance'}
        userEmail={user?.email ?? null}
        storageMode={store?.mode ?? 'memory'}
        onSignOut={user ? handleSignOut : undefined}
        onSignInGoogle={!user && firebaseAvailable ? handleSignInWithGoogle : undefined}
      />

      {/* Main Content Area */}
      {activeRoute === 'dashboard' && (
        <DashboardPage
          projects={projects}
          loading={projectsLoading}
          error={projectsError}
          workspaceMode={workspaceMode}
          onOpenProject={(id) => void handleOpenProject(id, 'sources')}
          onCreateProject={handleCreateProject}
          onLoadSampleProject={handleLoadSampleProject}
          onDeleteProject={handleDeleteProject}
          onRetryLoad={loadProjects}
        />
      )}

      {activeRoute === 'team' && (
        <TeamPage
          members={teamMembers}
          roles={studioRoles}
          onToggleCollector={handleToggleTeamCollector}
          onInviteMember={handleInviteTeamMember}
          onAddRole={handleAddStudioRole}
        />
      )}

      {activeRoute === 'settings' && (
        <SettingsPage
          workspaceMode={workspaceMode}
          onChangeWorkspaceMode={handleChangeWorkspaceMode}
          storageMode={store?.mode ?? 'memory'}
          userDisplayName={user?.displayName || 'Elena Vance'}
          userEmail={user?.email ?? 'elena@vancestudio.co'}
          settings={workspaceSettings}
          onSaveSettings={handleSaveWorkspaceSettings}
        />
      )}

      {activeRoute === 'project' && (
        <div className="print-unconstrained flex-1 min-w-0 h-screen flex flex-col overflow-hidden">
          {bundleLoading ? (
            <div className="flex-1 flex items-center justify-center gap-2.5 text-body-sm text-on-surface-secondary">
              <Loader2 className="w-5 h-5 text-primary animate-spin" />
              <span>Loading project…</span>
            </div>
          ) : bundleError || !bundle ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-md w-full bg-surface border border-outline rounded-lg p-6 space-y-3">
                <div className="flex items-center gap-2 text-error">
                  <AlertCircle className="w-5 h-5" />
                  <h2 className="text-title-md text-on-surface">Unable to open project</h2>
                </div>
                <p className="text-body-sm text-on-surface-secondary">
                  {bundleError ?? 'The selected project could not be loaded.'}
                </p>
                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleNavigate('dashboard')}
                    className="px-3.5 py-1.5 rounded-md border border-outline-strong bg-surface text-label-md text-on-surface cursor-pointer"
                  >
                    Back to Projects
                  </button>
                  {activeProjectId && (
                    <button
                      type="button"
                      onClick={() => void loadProjectBundle(activeProjectId)}
                      className="px-3.5 py-1.5 rounded-md bg-primary text-on-primary text-label-md cursor-pointer"
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              <ProjectHeader
                project={bundle.project}
                activeStep={activeStep}
                onSelectStep={setActiveStep}
                onBackToProjects={() => handleNavigate('dashboard')}
                rightSlot={<AnalysisStatusBadge state={analysisState} />}
              />

              {activeStep === 'sources' && (
                <SourcesPage
                  project={bundle.project}
                  sources={bundle.sources}
                  requirementCount={bundle.requirements.length}
                  analysisState={analysisState}
                  onAddSource={handleAddSource}
                  onUpdateSource={handleUpdateSource}
                  onDeleteSource={handleDeleteSource}
                  onRunAnalysis={handleRunAnalysis}
                  onGoToAnalysis={() => setActiveStep('analysis')}
                />
              )}

              {activeStep === 'analysis' && (
                <AnalysisPage
                  project={bundle.project}
                  sources={bundle.sources}
                  sections={bundle.sections}
                  requirements={bundle.requirements}
                  onAddRequirement={handleAddRequirement}
                  onUpdateRequirement={handleUpdateRequirement}
                  onDeleteRequirement={handleDeleteRequirement}
                  onGoToSections={() => setActiveStep('sections')}
                />
              )}

              {activeStep === 'sections' && (
                <SectionsPage
                  project={bundle.project}
                  sources={bundle.sources}
                  sections={bundle.sections}
                  requirements={bundle.requirements}
                  members={teamMembers}
                  subView={sectionsSubView}
                  onChangeSubView={setSectionsSubView}
                  onAddSection={handleAddSection}
                  onUpdateSection={handleUpdateSection}
                  onReorderSections={handleReorderSections}
                  onDeleteSection={handleDeleteSection}
                  onAddRequirement={handleAddRequirement}
                  onUpdateRequirement={handleUpdateRequirement}
                  onDeleteRequirement={handleDeleteRequirement}
                  onGoToDocument={() => setActiveStep('document')}
                />
              )}

              {activeStep === 'document' && (
                <DocumentPage
                  project={bundle.project}
                  sources={bundle.sources}
                  sections={bundle.sections}
                  requirements={bundle.requirements}
                  document={bundle.document}
                  workspaceSettings={workspaceSettings}
                  members={teamMembers}
                  onUpdateDocument={handleUpdateDocument}
                  onUpdateProject={handleUpdateProjectMeta}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* Diff-Safe Re-Analysis Merge Dialog */}
      {pendingMergePlan && (
        <MergeAnalysisModal
          plan={pendingMergePlan}
          onApplyMerge={handleApplyMerge}
          onCancel={() => setPendingMergePlan(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
