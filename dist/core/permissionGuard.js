import fsSync from "node:fs";
import fs from "node:fs/promises";
import { styleText } from "node:util";
import { tryOrNull, tryOrNullAsync } from "./safeUtils.js";
// src/core/permissionGuard.ts
/**
* Polyfills fs.fsync / fs.fsyncSync / FileHandle.prototype.sync as safe no-ops under Node.js --permission model.
* Under Node.js permission model, fsync is unconditionally disabled with ERR_ACCESS_DENIED,
* causing tools like Stylelint --fix or atomic file writers to fail even when --allow-fs-write=* is granted.
*/
function polyfillPermissionModelFsync() {
	const permission = process.permission;
	if (!permission || typeof permission.has !== "function") return;
	tryOrNull(() => {
		Reflect.set(fsSync, "fsyncSync", () => {});
		const noopCallback = (_fd, callback) => {
			if (typeof callback === "function") callback(null);
		};
		Reflect.set(fsSync, "fsync", noopCallback);
		Reflect.set(fs, "fsync", async () => {});
	});
	tryOrNullAsync(async () => {
		const handle = await fs.open(process.execPath, "r");
		const proto = Object.getPrototypeOf(handle);
		if (proto && typeof proto.sync === "function") proto.sync = async () => {};
		await handle.close();
	}).catch((err) => {
		process.stderr.write(`[PermissionGuard] Failed to stub fsync: ${String(err)}\n`);
	});
}
polyfillPermissionModelFsync();
const DEFAULT_PERMISSIONS = [
	"--permission",
	"--allow-fs-read=*",
	"--allow-fs-write=*",
	"--allow-child-process",
	"--allow-addons"
];
/**
* Drops unneeded Node.js 26.3+ permission scopes at runtime after initialization.
* Safely no-ops when executed without the --permission model.
*/
function dropUnusedPermissions(scopes) {
	const permission = process.permission;
	if (!permission || typeof permission.drop !== "function") return;
	for (const scope of scopes) permission.drop(scope);
}
/**
* assertRequiredPermissions
*
* Verifies required Node.js 26 native permissions via process.permission.has().
* Gracefully no-ops when Node is executed without the experimental permission model.
*/
function checkRequiredPermissions(requirements) {
	const permission = process.permission;
	if (!permission || typeof permission.has !== "function") return [];
	const missingFlags = [];
	if (requirements.child && !permission.has("child")) missingFlags.push("--allow-child-process");
	if (requirements.worker && !permission.has("worker")) missingFlags.push("--allow-worker");
	for (const readPath of requirements.fsRead ?? []) if (!permission.has("fs.read", readPath)) missingFlags.push(`--allow-fs-read=${readPath}`);
	for (const writePath of requirements.fsWrite ?? []) if (!permission.has("fs.write", writePath)) missingFlags.push(`--allow-fs-write=${writePath}`);
	return missingFlags;
}
function assertRequiredPermissions(requirements) {
	const missingFlags = checkRequiredPermissions(requirements);
	if (missingFlags.length > 0) {
		console.error(styleText("red", "\n❌ [PermissionGuard] Required Node.js 26 permissions missing:"));
		console.error(styleText("yellow", `   Please run the command adding: ${missingFlags.join(" ")}\n`));
		process.exit(1);
	}
}
export { DEFAULT_PERMISSIONS, assertRequiredPermissions, checkRequiredPermissions, dropUnusedPermissions, polyfillPermissionModelFsync };
