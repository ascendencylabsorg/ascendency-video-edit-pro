import type { MigrationResult, ProjectRecord } from "./types";
import { getProjectId, isRecord } from "./utils";

/**
 * v32 introduces the shared editing record: an edit journal that makes repeated delivery of an AI or agent plan
 * harmless. Element-level protection is optional data and needs no transformation.
 */
export function transformProjectV31ToV32({
	project,
}: {
	project: ProjectRecord;
}): MigrationResult<ProjectRecord> {
	if (!getProjectId({ project })) {
		return { project, skipped: true, reason: "no project id" };
	}

	const version = project.version;
	if (typeof version !== "number") {
		return { project, skipped: true, reason: "invalid version" };
	}
	if (version >= 32) {
		return { project, skipped: true, reason: "already v32" };
	}
	if (version !== 31) {
		return { project, skipped: true, reason: "not v31" };
	}

	const existing = isRecord(project.editing) ? project.editing : {};
	const journal = Array.isArray(existing.journal) ? existing.journal : [];
	const delivered = isRecord(existing.delivered) ? existing.delivered : {};
	return {
		project: { ...project, editing: { ...existing, journal, delivered }, version: 32 },
		skipped: false,
	};
}
