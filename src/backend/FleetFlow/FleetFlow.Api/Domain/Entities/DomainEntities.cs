using FleetFlow.Api.Domain.Enums;

namespace FleetFlow.Api.Domain.Entities;

public class User
{
	public Guid Id { get; set; } = Guid.NewGuid();
	public string FullName { get; set; } = string.Empty;
	public string Email { get; set; } = string.Empty;
	public string PasswordHash { get; set; } = string.Empty;
	public RoleType Role { get; set; }
	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

	public ICollection<Vehicle> AssignedVehicles { get; set; } = new List<Vehicle>();
	public ICollection<OperationRequest> CreatedRequests { get; set; } = new List<OperationRequest>();
}

public class Vehicle
{
	public Guid Id { get; set; } = Guid.NewGuid();
	public string PlateNumber { get; set; } = string.Empty;
	public string BrandModel { get; set; } = string.Empty;
	public int CurrentKm { get; set; }
	public VehicleStatus Status { get; set; } = VehicleStatus.Active;
	public Guid? AssignedDriverId { get; set; }
	public User? AssignedDriver { get; set; }

	public ICollection<OperationRequest> Requests { get; set; } = new List<OperationRequest>();
}

public class OperationRequest
{
	public Guid Id { get; set; } = Guid.NewGuid();
	public Guid VehicleId { get; set; }
	public Vehicle? Vehicle { get; set; }

	public Guid CreatedById { get; set; }
	public User? CreatedBy { get; set; }

	public RequestType Type { get; set; }
	public decimal Amount { get; set; }
	public string Description { get; set; } = string.Empty;

	public string? AiProviderUsed { get; set; }
	public string? AiExtractedJson { get; set; }

	// Eklenen evrak (Base64 / Data URL veya ham base64)
	public string? DocumentBase64 { get; set; }
	public string? DocumentFileName { get; set; }
	public string? DocumentMimeType { get; set; }

	public RequestStatus Status { get; set; } = RequestStatus.Pending;
	public int CurrentStep { get; set; } = 1;
	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

	public ICollection<ApprovalStep> ApprovalSteps { get; set; } = new List<ApprovalStep>();
}
public class ApprovalStep
{
	public Guid Id { get; set; } = Guid.NewGuid();
	public Guid RequestId { get; set; }
	public OperationRequest? Request { get; set; }

	public int StepOrder { get; set; }
	public RoleType RequiredRole { get; set; }
	public Guid? ApproverId { get; set; }
	public User? Approver { get; set; }

	public StepDecision Decision { get; set; } = StepDecision.Waiting;
	public string? Comment { get; set; }
	public DateTime? DecidedAt { get; set; }
}

public class AuditLog
{
	public Guid Id { get; set; } = Guid.NewGuid();
	public string EntityName { get; set; } = string.Empty;
	public string EntityId { get; set; } = string.Empty;
	public string Action { get; set; } = string.Empty;
	public string PerformedBy { get; set; } = string.Empty;
	public string MaskedPayload { get; set; } = string.Empty;
	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class OutboxMessage
{
	public Guid Id { get; set; } = Guid.NewGuid();
	public string EventType { get; set; } = string.Empty;
	public string PayloadJson { get; set; } = string.Empty;
	public OutboxStatus Status { get; set; } = OutboxStatus.Pending;
	public int RetryCount { get; set; } = 0;
	public string? LastError { get; set; }
	public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
	public DateTime? ProcessedAt { get; set; }
}