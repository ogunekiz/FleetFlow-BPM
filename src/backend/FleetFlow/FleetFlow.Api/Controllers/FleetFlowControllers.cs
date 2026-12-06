using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using FleetFlow.Api.Domain.Entities;
using FleetFlow.Api.Domain.Enums;
using FleetFlow.Api.Infrastructure.Persistence;
using FleetFlow.Api.Infrastructure.Security;
using FleetFlow.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace FleetFlow.Api.Controllers;

public record LoginRequest(string Email, string Password);
public record CreateRequestDto(
		Guid VehicleId,
		RequestType Type,
		decimal Amount,
		string Description,
		string? AiProviderUsed,
		string? AiExtractedJson,
		string? DocumentBase64,
		string? DocumentFileName,
		string? DocumentMimeType
);
public record DecisionDto(bool Approved, string? Comment);
public record MockErpExpenseDto(Guid RequestId, string? PlateNumber, string RequestType, decimal Amount, DateTime ApprovedAt);

[ApiController]
[Route("api/v1/auth")]
public class AuthController : ControllerBase
{
	private readonly AppDbContext _db;
	private readonly IConfiguration _config;

	public AuthController(AppDbContext db, IConfiguration config)
	{
		_db = db;
		_config = config;
	}

	[HttpPost("login")]
	public async Task<IActionResult> Login([FromBody] LoginRequest request, CancellationToken ct)
	{
		var hash = Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(request.Password)));
		var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == request.Email && u.PasswordHash == hash, ct);

		if (user is null)
			return Unauthorized(new { message = "E-posta veya şifre hatalı." });

		var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_config["Jwt:Key"]!));
		var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

		var claims = new[]
		{
						new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
						new Claim(ClaimTypes.Name, user.FullName),
						new Claim(ClaimTypes.Email, user.Email),
						new Claim(ClaimTypes.Role, user.Role.ToString())
				};

		var token = new JwtSecurityToken(
				issuer: _config["Jwt:Issuer"],
				audience: _config["Jwt:Audience"],
				claims: claims,
				expires: DateTime.UtcNow.AddMinutes(double.Parse(_config["Jwt:ExpiryMinutes"] ?? "480")),
				signingCredentials: creds
		);

		_db.AuditLogs.Add(new AuditLog
		{
			EntityName = "User",
			EntityId = user.Id.ToString(),
			Action = "Login",
			PerformedBy = PiiMaskingHelper.MaskEmail(user.Email),
			MaskedPayload = $"{{\"role\":\"{user.Role}\"}}"
		});
		await _db.SaveChangesAsync(ct);

		return Ok(new
		{
			token = new JwtSecurityTokenHandler().WriteToken(token),
			user = new { user.Id, user.FullName, user.Email, Role = user.Role.ToString() }
		});
	}
}

[ApiController]
[Route("api/v1/vehicles")]
[Authorize]
public class VehiclesController : ControllerBase
{
	private readonly AppDbContext _db;

	public VehiclesController(AppDbContext db) => _db = db;

	[HttpGet]
	public async Task<IActionResult> GetAll(CancellationToken ct)
	{
		var vehicles = await _db.Vehicles
				.Include(v => v.AssignedDriver)
				.Select(v => new
				{
					v.Id,
					v.PlateNumber,
					v.BrandModel,
					v.CurrentKm,
					Status = v.Status.ToString(),
					AssignedDriver = v.AssignedDriver != null ? v.AssignedDriver.FullName : "Atanmamış"
				})
				.ToListAsync(ct);

		return Ok(vehicles);
	}
}

[ApiController]
[Route("api/v1/requests")]
[Authorize]
public class RequestsController : ControllerBase
{
	private readonly AppDbContext _db;
	private readonly BpmEngineService _bpm;
	private readonly AiDocumentClient _aiClient;

	public RequestsController(AppDbContext db, BpmEngineService bpm, AiDocumentClient aiClient)
	{
		_db = db;
		_bpm = bpm;
		_aiClient = aiClient;
	}

