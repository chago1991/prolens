/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/**
 * The reports Trivy Operator writes into the cluster as custom resources
 * (group aquasecurity.github.io), turned into one shape. ProLens only reads
 * them; it runs no scanner. Exposed-secret matches are never kept, only
 * where a secret was found and by which rule.
 */

export const trivyGroup = "aquasecurity.github.io";

export type SecurityReportType = "vulnerability" | "config" | "secret" | "rbac" | "infra" | "compliance";

export const securityReportKinds: Record<string, SecurityReportType> = {
  VulnerabilityReport: "vulnerability",
  ClusterVulnerabilityReport: "vulnerability",
  ConfigAuditReport: "config",
  ClusterConfigAuditReport: "config",
  ExposedSecretReport: "secret",
  RbacAssessmentReport: "rbac",
  ClusterRbacAssessmentReport: "rbac",
  InfraAssessmentReport: "infra",
  ClusterInfraAssessmentReport: "infra",
  ClusterComplianceReport: "compliance",
};

export const severities = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"] as const;

export type Severity = (typeof severities)[number];

export type SeverityCounts = Record<Severity, number>;

export interface SecurityFinding {
  id: string;
  severity: Severity;
  title: string;
  /** Package and versions for a CVE, the target file for a secret, the messages of a check. */
  detail?: string;
  /** Fixed version of a CVE; undefined when there is no fix. */
  fixedVersion?: string;
  link?: string;
}

export interface SecurityReport {
  uid: string;
  type: SecurityReportType;
  kind: string;
  name: string;
  namespace?: string;
  selfLink?: string;
  /** The scanned object, from Trivy's labels. */
  resource: { kind?: string; name?: string; namespace?: string; container?: string };
  /** Image of a vulnerability or secret report. */
  image?: string;
  counts: SeverityCounts;
  findings: SecurityFinding[];
  updated?: string;
  /** Compliance reports: passed and failed controls. */
  compliance?: { title: string; pass: number; fail: number };
}

export interface ReportObject {
  apiVersion: string;
  kind: string;
  metadata: {
    uid?: string;
    name: string;
    namespace?: string;
    selfLink?: string;
    labels?: Record<string, string>;
    creationTimestamp?: string;
  };
  report?: Record<string, any>;
  spec?: Record<string, any>;
  status?: Record<string, any>;
}

const emptyCounts = (): SeverityCounts => ({ CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 });

export const toSeverity = (value: unknown): Severity => {
  const upper = String(value ?? "").toUpperCase();

  return (severities as readonly string[]).includes(upper) ? (upper as Severity) : "UNKNOWN";
};

const countsOf = (summary: Record<string, any> | undefined, findings: SecurityFinding[]): SeverityCounts => {
  if (summary && ["criticalCount", "highCount", "mediumCount", "lowCount"].some((key) => key in summary)) {
    return {
      CRITICAL: Number(summary.criticalCount ?? 0),
      HIGH: Number(summary.highCount ?? 0),
      MEDIUM: Number(summary.mediumCount ?? 0),
      LOW: Number(summary.lowCount ?? 0),
      UNKNOWN: Number(summary.unknownCount ?? 0),
    };
  }

  const counts = emptyCounts();

  for (const finding of findings) counts[finding.severity]++;

  return counts;
};

export const severityRank = (severity: Severity) => severities.indexOf(severity);

const bySeverity = (left: SecurityFinding, right: SecurityFinding) =>
  severityRank(left.severity) - severityRank(right.severity) || left.id.localeCompare(right.id);

const imageOf = (report: Record<string, any>) => {
  const artifact = report.artifact ?? {};
  const server = report.registry?.server;
  const repository = artifact.repository;

  if (!repository) return undefined;

  return `${server ? `${server}/` : ""}${repository}${artifact.tag ? `:${artifact.tag}` : ""}${!artifact.tag && artifact.digest ? `@${artifact.digest}` : ""}`;
};

const findingsOf = (type: SecurityReportType, report: Record<string, any>): SecurityFinding[] => {
  switch (type) {
    case "vulnerability":
      return (report.vulnerabilities ?? []).map((vulnerability: Record<string, any>) => ({
        id: vulnerability.vulnerabilityID,
        severity: toSeverity(vulnerability.severity),
        title: vulnerability.title ?? vulnerability.vulnerabilityID,
        detail: [vulnerability.resource, vulnerability.installedVersion].filter(Boolean).join(" ") || undefined,
        fixedVersion: vulnerability.fixedVersion || undefined,
        link: vulnerability.primaryLink,
      }));
    case "secret":
      // `match` holds (part of) the secret itself and is dropped on purpose.
      return (report.secrets ?? []).map((secret: Record<string, any>) => ({
        id: secret.ruleID,
        severity: toSeverity(secret.severity),
        title: secret.title ?? secret.ruleID,
        detail: `${secret.target ?? "?"}${secret.category ? ` (${secret.category})` : ""}`,
      }));
    default:
      return (report.checks ?? [])
        .filter((check: Record<string, any>) => check.success === false)
        .map((check: Record<string, any>) => ({
          id: check.checkID,
          severity: toSeverity(check.severity),
          title: check.title ?? check.checkID,
          detail: [...(check.messages ?? []), check.remediation].filter(Boolean).join(" "),
        }));
  }
};

