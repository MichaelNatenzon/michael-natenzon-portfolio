"use strict";

// Google Analytics. The library itself comes from Google; it is the one script a signed release cannot cover.

window.dataLayer = window.dataLayer || [];
function gtag() { dataLayer.push(arguments); }

gtag("js", new Date());
gtag("config", document.currentScript.dataset.id);
