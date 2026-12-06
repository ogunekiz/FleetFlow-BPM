interface Props {
  providerUsed?: string | null;
  rawJson?: string | null;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  Maintenance: 'Periyodik Bakım',
  TrafficFine: 'Trafik Cezası',
  Damage: 'Hasar / Kaza',
};

export function AiSummaryList({ providerUsed, rawJson }: Props) {
  if (!providerUsed && !rawJson) return null;

  let parsed: Record<string, unknown> | null = null;
  if (rawJson) {
    try {
      const obj = JSON.parse(rawJson);
      if (obj && typeof obj === 'object') {
        parsed = obj as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  }

  const plate =
    typeof parsed?.plate_number === 'string' && parsed.plate_number.trim()
      ? parsed.plate_number
      : typeof parsed?.plateNumber === 'string' && parsed.plateNumber.trim()
      ? parsed.plateNumber
      : null;

  const rawAmount = parsed?.detected_amount ?? parsed?.detectedAmount;
  const amount =
    typeof rawAmount === 'number'
      ? `${rawAmount.toLocaleString('tr-TR')} TL`
      : typeof rawAmount === 'string' && rawAmount.trim()
      ? `${rawAmount} TL`
      : null;

  const docDate =
    typeof parsed?.document_date === 'string' && parsed.document_date.trim()
      ? parsed.document_date
      : typeof parsed?.documentDate === 'string' && parsed.documentDate.trim()
      ? parsed.documentDate
      : null;

  const rawType =
    typeof parsed?.document_type === 'string'
      ? parsed.document_type
      : typeof parsed?.documentType === 'string'
      ? parsed.documentType
      : null;
  const docType = rawType ? (DOC_TYPE_LABELS[rawType] ?? rawType) : null;

  const warning =
    typeof parsed?.anomaly_warning === 'string' && parsed.anomaly_warning.trim()
      ? parsed.anomaly_warning
      : typeof parsed?.anomalyWarning === 'string' && parsed.anomalyWarning.trim()
      ? parsed.anomalyWarning
      : null;

  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="text-xs font-semibold text-slate-800">
          Belge Özeti
        </span>
        {providerUsed && (
          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
            {providerUsed}
          </span>
        )}
      </div>

      <ul className="list-disc pl-5 space-y-1.5 text-xs text-slate-700 m-0">
        <li>
          <span className="font-semibold text-slate-800">Araç Plakası:</span>{' '}
          {plate ?? 'Belgede tespit edilemedi'}
        </li>
        <li>
          <span className="font-semibold text-slate-800">Tespit Edilen Tutar:</span>{' '}
          {amount ?? 'Belgede tespit edilemedi'}
        </li>
        <li>
          <span className="font-semibold text-slate-800">Belge Tarihi:</span>{' '}
          {docDate ?? 'Belgede tespit edilemedi'}
        </li>
        <li>
          <span className="font-semibold text-slate-800">Belge Türü:</span>{' '}
          {docType ?? 'Belgede tespit edilemedi'}
        </li>
        {warning && (
          <li className="text-amber-800">
            <span className="font-semibold">Dikkat / Uyarı:</span> {warning}
          </li>
        )}
      </ul>
    </div>
  );
}