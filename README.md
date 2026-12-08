# File Viewer for OpenIDEA

[На русском](README.ru.md)

Opens binary files in an editor tab, offline. The interface is in English, or in Russian when the system
language is Russian or Kazakh.

**Capabilities: none.** The package has no WebAssembly plugin code. It is a web page in OpenIDEA's sandbox that reads
the file you opened, has no network access, and writes only through the IDE's Save dialog.

| What | Formats | Features |
| :-- | :-- | :-- |
| Spreadsheets | xlsx xlsm xlsb xls ods | sheets, search, formulas, full-length barcodes, CSV export |
| Word | docx | viewing, zoom |
| SQLite | sqlite sqlite3 db db3 s3db | tables, SQL on an in-memory copy, CSV export |
| Archives | zip jar war ear aar apk whl nupkg vsix oiplugin tar tgz gz | filter, open nested files and archives, extract |
| Fonts | ttf otf woff woff2 | samples, glyphs, variable axes |
| Media | mp3 wav flac m4a aac ogg opus mp4 mov webm mkv… | speed, waveform, frame step; codecs are the system's |
| 3D | glb gltf obj stl fbx ply dae | wireframe, animations, dimensions |
| Graphics | psd psb hdr exr tga | merged image, layer list, exposure, PNG export |
| Any file | Open With › File Viewer | hex, search, data inspector |

Not supported: Draco-compressed glb, `.gltf` with external `.bin` files, rendering single PSD layers, rar/7z, old `.doc`.

Once installed, xlsx, xls and docx files open in the IDE instead of the system application. Files are parsed on the
page's main thread, so the plugin asks before opening large ones. Tested on OpenIDEA 0.1.58, macOS.

## Build

```sh
npm ci              # package scripts are off in .npmrc
npm run build       # → web/
npx playwright install webkit && npm test   # macOS: opens samples in WebKit under OpenIDEA's CSP and bridge
openidea-plugin pack .
```

`web/` in the package is the minified output of `npm run build`.

## License

MIT. Licenses of the bundled libraries are in `NOTICE`. `test/frame-bridge.js` is a copy of the bridge of
[OpenIDEA](https://github.com/l0ng-ai/openidea) 0.1.58 (Apache-2.0, `test/frame-bridge.LICENSE`), used by tests only.
