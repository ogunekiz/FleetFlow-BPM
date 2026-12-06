using System.Net.Http.Json;
using System.Text.Json;
using FleetFlow.Api.Domain.Enums;
using FleetFlow.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FleetFlow.Api.Infrastructure.BackgroundJobs;

public class ErpOutboxProcessorService : BackgroundService
{
	private readonly IServiceScopeFactory _scopeFactory;
	private readonly IHttpClientFactory _httpClientFactory;
	private readonly ILogger<ErpOutboxProcessorService> _logger;

	public ErpOutboxProcessorService(
			IServiceScopeFactory scopeFactory,
			IHttpClientFactory httpClientFactory,
			ILogger<ErpOutboxProcessorService> logger)
	{
		_scopeFactory = scopeFactory;
		_httpClientFactory = httpClientFactory;
		_logger = logger;
	}

	protected override async Task ExecuteAsync(CancellationToken stoppingToken)
	{
		_logger.LogInformation("ERP Outbox Processor başlatıldı.");

		while (!stoppingToken.IsCancellationRequested)
		{
			try
			{
				await ProcessPendingMessagesAsync(stoppingToken);
			}
			catch (Exception ex)
			{
				_logger.LogError(ex, "ERP Outbox işleme döngüsünde hata oluştu.");
			}

			await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
		}
	}

	private async Task ProcessPendingMessagesAsync(CancellationToken ct)
	{
		using var scope = _scopeFactory.CreateScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

		var pendingBatch = await db.OutboxMessages
				.Where(m => m.Status == OutboxStatus.Pending && m.RetryCount < 5)
				.OrderBy(m => m.CreatedAt)
				.Take(10)
				.ToListAsync(ct);

		if (pendingBatch.Count == 0)
			return;

		var client = _httpClientFactory.CreateClient("SelfApi");

		foreach (var msg in pendingBatch)
		{
			try
			{
				var payloadObj = JsonSerializer.Deserialize<JsonElement>(msg.PayloadJson);
				var response = await client.PostAsJsonAsync("/api/v1/mock-erp/sync-expense", payloadObj, ct);

				if (response.IsSuccessStatusCode)
				{
					msg.Status = OutboxStatus.Processed;
					msg.ProcessedAt = DateTime.UtcNow;
					msg.LastError = null;
					_logger.LogInformation("Outbox mesajı ERP'ye aktarıldı. MessageId={MessageId}", msg.Id);
				}
				else
				{
					msg.RetryCount++;
					msg.LastError = $"ERP HTTP {(int)response.StatusCode}";
					if (msg.RetryCount >= 5) msg.Status = OutboxStatus.Failed;
				}
			}
			catch (Exception ex)
			{
				msg.RetryCount++;
				msg.LastError = ex.Message;
				if (msg.RetryCount >= 5) msg.Status = OutboxStatus.Failed;
				_logger.LogWarning("Outbox retry {Retry}/5. MessageId={MessageId}", msg.RetryCount, msg.Id);
			}
		}

		await db.SaveChangesAsync(ct);
	}
}