/**
 * src/analyzers/homebrew/detectors/fileWalkerDetector.ts
 *
 * Detects custom recursive directory traversal functions (walkDir, getAllFiles)
 * instead of using BaseAuditor collectFiles() or collectRepositoryFiles().
 */
import { HomebrewDetector } from "../homebrewTypes.js";
export declare const fileWalkerDetector: HomebrewDetector;