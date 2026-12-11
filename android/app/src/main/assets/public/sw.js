/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "79cde0bec4c18e91ee3dec053ce4dd3a"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e5c5ee5c54986b7f58a2afe51e80639b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ff03f5db53d24e1f7e3cc62d93ca7f8b"
  }, {
    "url": "index.html",
    "revision": "c8b67dfdf003d980291e70e72caca8d4"
  }, {
    "url": "icon.svg",
    "revision": "d790bf670d4e2233642a9aadd7578f92"
  }, {
    "url": "grihakosh-kotlin-android.zip",
    "revision": "f3c7d2a7bc14b43a20d2e569f18f9423"
  }, {
    "url": "grihakosh-editable-code.zip",
    "revision": "78f5a98e81ab35dccd1aea4fa0df2a17"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "16744dc298922252a283a609c35f2e30"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-DfEgWr_j.js",
    "revision": null
  }, {
    "url": "assets/index-DJcmWcvX.js",
    "revision": null
  }, {
    "url": "assets/index-D0_Ty4Pb.css",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "16744dc298922252a283a609c35f2e30"
  }, {
    "url": "icon.svg",
    "revision": "d790bf670d4e2233642a9aadd7578f92"
  }, {
    "url": "pwa-192x192.png",
    "revision": "ff03f5db53d24e1f7e3cc62d93ca7f8b"
  }, {
    "url": "pwa-512x512.png",
    "revision": "e5c5ee5c54986b7f58a2afe51e80639b"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "79cde0bec4c18e91ee3dec053ce4dd3a"
  }, {
    "url": "manifest.webmanifest",
    "revision": "f27ddf951704bad9491802793657b853"
  }], {
    "ignoreURLParametersMatching": [/^utm_/, /^fbclid$/, /^tab$/, /^action$/]
  });
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/__/, /\/[^/?]+\.[^/]+$/]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
