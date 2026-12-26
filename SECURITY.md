# Security Policy

## Supported Versions

The STIG Manager Team makes every effort to produce secure software. The project fixes vulnerabilities in new mainline releases. Old versions will not be patched. All users are expected to stay up to date with security and feature updates by running only the latest release available.

| Version | Supported          |
| ------- | ------------------ |
| Current   | :white_check_mark: |
| All previous   | :x:                |

A release that fixes a vulnerability says so in its release notes, in a note that begins with "SECURITY ADVISORY" and links to the advisory.


## Reporting a Vulnerability

Vulnerability scans are run regularly against project components and any issues identified are addressed. Nevertheless, we are grateful to anyone reporting a vulnerability and helping us to make STIG Manager better and more secure. We ask that you report it to us privately and give us time to release a fix before you disclose it, so that we and other STIGMan users can react.

### How to report

The preferred way to report is GitHub's private vulnerability reporting. On the [Security Advisories page of the project's GitHub site](https://github.com/NUWCDIVNPT/stig-manager/security/advisories), click **Report a vulnerability**, or go straight to the [report form](https://github.com/NUWCDIVNPT/stig-manager/security/advisories/new). Only you and the project's maintainers can see the report.

You can also email RMF_Tools@us.navy.mil, with the word "SECURITY" in the subject line. This is a group mailbox, so please keep proof-of-concept code, exploit requests and step-by-step instructions out of the email. A description of the finding is fine, and so is a short note with a link to your report on GitHub.

If you cannot use GitHub, email a description of the vulnerability to that address, and we will follow up with you for the rest.

Please do not report a suspected vulnerability in a public Issue, Discussion or Pull Request, whatever its severity.

### What to include

We need at least the following to investigate a report:

- The STIG Manager version you tested. Please test the latest release.
- Steps we can follow to reproduce the finding, such as the requests you sent. It is important that we can reproduce your findings.
- The access an attacker needs: no account, any signed-in User, a Grant in a Collection (and which Role), or the `admin` privilege.
- What the attacker can read, change or stop.
- Any configuration the finding depends on, such as the OIDC Provider, a reverse proxy or an environment variable.

The following also helps, where it applies. These are examples, and anything else that helps us confirm the finding is welcome.

- The component: the API, or one of the web apps.
- Your name and affiliation (if any), and how you would like to be credited.

Please send one report for each vulnerability.

Test only against an installation that you run yourself. Before you report, confirm the finding on a running installation. If a scanning tool or an AI assistant produced it, determine whether or not it is a false positive first, and tell us the specific tool, settings and config you used.

### What to expect

1. We will acknowledge your report within a week (7 days), and will send a more detailed response up to 48 hours after that indicating the next steps in handling your report.
2. We will endeavor to keep you informed of the progress towards a fix and an announcement. We may ask for additional information or guidance.
3. If we confirm the vulnerability, we develop the fix privately and deliver it in a new release.
4. When the release is available, we publish a Security Advisory. It gives the affected versions, the fixed version and the impact. Where we can, it also gives a workaround for deployments that cannot update immediately, and a way to check for past exploitation.
5. The advisory credits you, unless you ask us not to.
6. If we decide the report does not describe a vulnerability, we will tell you why.

### Disclosure

- Please keep the details of your report private until we publish the advisory, or until 90 days after your report, whichever comes first. If we need longer than 90 days, we will tell you and ask for more time.
- After the advisory is published, please wait a further 30 days before you publish exploit code or step-by-step instructions, so that deployments have time to update.

### Other reports

- If you want to report a bug that has no security impact, please open an Issue on the GitHub project.

- Report security bugs in third-party modules to the person or team maintaining the module. If the bug can be exploited through STIG Manager, please also report that to us as described above.

- This is an open source project. If you discover a bug and fix it, you are very welcome to submit a PR. Your fix will be reviewed, and if accepted, you will become a valued addition to our CONTRIBUTORS.md file! If the bug is a vulnerability, please describe the fix in your private report instead. A public Pull Request would disclose the vulnerability before a release is available, and GitHub lets us work with you on the fix in private.


## Security Advisories

Known vulnerabilities are published on the [Security Advisories page of the project's GitHub site.](https://github.com/NUWCDIVNPT/stig-manager/security/advisories)

To be notified of new releases and of security alerts for the project, watch it on GitHub: select **Watch**, then **Custom**, then both **Releases** and **Security alerts**.


## Securing STIG Manager

STIG Manager is one component of a system that must be deployed according to your individual or organizational security requirements. 

Please see the [project Documentation for more information on this topic.](https://stig-manager.readthedocs.io/en/latest/installation-and-setup/securing.html)