	[HttpGet]
	public async Task<IActionResult> GetAll(CancellationToken ct)
	{
		var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
		var roleClaim = User.FindFirstValue(ClaimTypes.Role);

		if (!Guid.TryParse(userIdClaim, out var userId))
			return Unauthorized();

		_ = Enum.TryParse<RoleType>(roleClaim, out var role);

		var query = _db.OperationRequests
				.Include(r => r.Vehicle)
				.Include(r => r.CreatedBy)
				.Include(r => r.ApprovalSteps)
				.AsQueryable();

		// Her kullanıcı kendi oluşturduğu kayıtları görür;
		// onaycı roller (FleetManager, FinanceDirector) ayrıca kendi rolüne düşen onay adımlarını görür.
		if (role != RoleType.Admin)
		{
			if (role == RoleType.FleetManager || role == RoleType.FinanceDirector)
			{
				query = query.Where(r =>
						r.CreatedById == userId ||
						r.ApprovalSteps.Any(s => s.RequiredRole == role));
			}
			else
			{
				query = query.Where(r => r.CreatedById == userId);
			}
		}

		var list = await query
				.OrderByDescending(r => r.CreatedAt)
				.Select(r => new
				{
					r.Id,
					PlateNumber = r.Vehicle != null ? r.Vehicle.PlateNumber : "",
					CreatedBy = r.CreatedBy != null ? r.CreatedBy.FullName : "",
					Type = r.Type.ToString(),
					r.Amount,
					r.Description,
					r.AiProviderUsed,
					r.AiExtractedJson,
					r.DocumentBase64,
					r.DocumentFileName,
					r.DocumentMimeType,
					Status = r.Status.ToString(),
					r.CurrentStep,
					r.CreatedAt,
					Steps = r.ApprovalSteps.OrderBy(s => s.StepOrder).Select(s => new
					{
						s.StepOrder,
						RequiredRole = s.RequiredRole.ToString(),
						Decision = s.Decision.ToString(),
						s.Comment,
						s.DecidedAt
					})
				})
				.ToListAsync(ct);

		return Ok(list);
	}

	//[HttpGet]
	//public async Task<IActionResult> GetAll(CancellationToken ct)
	//{
	//	var list = await _db.OperationRequests
	//			.Include(r => r.Vehicle)
	//			.Include(r => r.CreatedBy)
	//			.Include(r => r.ApprovalSteps)
	//			.OrderByDescending(r => r.CreatedAt)
	//			.Select(r => new
	//			{
	//				r.Id,
	//				PlateNumber = r.Vehicle != null ? r.Vehicle.PlateNumber : "",
	//				CreatedBy = r.CreatedBy != null ? r.CreatedBy.FullName : "",
	//				Type = r.Type.ToString(),
	//				r.Amount,
	//				r.Description,
	//				r.AiProviderUsed,
	//				r.AiExtractedJson,
	//				Status = r.Status.ToString(),
	//				r.CurrentStep,
	//				r.CreatedAt,
	//				Steps = r.ApprovalSteps.OrderBy(s => s.StepOrder).Select(s => new
	//				{
	//					s.StepOrder,
	//					RequiredRole = s.RequiredRole.ToString(),
	//					Decision = s.Decision.ToString(),
	//					s.Comment,
	//					s.DecidedAt
	//				})
	//			})
	//			.ToListAsync(ct);

	//	return Ok(list);
	//}

	[HttpPost("analyze-document")]
	[Consumes("multipart/form-data")]
	public async Task<IActionResult> AnalyzeDocument(IFormFile file, CancellationToken ct)
	{
		if (file is null || file.Length == 0)
			return BadRequest(new { message = "Geçerli bir belge veya görsel yükleyin." });

		var result = await _aiClient.ExtractDocumentAsync(file, ct);
		return Ok(result);
	}

