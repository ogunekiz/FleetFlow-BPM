import axios from 'axios';
import type {
  AuthUser,
  OperationRequestItem,
  SyncedErpExpense,
  VehicleItem,
} from '../types/fleetflow';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5010',
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('fleetflow_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export async function loginApi(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
  const { data } = await api.post('/api/v1/auth/login', { email, password });
  return data;
}

export async function getVehiclesApi(): Promise<VehicleItem[]> {
  const { data } = await api.get('/api/v1/vehicles');
  return data;
}

export async function getRequestsApi(): Promise<OperationRequestItem[]> {
  const { data } = await api.get('/api/v1/requests');
  return data;
}

export async function decideRequestApi(
  requestId: string,
  approved: boolean,
  comment?: string
): Promise<void> {
  await api.post(`/api/v1/requests/${requestId}/decide`, { approved, comment });
}

export async function getSyncedErpExpensesApi(): Promise<SyncedErpExpense[]> {
  const { data } = await api.get('/api/v1/mock-erp/synced-expenses');
  return data;
}

export interface AiAnalysisResponse {
  success: boolean;
  providerUsed: string;
  plateNumber: string | null;
  detectedAmount: number | null;
  documentDate: string | null;
  anomalyWarning: string | null;
  rawJson: string;
}

export async function analyzeDocumentApi(file: File): Promise<AiAnalysisResponse> {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await api.post('/api/v1/requests/analyze-document', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export interface CreateRequestPayload {
  vehicleId: string;
  type: number;
  amount: number;
  description: string;
  aiProviderUsed?: string | null;
  aiExtractedJson?: string | null;
  documentBase64?: string | null;
  documentFileName?: string | null;
  documentMimeType?: string | null;
}

export async function createRequestApi(payload: CreateRequestPayload): Promise<void> {
  await api.post('/api/v1/requests', payload);
}