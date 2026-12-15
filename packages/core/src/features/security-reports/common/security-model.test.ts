/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import {
  compareReports,
  formatSecurityReports,
  hasSeverityAtLeast,
  sumCounts,
  topVulnerabilities,
  toSecurityReport,
} from "./security-model";

import type { ReportObject } from "./security-model";

const vulnerabilityReport = (
  name: string,
  vulnerabilities: Record<string, unknown>[],
  summary?: Record<string, number>,
): ReportObject => ({
  apiVersion: "aquasecurity.github.io/v1alpha1",
  kind: "VulnerabilityReport",
  metadata: {
    name,
    namespace: "shop",
    labels: {
      "trivy-operator.resource.kind": "ReplicaSet",
      "trivy-operator.resource.name": `${name}-rs`,
      "trivy-operator.container.name": "app",
    },
  },
  report: {
    registry: { server: "ghcr.io" },
    artifact: { repository: "acme/web", tag: "1.2" },
    summary,
    vulnerabilities,
  },
});

describe("toSecurityReport", () => {
  it("reads a vulnerability report with its image, counts and fix versions, most severe first", () => {
    const report = toSecurityReport(
      vulnerabilityReport("web", [
        {
          vulnerabilityID: "CVE-2",
          severity: "MEDIUM",
          resource: "zlib",
          installedVersion: "1.2",
          title: "medium one",
        },
        {
          vulnerabilityID: "CVE-1",
          severity: "CRITICAL",
          resource: "openssl",
          installedVersion: "3.0.1",
          fixedVersion: "3.0.2",
          title: "bad",
          primaryLink: "https://avd/CVE-1",
        },
      ]),
    )!;

    expect(report).toMatchObject({
      type: "vulnerability",
      image: "ghcr.io/acme/web:1.2",
      resource: { kind: "ReplicaSet", name: "web-rs", namespace: "shop", container: "app" },
      counts: { CRITICAL: 1, HIGH: 0, MEDIUM: 1, LOW: 0, UNKNOWN: 0 },
    });
    expect(report.findings.map((finding) => finding.id)).toEqual(["CVE-1", "CVE-2"]);
    expect(report.findings[0]).toMatchObject({ fixedVersion: "3.0.2", detail: "openssl 3.0.1" });
  });

  it("prefers Trivy's summary counts", () => {
    const report = toSecurityReport(
      vulnerabilityReport("web", [], { criticalCount: 3, highCount: 1, mediumCount: 0, lowCount: 2 }),
    )!;

    expect(report.counts).toEqual({ CRITICAL: 3, HIGH: 1, MEDIUM: 0, LOW: 2, UNKNOWN: 0 });
  });

  it("never keeps the matched value of an exposed secret", () => {
    const report = toSecurityReport({
      apiVersion: "aquasecurity.github.io/v1alpha1",
      kind: "ExposedSecretReport",
      metadata: { name: "s", namespace: "shop" },
      report: {
        secrets: [
          {
            ruleID: "aws-access-key-id",
            severity: "CRITICAL",
            title: "AWS key",
            target: "/app/.env",
            match: "AKIAABCDEFGHIJKLMNOP",
          },
        ],
      },
    })!;

    expect(JSON.stringify(report)).not.toContain("AKIA");
    expect(report.findings[0]).toMatchObject({ id: "aws-access-key-id", detail: "/app/.env" });
  });

  it("keeps only failed checks of a config audit and reads compliance summaries", () => {
    const audit = toSecurityReport({
      apiVersion: "aquasecurity.github.io/v1alpha1",
      kind: "ConfigAuditReport",
      metadata: { name: "a", namespace: "shop" },
      report: {
        checks: [
          {
            checkID: "KSV001",
            severity: "MEDIUM",
            success: false,
            title: "Process can elevate",
            messages: ["allowPrivilegeEscalation"],
          },
          { checkID: "KSV002", severity: "HIGH", success: true, title: "ok" },
        ],
      },
    })!;
    const compliance = toSecurityReport({
      apiVersion: "aquasecurity.github.io/v1alpha1",
      kind: "ClusterComplianceReport",
      metadata: { name: "cis" },
      spec: { compliance: { title: "CIS Kubernetes Benchmark" } },
      status: { summary: { passCount: 90, failCount: 10 } },
    })!;

    expect(audit.findings.map((finding) => finding.id)).toEqual(["KSV001"]);
    expect(audit.counts.MEDIUM).toBe(1);
    expect(compliance.compliance).toEqual({ title: "CIS Kubernetes Benchmark", pass: 90, fail: 10 });
  });

  it("ignores objects of other groups", () => {
    expect(toSecurityReport({ ...vulnerabilityReport("x", []), apiVersion: "example.com/v1" })).toBeUndefined();
  });
});

describe("aggregation", () => {
  const critical = toSecurityReport(
    vulnerabilityReport("a", [{ vulnerabilityID: "CVE-1", severity: "CRITICAL", fixedVersion: "2" }]),
  )!;
  const low = toSecurityReport(
    vulnerabilityReport("b", [
      { vulnerabilityID: "CVE-1", severity: "CRITICAL" },
      { vulnerabilityID: "CVE-9", severity: "LOW" },
    ]),
  )!;

  it("sorts, sums, filters and deduplicates", () => {
    expect([low, critical].sort(compareReports)[0]).toBe(low);
    expect(sumCounts([critical, low]).CRITICAL).toBe(2);
    expect(hasSeverityAtLeast(critical, "HIGH")).toBe(true);
    expect(
      hasSeverityAtLeast(
        toSecurityReport(vulnerabilityReport("c", [{ vulnerabilityID: "CVE-9", severity: "LOW" }]))!,
        "HIGH",
      ),
    ).toBe(false);

    const top = topVulnerabilities([critical, low]);

    expect(top[0].id).toBe("CVE-1");
    expect(top[0].images.size).toBe(1);
  });

  it("formats reports for Ask AI with fix information", () => {
    const text = formatSecurityReports([critical]);

    expect(text).toContain("VulnerabilityReport (container app) ghcr.io/acme/web:1.2: critical 1");
    expect(text).toContain("- CRITICAL CVE-1: CVE-1, fixed in 2");
  });
});
