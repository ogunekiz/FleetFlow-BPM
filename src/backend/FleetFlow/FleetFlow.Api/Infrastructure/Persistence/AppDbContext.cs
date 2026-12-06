using FleetFlow.Api.Domain.Entities;
using FleetFlow.Api.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace FleetFlow.Api.Infrastructure.Persistence;

public class AppDbContext : DbContext
{
	public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

	public DbSet<User> Users => Set<User>();
	public DbSet<Vehicle> Vehicles => Set<Vehicle>();
	public DbSet<OperationRequest> OperationRequests => Set<OperationRequest>();
	public DbSet<ApprovalStep> ApprovalSteps => Set<ApprovalStep>();
	public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
	public DbSet<OutboxMessage> OutboxMessages => Set<OutboxMessage>();

	protected override void OnModelCreating(ModelBuilder modelBuilder)
	{
		base.OnModelCreating(modelBuilder);

		modelBuilder.Entity<User>(entity =>
		{
			entity.HasIndex(u => u.Email).IsUnique();
			entity.Property(u => u.FullName).HasMaxLength(120).IsRequired();
			entity.Property(u => u.Email).HasMaxLength(150).IsRequired();
		});

		modelBuilder.Entity<Vehicle>(entity =>
		{
			entity.HasIndex(v => v.PlateNumber).IsUnique();
			entity.Property(v => v.PlateNumber).HasMaxLength(20).IsRequired();
			entity.Property(v => v.BrandModel).HasMaxLength(100).IsRequired();
			entity.HasOne(v => v.AssignedDriver)
						.WithMany(u => u.AssignedVehicles)
						.HasForeignKey(v => v.AssignedDriverId)
						.OnDelete(DeleteBehavior.SetNull);
		});

		modelBuilder.Entity<OperationRequest>(entity =>
		{
			entity.Property(r => r.Amount).HasPrecision(18, 2);
			entity.HasOne(r => r.Vehicle)
						.WithMany(v => v.Requests)
						.HasForeignKey(r => r.VehicleId);
			entity.HasOne(r => r.CreatedBy)
						.WithMany(u => u.CreatedRequests)
						.HasForeignKey(r => r.CreatedById);
			entity.Property(e => e.DocumentBase64).HasColumnType("text");
			entity.Property(e => e.DocumentFileName).HasMaxLength(255);
			entity.Property(e => e.DocumentMimeType).HasMaxLength(120);
		});

		modelBuilder.Entity<ApprovalStep>(entity =>
		{
			entity.HasOne(s => s.Request)
						.WithMany(r => r.ApprovalSteps)
						.HasForeignKey(s => s.RequestId)
						.OnDelete(DeleteBehavior.Cascade);
		});

		SeedInitialData(modelBuilder);
	}

	private static void SeedInitialData(ModelBuilder modelBuilder)
	{
		var driverId = Guid.Parse("11111111-1111-1111-1111-111111111101");
		var fleetMgrId = Guid.Parse("11111111-1111-1111-1111-111111111102");
		var financeDirId = Guid.Parse("11111111-1111-1111-1111-111111111103");
		var seedDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);

		// Demo şifre hash'i (SHA256 base64: "FleetFlow123!")
		const string demoHash = "o4NqoqpSDua8gZhgbWJ6+oxVmqktwcVarMrGwTttpJg=";

		modelBuilder.Entity<User>().HasData(
				new User { Id = driverId, FullName = "Ahmet Yılmaz (Sürücü)", Email = "driver@fleetflow.local", PasswordHash = demoHash, Role = RoleType.Driver, CreatedAt = seedDate },
				new User { Id = fleetMgrId, FullName = "Mehmet Kaya (Filo Müdürü)", Email = "fleet@fleetflow.local", PasswordHash = demoHash, Role = RoleType.FleetManager, CreatedAt = seedDate },
				new User { Id = financeDirId, FullName = "Ayşe Demir (Finans Direktörü)", Email = "finance@fleetflow.local", PasswordHash = demoHash, Role = RoleType.FinanceDirector, CreatedAt = seedDate }
		);

		modelBuilder.Entity<Vehicle>().HasData(
				new Vehicle { Id = Guid.Parse("22222222-2222-2222-2222-222222222201"), PlateNumber = "16 ABC 101", BrandModel = "Renault Clio 1.0 TCe", CurrentKm = 42500, Status = VehicleStatus.Active, AssignedDriverId = driverId },
				new Vehicle { Id = Guid.Parse("22222222-2222-2222-2222-222222222202"), PlateNumber = "16 DEF 202", BrandModel = "Toyota Corolla Hybrid", CurrentKm = 68120, Status = VehicleStatus.Active, AssignedDriverId = driverId },
				new Vehicle { Id = Guid.Parse("22222222-2222-2222-2222-222222222203"), PlateNumber = "34 GHI 303", BrandModel = "Ford Transit Custom", CurrentKm = 91400, Status = VehicleStatus.Active, AssignedDriverId = null }
		);
	}

	//private static void SeedInitialData(ModelBuilder modelBuilder)
	//{
	//	var driverId = Guid.Parse("11111111-1111-1111-1111-111111111101");
	//	var fleetMgrId = Guid.Parse("11111111-1111-1111-1111-111111111102");
	//	var financeDirId = Guid.Parse("11111111-1111-1111-1111-111111111103");

	//	// Demo şifre hash'i (SHA256 base64: "FleetFlow123!")
	//	const string demoHash = "o4NqoqpSDua8gZhgbWJ6+oxVmqktwcVarMrGwTttpJg=";

	//	modelBuilder.Entity<User>().HasData(
	//			new User { Id = driverId, FullName = "Ahmet Yılmaz (Sürücü)", Email = "driver@fleetflow.local", PasswordHash = demoHash, Role = RoleType.Driver },
	//			new User { Id = fleetMgrId, FullName = "Mehmet Kaya (Filo Müdürü)", Email = "fleet@fleetflow.local", PasswordHash = demoHash, Role = RoleType.FleetManager },
	//			new User { Id = financeDirId, FullName = "Ayşe Demir (Finans Direktörü)", Email = "finance@fleetflow.local", PasswordHash = demoHash, Role = RoleType.FinanceDirector }
	//	);

	//	modelBuilder.Entity<Vehicle>().HasData(
	//			new Vehicle { Id = Guid.Parse("22222222-2222-2222-2222-222222222201"), PlateNumber = "16 ABC 101", BrandModel = "Renault Clio 1.0 TCe", CurrentKm = 42500, Status = VehicleStatus.Active, AssignedDriverId = driverId },
	//			new Vehicle { Id = Guid.Parse("22222222-2222-2222-2222-222222222202"), PlateNumber = "16 DEF 202", BrandModel = "Toyota Corolla Hybrid", CurrentKm = 68120, Status = VehicleStatus.Active, AssignedDriverId = driverId },
	//			new Vehicle { Id = Guid.Parse("22222222-2222-2222-2222-222222222203"), PlateNumber = "34 GHI 303", BrandModel = "Ford Transit Custom", CurrentKm = 91400, Status = VehicleStatus.Active, AssignedDriverId = null }
	//	);
	//}

}