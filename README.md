# File Viewer для OpenIDEA

Просмотр файлов прямо во вкладке IDE, без сети. Кода на wasm и разрешений у плагина нет: только страница
в песочнице OpenIDEA, которая видит один открытый файл и пишет на диск лишь через диалог «Сохранить».

| Что | Форматы | Умеет |
| :-- | :-- | :-- |
| Таблицы | xlsx xlsm xlsb xls ods | листы, поиск, формулы, штрихкоды целиком, ⌘C, CSV |
| Word | docx | просмотр, масштаб |
| SQLite | sqlite sqlite3 db db3 s3db | таблицы, SQL по копии в памяти, CSV |
| Архивы | zip jar war ear aar apk whl nupkg vsix oiplugin tar tgz gz | фильтр, открыть вложенный файл (и архив в архиве), извлечь |
| Шрифты | ttf otf woff woff2 | образцы, символы, оси, проверка казахских букв |
| Медиа | mp3 wav flac m4a aac ogg opus mp4 mov webm mkv… | скорость, волна, шаг по кадрам; кодеки — какие есть в системе |
| 3D | glb gltf obj stl fbx ply dae | каркас, анимации, габариты |
| Графика | psd psb hdr exr tga | сведённая картинка, список слоёв, экспозиция, PNG |
| Любой файл | Open With › File Viewer | hex, поиск, числа под курсором |

Не умеет: Draco в glb, `.gltf` с соседними `.bin`, отдельные слои PSD, rar/7z, старый `.doc`.

## Установка

Нужна OpenIDEA с Plugin API 1.16 или новее (проверено на 0.1.58, macOS). Скачайте `.oiplugin` из
[Releases](https://github.com/iperson1337/openidea-file-viewer/releases), затем Settings › Plugins › ⚙ ›
Install Plugin from Package File…. Пакет не подписан, IDE об этом предупредит.

xlsx, xls и docx после установки открываются в IDE, а не в системном приложении.

## Сборка

```sh
npm ci              # скрипты пакетов отключены в .npmrc
npm run build       # → web/
npx playwright install webkit && npm test   # macOS: образцы открываются в WebKit под CSP и мостом OpenIDEA
npm run pack        # → dist/*.oiplugin
```

## Лицензия

MIT. Лицензии встроенных библиотек — в `THIRD_PARTY_LICENSES.txt`. `test/frame-bridge.js` — копия моста из
[OpenIDEA](https://github.com/l0ng-ai/openidea) 0.1.58 (Apache-2.0, `test/frame-bridge.LICENSE`), нужна только тестам.
