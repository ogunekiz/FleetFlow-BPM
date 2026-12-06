from pydantic import BaseModel, Field


class DocumentExtractionResponse(BaseModel):
    success: bool = True
    provider_used: str = Field(description="Gemini veya NvidiaNim")
    plate_number: str | None = Field(default=None, description="Tespit edilen araç plakası")
    detected_amount: float | None = Field(default=None, description="Tespit edilen toplam tutar (TL)")
    document_date: str | None = Field(default=None, description="Belge tarihi (YYYY-MM-DD)")
    document_type: str | None = Field(default=None, description="Maintenance, TrafficFine veya Damage")
    anomaly_warning: str | None = Field(default=None, description="Tutar/tarih/belge tutarsızlığı uyarısı")
    raw_json: str = Field(description="Modelin ürettiği ham JSON metni")