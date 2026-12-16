# Test instructions

No account or login is needed. Tools are off by default. Steps 1 and 2 cover the core of the extension. Click the Gambiarra toolbar icon, then Settings. If the welcome tour opens, close it to reach Settings.

1. Open Tab groups, turn on Auto-group tabs, and click Add group. Name the group Example. Click Unfold on its card, enter example.com in the pattern field, and press Enter. Open https://example.com/ in a tab. Chrome should put it in the Example group.
2. Open Settings → Tabs → Tidy up and turn on Duplicate tabs. Open https://example.org/ in two ordinary tabs in the same window. Return to Settings → Tabs → Tidy up and click Close the extras. One example.org tab should remain.
3. The optional Browser bridge is under Settings → Assistants. You cannot try the bridge without installing the local helper. Setup is documented at https://github.com/madpin/gambiarra#set-up-the-browser-bridge. If you set up the helper, open chrome://extensions and enable Developer mode to see the Store extension ID. From the source checkout, use node bridge/cli.mjs install-host --id followed by that ID.
