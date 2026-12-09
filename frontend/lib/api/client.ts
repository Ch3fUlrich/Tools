// Use named exports for all API functions to keep imports consistent across the codebase.
// Use a relative default so tests and client-side code that expect
// relative API paths don't attempt to call an absolute localhost URL.
import {
  isBackendOffline,
  markBackendOffline,
  markBackendOnline,
  checkBackend,
} from '@/lib/api/backendStatus';
import {
  rollDiceLocal,
  saveDiceRollLocal,
  getDiceHistoryLocal,
} from '@/lib/local/dice';
import type { DiceRequest } from '@/lib/types/dice';
import { calculateFatLossLocal } from '@/lib/local/fatLoss';
import { analyzeN26DataLocal } from '@/lib/local/n26';
import {
  getSubstancesLocal,
  calculateToleranceLocal,
} from '@/lib/local/bloodLevel';
import { trainingStore } from '@/lib/local/trainingStore';
import {
  listMuscleGroupsLocal,
  listExercisesLocal,
  getExerciseLocal,
  computeSetEnergyLocal,
  calculatePlatesLocal,
} from '@/lib/local/training';
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';

/** Default request timeout in milliseconds (15 seconds). */
const DEFAULT_TIMEOUT_MS = 15_000;

// ─── Internal helpers ────────────────────────────────────────────────────────

/**
 * Central fetch wrapper with timeout, consistent error handling, and 401 detection.
 * All public API functions should call this instead of raw `fetch`.
 */
async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  errorPrefix: string
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });

    if (!response.ok) {
      // On 401, broadcast so AuthContext can clear state
      if (response.status === 401) {
        try {
          window.dispatchEvent(new CustomEvent('auth:session-expired'));
        } catch {
          // SSR / test environment — ignore
        }
      }

      let detail = '';
      try {
        const body = await response.text();
        // Try to extract a JSON error message
        try {
          const parsed = JSON.parse(body);
          if (parsed.error) detail = parsed.error;
          else detail = body;
        } catch {
          detail = body;
        }
      } catch {
        // text() not available (e.g. in test mocks) — try json() directly
        try {
          const data = await response.json();
          if (data?.error) detail = data.error;
        } catch {
          // Cannot read response body at all — ignore
        }
      }

      throw new Error(
        detail
          ? `${errorPrefix} (${response.status}): ${detail}`
          : `${errorPrefix} (${response.status})`
      );
    }

    // Some endpoints return no body (204, etc.)
    const contentType = response.headers?.get?.('content-type') || '';
    if (contentType.includes('application/json')) {
      return (await response.json()) as T;
    }
    // Fallback: try parsing as JSON (many test mocks don't set headers)
    if (typeof response.json === 'function') {
      try {
        return (await response.json()) as T;
      } catch {
        // Not JSON — return empty
      }
    }
    return {} as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * True for failures that mean "backend unreachable" (DNS/connection refused/
 * timeout), as opposed to HTTP errors the backend itself produced.
 */
function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true; // fetch network failure
  return err instanceof Error && err.name === 'AbortError'; // request timeout
}

/**
 * Run a backend call with a client-side fallback.
 *
 * The remote call is attempted first (zero added latency while online). Only a
 * network-level failure switches to the local implementation — HTTP errors
 * (validation, 4xx/5xx) are still surfaced to the caller. Once the backend is
 * known to be offline, the network is skipped entirely for instant local
 * results, while a shared probe periodically checks for recovery.
 */
async function withLocalFallback<T>(
  remote: () => Promise<T>,
  local: () => T | Promise<T>
): Promise<T> {
  if (isBackendOffline()) {
    void checkBackend(); // cheap: cached + deduplicated, detects recovery
    return await local();
  }
  try {
    const result = await remote();
    markBackendOnline();
    return result;
  } catch (err) {
    if (isNetworkError(err)) {
      markBackendOffline();
      return await local();
    }
    throw err;
  }
}

