import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import {
  analyzeMobileDocumentApi,
  clearToken,
  createMobileRequestApi,
  getMobileRequestsApi,
  getMobileVehiclesApi,
  loginMobileApi,
  saveToken,
} from './src/services/api';
import type {
  AuthUser,
  MobilePickedFile,
  OperationRequestItem,
  VehicleItem,
} from './src/types/fleetflow';

function readPickedFileAsDataUrl(file: MobilePickedFile): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', file.uri, true);
    xhr.responseType = 'blob';
    xhr.onload = () => {
      const blob = xhr.response as Blob;
      if (!blob) {
        reject(new Error('Evrak blob verisi alınamadı.'));
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const rawResult = String(reader.result ?? '');
        const commaIndex = rawResult.indexOf(',');
        const pureBase64 = commaIndex >= 0 ? rawResult.slice(commaIndex + 1) : rawResult;
        const mime =
          file.mimeType && file.mimeType.includes('/')
            ? file.mimeType
            : blob.type && blob.type.includes('/')
            ? blob.type
            : 'image/jpeg';
        resolve(`data:${mime};base64,${pureBase64}`);
      };
      reader.onerror = () => reject(new Error('Evrak base64 formatına çevrilemedi.'));
      reader.readAsDataURL(blob);
    };
    xhr.onerror = () => reject(new Error('Evrak dosyası okunamadı.'));
    xhr.send();
  });
}

