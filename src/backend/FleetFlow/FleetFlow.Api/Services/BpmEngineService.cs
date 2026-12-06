using System.Text.Json;
using FleetFlow.Api.Domain.Entities;
using FleetFlow.Api.Domain.Enums;
using FleetFlow.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FleetFlow.Api.Services;

public class BpmEngineService
{
	private readonly AppDbContext _db;
	private readonly IOdooErpSyncService _odooErpSync;
	private readonly ILogger<BpmEngineService> _logger;

	public BpmEngineService(
		AppDbContext db,
		IOdooErpSyncService odooErpSync,
		ILogger<BpmEngineService> logger)
	{
		_db = db;
		_odooErpSync = odooErpSync;
		_logger = logger;
	}

	public List<ApprovalStep> BuildApprovalSteps(Guid requestId, RequestType type, decimal amount)
	{
		// Kural: 10.000 TL altındaki Bakım/Ceza talepleri tek adımda (Filo Müdürü),
		// 10.000 TL üzeri veya tüm Hasar talepleri iki adımda (Filo Müdürü -> Finans Direktörü) onaylanır.
		var steps = new List<ApprovalStep>
				{
						new()
						{
								RequestId = requestId,
								StepOrder = 1,
								RequiredRole = RoleType.FleetManager,
								Decision = StepDecision.Waiting
						}
				};

		if (amount >= 10000m || type == RequestType.Damage)
		{
			steps.Add(new ApprovalStep
			{
				RequestId = requestId,
				StepOrder = 2,
				RequiredRole = RoleType.FinanceDirector,
				Decision = StepDecision.Waiting
			});
		}

		return steps;
	}

	public async Task<bool> ProcessDecisionAsync(Guid requestId, Guid approverId, RoleType approverRole, bool approved, string? comment, CancellationToken ct)
	{
		var request = await _db.OperationRequests
				.Include(r => r.ApprovalSteps)
				.Include(r => r.Vehicle)
				.FirstOrDefaultAsync(r => r.Id == requestId, ct);

		if (request is null || request.Status != RequestStatus.Pending)
			return false;

		var activeStep = request.ApprovalSteps
				.OrderBy(s => s.StepOrder)
				.FirstOrDefault(s => s.StepOrder == request.CurrentStep && s.Decision == StepDecision.Waiting);

		if (activeStep is null)
			return false;

		if (activeStep.RequiredRole != approverRole && approverRole != RoleType.Admin)
			throw new UnauthorizedAccessException($"Bu onay adımı için '{activeStep.RequiredRole}' yetkisi gereklidir.");

		activeStep.ApproverId = approverId;
		activeStep.Comment = comment;
		activeStep.DecidedAt = DateTime.UtcNow;

		OdooExpenseSyncInput? approvedSyncInput = null;

		if (!approved)
		{
			activeStep.Decision = StepDecision.Rejected;
			request.Status = RequestStatus.Rejected;
		}
		else
		{
			activeStep.Decision = StepDecision.Approved;

			var hasNextStep = request.ApprovalSteps.Any(s => s.StepOrder > request.CurrentStep);
			if (hasNextStep)
			{
				request.CurrentStep++;
			}
			else
			{
				var approvedAt = DateTime.UtcNow;
				request.Status = RequestStatus.Approved;

				// Onaylanan talebi aynı transaction içinde ERP Outbox'a yaz
				var outboxPayload = JsonSerializer.Serialize(new
				{
					RequestId = request.Id,
					PlateNumber = request.Vehicle?.PlateNumber,
					RequestType = request.Type.ToString(),
					Amount = request.Amount,
					ApprovedAt = approvedAt
				});

				_db.OutboxMessages.Add(new OutboxMessage
				{
					EventType = "FleetExpenseApproved",
					PayloadJson = outboxPayload,
					Status = OutboxStatus.Pending
				});

				approvedSyncInput = new OdooExpenseSyncInput(
					RequestId: request.Id,
					PlateNumber: request.Vehicle?.PlateNumber,
					RequestType: request.Type.ToString(),
					Amount: request.Amount,
					Description: request.Description,
					ApprovedAt: approvedAt
				);
			}
		}

		await _db.SaveChangesAsync(ct);

		if (approvedSyncInput is not null)
		{
			await _odooErpSync.SyncApprovedExpenseAsync(approvedSyncInput, ct);
			_logger.LogInformation("Onaylanan talep {RequestId} Odoo ile senkronize edildi.", request.Id);
		}

		return true;
	}
}

//using System.Text.Json;
//using FleetFlow.Api.Domain.Entities;
//using FleetFlow.Api.Domain.Enums;
//using FleetFlow.Api.Infrastructure.Persistence;
//using Microsoft.EntityFrameworkCore;

