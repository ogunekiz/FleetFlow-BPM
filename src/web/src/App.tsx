import { useCallback, useEffect, useRef, useState } from 'react';
// import { AiExtractionCard } from './components/AiExtractionCard';
import { AiSummaryList } from './components/AiSummaryList';
import { BpmStepper } from './components/BpmStepper';
import {
  analyzeDocumentApi,
  createRequestApi,
  decideRequestApi,
  getRequestsApi,
  getSyncedErpExpensesApi,
  getVehiclesApi,
  loginApi,
} from './services/api';
import type {
  AuthUser,
  OperationRequestItem,
  SyncedErpExpense,
  VehicleItem,
} from './types/fleetflow';

const REQUEST_TYPE_LABELS: Record<string, string> = {
  Maintenance: 'Periyodik Bakım',
  TrafficFine: 'Trafik Cezası',
  Damage: 'Hasar / Kaza',
};

const STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  Pending: { label: 'Onay Sürecinde', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  Approved: { label: 'Onaylandı', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  Rejected: { label: 'Reddedildi', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export function App() {
  const [user, setUser] = useState<AuthUser | null>(() => {
    const savedToken = localStorage.getItem('fleetflow_token');
    const savedUser = localStorage.getItem('fleetflow_user');
    if (!savedToken || !savedUser) return null;
    try {
      return JSON.parse(savedUser) as AuthUser;
    } catch {
      return null;
    }
  });

  const [email, setEmail] = useState('driver@fleetflow.local');
  const [password, setPassword] = useState('FleetFlow123!');
  const [activeTab, setActiveTab] = useState<'approvals' | 'create' | 'vehicles' | 'erp'>('approvals');

  const [requests, setRequests] = useState<OperationRequestItem[]>([]);
  const [vehicles, setVehicles] = useState<VehicleItem[]>([]);
  const [erpExpenses, setErpExpenses] = useState<SyncedErpExpense[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});

  // Yeni talep formu state'leri
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [requestType, setRequestType] = useState<number>(1);
  const [amount, setAmount] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [documentBase64, setDocumentBase64] = useState<string | null>(null);
  const [documentFileName, setDocumentFileName] = useState<string | null>(null);
  const [documentMimeType, setDocumentMimeType] = useState<string | null>(null);
  const [aiProvider, setAiProvider] = useState<string | null>(null);
  const [aiJson, setAiJson] = useState<string | null>(null);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [analyzingDoc, setAnalyzingDoc] = useState(false);
  const [submittingReq, setSubmittingReq] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqData, vehData, erpData] = await Promise.all([
        getRequestsApi(),
        getVehiclesApi(),
        getSyncedErpExpensesApi(),
      ]);
      setRequests(reqData);
      setVehicles(vehData);
      setErpExpenses(erpData);
      if (vehData.length > 0) {
        setSelectedVehicleId((prev) => prev || vehData[0].id);
      }
    } catch {
      setError('Veriler yüklenemedi. .NET API (5010) ve PostgreSQL (5442) servislerini kontrol edin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const [reqData, vehData, erpData] = await Promise.all([
          getRequestsApi(),
          getVehiclesApi(),
          getSyncedErpExpensesApi(),
        ]);
        if (cancelled) return;
        setRequests(reqData);
        setVehicles(vehData);
        setErpExpenses(erpData);
        if (vehData.length > 0) {
          setSelectedVehicleId((prev) => prev || vehData[0].id);
        }
      } catch {
        if (!cancelled) {
          setError('Veriler yüklenemedi. .NET API (5010) ve PostgreSQL (5442) servislerini kontrol edin.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const resetCreateForm = useCallback(() => {
    setRequestType(1);
    setAmount('');
    setDescription('');
    if (vehicles.length > 0) {
      setSelectedVehicleId(vehicles[0].id);
    }
    setDocumentBase64(null);
    setDocumentFileName(null);
    setDocumentMimeType(null);
    setAiProvider(null);
    setAiJson(null);
    setAiMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [vehicles]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await loginApi(email, password);
      localStorage.setItem('fleetflow_token', res.token);
      localStorage.setItem('fleetflow_user', JSON.stringify(res.user));
      setUser(res.user);
    } catch {
      setError('Giriş başarısız. E-posta veya şifre bilgilerini kontrol edin.');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('fleetflow_token');
    localStorage.removeItem('fleetflow_user');
    resetCreateForm();
    setUser(null);
  };

  const handleFileAnalyze = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAnalyzingDoc(true);
    setAiMessage(null);
    setError(null);
    try {
      const [res, dataUrl] = await Promise.all([
        analyzeDocumentApi(file),
        readFileAsDataUrl(file),
      ]);
      setDocumentBase64(dataUrl);
      setDocumentFileName(file.name);
      setDocumentMimeType(file.type || 'image/png');
      setAiProvider(res.providerUsed);
      setAiJson(res.rawJson);
      if (res.detectedAmount && res.detectedAmount > 0) {
        setAmount(String(res.detectedAmount));
      }
      if (res.anomalyWarning) {
        setAiMessage(`AI Uyarısı: ${res.anomalyWarning}`);
      } else {
        setAiMessage(`Belge ${res.providerUsed} ile analiz edildi ve tutar alanı güncellendi.`);
      }
    } catch {
      setError('Belge analizi yapılamadı. FastAPI (8010) servisini kontrol edin.');
    } finally {
      setAnalyzingDoc(false);
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVehicleId) return;
    const numericAmount = Number(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      setError('Lütfen 0\'dan büyük geçerli bir tutar girin.');
      return;
    }

    setSubmittingReq(true);
    setError(null);
    setNotice(null);
    try {
      await createRequestApi({
        vehicleId: selectedVehicleId,
        type: requestType,
        amount: numericAmount,
        description,
        aiProviderUsed: aiProvider,
        aiExtractedJson: aiJson,
        documentBase64,
        documentFileName,
        documentMimeType,
      } as Parameters<typeof createRequestApi>[0]);

      setNotice('Operasyon talebi oluşturuldu ve BPM onay kuyruğuna eklendi.');
      resetCreateForm();
      setActiveTab('approvals');
      await loadDashboardData();
    } catch {
      setError('Talep oluşturulurken bir hata oluştu.');
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleDecision = async (requestId: string, approved: boolean) => {
    setError(null);
    setNotice(null);
    try {
      await decideRequestApi(requestId, approved, comments[requestId]);
      setComments((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
      setNotice(approved ? 'Onay adımı başarıyla işlendi.' : 'Talep reddedildi.');
      await loadDashboardData();
    } catch {
      setError('Bu onay adımını sonuçlandırmak için yetkiniz bulunmuyor veya adım sırası farklı.');
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200/80 p-8">
          <div className="flex items-center justify-between mb-6">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
                FleetFlow BPM
              </span>
              <h1 className="text-2xl font-bold text-slate-900 mt-2.5">Kurumsal Giriş</h1>
              <p className="text-xs text-slate-500 mt-1">
                Filo operasyon talepleri, BPM onay akışı ve ERP entegrasyonu
              </p>
            </div>
          </div>

          <div className="mb-5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Hızlı Demo Rol Seçimi
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setEmail('driver@fleetflow.local');
                  setPassword('FleetFlow123!');
                }}
                className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                  email.startsWith('driver')
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Sürücü
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmail('fleet@fleetflow.local');
                  setPassword('FleetFlow123!');
                }}
                className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                  email.startsWith('fleet')
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Filo Müdürü
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmail('finance@fleetflow.local');
                  setPassword('FleetFlow123!');
                }}
                className={`py-2 px-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                  email.startsWith('finance')
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Finans Direktörü
              </button>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">E-posta Adresi</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Şifre</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
            >
              Panele Giriş Yap
            </button>
          </form>

          {error && (
            <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {error}
            </div>
          )}
        </div>
      </div>
    );
  }

  const pendingCount = requests.filter((r) => r.status === 'Pending').length;
  const approvedCount = requests.filter((r) => r.status === 'Approved').length;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Üst Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-2xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shadow-xs">
              FF
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
                  FleetFlow BPM
                </h1>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {user.role}
                </span>
              </div>
              <p className="text-xs text-slate-500">{user.fullName}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDashboardData()}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition cursor-pointer"
            >
              Yenile
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              Çıkış Yap
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        {/* KPI Kartları */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs">
            <div className="text-xs font-medium text-slate-500">Bekleyen BPM Onayları</div>
            <div className="text-3xl font-bold text-amber-600 mt-1.5">{pendingCount}</div>
          </div>
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs">
            <div className="text-xs font-medium text-slate-500">Tamamlanan Onaylar</div>
            <div className="text-3xl font-bold text-emerald-600 mt-1.5">{approvedCount}</div>
          </div>
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs">
            <div className="text-xs font-medium text-slate-500">ERP Aktarımı</div>
            <div className="text-3xl font-bold text-indigo-600 mt-1.5">{erpExpenses.length}</div>
          </div>
        </div>

        {/* Sekme Menüsü */}
        <div className="bg-white p-1.5 rounded-2xl border border-slate-200/90 inline-flex flex-wrap gap-1.5 mb-6 shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveTab('approvals')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === 'approvals'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            BPM Onay Kuyruğu ({requests.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('create')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === 'create'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            + Yeni Talep Gönder
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vehicles')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === 'vehicles'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Filo Araçları ({vehicles.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('erp')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              activeTab === 'erp'
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            ERP Aktarımı ({erpExpenses.length})
          </button>
        </div>

        {error && (
          <div className="mb-5 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-5 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
            {notice}
          </div>
        )}
        {loading && (
          <div className="mb-5 text-xs font-medium text-slate-500">Veriler senkronize ediliyor...</div>
        )}

        {/* Yeni Talep Oluşturma */}
        {activeTab === 'create' && (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-6 max-w-2xl shadow-2xs">
            <h2 className="text-lg font-bold text-slate-900">Yeni Operasyon Talebi Oluştur</h2>
            <p className="text-xs text-slate-500 mt-1 mb-5">
              Belge yükleyip AI ile otomatik tutar çıkarabilir veya doğrudan talep açıp onay sürecine gönderebilirsiniz.
            </p>

            <div className="mb-5 p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300">
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Fatura / Ceza / Hasar Belgesi ile AI Analizi
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => void handleFileAnalyze(e)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer"
              />
              {documentBase64 && documentMimeType?.startsWith('image/') && (
                <div className="mt-3">
                  <img
                    src={documentBase64}
                    alt={documentFileName ?? 'Seçilen belge'}
                    className="h-24 w-36 object-cover rounded-xl border border-slate-200"
                  />
                </div>
              )}
              {analyzingDoc && (
                <p className="text-xs text-indigo-600 font-semibold mt-2">
                  Belge AI servisi tarafından analiz ediliyor...
                </p>
              )}
              {aiMessage && (
                <p className="text-xs text-slate-700 font-medium mt-2">{aiMessage}</p>
              )}
              <AiSummaryList providerUsed={aiProvider} rawJson={aiJson} />
            </div>

            <form onSubmit={handleCreateRequest} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Araç Seçimi</label>
                <select
                  value={selectedVehicleId}
                  onChange={(e) => setSelectedVehicleId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plateNumber} — {v.brandModel} ({v.currentKm.toLocaleString('tr-TR')} km)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Talep Türü</label>
                  <select
                    value={requestType}
                    onChange={(e) => setRequestType(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={1}>Periyodik Bakım</option>
                    <option value={2}>Trafik Cezası</option>
                    <option value={3}>Hasar / Kaza</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Tutar (TL) <span className="font-normal text-slate-400">(&gt;= 10.000 TL 2 onay)</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Örn: 4500"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Açıklama</label>
                <textarea
                  rows={3}
                  placeholder="Talep detayını yazın..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={submittingReq}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition cursor-pointer"
                >
                  {submittingReq ? 'Gönderiliyor...' : 'Talebi Onaya Gönder'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* BPM Onay Kuyruğu */}
        {activeTab === 'approvals' && (
          <div className="space-y-4">
            {requests.length === 0 && !loading && (
              <div className="bg-white border border-slate-200/90 rounded-2xl p-8 text-center">
                <p className="text-sm font-medium text-slate-700">Henüz operasyon talebi bulunmuyor.</p>
                <p className="text-xs text-slate-500 mt-1">
                  Üstteki <strong>+ Yeni Talep Gönder</strong> sekmesinden ilk talebi oluşturabilirsin.
                </p>
              </div>
            )}

            {requests.map((req) => {
              const badge = STATUS_BADGES[req.status] ?? {
                label: req.status,
                cls: 'bg-slate-100 text-slate-700 border-slate-200',
              };
              const docData = (req as OperationRequestItem & {
                documentBase64?: string | null;
                documentFileName?: string | null;
                documentMimeType?: string | null;
              });

              return (
                <div
                  key={req.id}
                  className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-2xs transition hover:border-slate-300"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-base font-bold text-slate-900 tracking-tight">
                          {req.plateNumber}
                        </span>
                        <span className="text-xs font-medium px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700">
                          {REQUEST_TYPE_LABELS[req.type] ?? req.type}
                        </span>
                        <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          Tutar: <strong className="text-slate-900">{req.amount.toLocaleString('tr-TR')} TL</strong>
                        </span>
                        <span>•</span>
                        <span>Talep Eden: <strong className="text-slate-700">{req.createdBy}</strong></span>
                        <span>•</span>
                        <span>Aktif Adım: <strong className="text-slate-700">{req.currentStep}</strong></span>
                      </div>
                    </div>

                    <span className="text-xs text-slate-400">
                      {new Date(req.createdAt).toLocaleString('tr-TR')}
                    </span>
                  </div>

                  {req.description && (
                    <p className="text-sm text-slate-700 mt-3 leading-relaxed">{req.description}</p>
                  )}

                  {docData.documentBase64 && (
                    <div className="mt-3">
                      {docData.documentMimeType?.startsWith('image/') ||
                      docData.documentBase64.startsWith('data:image/') ? (
                        <a
                          href={docData.documentBase64}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block group"
                          title="Belgeyi büyüt"
                        >
                          <img
                            src={docData.documentBase64}
                            alt={docData.documentFileName ?? 'Eklenen evrak'}
                            className="h-24 w-36 object-cover rounded-xl border border-slate-200 shadow-2xs group-hover:opacity-90 transition"
                          />
                        </a>
                      ) : (
                        <a
                          href={docData.documentBase64}
                          download={docData.documentFileName ?? 'evrak.pdf'}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-lg hover:bg-indigo-100"
                        >
                          Ekli Belgeyi İndir ({docData.documentFileName ?? 'Belge'})
                        </a>
                      )}
                    </div>
                  )}

                  <BpmStepper steps={req.steps} currentStep={req.currentStep} />
                  <AiSummaryList providerUsed={req.aiProviderUsed} rawJson={req.aiExtractedJson} />

                  {req.status === 'Pending' && ['FleetManager', 'FinanceDirector', 'Admin'].includes(user.role) && (
                    <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
                      <input
                        type="text"
                        placeholder="Onay veya red açıklaması ekleyin..."
                        value={comments[req.id] ?? ''}
                        onChange={(e) => setComments((prev) => ({ ...prev, [req.id]: e.target.value }))}
                        className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleDecision(req.id, true)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition cursor-pointer"
                      >
                        Onayla
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecision(req.id, false)}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-2xs transition cursor-pointer"
                      >
                        Reddet
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Filo Araçları */}
        {activeTab === 'vehicles' && (
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="py-3.5 px-4">Plaka</th>
                    <th className="py-3.5 px-4">Araç Modeli</th>
                    <th className="py-3.5 px-4">Kilometre</th>
                    <th className="py-3.5 px-4">Durum</th>
                    <th className="py-3.5 px-4">Zimmetli Sürücü</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vehicles.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 font-bold text-slate-900">{v.plateNumber}</td>
                      <td className="py-3.5 px-4 text-slate-700">{v.brandModel}</td>
                      <td className="py-3.5 px-4 text-slate-700">{v.currentKm.toLocaleString('tr-TR')} km</td>
                      <td className="py-3.5 px-4">
                        <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {v.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">{v.assignedDriver}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ERP Outbox */}
        {activeTab === 'erp' && (
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="py-3.5 px-4">ERP Fiş No</th>
                    <th className="py-3.5 px-4">Plaka</th>
                    <th className="py-3.5 px-4">Tür</th>
                    <th className="py-3.5 px-4">Tutar</th>
                    <th className="py-3.5 px-4">Senkronizasyon Zamanı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {erpExpenses.map((e) => (
                    <tr key={e.erpVoucherNo} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 font-bold text-indigo-700">{e.erpVoucherNo}</td>
                      <td className="py-3.5 px-4 text-slate-800">{e.plateNumber ?? '-'}</td>
                      <td className="py-3.5 px-4 text-slate-700">{e.requestType}</td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900">
                        {e.amount.toLocaleString('tr-TR')} TL
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 text-xs">
                        {new Date(e.syncedAt).toLocaleString('tr-TR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;