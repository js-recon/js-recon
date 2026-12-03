# cmake-js compatibility patch

This directory contains cmake-js 8.0.0, distributed under the MIT license in `LICENSE`.
JS Recon changes its tar dependency to 8.1.0 and adapts `lib/downloader.js` to pass
the decompressed stream to tar's promise-based extractor. Development-only package
metadata has been omitted. The upstream project is https://github.com/cmake-js/cmake-js.
