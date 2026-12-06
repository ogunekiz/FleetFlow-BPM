import json
import os
import httpx

SYSTEM_PROMPT = """
Sen bir filo operasyon ve muhasebe belge analiz asistanısın.
Verilen belge metninden şu alanları çıkarıp YALNIZCA geçerli JSON döndür:
{
  "plate_number": "string veya null",
  "detected_amount": "number veya null",
  "document_date": "string veya null (YYYY-MM-DD)",
  "document_type": "Maintenance | TrafficFine | Damage",
  "anomaly_warning": "string veya null"
}
Markdown code block kullanma, doğrudan JSON ver.
"""


async def extract_with_nvidia(extracted_text: str) -> tuple[bool, dict, str]:
    api_key = os.getenv("NVIDIA_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("NVIDIA_API_KEY tanımlı değil.")

    # model_name = os.getenv("NVIDIA_MODEL", "meta/llama-3.1-8b-instruct").strip()
    model_name = os.getenv("NVIDIA_MODEL", "nvidia/nemotron-3.5-bolt-e4b").strip()
    # url = "https://integrate.api.nvidia.com/v1/chat/completions"
    url="https://integrate.api.nvidia.com/v1"

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    payload = {
        "model": model_name,
        "temperature": 0.1,
        "max_tokens": 512,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"Belge Metni:\n{extracted_text[:6000]}"},
        ],
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(url, headers=headers, json=payload)
        resp.raise_for_status()
        data = resp.json()

    raw_text = data["choices"][0]["message"]["content"].strip()
    cleaned = raw_text.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    parsed = json.loads(cleaned)
    return True, parsed, cleaned