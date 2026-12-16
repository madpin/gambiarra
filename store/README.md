# Chrome Web Store submission kit

[Listing fields and image slots](listing.md), [Privacy dashboard answers](privacy-practices.md), [reviewer test instructions](test-instructions.md), and the [privacy policy](../docs/privacy.html) accompany the upload. The privacy policy is served from GitHub Pages with `main` and `/docs` as the publishing source.

`make store` regenerates the PNGs and builds `dist/gambiarra-chromium-store.zip` using the locally installed Playwright Chromium.

The native bridge and backup helpers must allow the Store-assigned extension ID. Once it is assigned, register it on each machine with `gambiarra install-host --id STORE_EXTENSION_ID`. Existing unpacked installations keep their own ID and settings.
