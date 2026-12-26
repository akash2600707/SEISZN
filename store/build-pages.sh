#!/usr/bin/env bash
set -eu
D="${1:?Supply a Pages staging directory}"
mkdir -p "$D"/{account,admin,dispatch,edit-v2}
"${ESBUILD:-esbuild}" public-build.jsx --bundle --minify --outfile="$D/edit-v2/operations.js"
cp app/operations.css app/accounts.css app/brand.css "$D/edit-v2/"
cp pages-index.html "$D/index.html"
cp pages-account.html "$D/account/index.html"
cp pages-dispatch.html "$D/admin/index.html"
cp pages-dispatch.html "$D/dispatch/index.html"
mkdir -p "$D/edit-v2/partners" "$D/edit-v2/forest"
cp public/forest/* "$D/edit-v2/forest/"
cp public/partners/*.svg "$D/edit-v2/partners/"
node info-pages.mjs "$D"
