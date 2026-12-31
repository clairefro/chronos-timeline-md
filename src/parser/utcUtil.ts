const isoRegex =
	/^(-?\d+)(?:-(\d{2}))?(?:-(\d{2}))?(?:T(\d{2}))?(?::(\d{2}))?(?::(\d{2}))?(?:\.(\d+))?(?:Z)?$/;

export function toPaddedISOZ(partialIsoStr: string): string {
	const defaults = {
		month: "01",
		day: "01",
		hour: "00",
		minute: "00",
		second: "00",
	};

	const match = partialIsoStr.match(isoRegex);

	if (!match) throw new Error("Invalid date format");

	const [
		_,
		year,
		month = defaults.month,
		day = defaults.day,
		hour = defaults.hour,
		minute = defaults.minute,
		second = defaults.second,
	] = match;
	const adjustedYear =
		parseInt(year) < 0
			? `-${Math.abs(parseInt(year)).toString().padStart(4, "0")}`
			: year.padStart(4, "0");
	return `${adjustedYear}-${month}-${day}T${hour}:${minute}:${second}Z`;
}

export function validateUTCDate(partialIsoStr: string): void {
	const regex =
		/^(-?\d{1,})-(\d{2})-(\d{2})(T(\d{2}):(\d{2}):(\d{2})(Z|([+-]\d{2}:\d{2})))?$/;

	const match = partialIsoStr.match(regex);
	if (!match) {
		throw new Error(`Invalid date format: ${partialIsoStr}`);
	}

	const [_, year, month, day, __, hour = "00", minute = "00", second = "00"] =
		match;

	const parsedYear = parseInt(year, 10);
	const parsedMonth = parseInt(month, 10) - 1;
	const parsedDay = parseInt(day, 10);
	const parsedHour = parseInt(hour, 10);
	const parsedMinute = parseInt(minute, 10);
	const parsedSecond = parseInt(second, 10);

	if (parsedMonth < 0 || parsedMonth > 11) {
		throw new Error(`Invalid month: ${month}. Must be between 01-12`);
	}

	if (parsedDay < 1 || parsedDay > 31) {
		throw new Error(`Invalid day: ${day}. Must be between 01-31`);
	}

	if (parsedHour < 0 || parsedHour > 23) {
		throw new Error(`Invalid hour: ${hour}. Must be between 00-23`);
	}

	if (parsedMinute < 0 || parsedMinute > 59) {
		throw new Error(`Invalid hour: ${minute}. Must be between 00-59`);
	}

	if (parsedSecond < 0 || parsedSecond > 59) {
		throw new Error(`Invalid second: ${minute}. Must be between 00-59`);
	}

	// Date.UTC maps years 0-99 to 1900-1999, so set the real year afterwards
	const date = new Date(0);
	date.setUTCFullYear(parsedYear, parsedMonth, parsedDay);
	date.setUTCHours(parsedHour, parsedMinute, parsedSecond, 0);

	const isActualDate =
		date.getUTCMonth() === parsedMonth &&
		date.getUTCDate() === parsedDay &&
		date.getUTCHours() === parsedHour &&
		date.getUTCMinutes() === parsedMinute &&
		date.getUTCSeconds() === parsedSecond;

	if (!isActualDate) {
		throw new Error(
			`Invalid date: ${partialIsoStr.split("T")[0]}. Make sure you have correct month, day, etc.`,
		);
	}
}

export function toUTCDate(partialIsoStr: string) {
	const padded = toPaddedISOZ(partialIsoStr);

	const match = padded.match(isoRegex);

	if (!match) throw new Error("Invalid date format");

	const [_, year, month, day, hour, minute, second] = match;

	// Date.UTC maps years 0-99 to 1900-1999, so set the real year afterwards
	const utcDate = new Date(0);
	// There is no year 0: anything in year 0 is placed in year 1 (CE).
	// Year 1 isn't a leap year, so Feb 29 clamps to Feb 28.
	const isYearZero = parseInt(year) === 0;
	const dayNum =
		isYearZero && parseInt(month) === 2 && parseInt(day) === 29
			? 28
			: parseInt(day);
	utcDate.setUTCFullYear(
		isYearZero ? 1 : parseInt(year),
		parseInt(month) - 1,
		dayNum,
	);
	utcDate.setUTCHours(parseInt(hour), parseInt(minute), parseInt(second), 0);

	if (isNaN(utcDate as unknown as number)) throw new Error("Date is invalid");

	return utcDate;
}

// smartDateRange and the parser's implicit "today" read calendar fields in UTC.
// Copy the local fields, including years 1-99, without changing the input date.
export function toCalendarISO(date: Date, useUtc = true): string {
	if (useUtc) return date.toISOString();
	const calendar = new Date(0);
	calendar.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
	calendar.setUTCHours(
		date.getHours(),
		date.getMinutes(),
		date.getSeconds(),
		date.getMilliseconds(),
	);
	return calendar.toISOString();
}
