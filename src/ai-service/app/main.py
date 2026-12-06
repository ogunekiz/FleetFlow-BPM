from fastapi import FastAPI, File, HTTPException, UploadFile
from app.extractor import analyze_document
from app.schemas import DocumentExtractionResponse

app = FastAPI(title="FleetFlow AI Document Service", version="1.0.0")


@app.get("/health")
def health():
    return {"status": "ok", "service": "fleetflow-ai-service"}


@app.post("/api/v1/extract-document", response_model=DocumentExtractionResponse)
async def extract_document(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Dosya adı eksik.")

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Boş dosya gönderilemez.")

    return await analyze_document(
        file_bytes=file_bytes,
        content_type=file.content_type or "application/octet-stream",
        filename=file.filename,
    )