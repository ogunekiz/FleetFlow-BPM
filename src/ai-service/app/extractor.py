import io
import pdfplumber
from app.providers.gemini_provider import extract_with_gemini
from app.providers.nvidia_provider import extract_with_nvidia
from app.schemas import DocumentExtractionResponse


def _extract_pdf_text(file_bytes: bytes) -> str:
    texts: list[str] = []
    with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
        for page in pdf.pages[:5]:
            page_text = page.extract_text()
            if page_text:
                texts.append(page_text)
    return "\n".join(texts).strip()


async def analyze_document(file_bytes: bytes, content_type: str, filename: str) -> DocumentExtractionResponse:
    mime_type = content_type or "application/octet-stream"
    if filename.lower().endswith(".pdf") and mime_type == "application/octet-stream":
        mime_type = "application/pdf"

    # 1. Birincil: Google Gemini API (PDF & Görsel multimodal)
    try:
        _, parsed, raw_json = extract_with_gemini(file_bytes, mime_type)
        return DocumentExtractionResponse(
            success=True,
            provider_used="Gemini",
            plate_number=parsed.get("plate_number"),
            detected_amount=parsed.get("detected_amount"),
            document_date=parsed.get("document_date"),
            document_type=parsed.get("document_type"),
            anomaly_warning=parsed.get("anomaly_warning"),
            raw_json=raw_json,
        )
    except Exception as gemini_err:
        # 2. Yedek: PDF metnini çıkarıp NVIDIA NIM API'ye yönlendir
        pdf_text = _extract_pdf_text(file_bytes) if mime_type == "application/pdf" else ""
        fallback_input = pdf_text if pdf_text else f"Dosya adı: {filename} (Görsel/PDF metni okunamadı; Gemini hatası: {gemini_err})"

        try:
            _, parsed, raw_json = await extract_with_nvidia(fallback_input)
            warning = parsed.get("anomaly_warning")
            if not pdf_text and mime_type != "application/pdf":
                warning = (warning + " | " if warning else "") + "Görsel fallback modunda işlendi."

            return DocumentExtractionResponse(
                success=True,
                provider_used="NvidiaNim",
                plate_number=parsed.get("plate_number"),
                detected_amount=parsed.get("detected_amount"),
                document_date=parsed.get("document_date"),
                document_type=parsed.get("document_type"),
                anomaly_warning=warning,
                raw_json=raw_json,
            )
        except Exception as nvidia_err:
            return DocumentExtractionResponse(
                success=False,
                provider_used="None",
                anomaly_warning=f"AI çıkarımı başarısız. Gemini: {gemini_err} | NVIDIA: {nvidia_err}",
                raw_json="{}",
            )