#!/usr/bin/env node
// Release notes from conventional commits between the previous tag and the tag being released.
// Used by .github/workflows/release.yml (the checkout there needs fetch-depth: 0 for the tags).
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i === -1 ? fallback : args[i + 1];
};

const tag = arg("tag", process.env.GITHUB_REF_NAME ?? "");
const out = arg("out");
const repo = process.env.GITHUB_REPOSITORY ?? "vesahc/tidaluna-toolkit";

if (!tag) {
	console.error("changelog: --tag is required");
	process.exit(1);
}

const git = (...a) => execFileSync("git", a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let prev = "";
try {
	prev = git("describe", "--tags", "--abbrev=0", `${tag}^`);
} catch {
	// First release: no tag before this one
}
const range = prev ? `${prev}..${tag}` : tag;

const SECTIONS = [
	["feat", "Features"],
	["fix", "Fixes"],
	["perf", "Performance"],
	["other", "Other changes"],
];
const groups = new Map(SECTIONS.map(([key]) => [key, []]));
const breaking = [];

const CONVENTIONAL = /^(\w+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/;
for (const line of git("log", "--format=%h%x09%s", range).split("\n")) {
	if (line.trim() === "") continue;
	const [sha, subject] = line.split("\t");
	const match = CONVENTIONAL.exec(subject);
	const type = match ? match[1].toLowerCase() : "";
	const scope = match?.[2];
	const text = match ? match[4] : subject;
	// The version bump commit itself is not a change to list
	if (type === "chore" && (scope === "release" || /^release\b/i.test(text))) continue;
	const entry = `- ${scope ? `**${scope}**: ` : ""}${text} ([${sha}](https://github.com/${repo}/commit/${sha}))`;
	if (match?.[3] === "!") breaking.push(entry);
	groups.get(["feat", "fix", "perf"].includes(type) ? type : "other").push(entry);
}

const parts = [];
if (breaking.length > 0) parts.push("### Breaking changes", ...breaking, "");
for (const [key, title] of SECTIONS) {
	const entries = groups.get(key);
	if (entries.length === 0) continue;
	parts.push(`### ${title}`, ...entries, "");
}
if (prev !== "") parts.push(`**Full Changelog**: https://github.com/${repo}/compare/${prev}...${tag}`);

const body = `${parts.join("\n").trim()}\n`;
if (out !== undefined) writeFileSync(out, body);
process.stdout.write(body);
