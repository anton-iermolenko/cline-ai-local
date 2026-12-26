const EMPTY_MARKETPLACE_CATALOG = {
	version: 1,
	counts: {
		total: 0,
		plugins: 0,
		skills: 0,
		mcps: 0,
	},
	tags: [],
	entries: [],
};

export const dynamic = "force-static";

export async function GET() {
	return Response.json(EMPTY_MARKETPLACE_CATALOG);
}
