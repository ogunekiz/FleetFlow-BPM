export type RoleType = 'Driver' | 'FleetManager' | 'FinanceDirector' | 'Admin';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: RoleType;
}

export interface VehicleItem {
  id: string;
  plateNumber: string;
  brandModel: string;
  currentKm: number;
  status: string;
  assignedDriver: string;
}

export interface ApprovalStepItem {
  stepOrder: number;
  requiredRole: RoleType;
  decision: 'Waiting' | 'Approved' | 'Rejected';
  comment?: string | null;
  decidedAt?: string | null;
}

export interface OperationRequestItem {
  id: string;
  plateNumber: string;
  createdBy: string;
  type: 'Maintenance' | 'TrafficFine' | 'Damage';
  amount: number;
  description: string;
  aiProviderUsed?: string | null;
  aiExtractedJson?: string | null;
  status: 'Pending' | 'Approved' | 'Rejected';
  currentStep: number;
  createdAt: string;
  documentBase64?: string | null;
  documentFileName?: string | null;
  documentMimeType?: string | null;
  steps: ApprovalStepItem[];
}

export interface SyncedErpExpense {
  erpVoucherNo: string;
  requestId: string;
  plateNumber: string | null;
  requestType: string;
  amount: number;
  syncedAt: string;
}