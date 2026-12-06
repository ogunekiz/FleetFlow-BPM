using System.Net.Http.Headers;
using System.Text.Json;

namespace FleetFlow.Api.Services;

public record AiExtractionResult(
		bool Success,
		string ProviderUsed,
		string? PlateNumber,
		decimal? DetectedAmount,
		string? DocumentDate,
		string? AnomalyWarning,
		string RawJson
);

public class AiDocumentClient
{
	private readonly HttpClient _httpClient;

	public AiDocumentClient(HttpClient httpClient)
	{
		_httpClient = httpClient;
	}

	public async Task<AiExtractionResult> ExtractDocumentAsync(IFormFile file, CancellationToken ct)
	{
		using var content = new MultipartFormDataContent();
		await using var stream = file.OpenReadStream();
		var fileContent = new StreamContent(stream);
		fileContent.Headers.ContentType = new MediaTypeHeaderValue(file.ContentType ?? "application/octet-stream");
		content.Add(fileContent, "file", file.FileName);

		var response = await _httpClient.PostAsync("/api/v1/extract-document", content, ct);
		var rawBody = await response.Content.ReadAsStringAsync(ct);

		if (!response.IsSuccessStatusCode)
		{
			return new AiExtractionResult(false, "None", null, null, null, $"AI servis yanıtı: {response.StatusCode}", rawBody);
		}

		using var doc = JsonDocument.Parse(rawBody);
		var root = doc.RootElement;

		return new AiExtractionResult(
				Success: root.TryGetProperty("success", out var s) && s.GetBoolean(),
				ProviderUsed: root.TryGetProperty("provider_used", out var p) ? p.GetString() ?? "Unknown" : "Unknown",
				PlateNumber: root.TryGetProperty("plate_number", out var pl) && pl.ValueKind != JsonValueKind.Null ? pl.GetString() : null,
				DetectedAmount: root.TryGetProperty("detected_amount", out var am) && am.ValueKind == JsonValueKind.Number ? am.GetDecimal() : null,
				DocumentDate: root.TryGetProperty("document_date", out var dt) && dt.ValueKind != JsonValueKind.Null ? dt.GetString() : null,
				AnomalyWarning: root.TryGetProperty("anomaly_warning", out var aw) && aw.ValueKind != JsonValueKind.Null ? aw.GetString() : null,
				RawJson: rawBody
		);
	}
}