/** Shorthand for JSON POST requests with credentials. */
function jsonPost<T>(
  path: string,
  body: unknown,
  errorPrefix: string
): Promise<T> {
  return apiRequest<T>(
    `${API_BASE_URL}${path}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    },
    errorPrefix
  );
}

/** Shorthand for authenticated GET requests. */
function authGet<T>(path: string, errorPrefix: string): Promise<T> {
  return apiRequest<T>(
    `${API_BASE_URL}${path}`,
    { credentials: 'include' },
    errorPrefix
  );
}

/** Shorthand for authenticated PUT requests with JSON body. */
function authPut<T>(
  path: string,
  body: unknown,
  errorPrefix: string
): Promise<T> {
  return apiRequest<T>(
    `${API_BASE_URL}${path}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(body),
    },
    errorPrefix
  );
}

/** Shorthand for authenticated DELETE requests. */
function authDelete<T>(path: string, errorPrefix: string): Promise<T> {
  return apiRequest<T>(
    `${API_BASE_URL}${path}`,
    { method: 'DELETE', credentials: 'include' },
    errorPrefix
  );
}

// ─── Dice ────────────────────────────────────────────────────────────────────

export async function rollDice(payload: DiceRequest | DiceRequest[]) {
  return withLocalFallback(
    () =>
      apiRequest(
        `${API_BASE_URL}/api/tools/dice/roll`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        'Roll API error'
      ),
    () => rollDiceLocal(payload)
  );
}

// ─── Fat Loss ────────────────────────────────────────────────────────────────

export interface FatLossRequest {
  kcal_deficit: number;
  weight_loss_kg: number;
}

export interface FatLossResponse {
  fat_loss_percentage: number | null;
  muscle_loss_percentage: number | null;
  is_valid: boolean;
}

export async function calculateFatLoss(
  request: FatLossRequest
): Promise<FatLossResponse> {
  return withLocalFallback(
    () =>
      apiRequest<FatLossResponse>(
        `${API_BASE_URL}/api/tools/fat-loss`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
        },
        'Failed to calculate fat loss'
      ),
    () => calculateFatLossLocal(request)
  );
}

// ─── N26 Analyzer ────────────────────────────────────────────────────────────

export interface Transaction {
  amount: number;
  date: string;
  category: string;
  comment: string;
}

export interface AnalysisResult {
  transactions: Transaction[];
  category_totals: Record<string, number>;
  overall_total: number;
}

export async function analyzeN26Data(
  data: Record<string, unknown>
): Promise<AnalysisResult> {
  return withLocalFallback(
    () =>
      apiRequest<AnalysisResult>(
        `${API_BASE_URL}/api/tools/n26-analyzer`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
        'Failed to analyze N26 data'
      ),
    () => analyzeN26DataLocal(data)
  );
}

// ─── Authentication ──────────────────────────────────────────────────────────

export interface RegisterRequest {
  email: string;
  password: string;
  display_name?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  id?: string;
  ok?: boolean;
  error?: string;
}

export async function registerUser(
  request: RegisterRequest
): Promise<AuthResponse> {
  return jsonPost<AuthResponse>(
    '/api/auth/register',
    request,
    'Registration failed'
  );
}

export async function loginUser(request: LoginRequest): Promise<AuthResponse> {
  return jsonPost<AuthResponse>('/api/auth/login', request, 'Login failed');
}

export async function logoutUser(): Promise<AuthResponse> {
  return apiRequest<AuthResponse>(
    `${API_BASE_URL}/api/auth/logout`,
    { method: 'POST', credentials: 'include' },
    'Logout failed'
  );
}

export interface UserProfileResponse {
  id: string;
  email: string;
  display_name?: string;
  created_at: string;
}

export async function getUserProfile(): Promise<UserProfileResponse> {
  return authGet<UserProfileResponse>('/api/auth/me', 'Failed to get profile');
}

export async function updateUserProfile(display_name: string): Promise<void> {
  return apiRequest<void>(
    `${API_BASE_URL}/api/auth/profile`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ display_name }),
    },
    'Failed to update profile'
  );
}

export async function startOIDCLogin(): Promise<void> {
  // Redirect to OIDC start endpoint
  window.location.href = `${API_BASE_URL}/api/auth/oidc/start`;
}

export interface OIDCCallbackRequest {
  code: string;
  state?: string;
}

export interface OIDCCallbackResponse {
  user: {
    id: string;
    email: string;
    created_at: string;
  };
}

