# CircleFTP Vega Provider

A custom provider for the [Vega media app](https://github.com/vega-org/vega-app) that browses and plays content from CircleFTP / Circle Network.

## Important: BDIX network required

CircleFTP uses private BDIX addresses and is normally reachable only from a Bangladeshi ISP that peers with BDIX, or from the Circle Network itself. If you are outside a supported BDIX network, the provider may install correctly but catalogs, posters, search, metadata, and playback can fail or remain empty.

The provider uses this API endpoint:

- `http://new.circleftp.net:5000`

## Install in Vega

1. Open **Settings → Provider Manager → Available Providers**.
2. Tap the **+** button.
3. Add the source using the GitHub username `DNC001` if the repository is named `vega-providers`, or paste the full repository URL.
4. Enable **CircleFTP (BDIX)**.
5. Tap **Refresh** whenever the repository version changes.

## After an update

The provider manifest version is increased when provider code changes. If Vega still shows an older version:

1. Tap the refresh button in the Providers screen.
2. Confirm that CircleFTP shows the newest version.
3. If the old code is still installed, tap **Uninstall**, refresh the source, and install CircleFTP again.
4. If the card shows a blue placeholder icon, refresh after the version changes; that blue tile is Vega's fallback when the icon request fails.

## What is included

The provider currently includes:

- Latest CircleFTP content
- English movies
- Hindi movies and Hindi serials
- South Indian movies and dubbed movies
- English and foreign TV series
- Dubbed TV series
- Indian TV shows
- Animation and dubbed animation
- Anime series
- Foreign-language movies
- Documentaries
- WWE
- Catalog pagination and search
- Movie metadata and posters
- Series seasons and episode links
- Direct streaming and download links when the API returns them

## Troubleshooting

### Provider installs but shows no content

Confirm that the phone is connected to a supported BDIX network. Try opening the CircleFTP service from the same network, then press **Test** in Vega. If the API is down or unreachable from the current ISP, the provider cannot return content.

### Search returns nothing

Use a short title or a common keyword and make sure the search box is not blank. Search depends on the CircleFTP API's `searchTerm` endpoint and is subject to the same BDIX requirement.

### Posters are missing

Posters are served from the API host that successfully returned the catalog response. If the API returns a poster filename but the `/uploads/` path is unavailable, the title can still appear without an image.

### Playback fails

Try another title first. The provider passes through direct CircleFTP URLs and now identifies common formats such as MP4, MKV, WebM, HLS, and DASH. Some files may still require a supported external player or may be unavailable from the current network.

### The provider still shows old code

Remove the provider from Vega, refresh the `DNC001` source, and install it again. Vega can cache the provider manifest and previously installed bundle.

## Development

The TypeScript sources are under `providers/circleftp/`. Build the published JavaScript bundles with:

```bash
npm install
npm run build
```

Before publishing a provider change:

1. Run the build.
2. Check that the files under `dist/circleftp/` are updated.
3. Bump the provider `version` in `manifest.json`.
4. Commit the source, `dist/` bundles, manifest, and README together.

## Limitations

This provider does not bypass ISP restrictions, repair unavailable CircleFTP files, or create new media links. It can only expose the categories, metadata, posters, and direct links returned by the CircleFTP API.

## DMCA and Copyright Notice

This repository contains provider code that functions similarly to a web browser: it requests and displays information and links returned by third-party services. It does not host, upload, store, mirror, or control the videos, posters, subtitles, files, or other media that may be accessed through those services. The repository does not grant permission to copy, download, redistribute, or publicly perform copyrighted material, and it does not bypass DRM or other access controls.

Content accessed through this provider is supplied by third-party websites or file hosts and is outside the control of this repository. Copyright owners who believe that material available from a third-party service infringes their rights should send a properly supported notice to the relevant website, file host, or network operator that hosts or controls that material. If you believe that material in this GitHub repository itself infringes your rights, please use GitHub's copyright/DMCA reporting process or contact the repository owner with the specific file, rights information, and requested action.

This notice is informational and is not legal advice. Nothing in this section is intended to waive any rights, remedies, or defenses available under applicable law.

## Credits

The API integration was based on publicly available CircleFTP-compatible provider implementations and was adapted for Vega's provider interface.

## Movie information

Movie details use the simpler CircleFTP metadata format returned by the CircleFTP API.
