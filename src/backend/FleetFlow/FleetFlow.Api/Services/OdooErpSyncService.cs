using System.Net.Http.Json;
using System.Text.Json;

namespace FleetFlow.Api.Services;

public record OdooExpenseSyncInput(
		Guid RequestId,
		string? PlateNumber,
		string RequestType,
		decimal Amount,
		string Description,
		DateTime ApprovedAt
);

public record OdooSyncedExpenseRecord(
		string ErpVoucherNo,
		string? OdooRecordId,
		string TargetModel,
		string TargetModuleLabel,
		Guid RequestId,
		string? PlateNumber,
		string RequestType,
		decimal Amount,
		DateTime SyncedAt
);

public interface IOdooErpSyncService
{
	Task<OdooSyncedExpenseRecord> SyncApprovedExpenseAsync(OdooExpenseSyncInput input, CancellationToken ct);
	IReadOnlyList<OdooSyncedExpenseRecord> GetSyncedExpenses();
}

public class OdooErpSyncService : IOdooErpSyncService
{
	private static readonly List<OdooSyncedExpenseRecord> SyncedItems = new();
	private readonly HttpClient _http;
	private readonly IConfiguration _config;
	private readonly ILogger<OdooErpSyncService> _logger;

	public OdooErpSyncService(HttpClient http, IConfiguration config, ILogger<OdooErpSyncService> logger)
	{
		_http = http;
		_config = config;
		_logger = logger;
	}