export const toSecurityReport = (object: ReportObject): SecurityReport | undefined => {
  if (!object.apiVersion.startsWith(`${trivyGroup}/`)) return undefined;

  const type = securityReportKinds[object.kind];

  if (!type) return undefined;

  const labels = object.metadata.labels ?? {};
  const base = {
    uid: object.metadata.uid ?? `${object.kind}/${object.metadata.namespace ?? ""}/${object.metadata.name}`,
    type,
    kind: object.kind,
    name: object.metadata.name,
    namespace: object.metadata.namespace,
    selfLink: object.metadata.selfLink,
    resource: {
      kind: labels["trivy-operator.resource.kind"],
      name: labels["trivy-operator.resource.name"],
      namespace: labels["trivy-operator.resource.namespace"] ?? object.metadata.namespace,
      container: labels["trivy-operator.container.name"],
    },
  };

  if (type === "compliance") {
    const summary = object.status?.summary ?? object.status?.summaryReport?.summary ?? {};

    return {
      ...base,
      counts: emptyCounts(),
      findings: (object.status?.summaryReport?.controlCheck ?? [])
        .filter((control: Record<string, any>) => Number(control.totalFail ?? 0) > 0)
        .map((control: Record<string, any>) => ({
          id: control.id,
          severity: toSeverity(control.severity),
          title: control.name ?? control.id,
          detail: `${control.totalFail} failing`,
        }))
        .sort(bySeverity),
      updated: object.status?.updateTimestamp ?? object.metadata.creationTimestamp,
      compliance: {
        title: object.spec?.compliance?.title ?? object.metadata.name,
        pass: Number(summary.passCount ?? 0),
        fail: Number(summary.failCount ?? 0),
      },
    };
  }

  const report = object.report ?? {};
  const findings = findingsOf(type, report).sort(bySeverity);

  return {
    ...base,
    image: type === "vulnerability" || type === "secret" ? imageOf(report) : undefined,
    counts: countsOf(report.summary, findings),
    findings,
    updated: report.updateTimestamp ?? object.metadata.creationTimestamp,
  };
};

export const totalOf = (counts: SeverityCounts) => severities.reduce((sum, severity) => sum + counts[severity], 0);

export const sumCounts = (reports: readonly SecurityReport[]) => {
  const counts = emptyCounts();

  for (const report of reports) {
    for (const severity of severities) counts[severity] += report.counts[severity];
  }

  return counts;
};

/** Most severe first: by critical, then high, medium, low. */
export const compareReports = (left: SecurityReport, right: SecurityReport) => {
  for (const severity of severities) {
    const difference = right.counts[severity] - left.counts[severity];

    if (difference) return difference;
  }

  return (left.resource.name ?? left.name).localeCompare(right.resource.name ?? right.name);
};

/** True when `report` is at or above `minimum` in at least one finding. */
export const hasSeverityAtLeast = (report: SecurityReport, minimum: Severity) =>
  severities.slice(0, severityRank(minimum) + 1).some((severity) => report.counts[severity] > 0);

/** CVEs across reports, deduplicated, most severe first, with the images they appear in. */
export const topVulnerabilities = (reports: readonly SecurityReport[], limit = 20) => {
  const byId = new Map<string, SecurityFinding & { images: Set<string> }>();

  for (const report of reports.filter((candidate) => candidate.type === "vulnerability")) {
    for (const finding of report.findings) {
      const entry = byId.get(finding.id) ?? { ...finding, images: new Set<string>() };

      entry.images.add(report.image ?? report.name);
      byId.set(finding.id, entry);
    }
  }

  return [...byId.values()]
    .sort((left, right) => bySeverity(left, right) || right.images.size - left.images.size)
    .slice(0, limit);
};

/** Prompt text of the reports of one workload, for Ask AI. */
export const formatSecurityReports = (reports: readonly SecurityReport[], findingsPerReport = 8) =>
  reports
    .slice()
    .sort(compareReports)
    .map((report) => {
      const counts = severities
        .filter((severity) => report.counts[severity])
        .map((severity) => `${severity.toLowerCase()} ${report.counts[severity]}`)
        .join(", ");

      return [
        `${report.kind}${report.resource.container ? ` (container ${report.resource.container})` : ""}${report.image ? ` ${report.image}` : ""}: ${counts || "no findings"}`,
        ...report.findings
          .slice(0, findingsPerReport)
          .map(
            (finding) =>
              `- ${finding.severity} ${finding.id}: ${finding.title}${finding.detail ? ` — ${finding.detail}` : ""}${report.type === "vulnerability" ? (finding.fixedVersion ? `, fixed in ${finding.fixedVersion}` : ", no fix yet") : ""}`,
          ),
      ].join("\n");
    })
    .join("\n\n");
