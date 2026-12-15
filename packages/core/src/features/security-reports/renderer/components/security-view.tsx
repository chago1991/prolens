/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { Fragment, useEffect, useState } from "react";
import openLinkInBrowserInjectable from "../../../../common/utils/open-link-in-browser.injectable";
import showDetailsInjectable from "../../../../renderer/components/kube-detail-params/show-details.injectable";
import subscribeStoresInjectable from "../../../../renderer/kube-watch-api/subscribe-stores.injectable";
import routePathParametersInjectable from "../../../../renderer/routes/route-path-parameters.injectable";
import navigateToSecurityInjectable from "../../common/navigate-to-security.injectable";
import {
  compareReports,
  hasSeverityAtLeast,
  severities,
  sumCounts,
  topVulnerabilities,
  totalOf,
} from "../../common/security-model";
import securityRouteInjectable, { securitySections } from "../../common/security-route.injectable";
import securitySourceInjectable from "../security-source.injectable";
import styles from "./security-view.module.scss";

import type { IComputedValue } from "mobx";

import type { ShowDetails } from "../../../../renderer/components/kube-detail-params/show-details.injectable";
import type { SubscribeStores } from "../../../../renderer/kube-watch-api/kube-watch-api";
import type { NavigateToSecurity } from "../../common/navigate-to-security.injectable";
import type { SecurityReport, SecurityReportType, Severity, SeverityCounts } from "../../common/security-model";
import type { SecuritySection } from "../../common/security-route.injectable";
import type { SecuritySource } from "../security-source.injectable";

interface Dependencies {
  readonly source: SecuritySource;
  readonly subscribeStores: SubscribeStores;
  readonly showDetails: ShowDetails;
  readonly openLink: (url: string) => Promise<void>;
  readonly pathParameters: IComputedValue<Record<string, string>>;
  readonly navigateToSecurity: NavigateToSecurity;
}

const sectionTypes: Record<SecuritySection, SecurityReportType[]> = {
  vulnerabilities: ["vulnerability"],
  misconfigurations: ["config", "infra"],
  secrets: ["secret"],
  rbac: ["rbac"],
  compliance: ["compliance"],
};

const titles: Record<SecuritySection | "overview", string> = {
  overview: "Overview",
  vulnerabilities: "Vulnerabilities",
  misconfigurations: "Misconfigurations",
  secrets: "Exposed secrets",
  rbac: "RBAC",
  compliance: "Compliance",
};

const Counts = ({ counts }: { counts: SeverityCounts }) => (
  <span className={styles.counts}>
    {severities.slice(0, 4).map((severity) => (
      <span
        key={severity}
        title={severity.toLowerCase()}
        className={cssNames(styles.sev, styles[severity], { [styles.zero]: counts[severity] === 0 })}
      >
        {counts[severity]}
      </span>
    ))}
  </span>
);

const Sev = ({ severity }: { severity: Severity }) => (
  <span className={cssNames(styles.sev, styles[severity])}>{severity.toLowerCase()}</span>
);

const resourceLabel = (report: SecurityReport) =>
  report.resource.kind ? `${report.resource.kind}/${report.resource.name}` : report.name;