	public async Task<OdooSyncedExpenseRecord> SyncApprovedExpenseAsync(OdooExpenseSyncInput input, CancellationToken ct)
	{
		var baseUrl = (_config["Erp:BaseUrl"] ?? "http://host.docker.internal:8069").TrimEnd('/');
		var db = _config["Erp:Database"] ?? "fleetflow_db";
		var username = _config["Erp:Username"] ?? "admin";
		var password = _config["Erp:Password"] ?? "admin";
		var voucherNo = $"ERP-ODOO-{DateTime.UtcNow:yyyyMMdd}-{Random.Shared.Next(1000, 9999)}";

		var isFine = string.Equals(input.RequestType, "TrafficFine", StringComparison.OrdinalIgnoreCase);
		var targetModel = isFine ? "hr.expense" : "fleet.vehicle.log.services";
		var targetModuleLabel = isFine ? "Odoo Expenses (Ceza)" : "Odoo Fleet (Bakım/Hasar)";

		// 1) Odoo JSON-RPC authenticate
		var authPayload = new
		{
			jsonrpc = "2.0",
			method = "call",
			id = 1,
			@params = new
			{
				service = "common",
				method = "authenticate",
				args = new object[] { db, username, password, new { } }
			}
		};

		var authResponse = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", authPayload, ct);
		authResponse.EnsureSuccessStatusCode();

		using var authJson = JsonDocument.Parse(await authResponse.Content.ReadAsStringAsync(ct));
		if (!authJson.RootElement.TryGetProperty("result", out var uidElement) ||
				uidElement.ValueKind != JsonValueKind.Number ||
				uidElement.GetInt32() <= 0)
		{
			throw new InvalidOperationException("Odoo JSON-RPC kimlik doğrulaması başarısız (uid alınamadı).");
		}

		var uid = uidElement.GetInt32();

		// 2) Hedef modele göre kayıt sözlüğü oluştur
		Dictionary<string, object> recordValues;

		if (isFine)
		{
			// Expenses (hr.expense): Description -> name, Expense Date -> date, Paid By -> payment_mode, Total -> total_amount
			recordValues = new Dictionary<string, object>
			{
				["name"] = $"[{input.PlateNumber ?? "Filo"}] Trafik Cezası ({voucherNo}) - {input.Description}",
				["total_amount"] = input.Amount,
				["date"] = input.ApprovedAt.ToString("yyyy-MM-dd"),
				["payment_mode"] = "company_account"
			};

			var employeeId = await TryFindOdooEmployeeIdAsync(baseUrl, db, uid, password, ct);
			if (employeeId.HasValue)
			{
				recordValues["employee_id"] = employeeId.Value;
			}
		}
		else
		{
			// Fleet (fleet.vehicle.log.services): başlık/açıklama için 'description' ve 'notes', tutar için 'amount' kullanılır ('name' alanı yoktur)
			var fleetStageLabel = string.Equals(input.RequestType, "Damage", StringComparison.OrdinalIgnoreCase)
					? "to order"
					: "new request";

			var summaryText = $"[{input.PlateNumber ?? "Filo"}] {input.RequestType} [{fleetStageLabel}] ({voucherNo}) - {input.Description}";

			recordValues = new Dictionary<string, object>
			{
				["description"] = summaryText,
				["amount"] = input.Amount,
				["notes"] = $"{input.Description} | Aşama: {fleetStageLabel} | Fiş No: {voucherNo} | Talep ID: {input.RequestId}"
			};

			var vehicleId = await EnsureOdooVehicleIdAsync(baseUrl, db, uid, password, input.PlateNumber, ct);
			if (!vehicleId.HasValue)
			{
				throw new InvalidOperationException("Odoo üzerinde geçerli bir fleet.vehicle kaydı bulunamadı veya oluşturulamadı.");
			}

			recordValues["vehicle_id"] = vehicleId.Value;

			var serviceTypeId = await TryFindOdooServiceTypeIdAsync(baseUrl, db, uid, password, input.RequestType, ct);
			if (serviceTypeId.HasValue)
			{
				recordValues["service_type_id"] = serviceTypeId.Value;
			}
		}

		// 3) Odoo execute_kw -> create
		var createPayload = new
		{
			jsonrpc = "2.0",
			method = "call",
			id = 2,
			@params = new
			{
				service = "object",
				method = "execute_kw",
				args = new object[]
						{
										db,
										uid,
										password,
										targetModel,
										"create",
										new object[] { recordValues }
						}
			}
		};

		var createResponse = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", createPayload, ct);
		createResponse.EnsureSuccessStatusCode();

		using var createJson = JsonDocument.Parse(await createResponse.Content.ReadAsStringAsync(ct));
		if (createJson.RootElement.TryGetProperty("error", out var errorElement))
		{
			throw new InvalidOperationException($"Odoo {targetModel} kaydı oluşturulamadı: {errorElement}");
		}

		var odooRecordId = createJson.RootElement.TryGetProperty("result", out var resultElement)
				? resultElement.ToString()
				: null;

		var record = new OdooSyncedExpenseRecord(
				ErpVoucherNo: voucherNo,
				OdooRecordId: odooRecordId,
				TargetModel: targetModel,
				TargetModuleLabel: targetModuleLabel,
				RequestId: input.RequestId,
				PlateNumber: input.PlateNumber,
				RequestType: input.RequestType,
				Amount: input.Amount,
				SyncedAt: DateTime.UtcNow
		);

		lock (SyncedItems)
		{
			SyncedItems.Insert(0, record);
		}

		_logger.LogInformation(
				"Odoo kaydı oluşturuldu: Model={Model}, Voucher={Voucher}, OdooId={OdooId}, RequestId={RequestId}",
				targetModel, voucherNo, odooRecordId, input.RequestId);

		return record;
	}

	public IReadOnlyList<OdooSyncedExpenseRecord> GetSyncedExpenses()
	{
		lock (SyncedItems)
		{
			return SyncedItems.ToList();
		}
	}

