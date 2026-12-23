export class Failure extends Error {
	readonly status: 400 | 401 | 404 | 409 | 413 | 429 | 503;
	constructor(status: Failure["status"], code: string) {
		super(code);
		this.status = status;
	}
}
export function found<T>(row: T | undefined): T {
	if (!row) throw new Failure(404, "not_found");
	return row;
}
