#!/bin/sh
# The e2e stand-in for the yt-dlp release the app downloads: it hands every call to the fake yt-dlp.
exec "$ALLEMNI_FAKE_YT_DLP" "$@"