	[HttpPost]
	public async Task<IActionResult> Create([FromBody] CreateRequestDto dto, CancellationToken ct)
	{
		var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
		if (!Guid.TryParse(userIdClaim, out var userId))
			return Unauthorized();

		var vehicle = await _db.Vehicles.FindAsync([dto.VehicleId], ct);
		if (vehicle is null)
			return NotFound(new { message = "Araç bulunamadı." });

		var requestEntity = new OperationRequest
		{
			VehicleId = dto.VehicleId,
			CreatedById = userId,
			Type = dto.Type,
			Amount = dto.Amount,
			Description = PiiMaskingHelper.SanitizeText(dto.Description),
			AiProviderUsed = dto.AiProviderUsed,
			AiExtractedJson = dto.AiExtractedJson,
			DocumentBase64 = dto.DocumentBase64,
			DocumentFileName = dto.DocumentFileName,
			DocumentMimeType = dto.DocumentMimeType,
			Status = RequestStatus.Pending,
			CurrentStep = 1
		};

		var steps = _bpm.BuildApprovalSteps(requestEntity.Id, dto.Type, dto.Amount);

		_db.OperationRequests.Add(requestEntity);
		_db.ApprovalSteps.AddRange(steps);
		_db.AuditLogs.Add(new AuditLog
		{
			EntityName = "OperationRequest",
			EntityId = requestEntity.Id.ToString(),
			Action = "Created",
			PerformedBy = PiiMaskingHelper.MaskEmail(User.FindFirstValue(ClaimTypes.Email) ?? ""),
			MaskedPayload = $"{{\"plate\":\"{PiiMaskingHelper.MaskPlate(vehicle.PlateNumber)}\",\"type\":\"{dto.Type}\",\"amount\":{dto.Amount},\"hasDocument\":{(!string.IsNullOrWhiteSpace(dto.DocumentBase64)).ToString().ToLowerInvariant()}}}"
		});

		await _db.SaveChangesAsync(ct);
		return CreatedAtAction(nameof(GetAll), new { id = requestEntity.Id }, new { requestEntity.Id, requestEntity.Status, TotalSteps = steps.Count });
	}

	//[HttpPost]
	//public async Task<IActionResult> Create([FromBody] CreateRequestDto dto, CancellationToken ct)
	//{
	//	var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
	//	if (!Guid.TryParse(userIdClaim, out var userId))
	//		return Unauthorized();

	//	var vehicle = await _db.Vehicles.FindAsync([dto.VehicleId], ct);
	//	if (vehicle is null)
	//		return NotFound(new { message = "Araç bulunamadı." });

	//	var requestEntity = new OperationRequest
	//	{
	//		VehicleId = dto.VehicleId,
	//		CreatedById = userId,
	//		Type = dto.Type,
	//		Amount = dto.Amount,
	//		Description = PiiMaskingHelper.SanitizeText(dto.Description),
	//		AiProviderUsed = dto.AiProviderUsed,
	//		AiExtractedJson = dto.AiExtractedJson,
	//		Status = RequestStatus.Pending,
	//		CurrentStep = 1
	//	};

	//	var steps = _bpm.BuildApprovalSteps(requestEntity.Id, dto.Type, dto.Amount);

	//	_db.OperationRequests.Add(requestEntity);
	//	_db.ApprovalSteps.AddRange(steps);
	//	_db.AuditLogs.Add(new AuditLog
	//	{
	//		EntityName = "OperationRequest",
	//		EntityId = requestEntity.Id.ToString(),
	//		Action = "Created",
	//		PerformedBy = PiiMaskingHelper.MaskEmail(User.FindFirstValue(ClaimTypes.Email) ?? ""),
	//		MaskedPayload = $"{{\"plate\":\"{PiiMaskingHelper.MaskPlate(vehicle.PlateNumber)}\",\"type\":\"{dto.Type}\",\"amount\":{dto.Amount}}}"
	//	});

	//	await _db.SaveChangesAsync(ct);
	//	return CreatedAtAction(nameof(GetAll), new { id = requestEntity.Id }, new { requestEntity.Id, requestEntity.Status, TotalSteps = steps.Count });
	//}

