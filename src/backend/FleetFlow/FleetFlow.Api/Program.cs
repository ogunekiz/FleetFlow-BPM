using System.Text;
using FleetFlow.Api.Infrastructure.BackgroundJobs;
using FleetFlow.Api.Infrastructure.Persistence;
using FleetFlow.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddOpenApi();

// PostgreSQL & EF Core
builder.Services.AddDbContext<AppDbContext>(options =>
		options.UseNpgsql(builder.Configuration.GetConnectionString("DefaultConnection")));

// Redis Cache
builder.Services.AddStackExchangeRedisCache(options =>
{
	options.Configuration = builder.Configuration["Redis:ConnectionString"];
	options.InstanceName = "FleetFlow_";
});

// Servisler ve Background Worker
builder.Services.AddScoped<BpmEngineService>();
builder.Services.AddHttpClient<AiDocumentClient>(client =>
{
	client.BaseAddress = new Uri(builder.Configuration["AiService:BaseUrl"] ?? "http://localhost:8010");
	client.Timeout = TimeSpan.FromSeconds(45);
});

builder.Services.AddHttpClient<IOdooErpSyncService, OdooErpSyncService>();

builder.Services.AddHttpClient("SelfApi", client =>
{
	client.BaseAddress = new Uri("http://localhost:5010");
});
builder.Services.AddHostedService<ErpOutboxProcessorService>();

// JWT Authentication
var jwtKey = builder.Configuration["Jwt:Key"] ?? throw new InvalidOperationException("Jwt:Key tanýmlý deðil.");
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
		.AddJwtBearer(options =>
		{
			options.TokenValidationParameters = new TokenValidationParameters
			{
				ValidateIssuer = true,
				ValidateAudience = true,
				ValidateLifetime = true,
				ValidateIssuerSigningKey = true,
				ValidIssuer = builder.Configuration["Jwt:Issuer"],
				ValidAudience = builder.Configuration["Jwt:Audience"],
				IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey))
			};
		});

builder.Services.AddAuthorization();

// Frontend geliþtirme ortamý için CORS
builder.Services.AddCors(options =>
{
	options.AddPolicy("AllowFrontend", policy =>
			policy.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod());
});

var app = builder.Build();

// Veritabanýný otomatik oluþtur ve seed verilerini iþle
using (var scope = app.Services.CreateScope())
{
	var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
	//db.Database.EnsureCreated();
	db.Database.Migrate();
}

if (app.Environment.IsDevelopment())
{
	app.MapOpenApi();
	app.MapScalarApiReference();
}

app.UseCors("AllowFrontend");
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.Run();