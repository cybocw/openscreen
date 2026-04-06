import fs from "node:fs/promises";
import path from "node:path";

export type ApprovedPathRegistry = Map<string, string>;

type ReadPathOptions = {
	allowedDirs?: string[];
	approvedPaths?: ApprovedPathRegistry;
};

export function normalizeAccessPath(filePath: string): string {
	return path.resolve(filePath);
}

export function isPathWithinDir(filePath: string, dirPath: string): boolean {
	const resolvedPath = normalizeAccessPath(filePath);
	const resolvedDirPath = normalizeAccessPath(dirPath);
	return (
		resolvedPath === resolvedDirPath || resolvedPath.startsWith(`${resolvedDirPath}${path.sep}`)
	);
}

async function resolveRealPath(filePath: string): Promise<string | null> {
	try {
		return normalizeAccessPath(await fs.realpath(filePath));
	} catch {
		return null;
	}
}

export async function approvePath(
	approvedPaths: ApprovedPathRegistry,
	filePath: string,
): Promise<boolean> {
	const normalizedPath = normalizeAccessPath(filePath);
	const realPath = await resolveRealPath(normalizedPath);
	if (!realPath) {
		return false;
	}

	approvedPaths.set(normalizedPath, realPath);
	approvedPaths.set(realPath, realPath);
	return true;
}

export async function isApprovedPathReadable(
	filePath: string,
	approvedPaths: ApprovedPathRegistry,
): Promise<boolean> {
	const normalizedPath = normalizeAccessPath(filePath);
	const approvedRealPath = approvedPaths.get(normalizedPath);
	if (!approvedRealPath) {
		return false;
	}

	const realPath = await resolveRealPath(normalizedPath);
	return realPath === approvedRealPath;
}

export async function isReadablePath(
	filePath: string,
	{ allowedDirs = [], approvedPaths }: ReadPathOptions = {},
): Promise<boolean> {
	if (approvedPaths && (await isApprovedPathReadable(filePath, approvedPaths))) {
		return true;
	}

	const realPath = await resolveRealPath(filePath);
	if (!realPath) {
		return false;
	}

	for (const dirPath of allowedDirs) {
		const realDirPath = await resolveRealPath(dirPath);
		if (realDirPath && isPathWithinDir(realPath, realDirPath)) {
			return true;
		}
	}

	return false;
}

export async function isReadableSiblingPath(
	sourcePath: string,
	siblingPath: string,
	options: ReadPathOptions = {},
): Promise<boolean> {
	if (!(await isReadablePath(sourcePath, options))) {
		return false;
	}

	const realSourceDir = await resolveRealPath(path.dirname(normalizeAccessPath(sourcePath)));
	const realSiblingPath = await resolveRealPath(siblingPath);
	if (!realSourceDir || !realSiblingPath) {
		return false;
	}

	return isPathWithinDir(realSiblingPath, realSourceDir);
}