	private async Task<int?> TryFindOdooEmployeeIdAsync(
			string baseUrl,
			string db,
			int uid,
			string password,
			CancellationToken ct)
	{
		try
		{
			var payload = new
			{
				jsonrpc = "2.0",
				method = "call",
				id = 9,
				@params = new
				{
					service = "object",
					method = "execute_kw",
					args = new object[]
							{
												db,
												uid,
												password,
												"hr.employee",
												"search_read",
												new object[] { Array.Empty<object>() },
												new Dictionary<string, object> { ["fields"] = new[] { "id" }, ["limit"] = 1 }
							}
				}
			};

			var resp = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", payload, ct);
			if (!resp.IsSuccessStatusCode) return null;

			using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
			if (doc.RootElement.TryGetProperty("result", out var arr) &&
					arr.ValueKind == JsonValueKind.Array &&
					arr.GetArrayLength() > 0 &&
					arr[0].TryGetProperty("id", out var idProp) &&
					idProp.TryGetInt32(out var id))
			{
				return id;
			}
		}
		catch
		{
			// Çalışan kaydı yoksa alan eklenmeden devam edilir
		}

		return null;
	}

	private async Task<int?> TryFindOdooVehicleIdAsync(
			string baseUrl,
			string db,
			int uid,
			string password,
			string? plateNumber,
			CancellationToken ct)
	{
		try
		{
			object[] domain = string.IsNullOrWhiteSpace(plateNumber)
					? Array.Empty<object>()
					: new object[] { new object[] { "license_plate", "ilike", plateNumber } };

			var payload = new
			{
				jsonrpc = "2.0",
				method = "call",
				id = 10,
				@params = new
				{
					service = "object",
					method = "execute_kw",
					args = new object[]
							{
												db,
												uid,
												password,
												"fleet.vehicle",
												"search_read",
												new object[] { domain },
												new Dictionary<string, object> { ["fields"] = new[] { "id" }, ["limit"] = 1 }
							}
				}
			};

			var resp = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", payload, ct);
			if (!resp.IsSuccessStatusCode) return null;

			using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
			if (doc.RootElement.TryGetProperty("result", out var arr) &&
					arr.ValueKind == JsonValueKind.Array &&
					arr.GetArrayLength() > 0 &&
					arr[0].TryGetProperty("id", out var idProp) &&
					idProp.TryGetInt32(out var id))
			{
				return id;
			}

			if (!string.IsNullOrWhiteSpace(plateNumber))
			{
				return await TryFindOdooVehicleIdAsync(baseUrl, db, uid, password, null, ct);
			}
		}
		catch
		{
			// Opsiyonel eşleştirme
		}

		return null;
	}

	private async Task<int?> TryFindOdooServiceTypeIdAsync(
			string baseUrl,
			string db,
			int uid,
			string password,
			string requestType,
			CancellationToken ct)
	{
		try
		{
			var payload = new
			{
				jsonrpc = "2.0",
				method = "call",
				id = 11,
				@params = new
				{
					service = "object",
					method = "execute_kw",
					args = new object[]
							{
												db,
												uid,
												password,
												"fleet.service.type",
												"search_read",
												new object[] { Array.Empty<object>() },
												new Dictionary<string, object> { ["fields"] = new[] { "id", "name" }, ["limit"] = 5 }
							}
				}
			};

			var resp = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", payload, ct);
			if (!resp.IsSuccessStatusCode) return null;

			using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
			if (doc.RootElement.TryGetProperty("result", out var arr) &&
					arr.ValueKind == JsonValueKind.Array &&
					arr.GetArrayLength() > 0)
			{
				var preferredKeyword = string.Equals(requestType, "Damage", StringComparison.OrdinalIgnoreCase)
						? "repair"
						: "service";

				foreach (var item in arr.EnumerateArray())
				{
					if (item.TryGetProperty("name", out var nameProp) &&
							nameProp.GetString()?.Contains(preferredKeyword, StringComparison.OrdinalIgnoreCase) == true &&
							item.TryGetProperty("id", out var matchId) &&
							matchId.TryGetInt32(out var id))
					{
						return id;
					}
				}

				if (arr[0].TryGetProperty("id", out var firstId) && firstId.TryGetInt32(out var fallbackId))
				{
					return fallbackId;
				}
			}
		}
		catch
		{
			// Opsiyonel eşleştirme
		}

		return null;
	}