function FleetFlowMobileContent() {
  const insets = useSafeAreaInsets();

  const isSubmittingRef = useRef(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [email, setEmail] = useState('driver@fleetflow.local');
  const [password, setPassword] = useState('FleetFlow123!');

  const [activeTab, setActiveTab] = useState<'new' | 'my-requests'>('new');
  const [vehicles, setVehicles] = useState<VehicleItem[]>([]);
  const [requests, setRequests] = useState<OperationRequestItem[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [requestType, setRequestType] = useState<number>(1); // 1: Bakım, 2: Ceza, 3: Hasar
  const [amount, setAmount] = useState('3500');
  const [description, setDescription] = useState('Saha sürüşü sırasında lastik/bakım talebi');

  const [pickedFile, setPickedFile] = useState<MobilePickedFile | null>(null);
  const [aiProvider, setAiProvider] = useState<string | null>(null);
  const [aiJson, setAiJson] = useState<string | null>(null);
  const [aiSummaryLines, setAiSummaryLines] = useState<string[]>([]);

  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [vehList, reqList] = await Promise.all([
        getMobileVehiclesApi(),
        getMobileRequestsApi(),
      ]);
      setVehicles(vehList);
      setRequests(reqList);
      if (vehList.length > 0) {
        setSelectedVehicleId((prev) => prev || vehList[0].id);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Veriler alınamadı.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void loadData();
    }
  }, [user, loadData]);

  const handleLogin = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await loginMobileApi(email.trim(), password);
      await saveToken(res.token);
      setUser(res.user);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    }
  };

  const handleLogout = async () => {
    await clearToken();
    setUser(null);
    setRequests([]);
    setVehicles([]);
  };

  const handlePickPhoto = async () => {
    setErrorMessage(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setErrorMessage('Galeri erişim izni verilmedi.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });

    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      const fileName = asset.fileName || 'saha_belgesi.png';
      const inferredMime =
        asset.mimeType && asset.mimeType.includes('/')
          ? asset.mimeType
          : fileName.toLowerCase().endsWith('.png')
          ? 'image/png'
          : 'image/jpeg';

      setPickedFile({
        uri: asset.uri,
        name: fileName,
        mimeType: inferredMime,
      });
    }
  };

  const handlePickDocument = async () => {
    setErrorMessage(null);
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });

    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      const fileName = asset.name || 'belge.pdf';
      const inferredMime =
        asset.mimeType && asset.mimeType.includes('/')
          ? asset.mimeType
          : fileName.toLowerCase().endsWith('.png')
          ? 'image/png'
          : fileName.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : 'image/jpeg';

      setPickedFile({
        uri: asset.uri,
        name: fileName,
        mimeType: inferredMime,
      });
    }
  };

  const handleAnalyzeFile = async () => {
    if (!pickedFile) return;
    setAnalyzing(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await analyzeMobileDocumentApi(pickedFile);
      setAiProvider(res.providerUsed);
      setAiJson(res.rawJson);
      if (res.detectedAmount && res.detectedAmount > 0) {
        setAmount(String(res.detectedAmount));
      }

      const lines: string[] = [`Sağlayıcı: ${res.providerUsed}`];
      if (res.plateNumber) lines.push(`Plaka: ${res.plateNumber}`);
      if (res.detectedAmount != null) lines.push(`Tutar: ${res.detectedAmount} TL`);
      if (res.documentDate) lines.push(`Tarih: ${res.documentDate}`);
      if (res.anomalyWarning) lines.push(`Uyarı: ${res.anomalyWarning}`);
      setAiSummaryLines(lines);
      setStatusMessage('Belge analiz edildi ve tutar alanı güncellendi.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'AI analizi başarısız.');
    } finally {
      setAnalyzing(false);
    }
  };

  const resetRequestForm = () => {
    setAmount('');
    setDescription('');
    setRequestType(1);
    if (vehicles.length > 0) {
      setSelectedVehicleId(vehicles[0].id);
    }
    setPickedFile(null);
    setAiProvider(null);
    setAiJson(null);
    setAiSummaryLines([]);
  };

  const handleSubmitRequest = async () => {
    if (isSubmittingRef.current || submitting) return;

    if (!selectedVehicleId) {
      setErrorMessage('Lütfen bir araç seçin.');
      return;
    }
    const numericAmount = Number(amount);
    if (Number.isNaN(numericAmount) || numericAmount <= 0) {
      setErrorMessage('Geçerli bir tutar girin.');
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      let documentBase64: string | null = null;
      let documentFileName: string | null = null;
      let documentMimeType: string | null = null;

      if (pickedFile) {
        documentBase64 = await readPickedFileAsDataUrl(pickedFile);
        documentFileName = pickedFile.name;
        documentMimeType = pickedFile.mimeType;
      }

      await createMobileRequestApi({
        vehicleId: selectedVehicleId,
        type: requestType,
        amount: numericAmount,
        description,
        aiProviderUsed: aiProvider,
        aiExtractedJson: aiJson,
        documentBase64,
        documentFileName,
        documentMimeType,
      });

      setStatusMessage('Talep BPM onay kuyruğuna gönderildi.');
      resetRequestForm();
      setActiveTab('my-requests');
      await loadData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Talep gönderilemedi.');
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        <ScrollView
          contentContainerStyle={[
            styles.loginScroll,
            { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 32 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.loginCard}>
            <Text style={styles.badge}>FLEETFLOW SAHA</Text>
            <Text style={styles.title}>Sürücü & Saha Girişi</Text>
            <Text style={styles.subtitle}>
              Belge fotoğrafı yükleyin, AI ile tutar çıkarın ve onay talebi oluşturun.
            </Text>

            <Text style={styles.label}>E-posta</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              style={styles.input}
            />

            <Text style={styles.label}>Şifre</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              style={styles.input}
            />

            <Pressable style={styles.primaryButton} onPress={() => void handleLogin()}>
              <Text style={styles.primaryButtonText}>Giriş Yap</Text>
            </Pressable>

            {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View>
          <Text style={styles.headerTitle}>FleetFlow Saha</Text>
          <Text style={styles.headerSub}>
            {user.fullName} ({user.role})
          </Text>
        </View>
        <Pressable style={styles.secondaryButton} onPress={() => void handleLogout()}>
          <Text style={styles.secondaryButtonText}>Çıkış</Text>
        </Pressable>
      </View>

      <View style={styles.tabRow}>
        <Pressable
          style={[styles.tabBtn, activeTab === 'new' && styles.tabBtnActive]}
          onPress={() => setActiveTab('new')}
        >
          <Text style={[styles.tabText, activeTab === 'new' && styles.tabTextActive]}>
            Yeni Talep
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tabBtn, activeTab === 'my-requests' && styles.tabBtnActive]}
          onPress={() => {
            setActiveTab('my-requests');
            void loadData();
          }}
        >
          <Text style={[styles.tabText, activeTab === 'my-requests' && styles.tabTextActive]}>
            Taleplerim ({requests.length})
          </Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 150 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}
        {statusMessage && <Text style={styles.successText}>{statusMessage}</Text>}
        {loading && <ActivityIndicator size="small" color="#4f46e5" style={{ marginBottom: 12 }} />}

        {activeTab === 'new' && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>1. Belge / Fatura Seç & AI Analiz Et</Text>
            <View style={styles.rowGap}>
              <Pressable style={styles.outlineButton} onPress={() => void handlePickPhoto()}>
                <Text style={styles.outlineButtonText}>Görsel Seç</Text>
              </Pressable>
              <Pressable style={styles.outlineButton} onPress={() => void handlePickDocument()}>
                <Text style={styles.outlineButtonText}>PDF / Dosya Seç</Text>
              </Pressable>
            </View>

            {pickedFile && (
              <View style={styles.fileBox}>
                <Text style={styles.fileName}>
                  Seçilen Dosya: {pickedFile.name} ({pickedFile.mimeType})
                </Text>
                <Pressable
                  style={[styles.primaryButton, analyzing && styles.disabledBtn]}
                  disabled={analyzing}
                  onPress={() => void handleAnalyzeFile()}
                >
                  <Text style={styles.primaryButtonText}>
                    {analyzing ? 'AI Analiz Ediliyor...' : 'AI ile Analiz Et'}
                  </Text>
                </Pressable>
              </View>
            )}

            {aiSummaryLines.length > 0 && (
              <View style={styles.summaryBox}>
                <Text style={styles.summaryTitle}>AI Çıkarım Özeti</Text>
                {aiSummaryLines.map((line, idx) => (
                  <Text key={idx} style={styles.summaryLine}>
                    - {line}
                  </Text>
                ))}
              </View>
            )}

            <Text style={[styles.sectionTitle, { marginTop: 18 }]}>2. Talep Bilgileri</Text>

            <Text style={styles.label}>Araç</Text>
            {vehicles.map((v) => (
              <Pressable
                key={v.id}
                style={[
                  styles.vehicleOption,
                  selectedVehicleId === v.id && styles.vehicleOptionSelected,
                ]}
                onPress={() => setSelectedVehicleId(v.id)}
              >
                <Text style={styles.vehicleText}>
                  {v.plateNumber} — {v.brandModel}
                </Text>
              </Pressable>
            ))}

            <Text style={styles.label}>Talep Türü</Text>
            <View style={styles.rowGap}>
              {[
                { id: 1, label: 'Bakım' },
                { id: 2, label: 'Ceza' },
                { id: 3, label: 'Hasar' },
              ].map((t) => (
                <Pressable
                  key={t.id}
                  style={[styles.chipBtn, requestType === t.id && styles.chipBtnActive]}
                  onPress={() => setRequestType(t.id)}
                >
                  <Text style={[styles.chipText, requestType === t.id && styles.chipTextActive]}>
                    {t.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Tutar (TL)</Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
              style={styles.input}
            />

            <Text style={styles.label}>Açıklama</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              style={[styles.input, { height: 76, textAlignVertical: 'top' }]}
            />

            <Pressable
              style={[styles.primaryButton, submitting && styles.disabledBtn]}
              disabled={submitting}
              onPress={() => void handleSubmitRequest()}
            >
              <Text style={styles.primaryButtonText}>
                {submitting ? 'Gönderiliyor...' : 'Onaya Gönder'}
              </Text>
            </Pressable>
          </View>
        )}

        {activeTab === 'my-requests' && (
          <View style={{ gap: 12 }}>
            {requests.length === 0 && !loading && (
              <View style={styles.card}>
                <Text style={styles.subtitle}>Henüz oluşturulmuş talep bulunmuyor.</Text>
              </View>
            )}
            {requests.map((req) => (
              <View key={req.id} style={styles.card}>
                <Text style={styles.reqTitle}>
                  {req.plateNumber} • {req.amount.toLocaleString('tr-TR')} TL
                </Text>
                <Text style={styles.reqMeta}>
                  Tür: {req.type} | Durum: {req.status} (Adım {req.currentStep})
                </Text>
                <Text style={styles.reqDesc}>{req.description}</Text>
                {req.documentBase64 && (
                  <Image
                    source={{
                      uri: req.documentBase64.startsWith('data:')
                        ? req.documentBase64
                        : `data:${req.documentMimeType || 'image/png'};base64,${req.documentBase64}`,
                    }}
                    style={{ width: 150, height: 100, borderRadius: 10, marginTop: 8, backgroundColor: '#e2e8f0' }}
                    resizeMode="cover"
                  />
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <FleetFlowMobileContent />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  loginScroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 18 },
  loginCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: '#eef2ff',
    color: '#4338ca',
    fontWeight: '700',
    fontSize: 11,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 8,
  },
  title: { fontSize: 22, fontWeight: '700', color: '#0f172a' },
  subtitle: { fontSize: 13, color: '#64748b', marginTop: 4, marginBottom: 14 },
  header: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  headerSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  tabRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#4f46e5' },
  tabText: { fontSize: 13, fontWeight: '600', color: '#334155' },
  tabTextActive: { color: '#ffffff' },
  scrollContent: { padding: 16 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a', marginBottom: 10 },
  label: { fontSize: 12, fontWeight: '600', color: '#334155', marginTop: 10, marginBottom: 6 },
  input: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0f172a',
  },
  rowGap: { flexDirection: 'row', gap: 8 },
  outlineButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#4f46e5',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#eef2ff',
  },
  outlineButtonText: { color: '#4338ca', fontWeight: '600', fontSize: 13 },
  primaryButton: {
    marginTop: 14,
    backgroundColor: '#4f46e5',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryButtonText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
  secondaryButton: {
    backgroundColor: '#0f172a',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  secondaryButtonText: { color: '#ffffff', fontWeight: '600', fontSize: 12 },
  disabledBtn: { opacity: 0.6 },
  fileBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  fileName: { fontSize: 12, color: '#334155', fontWeight: '500' },
  summaryBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  summaryTitle: { fontSize: 13, fontWeight: '700', color: '#166534', marginBottom: 4 },
  summaryLine: { fontSize: 12, color: '#14532d', marginTop: 2 },
  vehicleOption: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    marginBottom: 6,
    backgroundColor: '#ffffff',
  },
  vehicleOptionSelected: { borderColor: '#4f46e5', backgroundColor: '#eef2ff' },
  vehicleText: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  chipBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
  },
  chipBtnActive: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  chipText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  chipTextActive: { color: '#ffffff' },
  reqTitle: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  reqMeta: { fontSize: 12, color: '#64748b', marginTop: 4 },
  reqDesc: { fontSize: 13, color: '#334155', marginTop: 6 },
  errorText: { color: '#b91c1c', fontSize: 12, fontWeight: '600', marginTop: 10 },
  successText: { color: '#15803d', fontSize: 12, fontWeight: '600', marginBottom: 10 },
});