export async function handleOIDCCallback(
  request: OIDCCallbackRequest
): Promise<OIDCCallbackResponse> {
  return jsonPost<OIDCCallbackResponse>(
    '/api/auth/oidc/callback',
    request,
    'OIDC callback failed'
  );
}

export interface AuthConfig {
  /** Whether email + password sign-in is accepted at all. */
  localAuthEnabled: boolean;
  /** Whether an OIDC provider is configured well enough to redirect to. */
  oidcEnabled: boolean;
  /** Name to put on the sign-in button, e.g. "Authelia". */
  oidcProviderName: string;
}

/**
 * Which sign-in methods this deployment offers.
 *
 * The frontend is a static export, so it cannot read the backend's environment at build
 * time — it asks at runtime instead. Callers should treat a failure as "show everything":
 * being unable to reach this endpoint is no reason to hide the only way in.
 */
export async function getAuthConfig(): Promise<AuthConfig> {
  return apiRequest<AuthConfig>(
    `${API_BASE_URL}/api/auth/config`,
    { credentials: 'include' },
    'Failed to load auth config'
  );
}

// ─── Elterngeld saved scenarios ──────────────────────────────────────────────

/**
 * One saved input set. `payload` is the tool's own form state — the backend stores it
 * verbatim and never interprets it, so the shape is owned here and versioned so older
 * saves stay readable.
 */