	private async Task<int?> EnsureOdooVehicleIdAsync(
		string baseUrl,
		string db,
		int uid,
		string password,
		string? plateNumber,
		CancellationToken ct)
	{
		var existingId = await TryFindOdooVehicleIdAsync(baseUrl, db, uid, password, plateNumber, ct);
		if (existingId.HasValue)
		{
			return existingId.Value;
		}

		// Odoo'da hiç araç yoksa plaka ile yeni bir fleet.vehicle oluştur
		var resolvedPlate = string.IsNullOrWhiteSpace(plateNumber) ? "34 FLEET 01" : plateNumber.Trim();
		var modelId = await TryFindOrCreateOdooVehicleModelIdAsync(baseUrl, db, uid, password, ct);

		var vehicleValues = new Dictionary<string, object>
		{
			["license_plate"] = resolvedPlate,
			["name"] = resolvedPlate
		};

		if (modelId.HasValue)
		{
			vehicleValues["model_id"] = modelId.Value;
		}

		var createPayload = new
		{
			jsonrpc = "2.0",
			method = "call",
			id = 12,
			@params = new
			{
				service = "object",
				method = "execute_kw",
				args = new object[]
						{
								db,
								uid,
								password,
								"fleet.vehicle",
								"create",
								new object[] { vehicleValues }
						}
			}
		};

		var resp = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", createPayload, ct);
		resp.EnsureSuccessStatusCode();

		using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
		if (doc.RootElement.TryGetProperty("error", out var err))
		{
			_logger.LogWarning("Odoo fleet.vehicle oluşturulamadı: {Error}", err.ToString());
			return null;
		}

		if (doc.RootElement.TryGetProperty("result", out var res) && res.TryGetInt32(out var createdId))
		{
			_logger.LogInformation("Odoo üzerinde yeni araç oluşturuldu: Plate={Plate}, VehicleId={VehicleId}", resolvedPlate, createdId);
			return createdId;
		}

		return null;
	}

	private async Task<int?> TryFindOrCreateOdooVehicleModelIdAsync(
			string baseUrl,
			string db,
			int uid,
			string password,
			CancellationToken ct)
	{
		var searchPayload = new
		{
			jsonrpc = "2.0",
			method = "call",
			id = 13,
			@params = new
			{
				service = "object",
				method = "execute_kw",
				args = new object[]
						{
								db,
								uid,
								password,
								"fleet.vehicle.model",
								"search_read",
								new object[] { Array.Empty<object>() },
								new Dictionary<string, object> { ["fields"] = new[] { "id" }, ["limit"] = 1 }
						}
			}
		};

		var resp = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", searchPayload, ct);
		if (!resp.IsSuccessStatusCode) return null;

		using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
		if (doc.RootElement.TryGetProperty("result", out var arr) &&
				arr.ValueKind == JsonValueKind.Array &&
				arr.GetArrayLength() > 0 &&
				arr[0].TryGetProperty("id", out var idProp) &&
				idProp.TryGetInt32(out var existingModelId))
		{
			return existingModelId;
		}

		var createModelPayload = new
		{
			jsonrpc = "2.0",
			method = "call",
			id = 14,
			@params = new
			{
				service = "object",
				method = "execute_kw",
				args = new object[]
						{
								db,
								uid,
								password,
								"fleet.vehicle.model",
								"create",
								new object[] { new Dictionary<string, object> { ["name"] = "FleetFlow Standard Vehicle" } }
						}
			}
		};

		var createResp = await _http.PostAsJsonAsync($"{baseUrl}/jsonrpc", createModelPayload, ct);
		if (!createResp.IsSuccessStatusCode) return null;

		using var createDoc = JsonDocument.Parse(await createResp.Content.ReadAsStringAsync(ct));
		if (createDoc.RootElement.TryGetProperty("result", out var createdProp) && createdProp.TryGetInt32(out var createdModelId))
		{
			return createdModelId;
		}

		return null;

	}

}