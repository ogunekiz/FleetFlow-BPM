import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  AiAnalysisResponse,
  AuthUser,
  MobilePickedFile,
  OperationRequestItem,
  VehicleItem,
} from '../types/fleetflow';

const BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL || 'http://192.168.1.10:5010';
const TOKEN_KEY = 'fleetflow_mobile_token';

export async function saveToken(token: string): Promise<void> {
  await AsyncStorage.setItem(TOKEN_KEY, token);
}

export async function clearToken(): Promise<void> {
  await AsyncStorage.removeItem(TOKEN_KEY);
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra ?? {}),
  };
}

export async function loginMobileApi(
  email: string,
  password: string
): Promise<{ token: string; user: AuthUser }> {
  const res = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!res.ok) {
    throw new Error('Giriş başarısız. E-posta veya şifreyi kontrol edin.');
  }

  return res.json();
}

export async function getMobileVehiclesApi(): Promise<VehicleItem[]> {
  const res = await fetch(`${BASE_URL}/api/v1/vehicles`, {
    headers: await authHeaders(),
  });
  if (!res.ok) {
    throw new Error('Araç listesi alınamadı.');
  }
  return res.json();
}

export async function getMobileRequestsApi(): Promise<OperationRequestItem[]> {
  const res = await fetch(`${BASE_URL}/api/v1/requests`, {
    headers: await authHeaders(),
  });
  if (!res.ok) {
    throw new Error('Talepler alınamadı.');
  }
  return res.json();
}

export async function analyzeMobileDocumentApi(file: MobilePickedFile): Promise<AiAnalysisResponse> {
  const token = await AsyncStorage.getItem(TOKEN_KEY);

  const isPng =
    file.mimeType?.toLowerCase() === 'image/png' ||
    file.name?.toLowerCase().endsWith('.png');
  const isPdf =
    file.mimeType?.toLowerCase() === 'application/pdf' ||
    file.name?.toLowerCase().endsWith('.pdf');

  const resolvedName =
    file.name || (isPdf ? 'belge.pdf' : isPng ? 'belge.png' : 'belge.jpg');
  const resolvedType =
    file.mimeType && file.mimeType.includes('/')
      ? file.mimeType
      : isPdf
      ? 'application/pdf'
      : isPng
      ? 'image/png'
      : 'image/jpeg';

  const formData = new FormData();
  formData.append('file', {
    uri: file.uri,
    name: resolvedName,
    type: resolvedType,
  } as unknown as Blob);

  return new Promise<AiAnalysisResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE_URL}/api/v1/requests/analyze-document`);

    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as AiAnalysisResponse);
        } catch {
          reject(new Error('AI yanıtı ayrıştırılamadı.'));
        }
      } else {
        reject(new Error(xhr.responseText || `HTTP ${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Belge yükleme sırasında ağ hatası oluştu.'));
    };

    xhr.send(formData);
  });
}

export async function createMobileRequestApi(payload: {
  vehicleId: string;
  type: number;
  amount: number;
  description: string;
  aiProviderUsed?: string | null;
  aiExtractedJson?: string | null;
  documentBase64?: string | null;
  documentFileName?: string | null;
  documentMimeType?: string | null;
}): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/v1/requests`, {
    method: 'POST',
    headers: await authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error('Talep gönderilemedi.');
  }
}