	[HttpPost("{id:guid}/decide")]
	[Authorize(Roles = "FleetManager,FinanceDirector,Admin")]
	public async Task<IActionResult> Decide(Guid id, [FromBody] DecisionDto dto, CancellationToken ct)
	{
		var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
		var roleClaim = User.FindFirstValue(ClaimTypes.Role);

		if (!Guid.TryParse(userIdClaim, out var userId) || !Enum.TryParse<RoleType>(roleClaim, out var role))
			return Unauthorized();

		try
		{
			var updated = await _bpm.ProcessDecisionAsync(id, userId, role, dto.Approved, dto.Comment, ct);
			if (!updated)
				return NotFound(new { message = "Talep bulunamadı veya zaten sonuçlandırılmış." });

			return Ok(new { message = dto.Approved ? "Onay işlemi kaydedildi." : "Talep reddedildi." });
		}
		catch (UnauthorizedAccessException ex)
		{
			return Forbid(ex.Message);
		}
	}
}

//public record MockErpExpenseDto(Guid RequestId, string? PlateNumber, string RequestType, decimal Amount, DateTime ApprovedAt);

[ApiController]
[Route("api/v1/mock-erp")]
public class MockErpController : ControllerBase
{
	private readonly IOdooErpSyncService _odooErpSync;
	private readonly ILogger<MockErpController> _logger;

	public MockErpController(IOdooErpSyncService odooErpSync, ILogger<MockErpController> logger)
	{
		_odooErpSync = odooErpSync;
		_logger = logger;
	}

	[HttpPost("sync-expense")]
	public async Task<IActionResult> SyncExpense([FromBody] MockErpExpenseDto expense, CancellationToken ct)
	{
		_logger.LogInformation("ERP masraf senkron isteği alındı: RequestId={RequestId}, Plate={Plate}, Amount={Amount}",
				expense.RequestId, expense.PlateNumber, expense.Amount);

		var record = await _odooErpSync.SyncApprovedExpenseAsync(
			new OdooExpenseSyncInput(
				RequestId: expense.RequestId,
				PlateNumber: expense.PlateNumber,
				RequestType: expense.RequestType,
				Amount: expense.Amount,
				Description: $"{expense.RequestType} - {expense.PlateNumber ?? "Filo"}",
				ApprovedAt: expense.ApprovedAt
			),
			ct
		);

		return Ok(new
		{
			status = "Synced",
			voucherNo = record.ErpVoucherNo,
			odooRecordId = record.OdooRecordId,
			targetModel = record.TargetModel
		});
	}

	[HttpGet("synced-expenses")]
	public IActionResult GetSyncedExpenses() => Ok(_odooErpSync.GetSyncedExpenses());
}

//[ApiController]
//[Route("api/v1/mock-erp")]
//public class MockErpController : ControllerBase
//{
//	private static readonly List<object> SyncedExpenses = new();
//	private readonly ILogger<MockErpController> _logger;

//	public MockErpController(ILogger<MockErpController> logger) => _logger = logger;

//	[HttpPost("sync-expense")]
//	public IActionResult SyncExpense([FromBody] MockErpExpenseDto expense)
//	{
//		_logger.LogInformation("Mock ERP masraf kaydı aldı: RequestId={RequestId}, Plate={Plate}, Amount={Amount}",
//				expense.RequestId, expense.PlateNumber, expense.Amount);

//		SyncedExpenses.Add(new
//		{
//			ErpVoucherNo = $"ERP-{DateTime.UtcNow:yyyyMMdd}-{Random.Shared.Next(1000, 9999)}",
//			expense.RequestId,
//			expense.PlateNumber,
//			expense.RequestType,
//			expense.Amount,
//			SyncedAt = DateTime.UtcNow
//		});

//		return Ok(new { status = "Synced", totalSynced = SyncedExpenses.Count });
//	}

//	[HttpGet("synced-expenses")]
//	public IActionResult GetSyncedExpenses() => Ok(SyncedExpenses);
//}