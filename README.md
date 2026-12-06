# FleetFlow BPM

Filo operasyonlarındaki bakım, hasar ve trafik cezası taleplerinin çok adımlı onay süreçlerini yöneten; AI destekli Python servisi ve Odoo 17 ERP ile JSON-RPC üzerinden entegre çalışan uçtan uca BPM platformu.

## Kullanılan Teknolojiler

* **Backend & BPM Motoru:** C#, .NET 9.0, Outbox Pattern, Entity Framework Core
* **Mobil & Web Arayüz:** React Native, TypeScript, Web Yönetim Paneli
* **AI & Otomasyon Servisi:** Python, Gemini API
* **ERP Entegrasyonu:** Odoo 17 (JSON-RPC: `common.authenticate`, `object.execute_kw` — `fleet.vehicle.log.services` & `hr.expense`)
* **Veritabanı & Altyapı:** PostgreSQL, Docker, Docker Compose

## İş Akışı ve Mimari

1. **Talep & Belge Girişi:** React Native mobil uygulama ve web arayüzünden bakım, hasar veya trafik cezası talebi oluşturulur ve ilgili dokümanlar iletilir.
2. **AI Destekli İşleme:** Python servisi üzerinden Gemini API ile talep/veri analiz ve otomasyon akışları desteklenir.
3. **Kural Tabanlı Onay Akışı (.NET 9.0):** Tutar ve talep türüne göre onay zinciri oluşturulur (`< 10.000 TL` tek adım Filo Müdürü; `>= 10.000 TL` veya hasar durumunda ek olarak Finans Direktörü onayı).
4. **Outbox & ERP Senkronizasyonu:** Onaylanan talepler Outbox kaydıyla güvence altına alınır ve Odoo 17'ye aktarılır:
   * `TrafficFine` -> Odoo `hr.expense` (Expenses)
   * `Maintenance` / `Damage` -> Odoo `fleet.vehicle.log.services` (Fleet)

## Teknik Adımlar

* Talep Oluşturma ve Doküman Akışı (React Native + Web):
  Sürücü ve operasyon ekipleri React Native mobil uygulama ve web arayüzü üzerinden bakım, hasar ve trafik cezası talepleri açar.
  Talep sırasında belge/fiş ekleme (base64 akışı), çift gönderimi engelleyen form kilitleme ve anlık durum göstergeleri çalışır.

* Yapay Zeka Destekli Analiz / Sınıflandırma (Python Servisi + Gemini API):
  Python servisi ve Gemini API entegrasyonuyla talep içerikleri, açıklamalar ve gelen veriler için AI destekli analiz/zenginleştirme akışı desteklenir.

* BPM Onay Motoru ve Kural Yönetimi (.NET 9.0):
  .NET 9.0 backend tarafındaki BpmEngineService, talep türüne ve tutara göre onay adımlarını üretir (10.000 TL altı bakım/ceza tek adımda Filo Müdürü'ne giderken, 10.000 TL üzeri veya hasar talepleri ikinci adımda Finans Direktörü onayına düşer).

* Outbox Güvencesi ve Veri Katmanı (PostgreSQL + Docker Compose):
  Onay tamamlandığında talep durumu güncellenir ve aynı veritabanı işlemi içinde OutboxMessages kaydı oluşturularak ERP aktarımının kaybolmaması güvence altına alınır.
  Tüm servisler Docker Compose üzerinde PostgreSQL ile birlikte orkestre edilir.

* Odoo 17 ERP Entegrasyonu (JSON-RPC):
  Onaylanan kayıtlar JSON-RPC (common.authenticate + object.execute_kw) üzerinden Odoo 17'ye aktarılır:
  Trafik Cezası (TrafficFine) $\rightarrow$ Odoo Expenses (hr.expense)
  Bakım / Hasar (Maintenance / Damage) $\rightarrow$ Odoo Fleet (fleet.vehicle.log.services) (gerekli araç/plaka eşleşmesiyle)

## Yerel Çalıştırma (Docker Compose)

```bash
cd infra
docker compose up -d --build