export interface ElterngeldScenario {
  id: string;
  name: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export async function listElterngeldScenarios(): Promise<ElterngeldScenario[]> {
  const res = await authGet<{ scenarios: ElterngeldScenario[] }>(
    '/api/tools/elterngeld/inputs',
    'Failed to load saved scenarios'
  );
  return res.scenarios ?? [];
}

export interface SaveElterngeldScenarioResponse {
  id: string;
  name: string;
  updatedAt: string;
}

/** Save a scenario. Reusing a name overwrites that scenario rather than adding a copy. */
export async function saveElterngeldScenario(
  name: string,
  payload: Record<string, unknown>
): Promise<SaveElterngeldScenarioResponse> {
  return jsonPost<SaveElterngeldScenarioResponse>(
    '/api/tools/elterngeld/inputs',
    { name, payload },
    'Failed to save scenario'
  );
}

export async function deleteElterngeldScenario(id: string): Promise<void> {
  return authDelete<void>(
    `/api/tools/elterngeld/inputs/${encodeURIComponent(id)}`,
    'Failed to delete scenario'
  );
}

// ─── Blood Level / Tolerance ─────────────────────────────────────────────────

export interface Substance {
  id: string;
  name: string;
  halfLifeHours: number;
  description?: string;
  category?: string;
  commonDosageMg?: number;
  maxDailyDoseMg?: number;
  eliminationRoute?: string;
  bioavailabilityPercent?: number;
}

export interface SubstanceIntakeRequest {
  substance: string;
  time: string;
  dosage_mg: number;
  /**
   * How the dose was taken: 'oral' | 'intravenous' | 'nasal' | 'inhaled' | 'sublingual'.
   * Drives both bioavailability and how fast the dose is absorbed. Optional so older
   * clients keep working; the server treats a missing value as oral.
   */
  route?: string;
  /** Taken with or just after food, which delays absorption. Defaults to false. */
  with_food?: boolean;
}

export interface ToleranceCalculationRequest {
  intakes: SubstanceIntakeRequest[];
  time_points: string[];
}

export interface BloodLevelPoint {
  time: string;
  substance: string;
  amount_mg: number;
}

export interface ToleranceCalculationResponse {
  blood_levels: BloodLevelPoint[];
}

export async function getToleranceSubstances(): Promise<Substance[]> {
  return withLocalFallback(
    () =>
      apiRequest<Substance[]>(
        `${API_BASE_URL}/api/tools/bloodlevel/substances`,
        { method: 'GET', headers: { 'Content-Type': 'application/json' } },
        'Failed to get substances'
      ),
    () => getSubstancesLocal()
  );
}

export async function calculateTolerance(
  request: ToleranceCalculationRequest
): Promise<ToleranceCalculationResponse> {
  return withLocalFallback(
    () =>
      apiRequest<ToleranceCalculationResponse>(
        `${API_BASE_URL}/api/tools/bloodlevel/calculate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(request),
        },
        'Failed to calculate tolerance'
      ),
    () => calculateToleranceLocal(request)
  );
}

// ─── Dice History ────────────────────────────────────────────────────────────

import type { DiceHistoryEntry } from '@/lib/types/dice';

export async function saveDiceRoll(payload: unknown): Promise<void> {
  return withLocalFallback(
    async () => {
      try {
        await jsonPost<void>(
          '/api/tools/dice/save',
          { payload },
          'Save dice roll failed'
        );
      } catch {
        // Best-effort: silently ignore save failures
      }
    },
    async () => {
      saveDiceRollLocal(payload);
    }
  );
}

export async function getDiceHistory(): Promise<DiceHistoryEntry[]> {
  return withLocalFallback(
    () =>
      authGet<DiceHistoryEntry[]>(
        '/api/tools/dice/history',
        'History fetch failed'
      ),
    async () => getDiceHistoryLocal()
  );
}

// ─── Training Tracker ─────────────────────────────────────────────────────────

const T = '/api/tools/training';

// -- Interfaces --

export interface BodyMeasurement {
  id: string;
  measuredAt: string;
  bodyWeightKg: number;
  heightCm: number | null;
  legLengthCm: number | null;
  upperLegLengthCm: number | null;
  lowerLegLengthCm: number | null;
  armLengthCm: number | null;
  upperArmLengthCm: number | null;
  lowerArmLengthCm: number | null;
  torsoLengthCm: number | null;
  shoulderWidthCm: number | null;
}

export interface CreateMeasurementRequest {
  bodyWeightKg: number;
  heightCm?: number;
  legLengthCm?: number;
  upperLegLengthCm?: number;
  lowerLegLengthCm?: number;
  armLengthCm?: number;
  upperArmLengthCm?: number;
  lowerArmLengthCm?: number;
  torsoLengthCm?: number;
  shoulderWidthCm?: number;
  measuredAt?: string;
}

export interface MuscleGroup {
  id: string;
  name: string;
  displayName: string;
  relativeSize: number;
  bodyMapPosition: string;
  svgRegionId: string;
}

export interface ExerciseMuscle {
  muscleGroupId: string;
  muscleName: string;
  involvement: string;
  activationFraction: number;
}

export interface ExerciseMetadata {
  instructions?: string[];
  tips?: string[];
  common_mistakes?: string[];
  video_url?: string | null;
}

export interface Exercise {
  id: string;
  name: string;
  description: string | null;
  movementPattern: string;
  equipment: string;
  difficulty: string;
  isBodyweight: boolean;
  isUnilateral: boolean;
  isSystemDefault: boolean;
  romDegrees: number;
  metadata: ExerciseMetadata;
  muscles?: ExerciseMuscle[];
}

export interface TrainingPlan {
  id: string;
  name: string;
  description: string | null;
  planType: string;
  isActive: boolean;
  sortOrder: number;
}

export interface PlanExercise {
  id: string;
  exerciseId: string;
  exerciseName: string;
  sortOrder: number;
  targetSets: number;
  targetReps: number;
  targetWeightKg: string | null;
  targetRpe: string | null;
  restSeconds: number;
  supersetGroup: number | null;
  notes: string | null;
}

export interface TrainingPlanDetail extends TrainingPlan {
  exercises: PlanExercise[];
}

export interface CreatePlanRequest {
  name: string;
  description?: string;
  planType?: string;
}

export interface AddPlanExerciseRequest {
  exerciseId: string;
  sortOrder?: number;
  targetSets?: number;
  targetReps?: number;
  targetWeightKg?: number;
  targetRpe?: number;
  restSeconds?: number;
  supersetGroup?: number;
  notes?: string;
}

export interface WorkoutSession {
  id: string;
  planId: string | null;
  name: string;
  startedAt: string;
  completedAt: string | null;
  status: string;
  notes: string | null;
  totalEnergyKcal: number | null;
  totalVolumeKg: number | null;
}

export interface WorkoutSet {
  id: string;
  exerciseId: string;
  exerciseName: string;
  setNumber: number;
  weightKg: number;
  reps: number;
  rpe: number | null;
  tempoEccentricS: number;
  tempoPauseBottomS: number;
  tempoConcentricS: number;
  tempoPauseTopS: number;
  isWarmup: boolean;
  isDropset: boolean;
  isFailure: boolean;
  restAfterSeconds: number | null;
  energyKcal: number | null;
  energyPotentialKcal: number | null;
  energyKineticKcal: number | null;
  energyIsometricKcal: number | null;
  notes: string | null;
  performedAt: string;
}

export interface WorkoutSessionDetail extends WorkoutSession {
  sets: WorkoutSet[];
}

export interface StartSessionRequest {
  name: string;
  planId?: string;
}

export interface LogSetRequest {
  exerciseId: string;
  setNumber: number;
  weightKg: number;
  reps: number;
  rpe?: number;
  tempoEccentricS?: number;
  tempoPauseBottomS?: number;
  tempoConcentricS?: number;
  tempoPauseTopS?: number;
  isWarmup?: boolean;
  isDropset?: boolean;
  isFailure?: boolean;
  restAfterSeconds?: number;
  notes?: string;
}

export interface LogSetResponse {
  id: string;
  energyKcal: number;
  energyPotentialKcal: number;
  energyKineticKcal: number;
  energyIsometricKcal: number;
}

export interface SetEnergyPreview {
  totalKcal: number;
  potentialKcal: number;
  kineticKcal: number;
  isometricKcal: number;
}

export interface CalculateEnergyRequest {
  exerciseId: string;
  weightKg: number;
  reps: number;
  tempoEccentricS?: number;
  tempoPauseBottomS?: number;
  tempoConcentricS?: number;
  tempoPauseTopS?: number;
}

export interface PlateCalculationResult {
  plates: number[];
  remainder: number;
}

export interface MuscleEnergyData {
  muscleName: string;
  displayName: string;
  energyKcal: number;
  relativeSize: number;
  svgRegionId: string;
  bodyMapPosition: string;
}

export interface EnergyStatsPoint {
  date: string;
  energyKcal: number;
}

export interface VolumeStatsPoint {
  date: string;
  volumeKg: number;
}

// -- Body Measurements --

export async function createMeasurement(
  req: CreateMeasurementRequest
): Promise<{ id: string }> {
  return withLocalFallback(
    () => jsonPost(`${T}/measurements`, req, 'Failed to save measurement'),
    () => trainingStore.createMeasurement(req)
  );
}

export async function listMeasurements(
  limit?: number
): Promise<{ measurements: BodyMeasurement[] }> {
  const q = limit ? `?limit=${limit}` : '';
  return withLocalFallback(
    () => authGet(`${T}/measurements${q}`, 'Failed to load measurements'),
    () => trainingStore.listMeasurements(limit)
  );
}

export async function latestMeasurement(): Promise<BodyMeasurement | null> {
  return withLocalFallback(
    async () => {
      try {
        return await authGet<BodyMeasurement>(
          `${T}/measurements/latest`,
          'Failed to load latest measurement'
        );
      } catch {
        return null;
      }
    },
    () => trainingStore.latestMeasurement()
  );
}

export async function deleteMeasurement(id: string): Promise<void> {
  return withLocalFallback(
    () => authDelete(`${T}/measurements/${id}`, 'Failed to delete measurement'),
    () => trainingStore.deleteMeasurement(id)
  );
}

// -- Muscle Groups --

export async function listMuscleGroups(): Promise<{ muscles: MuscleGroup[] }> {
  return withLocalFallback(
    () => authGet(`${T}/muscles`, 'Failed to load muscle groups'),
    async () => ({ muscles: listMuscleGroupsLocal() })
  );
}

// -- Exercises --

export async function listExercises(filters?: {
  equipment?: string;
  muscle?: string;
  pattern?: string;
  difficulty?: string;
  search?: string;
}): Promise<{ exercises: Exercise[] }> {
  const params = new URLSearchParams();
  if (filters) {
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
  }
  const q = params.toString() ? `?${params}` : '';
  return withLocalFallback(
    () => authGet(`${T}/exercises${q}`, 'Failed to load exercises'),
    async () => {
      let ex = listExercisesLocal() as unknown as Exercise[];
      if (filters?.search) {
        const query = filters.search.toLowerCase();
        ex = ex.filter(
          (e) =>
            e.name.toLowerCase().includes(query) ||
            e.description?.toLowerCase().includes(query)
        );
      }
      return { exercises: ex };
    }
  );
}

export async function getExercise(id: string): Promise<Exercise> {
  return withLocalFallback(
    () => authGet(`${T}/exercises/${id}`, 'Failed to load exercise'),
    async () => {
      const ex = getExerciseLocal(id);
      if (!ex) throw new Error('Exercise not found');
      return ex as unknown as Exercise;
    }
  );
}

// -- Training Plans --

export async function listPlans(): Promise<{ plans: TrainingPlan[] }> {
  return withLocalFallback(
    () => authGet(`${T}/plans`, 'Failed to load plans'),
    () => trainingStore.listPlans()
  );
}

export async function createPlan(
  req: CreatePlanRequest
): Promise<{ id: string }> {
  return withLocalFallback(
    () => jsonPost(`${T}/plans`, req, 'Failed to create plan'),
    () => trainingStore.createPlan(req)
  );
}

export async function getPlan(id: string): Promise<TrainingPlanDetail> {
  return withLocalFallback(
    () => authGet(`${T}/plans/${id}`, 'Failed to load plan'),
    () => trainingStore.getPlan(id)
  );
}

export async function updatePlan(
  id: string,
  data: Partial<CreatePlanRequest> & { isActive?: boolean; sortOrder?: number }
): Promise<void> {
  return withLocalFallback(
    () => authPut(`${T}/plans/${id}`, data, 'Failed to update plan'),
    () => trainingStore.updatePlan(id, data)
  );
}

export async function deletePlan(id: string): Promise<void> {
  return withLocalFallback(
    () => authDelete(`${T}/plans/${id}`, 'Failed to delete plan'),
    () => trainingStore.deletePlan(id)
  );
}

export async function addPlanExercise(
  planId: string,
  req: AddPlanExerciseRequest
): Promise<{ id: string }> {
  return withLocalFallback(
    () =>
      jsonPost(
        `${T}/plans/${planId}/exercises`,
        req,
        'Failed to add exercise to plan'
      ),
    () => trainingStore.addPlanExercise(planId, req)
  );
}

export async function deletePlanExercise(
  planId: string,
  id: string
): Promise<void> {
  return withLocalFallback(
    () =>
      authDelete(
        `${T}/plans/${planId}/exercises/${id}`,
        'Failed to remove exercise from plan'
      ),
    () => trainingStore.deletePlanExercise(planId, id)
  );
}

// -- Workout Sessions --

export async function startSession(
  req: StartSessionRequest
): Promise<{ id: string }> {
  return withLocalFallback(
    () => jsonPost(`${T}/sessions`, req, 'Failed to start session'),
    () => trainingStore.startSession(req)
  );
}

export async function listSessions(filters?: {
  from?: string;
  to?: string;
  planId?: string;
  status?: string;
}): Promise<{ sessions: WorkoutSession[] }> {
  const params = new URLSearchParams();
  if (filters) {
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
  }
  const q = params.toString() ? `?${params}` : '';
  return withLocalFallback(
    () => authGet(`${T}/sessions${q}`, 'Failed to load sessions'),
    () => trainingStore.listSessions(filters)
  );
}

export async function getSession(id: string): Promise<WorkoutSessionDetail> {
  return withLocalFallback(
    () => authGet(`${T}/sessions/${id}`, 'Failed to load session'),
    () => trainingStore.getSession(id)
  );
}

export async function updateSession(
  id: string,
  data: { status?: string; notes?: string }
): Promise<void> {
  return withLocalFallback(
    () => authPut(`${T}/sessions/${id}`, data, 'Failed to update session'),
    () => trainingStore.updateSession(id, data)
  );
}

export async function logSet(
  sessionId: string,
  req: LogSetRequest
): Promise<LogSetResponse> {
  return withLocalFallback(
    () => jsonPost(`${T}/sessions/${sessionId}/sets`, req, 'Failed to log set'),
    () => trainingStore.logSet(sessionId, req)
  );
}

export async function deleteSet(
  sessionId: string,
  setId: string
): Promise<void> {
  return withLocalFallback(
    () =>
      authDelete(
        `${T}/sessions/${sessionId}/sets/${setId}`,
        'Failed to delete set'
      ),
    () => trainingStore.deleteSet(sessionId, setId)
  );
}

// -- Stats --

export async function statsEnergy(filters?: {
  from?: string;
  to?: string;
  planId?: string;
  exerciseId?: string;
}): Promise<{ data: EnergyStatsPoint[] }> {
  const params = new URLSearchParams();
  if (filters) {
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
  }
  const q = params.toString() ? `?${params}` : '';
  return withLocalFallback(
    () => authGet(`${T}/stats/energy${q}`, 'Failed to load energy stats'),
    () => trainingStore.statsEnergy(filters)
  );
}

export async function statsVolume(filters?: {
  from?: string;
  to?: string;
  planId?: string;
  exerciseId?: string;
}): Promise<{ data: VolumeStatsPoint[] }> {
  const params = new URLSearchParams();
  if (filters) {
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
  }
  const q = params.toString() ? `?${params}` : '';
  return withLocalFallback(
    () => authGet(`${T}/stats/volume${q}`, 'Failed to load volume stats'),
    () => trainingStore.statsVolume(filters)
  );
}

export async function statsMuscleEnergy(filters?: {
  from?: string;
  to?: string;
  planId?: string;
  exerciseId?: string;
}): Promise<{ data: MuscleEnergyData[] }> {
  const params = new URLSearchParams();
  if (filters) {
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
  }
  const q = params.toString() ? `?${params}` : '';
  return withLocalFallback(
    () =>
      authGet(
        `${T}/stats/muscle-energy${q}`,
        'Failed to load muscle energy stats'
      ),
    async () => {
      // Very crude approximation since we don't store muscle activation correctly locally yet
      // This allows the charts to mount empty without crashing
      return { data: [] };
    }
  );
}

// -- Utilities --

export async function calculateEnergy(
  req: CalculateEnergyRequest
): Promise<SetEnergyPreview> {
  return withLocalFallback(
    () => jsonPost(`${T}/calculate-energy`, req, 'Failed to calculate energy'),
    async () => {
      const ex = getExerciseLocal(req.exerciseId);
      if (!ex) throw new Error('Exercise not found');
      const m = await trainingStore.latestMeasurement();
      const defaultM: BodyMeasurement = {
        id: '',
        measuredAt: '',
        bodyWeightKg: 80,
        heightCm: 175,
        legLengthCm: null,
        upperLegLengthCm: null,
        lowerLegLengthCm: null,
        armLengthCm: null,
        upperArmLengthCm: null,
        lowerArmLengthCm: null,
        torsoLengthCm: null,
        shoulderWidthCm: null,
      };
      return computeSetEnergyLocal({
        weightKg: req.weightKg,
        reps: req.reps,
        movementPattern: ex.movementPattern,
        primarySegmentsMoved:
          ex.muscles?.map((m: { muscleName: string }) => m.muscleName) || [],
        romDegrees: ex.romDegrees,
        isBodyweight: ex.isBodyweight,
        isUnilateral: ex.isUnilateral,
        bodyMassFractionMoved:
          ((ex.metadata as Record<string, unknown>)
            ?.bodyMassFractionMoved as number) || 0.6,
        measurements: m || defaultM,
        tempo: {
          eccentricS: req.tempoEccentricS ?? 2.0,
          pauseBottomS: req.tempoPauseBottomS ?? 0.0,
          concentricS: req.tempoConcentricS ?? 1.0,
          pauseTopS: req.tempoPauseTopS ?? 0.0,
        },
      });
    }
  );
}

export async function calculatePlates(
  totalWeightKg: number
): Promise<PlateCalculationResult> {
  return withLocalFallback(
    () =>
      jsonPost(
        `${T}/calculate-plates`,
        { totalWeightKg },
        'Failed to calculate plates'
      ),
    async () => {
      const res = calculatePlatesLocal(totalWeightKg);
      return {
        plates: res.platesPerSide.flatMap((p) =>
          Array(p.count).fill(p.weightKg)
        ),
        remainder: totalWeightKg - res.achievableWeightKg,
      };
    }
  );
}

// ─── eBay Seller ─────────────────────────────────────────────────────────────
export * from '@/lib/api/ebay';
