/** GitHub issue text for a layout report (issue #134). It holds only what `publicReport` returns, since the admin pastes it into a public issue: never the reporter, the exam title or the list of files. The LaTeX does carry exercise titles and the names of included files. */

import type { LayoutReportDetail } from "#lib/api/layoutReports";
import { publicReport, type PublicReport, type ReportTexFile } from "./publicText";

/** A fence longer than any backtick run in *text*, so pasted LaTeX can never close it early. */
function fence(text: string, lang = ""): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const ticks = "`".repeat(longest + 1);
  return `${ticks}${lang}\n${text.trimEnd()}\n${ticks}`;
}

function firstLine(text: string, max = 80): string {
  const line = text.trim().split("\n")[0] ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function issueBody(report: LayoutReportDetail, content: PublicReport, texFiles: ReportTexFile[]): string {
  const kind = report.source_kind === "exam" ? "exam" : "exercise";
  const parts = [
    "## Problem",
    content.problem.trim(),
    "## Expected result",
    content.expected.trim(),
    "## Context",
    [
      `- Source: ${kind}`,
      `- LaTeX engine: ${report.engine}`,
      `- App version: ${report.app_version || "unknown"}`,
      `- Reported: ${report.created_at.slice(0, 10)}`,
    ].join("\n"),
  ];
  if (content.compileError) parts.push("## Compile error", fence(content.compileError));
  for (const file of texFiles) {
    parts.push(
      `<details><summary>LaTeX source: ${file.filename}</summary>\n\n${fence(file.source, "latex")}\n\n</details>`
    );
  }
  if (content.texLeftOut) parts.push("_LaTeX source left out; administrators see it in Examance._");
  return parts.join("\n\n");
}

export function layoutReportMarkdown(report: LayoutReportDetail, texFiles: ReportTexFile[]): string {
  const content = publicReport(report, texFiles);
  return issueBody(report, content, content.texFiles);
}

// GitHub rejects longer "new issue" URLs; the LaTeX then has to be pasted from the copy area.
const MAX_ISSUE_URL = 8000;

/** A prefilled "new issue" link: title and body, the body without LaTeX when that is too long. */
export function layoutReportIssueUrl(repoUrl: string, report: LayoutReportDetail, texFiles: ReportTexFile[]): string {
  const content = publicReport(report, texFiles);
  const title = `Layout: ${firstLine(content.problem)}`;
  const base = `${repoUrl}/issues/new?title=${encodeURIComponent(title)}&body=`;
  const full = base + encodeURIComponent(issueBody(report, content, content.texFiles));
  if (full.length <= MAX_ISSUE_URL || content.texFiles.length === 0) return full;
  const note = "\n\n_LaTeX source too long for the link: paste it from Examance._";
  return base + encodeURIComponent(issueBody(report, content, []) + note);
}
