# pi-stats native mod

The **Stats** bar entry opens a full native tab. The page reads reports through the package's trusted `pi-stats` host command using `exec`; it has no webview and does not call a provider.

Before the first query, the page tells you that it runs this local host command. Database configuration and credentials stay in the host process environment. Report filters are written as nonsecret JSON under the Herdr app home and passed by file path, not as arguments.

`herdr-app check` loads the mod with `checking()` true, so it makes no exec or file-write calls.