//namespace FleetFlow.Api.Services;

//public class BpmEngineService
//{
//	private readonly AppDbContext _db;
//	private readonly IOdooErpSyncService _odooErpSync;
//	private readonly ILogger<BpmEngineService> _logger;

//	public BpmEngineService(
//		AppDbContext db,
//		IOdooErpSyncService odooErpSync,
//		ILogger<BpmEngineService> logger)
//	{
//		_db = db;
//		_odooErpSync = odooErpSync;
//		_logger = logger;
//	}

//	public List<ApprovalStep> BuildApprovalSteps(Guid requestId, RequestType type, decimal amount)
//	{
//		// Kural: 10.000 TL altındaki Bakım/Ceza talepleri tek adımda (Filo Müdürü),
//		// 10.000 TL üzeri veya tüm Hasar talepleri iki adımda (Filo Müdürü -> Finans Direktörü) onaylanır.
//		var steps = new List<ApprovalStep>
//				{
//						new()
//						{
//								RequestId = requestId,
//								StepOrder = 1,
//								RequiredRole = RoleType.FleetManager,
//								Decision = StepDecision.Waiting
//						}
//				};

//		if (amount >= 10000m || type == RequestType.Damage)
//		{
//			steps.Add(new ApprovalStep
//			{
//				RequestId = requestId,
//				StepOrder = 2,
//				RequiredRole = RoleType.FinanceDirector,
//				Decision = StepDecision.Waiting
//			});
//		}

//		return steps;
//	}

//	public async Task<bool> ProcessDecisionAsync(Guid requestId, Guid approverId, RoleType approverRole, bool approved, string? comment, CancellationToken ct)
//	{
//		var request = await _db.OperationRequests
//				.Include(r => r.ApprovalSteps)
//				.Include(r => r.Vehicle)
//				.FirstOrDefaultAsync(r => r.Id == requestId, ct);

//		if (request is null || request.Status != RequestStatus.Pending)
//			return false;

//		var activeStep = request.ApprovalSteps
//				.OrderBy(s => s.StepOrder)
//				.FirstOrDefault(s => s.StepOrder == request.CurrentStep && s.Decision == StepDecision.Waiting);

//		if (activeStep is null)
//			return false;

//		if (activeStep.RequiredRole != approverRole && approverRole != RoleType.Admin)
//			throw new UnauthorizedAccessException($"Bu onay adımı için '{activeStep.RequiredRole}' yetkisi gereklidir.");

//		activeStep.ApproverId = approverId;
//		activeStep.Comment = comment;
//		activeStep.DecidedAt = DateTime.UtcNow;

//		OdooExpenseSyncInput? approvedSyncInput = null;

//		if (!approved)
//		{
//			activeStep.Decision = StepDecision.Rejected;
//			request.Status = RequestStatus.Rejected;
//		}
//		else
//		{
//			activeStep.Decision = StepDecision.Approved;

//			var hasNextStep = request.ApprovalSteps.Any(s => s.StepOrder > request.CurrentStep);
//			if (hasNextStep)
//			{
//				request.CurrentStep++;
//			}
//			else
//			{
//				var approvedAt = DateTime.UtcNow;
//				request.Status = RequestStatus.Approved;

//				// Onaylanan talebi aynı transaction içinde ERP Outbox'a yaz
//				var outboxPayload = JsonSerializer.Serialize(new
//				{
//					RequestId = request.Id,
//					PlateNumber = request.Vehicle?.PlateNumber,
//					RequestType = request.Type.ToString(),
//					Amount = request.Amount,
//					ApprovedAt = approvedAt
//				});

//				_db.OutboxMessages.Add(new OutboxMessage
//				{
//					EventType = "FleetExpenseApproved",
//					PayloadJson = outboxPayload,
//					Status = OutboxStatus.Pending
//				});

//				approvedSyncInput = new OdooExpenseSyncInput(
//					RequestId: request.Id,
//					PlateNumber: request.Vehicle?.PlateNumber,
//					RequestType: request.Type.ToString(),
//					Amount: request.Amount,
//					Description: request.Description,
//					ApprovedAt: approvedAt
//				);
//			}
//		}

//		await _db.SaveChangesAsync(ct);

//		if (approvedSyncInput is not null)
//		{
//			await _odooErpSync.SyncApprovedExpenseAsync(approvedSyncInput, ct);
//			_logger.LogInformation("Onaylanan talep {RequestId} Odoo ile senkronize edildi.", request.Id);
//		}

//		return true;
//	}
//}