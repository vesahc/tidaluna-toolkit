/**
 * TIDAL's own per-track genres from the OpenAPI v2 `genres` relationship (the same source the
 * TidalGenres plugin uses): curated per release, e.g. ["Hip Hop", "Dance"], unlike the single
 * broad `genre` on the v1 album object.
 */
import { redux, TidalApi } from "@luna/lib";

const V2 = "https://openapi.tidal.com/v2/";

interface V2Resource {
	id: string;
	type: string;
	attributes?: Record<string, unknown>;
	relationships?: Record<string, { data?: { id: string; type: string } | { id: string; type: string }[] }>;
}

const asArray = <T>(value: T | T[] | undefined | null): T[] => (Array.isArray(value) ? value : value ? [value] : []);

/** Genre names for a track from TIDAL v2; empty on any failure. */
export async function fetchTrackGenresV2(id: string): Promise<string[]> {
	try {
		const countryCode = redux.store.getState().session?.countryCode ?? "US";
		const headers = { ...(await TidalApi.getAuthHeaders()), accept: "application/vnd.api+json" };
		const res = await fetch(`${V2}tracks?countryCode=${countryCode}&filter[id]=${encodeURIComponent(id)}&include=genres`, { headers });
		if (!res.ok) return [];
		const doc = (await res.json()) as { data?: V2Resource | V2Resource[]; included?: V2Resource[] };
		const included = new Map(asArray(doc.included).map((resource) => [`${resource.type}:${resource.id}`, resource]));
		const names: string[] = [];
		for (const track of asArray(doc.data)) {
			for (const ref of asArray(track.relationships?.genres?.data)) {
				const name = included.get(`${ref.type}:${ref.id}`)?.attributes?.genreName;
				if (typeof name === "string" && name.trim() !== "" && !names.includes(name.trim())) names.push(name.trim());
			}
		}
		return names;
	} catch {
		return [];
	}
}
