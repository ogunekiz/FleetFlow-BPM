interface Props {
  providerUsed?: string | null;
  rawJson?: string | null;
}

export function AiExtractionCard({ providerUsed, rawJson }: Props) {
  if (!providerUsed && !rawJson) return null;

  let formatted = rawJson ?? '';
  try {
    if (rawJson) {
      formatted = JSON.stringify(JSON.parse(rawJson), null, 2);
    }
  } catch {
    // Ham JSON metnini koru
  }

  return (
    <div className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-xs font-semibold text-slate-800">
          AI Belge Analiz Çıktısı
        </span>
        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-600 text-white">
          {providerUsed ?? 'AI'}
        </span>
      </div>
      <pre className="text-[11px] leading-relaxed text-slate-800 bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto m-0">
        {formatted}
      </pre>
    </div>
  );
}