FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src

COPY ["FleetFlow.Api.csproj", "./"]
RUN dotnet restore "FleetFlow.Api.csproj"

COPY . .
RUN dotnet publish "FleetFlow.Api.csproj" -c Release -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:9.0 AS final
WORKDIR /app

ENV ASPNETCORE_URLS=http://+:5010
ENV ASPNETCORE_ENVIRONMENT=Development

EXPOSE 5010

COPY --from=build /app/publish .
ENTRYPOINT ["dotnet", "FleetFlow.Api.dll"]