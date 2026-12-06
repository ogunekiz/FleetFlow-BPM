namespace FleetFlow.Api.Domain.Enums;

public enum RoleType
{
	Driver = 1,
	FleetManager = 2,
	FinanceDirector = 3,
	Admin = 4
}

public enum VehicleStatus
{
	Active = 1,
	InMaintenance = 2,
	Inactive = 3
}

public enum RequestType
{
	Maintenance = 1,
	TrafficFine = 2,
	Damage = 3
}

public enum RequestStatus
{
	Pending = 1,
	Approved = 2,
	Rejected = 3
}

public enum StepDecision
{
	Waiting = 1,
	Approved = 2,
	Rejected = 3
}

public enum OutboxStatus
{
	Pending = 1,
	Processed = 2,
	Failed = 3
}