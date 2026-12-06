import json
import os
from google import genai
from google.genai import types

SYSTEM_PROMPT = """
Sen bir filo operasyon ve muhasebe belge analiz asistanısın.
Sana verilen servis faturası, trafik cezası tutanağı veya hasar belgesini incele ve YALNIZCA geçerli bir JSON nesnesi döndür.
Şema:
{
  "plate_number": "string veya null (örn. 16 ABC 101)",
  "detected_amount": "number veya null (TL cinsinden sayısal tutar)",
  "document_date": "string veya null (YYYY-MM-DD formatı)",
  "document_type": "Maintenance | TrafficFine | Damage",
  "anomaly_warning": "string veya null (şüpheli yüksek tutar, eksik bilgi veya tutarsızlık varsa kısa uyarı)"
}
Markdown code block (```json) kullanma, doğrudan ham JSON döndür.
"""


def extract_with_gemini(file_bytes: bytes, mime_type: str) -> tuple[bool, dict, str]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY tanımlı değil.")

    model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    client = genai.Client(api_key=api_key)

    response = client.models.generate_content(
        model=model_name,
        contents=[
            types.Part.from_bytes(data=file_bytes, mime_type=mime_type),
            SYSTEM_PROMPT,
        ],
    )

    raw_text = (response.text or "").strip()
    cleaned = raw_text.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    parsed = json.loads(cleaned)
    return True, parsed, cleaned