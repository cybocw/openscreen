// @vitest-environment node

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { approvePath, isPathWithinDir, isReadablePath, isReadableSiblingPath } from "./pathAccess";

const tempDirs: string[] = [];

async function createTempDir() {
	const dirPath = await fs.mkdtemp(path.join(os.tmpdir(), "openscreen-path-access-"));
	tempDirs.push(dirPath);
	return dirPath;
}

afterEach(async () => {
	await Promise.all(
		tempDirs.splice(0).map((dirPath) => fs.rm(dirPath, { recursive: true, force: true })),
	);
});

describe("path access helpers", () => {
	it("accepts files that stay inside an allowed directory", async () => {
		const recordingsDir = await createTempDir();
		const videoPath = path.join(recordingsDir, "recording.webm");
		await fs.writeFile(videoPath, "video");

		expect(isPathWithinDir(videoPath, recordingsDir)).toBe(true);
		expect(await isReadablePath(videoPath, { allowedDirs: [recordingsDir] })).toBe(true);
	});

	it("rejects files outside allowed directories", async () => {
		const recordingsDir = await createTempDir();
		const outsideDir = await createTempDir();
		const secretPath = path.join(outsideDir, "secret.webm");
		await fs.writeFile(secretPath, "secret");

		expect(await isReadablePath(secretPath, { allowedDirs: [recordingsDir] })).toBe(false);
	});

	it("allows explicitly approved files outside default directories", async () => {
		const approvedPaths = new Map<string, string>();
		const recordingsDir = await createTempDir();
		const importsDir = await createTempDir();
		const videoPath = path.join(importsDir, "imported.mp4");
		await fs.writeFile(videoPath, "video");

		expect(await approvePath(approvedPaths, videoPath)).toBe(true);
		expect(
			await isReadablePath(videoPath, {
				allowedDirs: [recordingsDir],
				approvedPaths,
			}),
		).toBe(true);
	});

	it("rejects symlink escapes from allowed directories", async () => {
		const recordingsDir = await createTempDir();
		const outsideDir = await createTempDir();
		const secretPath = path.join(outsideDir, "secret.webm");
		const aliasPath = path.join(recordingsDir, "recording.webm");
		await fs.writeFile(secretPath, "secret");
		await fs.symlink(secretPath, aliasPath);

		expect(await isReadablePath(aliasPath, { allowedDirs: [recordingsDir] })).toBe(false);
	});

	it("binds approved paths to the original real target", async () => {
		const approvedPaths = new Map<string, string>();
		const firstDir = await createTempDir();
		const secondDir = await createTempDir();
		const aliasDir = await createTempDir();
		const firstTargetPath = path.join(firstDir, "first.mp4");
		const secondTargetPath = path.join(secondDir, "second.mp4");
		const aliasPath = path.join(aliasDir, "selected.mp4");
		await fs.writeFile(firstTargetPath, "first");
		await fs.writeFile(secondTargetPath, "second");
		await fs.symlink(firstTargetPath, aliasPath);

		expect(await approvePath(approvedPaths, aliasPath)).toBe(true);
		expect(await isReadablePath(aliasPath, { approvedPaths })).toBe(true);

		await fs.rm(aliasPath);
		await fs.symlink(secondTargetPath, aliasPath);

		expect(await isReadablePath(aliasPath, { approvedPaths })).toBe(false);
	});

	it("rejects sibling sidecars that escape the source directory", async () => {
		const recordingsDir = await createTempDir();
		const outsideDir = await createTempDir();
		const videoPath = path.join(recordingsDir, "recording.webm");
		const sidecarPath = `${videoPath}.cursor.json`;
		const secretPath = path.join(outsideDir, "secret.json");
		await fs.writeFile(videoPath, "video");
		await fs.writeFile(secretPath, '{"secret":true}');
		await fs.symlink(secretPath, sidecarPath);

		expect(
			await isReadableSiblingPath(videoPath, sidecarPath, {
				allowedDirs: [recordingsDir],
			}),
		).toBe(false);
	});
});