const ReportsTable = ({
  reports,
  openLink,
  showDetails,
  fixableOnly,
}: {
  reports: SecurityReport[];
  openLink: (url: string) => Promise<void>;
  showDetails: ShowDetails;
  fixableOnly: boolean;
}) => {
  const [expanded, setExpanded] = useState<string>();

  if (!reports.length) {
    return <p className={styles.muted}>No report matches.</p>;
  }

  return (
    <table className={styles.table} data-testid="security-reports">
      <thead>
        <tr>
          <th>Resource</th>
          <th>Namespace</th>
          <th>Container / image</th>
          <th>Critical · High · Medium · Low</th>
          <th>Updated</th>
        </tr>
      </thead>
      <tbody>
        {reports.map((report) => {
          const findings = report.findings.filter((finding) => !fixableOnly || finding.fixedVersion);

          return (
            <Fragment key={report.uid}>
              <tr
                className={styles.clickable}
                onClick={() => setExpanded(expanded === report.uid ? undefined : report.uid)}
                aria-expanded={expanded === report.uid}
              >
                <td>{resourceLabel(report)}</td>
                <td>{report.resource.namespace ?? "—"}</td>
                <td>
                  {report.resource.container ?? ""}
                  {report.image && <div className={styles.muted}>{report.image}</div>}
                </td>
                <td>
                  {report.compliance ? (
                    `${report.compliance.pass} passed, ${report.compliance.fail} failed`
                  ) : (
                    <Counts counts={report.counts} />
                  )}
                </td>
                <td className={styles.muted}>{report.updated ?? "—"}</td>
              </tr>
              {expanded === report.uid && (
                <tr>
                  <td colSpan={5}>
                    {report.compliance && <strong>{report.compliance.title}</strong>}
                    <ul className={styles.findings}>
                      {findings.slice(0, 200).map((finding) => (
                        <li key={`${finding.id}-${finding.detail}`}>
                          <Sev severity={finding.severity} />{" "}
                          {finding.link ? (
                            <a
                              href={finding.link}
                              onClick={(event) => {
                                event.preventDefault();
                                void openLink(finding.link as string);
                              }}
                            >
                              {finding.id}
                            </a>
                          ) : (
                            <strong>{finding.id}</strong>
                          )}{" "}
                          {finding.title}
                          {finding.detail && <span className={styles.muted}> — {finding.detail}</span>}
                          {report.type === "vulnerability" && (
                            <span className={styles.muted}>
                              {finding.fixedVersion ? `, fixed in ${finding.fixedVersion}` : ", no fix yet"}
                            </span>
                          )}
                        </li>
                      ))}
                      {findings.length === 0 && <li className={styles.muted}>No findings.</li>}
                      {findings.length > 200 && <li className={styles.muted}>… and {findings.length - 200} more</li>}
                    </ul>
                    {report.selfLink && (
                      <button type="button" onClick={() => showDetails(report.selfLink as string)}>
                        <Icon material="open_in_new" smallest /> Report YAML
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
};

const NonInjectedSecurityView = observer((props: Dependencies) => {
  const { source, subscribeStores, pathParameters, navigateToSecurity, showDetails, openLink } = props;
  const section = securitySections.find((candidate) => candidate === pathParameters.get().section);
  const stores = source.stores.get();
  const [namespace, setNamespace] = useState("");
  const [search, setSearch] = useState("");
  const [minimum, setMinimum] = useState<Severity>("LOW");
  const [fixableOnly, setFixableOnly] = useState(false);

  useEffect(() => subscribeStores(stores, { onLoadFailure: () => undefined }), [stores, subscribeStores]);

  const all = source.reports.get();
  const namespaces = [...new Set(all.map((report) => report.resource.namespace).filter(Boolean) as string[])].sort();
  const query = search.trim().toLowerCase();
  const inScope = all.filter(
    (report) =>
      (!namespace || report.resource.namespace === namespace) &&
      (!query ||
        [
          report.name,
          report.resource.name,
          report.resource.container,
          report.image,
          ...report.findings.map((finding) => finding.id),
        ]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(query))),
  );
  const ofTypes = (types: SecurityReportType[]) =>
    inScope
      .filter((report) => types.includes(report.type))
      .filter((report) => report.type === "compliance" || hasSeverityAtLeast(report, minimum))
      .filter(
        (report) =>
          !fixableOnly || report.type !== "vulnerability" || report.findings.some((finding) => finding.fixedVersion),
      )
      .sort(compareReports);

  const renderOverview = () => {
    const vulnerabilities = inScope.filter((report) => report.type === "vulnerability");
    const top = topVulnerabilities(vulnerabilities, 15);
    const workloads = inScope
      .filter((report) => report.type !== "compliance")
      .sort(compareReports)
      .slice(0, 10);

    return (
      <>
        <div className={styles.stats}>
          {securitySections.map((candidate) => {
            const reports = inScope.filter((report) => sectionTypes[candidate].includes(report.type));
            const counts = sumCounts(reports);

            return (
              <button
                key={candidate}
                type="button"
                className={styles.stat}
                onClick={() => navigateToSecurity(candidate)}
                data-testid={`security-stat-${candidate}`}
              >
                <strong>{titles[candidate]}</strong>
                {candidate === "compliance" ? (
                  <span className={styles.muted}>{reports.length} report(s)</span>
                ) : (
                  <>
                    <Counts counts={counts} />{" "}
                    <span className={styles.muted}>
                      {totalOf(counts)} in {reports.length} report(s)
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        <h3 className={styles.section}>Most exposed resources</h3>
        <ReportsTable reports={workloads} openLink={openLink} showDetails={showDetails} fixableOnly={false} />
        <h3 className={styles.section}>Most severe vulnerabilities</h3>
        {top.length === 0 ? (
          <p className={styles.muted}>No vulnerabilities reported.</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Severity</th>
                <th>Vulnerability</th>
                <th>Package</th>
                <th>Fix</th>
                <th>Images</th>
              </tr>
            </thead>
            <tbody>
              {top.map((finding) => (
                <tr key={finding.id}>
                  <td>
                    <Sev severity={finding.severity} />
                  </td>
                  <td>
                    {finding.id} <span className={styles.muted}>{finding.title}</span>
                  </td>
                  <td>{finding.detail}</td>
                  <td>{finding.fixedVersion ?? <span className={styles.muted}>none</span>}</td>
                  <td>{finding.images.size}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  };

  return (
    <div className={styles.view} data-testid="security-view">
      <div className={styles.toolbar}>
        <h2>
          <Icon material="security" /> Security
        </h2>
        <div className={styles.tabs} role="group" aria-label="Report type">
          {([undefined, ...securitySections] as (SecuritySection | undefined)[]).map((candidate) => (
            <button
              key={candidate ?? "overview"}
              type="button"
              aria-pressed={section === candidate}
              onClick={() => navigateToSecurity(candidate)}
            >
              {titles[candidate ?? "overview"]}
            </button>
          ))}
        </div>
        <select value={namespace} onChange={(event) => setNamespace(event.target.value)} aria-label="Namespace">
          <option value="">All namespaces</option>
          {namespaces.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <select
          value={minimum}
          onChange={(event) => setMinimum(event.target.value as Severity)}
          aria-label="Minimum severity"
        >
          {severities.slice(0, 4).map((severity) => (
            <option key={severity} value={severity}>
              {severity.toLowerCase()} and above
            </option>
          ))}
        </select>
        {section === "vulnerabilities" && (
          <label>
            <input type="checkbox" checked={fixableOnly} onChange={(event) => setFixableOnly(event.target.checked)} />{" "}
            Fixable only
          </label>
        )}
        <input
          type="search"
          placeholder="Search resources, images, CVEs…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search"
        />
      </div>
      <div className={styles.body}>
        {!source.installed.get() ? (
          <div className={styles.empty}>
            <h3>No security reports</h3>
            <p>
              ProLens shows the vulnerability, configuration audit, exposed secret, RBAC and compliance reports of Trivy
              Operator when its CRDs are installed and you may list them.
            </p>
          </div>
        ) : source.loading.get() && all.length === 0 ? (
          <p className={styles.muted}>Loading…</p>
        ) : section === undefined ? (
          renderOverview()
        ) : (
          <ReportsTable
            reports={ofTypes(sectionTypes[section])}
            openLink={openLink}
            showDetails={showDetails}
            fixableOnly={fixableOnly}
          />
        )}
      </div>
    </div>
  );
});

export const SecurityView = withInjectables<Dependencies>(NonInjectedSecurityView, {
  getProps: (di, props) => ({
    ...props,
    source: di.inject(securitySourceInjectable),
    subscribeStores: di.inject(subscribeStoresInjectable),
    showDetails: di.inject(showDetailsInjectable),
    openLink: di.inject(openLinkInBrowserInjectable),
    pathParameters: di.inject(routePathParametersInjectable, di.inject(securityRouteInjectable)),
    navigateToSecurity: di.inject(navigateToSecurityInjectable),
  }),
});
