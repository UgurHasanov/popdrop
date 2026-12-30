# Third-Party Notices

This document records attribution notices for key third-party libraries bundled or self-hosted with PopDrop (including assets staged under `public/wasm/` for offline web and future Tauri 2 desktop packaging).

## QR & Barcode Decoding (`public/wasm/zxing_reader.wasm`)

- **`barcode-detector`** (`3.2.6`) — **MIT License**  
  Copyright (c) Ze-Zheng Wu  
  https://github.com/Sec-ant/barcode-detector

- **`zxing-wasm`** (`3.1.9`) — **MIT License** (JS/TS wrapper)  
  Copyright (c) Ze-Zheng Wu  
  https://github.com/Sec-ant/zxing-wasm

- **`zxing-cpp`** (compiled inside `zxing_reader.wasm`) — **Apache License 2.0**  
  Copyright (c) ZXing-C++ authors  
  https://github.com/zxing-cpp/zxing-cpp

- Note: `zint` (BSD-3-Clause) is only used by `zxing-wasm`'s writer/full binaries, which are **not** copied or shipped by PopDrop. QR code generation uses **`qrcode`** (`1.5.4`, **MIT License**).

> **Maintenance note:** When upgrading `barcode-detector` / `zxing-wasm`, copy the matching `node_modules/zxing-wasm/dist/reader/zxing_reader.wasm` to `public/wasm/zxing_reader.wasm` so wrapper and binary versions stay identical.

## Other Self-Hosted WASM Assets

- **`sql.js`** (`sql-wasm.wasm`) — **MIT License**
- **`fonteditor-core` / `wawoff2`** (`woff2.wasm`) — **MIT License** (WOFF2 reference under MIT)
