# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue.

1. Use GitHub's private reporting: open the [Security tab](https://github.com/ScottKirvan/QuKi-Notes/security) and choose **Report a vulnerability**, or go straight to <https://github.com/ScottKirvan/QuKi-Notes/security/advisories/new>.
2. If you can't use GitHub, email **quki-notes@skvfx.com** with "Security" in the subject.

A useful report says what you found, which part is affected (the app on Android, the web app, the Windows or Linux app, the `quki` command line, or the `quki-mcp` server), the version shown in Settings → About, and the steps to reproduce it. A proof of concept helps but isn't required.

## What to expect

QuKi Notes is a small project maintained by one person, so replies are best effort. You can expect an acknowledgement, a conversation about severity, and a fix in a release. Once a fix is released, the finding can be published as a GitHub security advisory, crediting you if you'd like to be named.

Please give a fix a reasonable chance to ship before sharing details publicly.

## Supported versions

Only the latest release gets security fixes. Releases are on the [Releases page](https://github.com/ScottKirvan/QuKi-Notes/releases).

## What counts

The app and its parts: the Android, web, Windows and Linux apps, the command line, and the MCP server. Examples are a QuKi or a link that makes the app do something it should not, a way to write outside the QuKi folder, or data leaving the device without the user asking. QuKi Notes sends nothing on its own; what can leave the device is described on the [privacy page](https://www.scottkirvan.com/QuKi-Notes/privacy).

Problems in the tools used to build the project, or in third-party packages, are handled through Dependabot. If you think one is reachable from the shipped app, please report it as above.

There is no bug bounty.
