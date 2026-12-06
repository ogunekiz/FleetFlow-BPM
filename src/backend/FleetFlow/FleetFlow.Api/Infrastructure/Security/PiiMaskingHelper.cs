using System.Text.RegularExpressions;

namespace FleetFlow.Api.Infrastructure.Security;

public static partial class PiiMaskingHelper
{
	public static string MaskEmail(string email)
	{
		if (string.IsNullOrWhiteSpace(email) || !email.Contains('@'))
			return "***";

		var parts = email.Split('@');
		var name = parts[0];
		var visible = name.Length <= 2 ? "*" : name[..2];
		return $"{visible}***@{parts[1]}";
	}

	public static string MaskPlate(string plate)
	{
		if (string.IsNullOrWhiteSpace(plate) || plate.Length < 4)
			return "***";

		return $"{plate[..2]} *** {plate[^2..]}";
	}

	public static string SanitizeText(string text)
	{
		if (string.IsNullOrWhiteSpace(text))
			return string.Empty;

		// 11 haneli TCKN benzeri dizileri maskele
		return TcknRegex().Replace(text, "***********");
	}

	[GeneratedRegex(@"\b[1-9]\d{10}\b")]
	private static partial Regex TcknRegex();
}