# CircleFTP Vega Provider

A custom provider for the [Vega media app](https://github.com/vega-org/vega-app) that browses and plays content from CircleFTP / Circle Network.

## Install

In the Vega app, open **Settings → Provider Manager → Available Providers**, tap **+**, and enter the GitHub username `DNC001`. Then install **CircleFTP (BDIX)**.

Note: CircleFTP is a BDIX service, so the provider only works on a supported Bangladeshi ISP network.

## API Endpoint

- `http://new.circleftp.net:5000`

## Development

```sh
npm install
npm run typecheck   # TypeScript check of providers/
npm run build       # bundle providers/ into dist/ (commit the result)
npm test            # smoke tests against the built bundles
npm run bump -- patch   # bump version (required with EVERY change, see below)
```

## DMCA and Copyright Notice

This repository contains provider code that functions similarly to a web browser: it requests and displays information and links returned by third-party services. It does not host, upload, store, mirror, or control the videos, posters, subtitles, files, or other media that may be accessed through those services. The repository does not grant permission to copy, download, redistribute, or publicly perform copyrighted material, and it does not bypass DRM or other access controls.

Content accessed through this provider is supplied by third-party websites or file hosts and is outside the control of this repository. Copyright owners who believe that material available from a third-party service infringes their rights should send a properly supported notice to the relevant website, file host, or network operator that hosts or controls that material. If you believe that material in this GitHub repository itself infringes your rights, please use GitHub's copyright/DMCA reporting process or contact the repository owner with the specific file, rights information, and requested action.

This notice is informational and is not legal advice. Nothing in this section is intended to waive any rights, remedies, or defenses available under applicable law.

**Version rule:** every change to this repo must ship with a version bump
(`npm run bump -- patch`, or `minor`/`major` for bigger changes), so Vega
clients pick the update up. The bump keeps `package.json`,
`package-lock.json`, and `manifest.json` in sync. Add `--icon` only when the
icon image itself changed.
